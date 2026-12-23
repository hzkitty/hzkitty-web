"""Generate website-only formula edits from a verified rapid_formula_m.onnx.

Run with Python, numpy and onnx. The plan stores graph metadata and channel
selections. The browser copies the selected weights from the validated model.
"""
import base64
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import onnx
from google.protobuf.internal.encoder import _VarintBytes as varint

raw = Path(sys.argv[1]).read_bytes()
digest = hashlib.sha256(raw).hexdigest()
assert digest == "780151a2ef4b176a94aad053a999ff1323bb19ac176fe354f2152ee01bb2f58e"
model = onnx.load_from_string(raw)
graph = model.graph
nodes = graph.node[:867]
assert nodes[-12].output[0] == "outer_1120"
initial = {t.name: t for t in graph.initializer}
weights = {k: onnx.numpy_helper.to_array(t) for k, t in initial.items()
           if k.startswith("encoder")}
# Resolve the packed encoder weights. Conversion from f16 to f32 preserves zero.
channels = {}
for node in nodes:
    op, x, y = node.op_type, node.input[0] if node.input else None, node.output[0]
    if op == "Gather" and x in weights:
        weights[y] = np.take(weights[x], weights[node.input[1]], axis=node.attribute[0].i)
    elif op == "Cast" and x in weights:
        weights[y] = weights[x]
    elif op == "Conv":
        channels[y] = len(weights[node.input[1]])
    elif op in ("Relu", "MaxPool", "Add") and x in channels:
        channels[y] = channels[x]
    elif op == "Concat" and all(t in channels for t in node.input):
        assert node.attribute[0].i == 1
        channels[y] = sum(channels[t] for t in node.input)

# Walk all consumers backwards. A channel is removable only if it has
# zero weight in every retained output of every consumer. Keep residual
# and grouped convolution boundaries intact.
keep = {k: np.zeros(n, bool) for k, n in channels.items()}
for node in nodes:
    if node.op_type == "Conv":
        for axis, t in enumerate((node.output[0], node.input[0])):
            if t in keep and node.input[1] + f"_axis{axis}_map" not in weights:
                keep[t][:] = True
for node in reversed(nodes):
    op, y = node.op_type, node.output[0]
    x = node.input[0] if node.input else None
    if op == "Conv" and x in keep and any(
        a.name == "group" and a.i == 1 for a in node.attribute
    ):
        keep[x] |= np.any(weights[node.input[1]][keep[y]] != 0, axis=(0, 2, 3))
    elif op in ("Relu", "MaxPool") and y in keep:
        keep[x] |= keep[y]
    elif op == "Concat" and y in keep:
        start = 0
        for t in node.input:
            keep[t] |= keep[y][start:start + channels[t]]
            start += channels[t]
    else:
        for t in [*node.input, y]:
            if t in keep:
                keep[t][:] = True


def field(tag, message):
    data = message.SerializeToString()
    return bytes([tag]) + varint(len(data)) + data


def encode(data):
    return base64.b64encode(data).decode()


edits = []
masks = []
pending = {}
extra = []
rewritten = []
for node in graph.node:
    rewritten.append(node)
    y = node.output[0]
    if node.op_type == "Conv" and not keep[y].all():
        mask = keep[y]
        assert mask.any() and len(mask) % 8 == 0
        slot = len(masks)
        masks.append(encode(np.packbits(mask, bitorder="little")))
        pending[y] = (slot, mask)
        for name in (node.input[1] + "_axis0_map", node.input[2]):
            tensor = initial[name]
            old = field(42, tensor)
            start = raw.index(old)
            width = weights[name].itemsize
            assert old.endswith(tensor.raw_data) and len(tensor.raw_data) == width * len(mask)
            tensor.CopyFrom(onnx.numpy_helper.from_array(weights[name][mask], name))
            header = field(42, tensor)[:-len(tensor.raw_data)]
            edits.append([start, len(old), encode(header), slot, width])
    elif node.op_type == "Relu" and node.input[0] in pending:
        slot, mask = pending.pop(node.input[0])
        # Restore the full channel layout before the next accumulation.
        # Only unobservable channels alias row zero.
        ids = np.zeros(len(mask), np.int32)
        ids[mask] = np.arange(mask.sum())
        index = onnx.numpy_helper.from_array(ids, y + "_idx")
        extra.append(index)
        old = field(10, node)
        node.output[0] = y + "_small"
        gather = onnx.helper.make_node("Gather", [node.output[0], index.name], [y], axis=1)
        rewritten.append(gather)
        edits.append([raw.index(old), len(old), encode(field(10, node) + field(10, gather))])
        edits.append([0, 0, encode(field(42, index)[:-len(index.raw_data)]), slot, 0])

assert not pending and len(masks) == 43
offset = raw.index(field(42, graph.initializer[-1])) + len(field(42, graph.initializer[-1]))
for edit in edits:
    if edit[0] == 0:
        edit[0] = offset
del graph.node[:]
graph.node.extend(rewritten)
graph.initializer.extend(extra)
onnx.checker.check_model(model)
out = model.SerializeToString()
assert raw[:3] == out[:3] and raw[2] == 58
edits.append([3, 4, encode(out[3:7])])
plan = dict(sha=digest, size=len(out), masks=masks, edits=sorted(edits, key=lambda e: e[0]))
Path(__file__).with_name("formula-channels.json").write_bytes(
    json.dumps(plan, separators=(",", ":")).encode() + b"\n"
)
print("Expected model SHA-256", hashlib.sha256(out).hexdigest())
