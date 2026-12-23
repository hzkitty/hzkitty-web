"""Generate a weight-free browser plan converting verified pp_doclayoutv4.onnx
into mixed-precision FP16 (Conv+BN folded, backbone/neck/mask-head in FP16,
RT-DETR transformer & box post-processing in FP32).

Run with Python, onnx, numpy:
  python scripts/layout_fp16_plan.py <path/to/pp_doclayoutv4.onnx>
"""
import base64
import hashlib
import json
import sys
import zlib
from pathlib import Path

import numpy as np
import onnx
from google.protobuf.internal.encoder import _VarintBytes as varint
from onnx import TensorProto, helper, numpy_helper, shape_inference

EXPECTED_SHA = "61fd6769007e78ff2163440730281d04d46c62d1e72b22b69db2a57ccbed659a"


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def pb_field(tag: int, payload: bytes) -> bytes:
    return bytes([tag]) + varint(len(payload)) + payload


def locate_const_raw_offsets(raw: bytes, orig_model: onnx.ModelProto):
    """Map every Constant node output name -> (raw_offset, raw_len, arr) in `raw`."""
    # Walk raw ModelProto -> GraphProto -> NodeProto bytes so we get exact offsets
    # even for tiny duplicate arrays (like [0.] or [1.]).
    def read_varint(buf, i):
        n = shift = 0
        while True:
            b = buf[i]
            i += 1
            n += (b & 127) << shift
            if b < 128:
                return n, i
            shift += 7

    def iter_fields(buf, start, end):
        i = start
        while i < end:
            fstart = i
            tag, i = read_varint(buf, i)
            wire = tag & 7
            if wire == 0:
                val, i = read_varint(buf, i)
                yield tag, fstart, i, val
            elif wire == 2:
                length, i = read_varint(buf, i)
                yield tag, fstart, i + length, (i, i + length)
                i += length
            elif wire == 5:
                yield tag, fstart, i + 4, (i, i + 4)
                i += 4
            elif wire == 1:
                yield tag, fstart, i + 8, (i, i + 8)
                i += 8
            else:
                raise ValueError(f"Unsupported wire {wire}")

    # Find GraphProto (tag 58)
    g_span = None
    for tag, _, _, val in iter_fields(raw, 0, len(raw)):
        if tag == 58:
            g_span = val
            break
    assert g_span is not None

    node_spans = []
    for tag, _, _, val in iter_fields(raw, g_span[0], g_span[1]):
        if tag == 10:  # GraphProto.node
            node_spans.append(val)
    assert len(node_spans) == len(orig_model.graph.node)

    offsets = {}
    for node, (ns, ne) in zip(orig_model.graph.node, node_spans):
        if node.op_type != "Constant":
            continue
        out_name = node.output[0]
        arr = None
        for a in node.attribute:
            if a.name == "value":
                arr = numpy_helper.to_array(a.t)
                break
        if arr is None:
            continue
        # Find attribute 'value' -> field 5 (TensorProto, tag 42) -> field 9 (raw_data, tag 74)
        raw_span = None
        for tag, _, _, val in iter_fields(raw, ns, ne):
            if tag == 42:  # NodeProto.attribute
                for atag, _, _, aval in iter_fields(raw, val[0], val[1]):
                    if atag == 42:  # AttributeProto.t (TensorProto)
                        for ttag, _, _, tval in iter_fields(raw, aval[0], aval[1]):
                            if ttag == 74:  # TensorProto.raw_data
                                raw_span = tval
                                break
        if raw_span is not None:
            rs, re = raw_span
            assert re - rs == arr.nbytes, (out_name, re - rs, arr.nbytes)
            offsets[out_name] = (rs, re - rs, arr)
    return offsets


def main():
    src_path = Path(sys.argv[1])
    raw = src_path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == EXPECTED_SHA, f"Unexpected SHA: {digest}"

    orig = onnx.load_from_string(raw)
    const_offsets = locate_const_raw_offsets(raw, orig)

    model = onnx.load_from_string(raw)
    g = model.graph

    # 1. Fix float64 casts and constants
    for n in g.node:
        if n.op_type == "Cast":
            for a in n.attribute:
                if a.name == "to" and a.i == TensorProto.DOUBLE:
                    a.i = TensorProto.FLOAT
        elif n.op_type == "Constant":
            for a in n.attribute:
                if a.name == "value" and a.t.data_type == TensorProto.DOUBLE:
                    arr = numpy_helper.to_array(a.t).astype(np.float32)
                    a.t.CopyFrom(numpy_helper.from_array(arr))

    # 2. Simplify Where.0
    where_idx = next(i for i, n in enumerate(g.node) if n.name == "Where.0")
    g.node[where_idx].input[:] = [
        "eager_tmp_2_deepcopy_679",
        "p2o.pd_op.concat.11.0",
        "p2o.pd_op.assign_value_.0.0",
    ]
    del g.node[where_idx - 25 : where_idx]

    # 3. Eliminate Identity nodes
    id_map = {}
    new_nodes = []
    graph_outputs = {o.name for o in g.output}
    for n in g.node:
        if n.op_type == "Identity" and n.output[0] not in graph_outputs:
            s = n.input[0]
            while s in id_map:
                s = id_map[s]
            id_map[n.output[0]] = s
        else:
            for idx, inp in enumerate(n.input):
                if inp in id_map:
                    n.input[idx] = id_map[inp]
            new_nodes.append(n)
    del g.node[:]
    g.node.extend(new_nodes)

    # 4. Extract Constants to map (remember original offset if unmodified)
    const_map = {}
    remaining = []
    for n in g.node:
        if n.op_type == "Constant" and n.output[0] not in graph_outputs:
            for a in n.attribute:
                if a.name == "value":
                    const_map[n.output[0]] = numpy_helper.to_array(a.t)
                    break
            continue
        remaining.append(n)
    del g.node[:]
    g.node.extend(remaining)
    for t in g.initializer:
        const_map[t.name] = numpy_helper.to_array(t)
    del g.initializer[:]

    # 5. Fold Conv + BatchNormalization in FP64 -> FP32 (track BN recipe!)
    producers = {o: n for n in g.node for o in n.output}
    consumers = {}
    for n in g.node:
        for inp in n.input:
            consumers.setdefault(inp, []).append(n)

    bn_recipes = {}  # new_w_name -> recipe; new_b_name -> same pair
    bn_bias_for_w = {}
    removed = set()
    for idx_n, bn in enumerate(g.node):
        if bn.op_type != "BatchNormalization":
            continue
        x_name = bn.input[0]
        conv = producers.get(x_name)
        if conv is None or conv.op_type != "Conv" or len(consumers.get(x_name, [])) != 1:
            continue
        w_name = conv.input[1]
        s_name, b_name, m_name, v_name = bn.input[1:5]
        eps = next((a.f for a in bn.attribute if a.name == "epsilon"), 1e-5)

        W = const_map[w_name].astype(np.float64)
        out_c = W.shape[0]
        cb_name = conv.input[2] if len(conv.input) >= 3 and conv.input[2] else None
        b_conv = const_map[cb_name].astype(np.float64) if cb_name else np.zeros(out_c, dtype=np.float64)
        scale = const_map[s_name].astype(np.float64)
        B = const_map[b_name].astype(np.float64)
        mean = const_map[m_name].astype(np.float64)
        var = const_map[v_name].astype(np.float64)

        factor = scale / np.sqrt(var + eps)
        W_new = (W * factor.reshape([-1] + [1] * (W.ndim - 1))).astype(np.float32)
        b_new = ((b_conv - mean) * factor + B).astype(np.float32)

        new_w_name = w_name + "_folded"
        new_b_name = bn.name + "_bias_folded"
        const_map[new_w_name] = W_new
        const_map[new_b_name] = b_new

        w_off, w_len, _ = const_offsets[w_name]
        s_off, _, _ = const_offsets[s_name]
        b_off, _, _ = const_offsets[b_name]
        m_off, _, _ = const_offsets[m_name]
        v_off, _, _ = const_offsets[v_name]
        cb_off = const_offsets[cb_name][0] if cb_name else -1
        bn_recipes[new_w_name] = (w_off, w_len, out_c, s_off, b_off, m_off, v_off, float(eps), cb_off, new_b_name)
        bn_bias_for_w[new_b_name] = new_w_name

        conv.input[1] = new_w_name
        if len(conv.input) >= 3:
            conv.input[2] = new_b_name
        else:
            conv.input.append(new_b_name)
        conv.output[0] = bn.output[0]
        removed.add(idx_n)

    kept = [n for i, n in enumerate(g.node) if i not in removed]
    del g.node[:]
    g.node.extend(kept)

    used = {inp for n in g.node for inp in n.input if inp} | graph_outputs
    for name, arr in const_map.items():
        if name in used:
            g.initializer.append(numpy_helper.from_array(arr, name=name))

    # 6. Dtype propagation & mixed-precision backbone+neck+mask-head FP16 selection
    inferred = shape_inference.infer_shapes(model)
    dtypes = {}
    for vi in list(inferred.graph.input) + list(inferred.graph.output) + list(inferred.graph.value_info):
        if vi.type.HasField("tensor_type") and vi.type.tensor_type.elem_type:
            dtypes[vi.name] = vi.type.tensor_type.elem_type
    for init in inferred.graph.initializer:
        dtypes[init.name] = init.data_type
    int_out_ops = {"Shape", "NonZero", "ArgMax", "ArgMin", "Size"}
    bool_out_ops = {"Less", "Greater", "Equal", "LessOrEqual", "GreaterOrEqual", "Not", "And", "Or"}
    for n in inferred.graph.node:
        if n.op_type == "Cast":
            dtypes[n.output[0]] = next(a.i for a in n.attribute if a.name == "to")
        elif n.op_type == "ConstantOfShape":
            va = next((a for a in n.attribute if a.name == "value"), None)
            dtypes[n.output[0]] = va.t.data_type if va else TensorProto.FLOAT
        elif n.op_type in int_out_ops:
            dtypes[n.output[0]] = TensorProto.INT64
        elif n.op_type in bool_out_ops:
            dtypes[n.output[0]] = TensorProto.BOOL
        elif n.op_type == "TopK":
            if dtypes.get(n.input[0]): dtypes[n.output[0]] = dtypes[n.input[0]]
            if len(n.output) > 1: dtypes[n.output[1]] = TensorProto.INT64
        elif n.op_type == "Where":
            t = dtypes.get(n.input[1]) or dtypes.get(n.input[2])
            if t: dtypes[n.output[0]] = t
        elif n.op_type in ("Gather", "GatherND"):
            if dtypes.get(n.input[0]): dtypes[n.output[0]] = dtypes[n.input[0]]
        else:
            t = next((dtypes[inp] for inp in n.input if inp in dtypes), None)
            if t:
                for o in n.output:
                    if o and o not in dtypes:
                        dtypes[o] = t

    g = inferred.graph
    init_map = {t.name: numpy_helper.to_array(t) for t in g.initializer}
    first_mm = next(i for i, n in enumerate(g.node) if n.op_type == "MatMul")
    conv83 = next(i for i, n in enumerate(g.node) if n.name == "Conv.83")
    conv109 = next(i for i, n in enumerate(g.node) if n.name == "Conv.109")
    conv110 = next(i for i, n in enumerate(g.node) if n.name == "Conv.110")

    fp32_forced = {"im_shape", "scale_factor"}
    for name, arr in init_map.items():
        if arr.dtype == np.float32 and arr.size > 0:
            if not np.all(np.isfinite(arr)) or float(np.max(np.abs(arr))) > 60000.0:
                fp32_forced.add(name)

    fp16_ops = {"Conv", "Relu", "Sigmoid", "Mul", "Add", "MaxPool", "Concat", "Sub", "Clip"}
    fp16_ids = set()
    for i, n in enumerate(g.node):
        if n.op_type not in fp16_ops:
            continue
        if not any(dtypes.get(x) == TensorProto.FLOAT for x in list(n.input) + list(n.output)):
            continue
        if any(x in fp32_forced for x in n.input):
            continue
        if i < first_mm or (conv83 <= i <= conv109 + 2) or (conv110 <= i <= conv110 + 25):
            fp16_ids.add(i)

    fp16_inits = set()
    fp32_inits = set()
    tensor_is_fp16 = {}
    for i, n in enumerate(g.node):
        is_16 = i in fp16_ids
        for inp in n.input:
            if inp in init_map and init_map[inp].dtype == np.float32:
                (fp16_inits if is_16 else fp32_inits).add(inp)
        for o in n.output:
            if dtypes.get(o) == TensorProto.FLOAT:
                tensor_is_fp16[o] = is_16

    cast_to_f16, cast_to_f32 = {}, {}
    final_nodes = []

    def get_f16(name):
        if name in init_map and init_map[name].dtype == np.float32:
            return name + "__f16"
        if tensor_is_fp16.get(name, False):
            return name
        if name not in cast_to_f16:
            o = name + "__to_f16"
            final_nodes.append(helper.make_node("Cast", [name], [o], to=TensorProto.FLOAT16))
            cast_to_f16[name] = o
        return cast_to_f16[name]

    def get_f32(name):
        if not tensor_is_fp16.get(name, False):
            return name
        if name not in cast_to_f32:
            o = name + "__to_f32"
            final_nodes.append(helper.make_node("Cast", [name], [o], to=TensorProto.FLOAT))
            cast_to_f32[name] = o
        return cast_to_f32[name]

    for i, n in enumerate(g.node):
        is_16 = i in fp16_ids
        for idx, inp in enumerate(n.input):
            if inp and dtypes.get(inp) == TensorProto.FLOAT:
                n.input[idx] = get_f16(inp) if is_16 else get_f32(inp)
        final_nodes.append(n)

    del g.node[:]
    g.node.extend(final_nodes)

    # Rebuild initializers and emit compact reconstruction ops!
    # Every op in `ops` produces exact bytes of GraphProto:
    #   [0, b64] -> literal bytes (nodes, headers, tiny constants)
    #   [1, start, len] -> verbatim slice from original `raw`
    #   [2, header_b64, src_start, src_len] -> header + Float32->Float16 cast of raw[src_start:src_start+src_len]
    #   [3, w_hdr_b64, b_hdr_b64, w_off, w_len, out_c, s_off, b_off, m_off, v_off, eps, cb_off] -> Conv+BN fold to FP16
    graph_ops = []
    literal_buf = bytearray()

    def flush_lit():
        nonlocal literal_buf
        if literal_buf:
            graph_ops.append([0, b64(bytes(literal_buf))])
            literal_buf = bytearray()

    # Nodes (field 1, tag 10)
    for n in g.node:
        literal_buf.extend(pb_field(10, n.SerializeToString()))
    # Graph name (field 2, tag 18)
    if g.name:
        literal_buf.extend(pb_field(18, g.name.encode("utf-8")))

    # Initializers (field 5, tag 42)
    final_inits = []
    bn_emitted_bias = set()
    for name, arr in init_map.items():
        if name in fp16_inits:
            if name in bn_recipes:
                # Emit Conv+BN fold pair (W_f16 + b_f16) together!
                w_off, w_len, out_c, s_off, b_off, m_off, v_off, eps, cb_off, b_name = bn_recipes[name]
                assert b_name in fp16_inits and b_name not in fp32_inits
                w16 = np.clip(arr, -65504.0, 65504.0).astype(np.float16)
                b16 = np.clip(init_map[b_name], -65504.0, 65504.0).astype(np.float16)
                wt = numpy_helper.from_array(w16, name=name + "__f16")
                bt = numpy_helper.from_array(b16, name=b_name + "__f16")
                final_inits.extend([wt, bt])
                w_pb = pb_field(42, wt.SerializeToString())
                b_pb = pb_field(42, bt.SerializeToString())
                assert w_pb.endswith(wt.raw_data) and b_pb.endswith(bt.raw_data)
                flush_lit()
                graph_ops.append([
                    3,
                    b64(w_pb[:-len(wt.raw_data)]),
                    b64(b_pb[:-len(bt.raw_data)]),
                    w_off, w_len, out_c, s_off, b_off, m_off, v_off, eps, cb_off,
                ])
                bn_emitted_bias.add(b_name)
                continue
            if name in bn_emitted_bias:
                continue
            arr16 = np.clip(arr, -65504.0, 65504.0).astype(np.float16)
            t16 = numpy_helper.from_array(arr16, name=name + "__f16")
            final_inits.append(t16)
            t_pb = pb_field(42, t16.SerializeToString())
            if name in const_offsets and t_pb.endswith(t16.raw_data) and len(t16.raw_data) >= 64:
                src_off, src_len, src_arr = const_offsets[name]
                assert src_arr.dtype == np.float32 and src_len == len(t16.raw_data) * 2
                flush_lit()
                graph_ops.append([2, b64(t_pb[:-len(t16.raw_data)]), src_off, src_len])
            else:
                literal_buf.extend(t_pb)
            if name in fp32_inits:
                t32 = numpy_helper.from_array(arr, name=name)
                final_inits.append(t32)
                t_pb32 = pb_field(42, t32.SerializeToString())
                if name in const_offsets and t_pb32.endswith(t32.raw_data) and len(t32.raw_data) >= 64:
                    src_off, src_len, _ = const_offsets[name]
                    literal_buf.extend(t_pb32[:-len(t32.raw_data)])
                    flush_lit()
                    graph_ops.append([1, src_off, src_len])
                else:
                    literal_buf.extend(t_pb32)
        else:
            t = numpy_helper.from_array(arr, name=name)
            final_inits.append(t)
            t_pb = pb_field(42, t.SerializeToString())
            if name in const_offsets and t_pb.endswith(t.raw_data) and len(t.raw_data) >= 64:
                src_off, src_len, src_arr = const_offsets[name]
                if src_arr.tobytes() == t.raw_data:
                    literal_buf.extend(t_pb[:-len(t.raw_data)])
                    flush_lit()
                    graph_ops.append([1, src_off, src_len])
                    continue
            literal_buf.extend(t_pb)

    # Inputs (field 11, tag 90) and Outputs (field 12, tag 98)
    for inp in g.input:
        literal_buf.extend(pb_field(90, inp.SerializeToString()))
    for out in g.output:
        literal_buf.extend(pb_field(98, out.SerializeToString()))
    flush_lit()

    # Verify reconstructed GraphProto against onnx.checker!
    del g.initializer[:]
    g.initializer.extend(final_inits)
    del g.value_info[:]
    onnx.checker.check_model(inferred)

    # Build ModelProto prefix (fields before graph) and suffix (metadata_props, opset_import etc.)
    m_no_graph = onnx.ModelProto()
    m_no_graph.CopyFrom(inferred)
    m_no_graph.ClearField("graph")
    # Split m_no_graph fields into prefix (tag < 58) and suffix (tag > 58, e.g. opset_import=66, metadata_props=114)
    # Important: dictionary(bytes) expects metadata_props at the very end!
    # Serialize full inferred model and slice around graph field!
    # Actually just place prefix = ir_version + producer etc., then graph, then opset + metadata_props!
    prefix = bytearray()
    suffix = bytearray()
    for field_desc, val in m_no_graph.ListFields():
        tmp = onnx.ModelProto()
        if field_desc.is_repeated:
            getattr(tmp, field_desc.name).extend(val)
        else:
            setattr(tmp, field_desc.name, val)
        chunk = tmp.SerializeToString()
        if field_desc.number < 7:
            prefix.extend(chunk)
        else:
            suffix.extend(chunk)

    # Reconstruct exact bytes in Python to compute expected size & SHA-256
    graph_bytes = bytearray()
    for op in graph_ops:
        kind = op[0]
        if kind == 0:
            graph_bytes.extend(base64.b64decode(op[1]))
        elif kind == 1:
            graph_bytes.extend(raw[op[1] : op[1] + op[2]])
        elif kind == 2:
            graph_bytes.extend(base64.b64decode(op[1]))
            arr = np.frombuffer(raw, dtype="<f4", count=op[3] // 4, offset=op[2])
            graph_bytes.extend(np.clip(arr, -65504.0, 65504.0).astype("<f2").tobytes())
        elif kind == 3:
            _, wh, bh, w_off, w_len, out_c, s_off, b_off, m_off, v_off, eps, cb_off = op
            W = np.frombuffer(raw, dtype="<f4", count=w_len // 4, offset=w_off).reshape(out_c, -1).astype(np.float64)
            s = np.frombuffer(raw, dtype="<f4", count=out_c, offset=s_off).astype(np.float64)
            B = np.frombuffer(raw, dtype="<f4", count=out_c, offset=b_off).astype(np.float64)
            mn = np.frombuffer(raw, dtype="<f4", count=out_c, offset=m_off).astype(np.float64)
            vr = np.frombuffer(raw, dtype="<f4", count=out_c, offset=v_off).astype(np.float64)
            cb = np.frombuffer(raw, dtype="<f4", count=out_c, offset=cb_off).astype(np.float64) if cb_off >= 0 else np.zeros(out_c, dtype=np.float64)
            f = s / np.sqrt(vr + eps)
            W16 = np.clip((W * f[:, None]).astype(np.float32), -65504.0, 65504.0).astype("<f2")
            b16 = np.clip(((cb - mn) * f + B).astype(np.float32), -65504.0, 65504.0).astype("<f2")
            graph_bytes.extend(base64.b64decode(wh))
            graph_bytes.extend(W16.tobytes())
            graph_bytes.extend(base64.b64decode(bh))
            graph_bytes.extend(b16.tobytes())

    full = bytes(prefix) + pb_field(58, bytes(graph_bytes)) + bytes(suffix)
    reloaded = onnx.load_from_string(full)
    onnx.checker.check_model(reloaded)
    out_sha = hashlib.sha256(full).hexdigest()

    # Compress the plan JSON (base64-encoded literal blocks compress 5x with gzip!)
    plan = {
        "sha": EXPECTED_SHA,
        "inSize": len(raw),
        "outSize": len(full),
        "outSha": out_sha,
        "graphSize": len(graph_bytes),
        "prefix": b64(bytes(prefix)),
        "suffix": b64(bytes(suffix)),
        "ops": graph_ops,
    }
    raw_json = json.dumps(plan, separators=(",", ":")).encode("utf-8")
    gz_json = zlib.compress(raw_json, level=9)
    out_path = Path(__file__).with_name("layout-fp16.json")
    out_path.write_bytes(raw_json)
    print(f"Plan ops: {len(graph_ops)}, JSON: {len(raw_json)/1024:.1f} KB, zlib: {len(gz_json)/1024:.1f} KB")
    print(f"Output model: {len(full)/1024/1024:.2f} MB, SHA-256: {out_sha}")


if __name__ == "__main__":
    main()
