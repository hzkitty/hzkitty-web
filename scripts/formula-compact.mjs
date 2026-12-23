// Applied to a private, hash-verified model buffer. The original cache entry
// and the WebGPU encoder/decoder split must keep their original byte offsets.
export function compactFormula(bytes, sha, plan) {
  if (sha !== plan.sha || bytes.length !== 143920097) return bytes;
  const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const masks = plan.masks.map(decode);
  const moves = [], writes = [];
  let src = 0, dst = 0;
  function keep(end) {
    if (end < src || end > bytes.length) throw Error("Invalid formula span");
    if (dst !== src && src !== end) moves.push([dst, src, end]);
    dst += end - src;
    src = end;
  }
  for (const [start, length, header, slot, width] of plan.edits) {
    keep(start);
    const prefix = decode(header);
    writes.push([dst, prefix]);
    dst += prefix.length;
    src += length;
    if (slot === undefined) continue;
    const mask = masks[slot], count = mask.length * 8;
    // Copy live bias / weight-map elements, or generate int32 Gather indices.
    const data = new Uint8Array(count * (width || 4));
    const indices = new Int32Array(data.buffer);
    let used = 0;
    for (let i = 0; i < count; i++) {
      if (!(mask[i >> 3] & (1 << (i & 7)))) continue;
      if (width) {
        const at = src - (count - i) * width;
        data.set(bytes.subarray(at, at + width), used * width);
      } else {
        indices[i] = used;
      }
      used++;
    }
    const part = width ? data.subarray(0, used * width) : data;
    writes.push([dst, part]);
    dst += part.length;
  }
  keep(bytes.length);
  if (dst !== plan.size || dst > bytes.length) throw Error("Invalid formula size");
  // Copy left shifts forwards and right shifts backwards before filling holes.
  for (const args of moves) if (args[0] < args[1]) bytes.copyWithin(...args);
  for (const args of moves.reverse()) if (args[0] > args[1]) bytes.copyWithin(...args);
  for (const [at, data] of writes) bytes.set(data, at);
  return bytes.subarray(0, dst);
}
