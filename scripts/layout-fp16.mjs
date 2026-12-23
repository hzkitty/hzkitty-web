// In-memory FP32 -> mixed-precision FP16 builder for verified pp_doclayoutv4.onnx.
// Runs in ~50 ms using V8 Float16Array, zero weights bundled, byte-exact against Python plan.

const hasF16 = typeof Float16Array !== "undefined";
const f32Buf = new Float32Array(1);
const u32Buf = new Uint32Array(f32Buf.buffer);

function floatToHalfBits(v) {
  f32Buf[0] = v;
  const x = u32Buf[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  const frac = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (frac ? 1 : 0);
  const e = exp - 112;
  if (e <= 0) {
    if (e < -10) return sign;
    const m = (frac | 0x800000) >>> (1 - e);
    return sign | ((m + 0x1000 + ((m >>> 13) & 1)) >>> 13);
  }
  if (e >= 31) return sign | 0x7c00;
  const r = frac + 0xfff + ((frac >>> 13) & 1);
  if (r & 0x800000) return sign | ((e + 1) << 10);
  return sign | (e << 10) | (r >>> 13);
}

function decodeB64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function writeVarint(buf, off, n) {
  while (n >= 128) {
    buf[off++] = (n & 127) | 128;
    n = Math.floor(n / 128);
  }
  buf[off++] = n;
  return off;
}

function readF32(bytes, offset, count) {
  if ((bytes.byteOffset + offset) % 4 === 0) {
    return new Float32Array(bytes.buffer, bytes.byteOffset + offset, count);
  }
  const copy = new Uint8Array(count * 4);
  copy.set(bytes.subarray(offset, offset + count * 4));
  return new Float32Array(copy.buffer);
}

function writeF32AsF16(src, dst, dstOff) {
  const n = src.length;
  if (hasF16) {
    if ((dst.byteOffset + dstOff) % 2 === 0) {
      const out16 = new Float16Array(dst.buffer, dst.byteOffset + dstOff, n);
      out16.set(src);
    } else {
      const tmp = new Float16Array(n);
      tmp.set(src);
      dst.set(new Uint8Array(tmp.buffer, tmp.byteOffset, tmp.byteLength), dstOff);
    }
    return dstOff + n * 2;
  }
  const view = new DataView(dst.buffer, dst.byteOffset + dstOff, n * 2);
  for (let i = 0; i < n; i++) {
    let v = src[i];
    if (v > 65504) v = 65504;
    else if (v < -65504) v = -65504;
    view.setUint16(i * 2, floatToHalfBits(v), true);
  }
  return dstOff + n * 2;
}

export function buildLayoutFp16(bytes, sha, plan) {
  if (sha !== plan.sha || bytes.length !== plan.inSize) return null;
  const out = new Uint8Array(plan.outSize);
  let pos = 0;
  const prefix = decodeB64(plan.prefix);
  out.set(prefix, pos);
  pos += prefix.length;
  out[pos++] = 58; // ModelProto.graph
  pos = writeVarint(out, pos, plan.graphSize);

  for (const op of plan.ops) {
    const kind = op[0];
    if (kind === 0) {
      const lit = decodeB64(op[1]);
      out.set(lit, pos);
      pos += lit.length;
    } else if (kind === 1) {
      const slice = bytes.subarray(op[1], op[1] + op[2]);
      out.set(slice, pos);
      pos += slice.length;
    } else if (kind === 2) {
      const hdr = decodeB64(op[1]);
      out.set(hdr, pos);
      pos += hdr.length;
      const f32 = readF32(bytes, op[2], op[3] >>> 2);
      pos = writeF32AsF16(f32, out, pos);
    } else if (kind === 3) {
      const [, wh, bh, wOff, wLen, outC, sOff, bOff, mOff, vOff, eps, cbOff] = op;
      const wHdr = decodeB64(wh);
      out.set(wHdr, pos);
      pos += wHdr.length;
      const total = wLen >>> 2;
      const inner = total / outC;
      const W = readF32(bytes, wOff, total);
      const s = readF32(bytes, sOff, outC);
      const B = readF32(bytes, bOff, outC);
      const mn = readF32(bytes, mOff, outC);
      const vr = readF32(bytes, vOff, outC);
      const cb = cbOff >= 0 ? readF32(bytes, cbOff, outC) : null;
      const tmpW = new Float32Array(total);
      const tmpB = new Float32Array(outC);
      for (let c = 0; c < outC; c++) {
        const f = s[c] / Math.sqrt(vr[c] + eps);
        const base = c * inner;
        for (let k = 0; k < inner; k++) {
          let v = Math.fround(W[base + k] * f);
          if (v > 65504) v = 65504;
          else if (v < -65504) v = -65504;
          tmpW[base + k] = v;
        }
        let bv = Math.fround(((cb ? cb[c] : 0) - mn[c]) * f + B[c]);
        if (bv > 65504) bv = 65504;
        else if (bv < -65504) bv = -65504;
        tmpB[c] = bv;
      }
      pos = writeF32AsF16(tmpW, out, pos);
      const bHdr = decodeB64(bh);
      out.set(bHdr, pos);
      pos += bHdr.length;
      pos = writeF32AsF16(tmpB, out, pos);
    }
  }
  const suffix = decodeB64(plan.suffix);
  out.set(suffix, pos);
  pos += suffix.length;
  if (pos !== plan.outSize) throw Error("Invalid layout FP16 size");
  return out;
}
