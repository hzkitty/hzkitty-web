"""Generate a weight-free browser plan converting verified rapid_formula_m.onnx
into an FP16 WebGPU encoder (all 174 Convs in FP16, input & 12 outputs FP32).

Run with Python, onnx, numpy:
  python scripts/formula_fp16_plan.py <path/to/rapid_formula_m.onnx>
"""
import base64
import copy
import hashlib
import json
import sys
import zlib
from pathlib import Path

import numpy as np
import onnx
from google.protobuf.internal.encoder import _VarintBytes as varint
from onnx import TensorProto, helper, numpy_helper, shape_inference

EXPECTED_SHA = "780151a2ef4b176a94aad053a999ff1323bb19ac176fe354f2152ee01bb2f58e"


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def pb_field(tag: int, payload: bytes) -> bytes:
    return bytes([tag]) + varint(len(payload)) + payload


def locate_init_raw_offsets(raw: bytes, orig_model: onnx.ModelProto):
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
                raise ValueError(wire)

    g_span = next(val for tag, _, _, val in iter_fields(raw, 0, len(raw)) if tag == 58)
    init_spans = [val for tag, _, _, val in iter_fields(raw, g_span[0], g_span[1]) if tag == 42]
    assert len(init_spans) == len(orig_model.graph.initializer)

    offsets = {}
    for init, (s, e) in zip(orig_model.graph.initializer, init_spans):
        arr = numpy_helper.to_array(init)
        raw_span = None
        for ttag, _, _, tval in iter_fields(raw, s, e):
            if ttag == 74:
                raw_span = tval
                break
        if raw_span is not None:
            rs, re = raw_span
            assert re - rs == arr.nbytes
            offsets[init.name] = (rs, re - rs, arr)
    return offsets


def used_names(g):
    u = set()
    for n in g.node:
        u.update(n.input)
        for a in n.attribute:
            if a.HasField("g"):
                u.update(used_names(a.g))
    return u - {s for n in g.node for s in n.output} - {i.name for i in list(g.initializer) + list(g.input)}


def main():
    src_path = Path(sys.argv[1])
    raw = src_path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == EXPECTED_SHA, f"Unexpected SHA: {digest}"

    orig = onnx.load_from_string(raw)
    init_offsets = locate_init_raw_offsets(raw, orig)

    g_orig = orig.graph
    boundary = {n.output[0] for n in g_orig.node[855:867]}
    inferred = shape_inference.infer_shapes(orig)
    features = [v for v in inferred.graph.value_info if v.name in boundary]
    assert len(features) == 12

    enc = copy.deepcopy(orig)
    del enc.metadata_props[:]
    h = enc.graph
    del h.value_info[:]
    del h.node[867:]
    del h.output[:]
    h.output.extend(features)
    del h.initializer[:]
    names = used_names(h)
    h.initializer.extend(i for i in g_orig.initializer if i.name in names)

    for n in h.node:
        if n.op_type == "Constant":
            for a in n.attribute:
                if a.name == "value" and a.t.data_type == TensorProto.FLOAT:
                    arr = numpy_helper.to_array(a.t).astype(np.float16)
                    a.t.CopyFrom(numpy_helper.from_array(arr))

    cast_bypass = {}
    new_nodes = [helper.make_node("Cast", ["x"], ["x__f16"], to=TensorProto.FLOAT16)]
    out_names = {o.name for o in h.output}
    for n in h.node:
        for idx, inp in enumerate(n.input):
            if inp == "x":
                n.input[idx] = "x__f16"
            elif inp in cast_bypass:
                n.input[idx] = cast_bypass[inp]
        if n.op_type == "Cast" and next(a.i for a in n.attribute if a.name == "to") == TensorProto.FLOAT:
            cast_bypass[n.output[0]] = n.input[0]
            continue
        if n.output[0] in out_names:
            orig_out = n.output[0]
            f16_out = orig_out + "__f16"
            n.output[0] = f16_out
            new_nodes.append(n)
            new_nodes.append(helper.make_node("Cast", [f16_out], [orig_out], to=TensorProto.FLOAT))
        else:
            new_nodes.append(n)
    del h.node[:]
    h.node.extend(new_nodes)

    graph_ops = []
    lit = bytearray()

    def flush():
        nonlocal lit
        if lit:
            graph_ops.append([0, b64(bytes(lit))])
            lit = bytearray()

    for n in h.node:
        lit.extend(pb_field(10, n.SerializeToString()))
    if h.name:
        lit.extend(pb_field(18, h.name.encode("utf-8")))

    new_inits = []
    for t in h.initializer:
        arr = numpy_helper.to_array(t)
        if arr.dtype == np.float32:
            arr16 = np.clip(arr, -65504.0, 65504.0).astype(np.float16)
            t16 = numpy_helper.from_array(arr16, name=t.name)
            new_inits.append(t16)
            pb = pb_field(42, t16.SerializeToString())
            if t.name in init_offsets and pb.endswith(t16.raw_data) and len(t16.raw_data) >= 64:
                off, ln, _ = init_offsets[t.name]
                flush()
                graph_ops.append([2, b64(pb[:-len(t16.raw_data)]), off, ln])
            else:
                lit.extend(pb)
        else:
            new_inits.append(t)
            pb = pb_field(42, t.SerializeToString())
            if t.name in init_offsets and pb.endswith(t.raw_data) and len(t.raw_data) >= 64:
                off, ln, _ = init_offsets[t.name]
                lit.extend(pb[:-len(t.raw_data)])
                flush()
                graph_ops.append([1, off, ln])
            else:
                lit.extend(pb)

    for inp in h.input:
        lit.extend(pb_field(90, inp.SerializeToString()))
    for out in h.output:
        lit.extend(pb_field(98, out.SerializeToString()))
    flush()

    del h.initializer[:]
    h.initializer.extend(new_inits)
    onnx.checker.check_model(enc)

    m_no_graph = onnx.ModelProto()
    m_no_graph.CopyFrom(enc)
    m_no_graph.ClearField("graph")
    prefix, suffix = bytearray(), bytearray()
    for fd, val in m_no_graph.ListFields():
        tmp = onnx.ModelProto()
        if fd.is_repeated:
            getattr(tmp, fd.name).extend(val)
        else:
            setattr(tmp, fd.name, val)
        (prefix if fd.number < 7 else suffix).extend(tmp.SerializeToString())

    gb = bytearray()
    for op in graph_ops:
        if op[0] == 0:
            gb.extend(base64.b64decode(op[1]))
        elif op[0] == 1:
            gb.extend(raw[op[1] : op[1] + op[2]])
        elif op[0] == 2:
            gb.extend(base64.b64decode(op[1]))
            arr = np.frombuffer(raw, dtype="<f4", count=op[3] // 4, offset=op[2])
            gb.extend(np.clip(arr, -65504.0, 65504.0).astype("<f2").tobytes())

    full = bytes(prefix) + pb_field(58, bytes(gb)) + bytes(suffix)
    onnx.checker.check_model(onnx.load_from_string(full))
    out_sha = hashlib.sha256(full).hexdigest()

    plan = {
        "sha": EXPECTED_SHA,
        "inSize": len(raw),
        "outSize": len(full),
        "outSha": out_sha,
        "graphSize": len(gb),
        "prefix": b64(bytes(prefix)),
        "suffix": b64(bytes(suffix)),
        "ops": graph_ops,
    }
    raw_json = json.dumps(plan, separators=(",", ":")).encode("utf-8")
    gz_json = zlib.compress(raw_json, level=9)
    out_path = Path(__file__).with_name("formula-fp16.json")
    out_path.write_bytes(raw_json)
    print(f"Formula plan ops: {len(graph_ops)}, JSON: {len(raw_json)/1024:.1f} KB, zlib: {len(gz_json)/1024:.1f} KB")
    print(f"Output model: {len(full)/1024/1024:.2f} MB, SHA-256: {out_sha}")


if __name__ == "__main__":
    main()
