import { createHash } from "node:crypto";

// ORT Web 1.31.1 builds convolution shaders at runtime. Only adapt the staged website
// copy of its WebGPU bridge. An SDK upgrade automatically uses stock ORT.
export function layoutBridge(source, wasmVersion) {
  const call = "Y(a).createShaderModule(b)";
  if (
    wasmVersion !== "ca319e9539cd0f1e" ||
    createHash("sha256").update(source).digest("hex") !==
      "59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302" ||
    !source.includes(call)
  ) return source;

  return source.replace(call, "Y(a).createShaderModule(layoutConv(Y(a),b))") +
    "\n" + layoutConv.toString() + "\n";
}

// This function runs in the browser. No imports or build-time closures.
function layoutConv(device, descriptor) {
  const path = globalThis.location?.pathname || "";
  if (
    !["Conv2dMM", "MatMulSubgroup", "GemmSubgroup"].includes(descriptor.label) ||
    (!path.endsWith("/assets/document-worker.js") && !path.endsWith("/sdk/extras-worker.mjs"))
  ) return descriptor;

  const { code } = descriptor;
  if (descriptor.label !== "Conv2dMM") {
    // Layout, OCR and Formula share three ORT 4-row unrolled subgroup kernels
    // (f32 and f16). Compacting the 32-way unroll into a subgroupShuffle loop
    // cuts cold WGSL compile time and speeds up 1x1 convs while preserving K order.
    const start = code.indexOf("    if (sg_size == 8) {");
    const end = code.indexOf("    kStart = kStart + 32;", start);
    if (
      start < 0 || end <= start ||
      (!code.includes("alias a_element_t = f32;") && !code.includes("alias a_element_t = f16;"))
    ) return descriptor;
    const body = code.slice(start, end);
    const gemm = descriptor.label === "GemmSubgroup";
    const batch = gemm ? "" : ", batchIndices";
    // MatMul may load a packed vec4 or gather four scalar columns.
    const gather = body.includes("BCache = vec4<b_element_t>(");
    const size = gemm ? 26932 : gather ? 37698 : 27324;
    if (
      body.length !== size || (gemm && gather) ||
      !body.includes(`a_val_3 = mm_readA(batch, globalRowStart + 3, aCol${batch});`) ||
      !body.includes("acc_3 += subgroupBroadcast(a_val_3, 31) * BCache;")
    ) return descriptor;
    const row = "mm_Bsub[0][k + i32(lane)]";
    const load = gather
      ? `vec4<b_element_t>(${row}[tileCol], ${row}[tileCol + 32], ${row}[tileCol + 64], ${row}[tileCol + 96])`
      : `${row}[tileCol]`;
    const loop = `
      if (sg_size == 8 || sg_size == 16 || sg_size == 32) {
        for (var k = 0; k < 32; k += i32(sg_size)) {
          a_val_0 = mm_readA(batch, globalRowStart + 0, aCol + k${batch});
          a_val_1 = mm_readA(batch, globalRowStart + 1, aCol + k${batch});
          a_val_2 = mm_readA(batch, globalRowStart + 2, aCol + k${batch});
          a_val_3 = mm_readA(batch, globalRowStart + 3, aCol + k${batch});
          for (var lane = 0u; lane < sg_size; lane++) {
            BCache = ${load};
            acc_0 += subgroupShuffle(a_val_0, lane) * BCache;
            acc_1 += subgroupShuffle(a_val_1, lane) * BCache;
            acc_2 += subgroupShuffle(a_val_2, lane) * BCache;
            acc_3 += subgroupShuffle(a_val_3, lane) * BCache;
          }
        }
      }
    `;
    return { ...descriptor, code: code.slice(0, start) + loop + code.slice(end) };
  }
  if (
    device.adapterInfo?.vendor !== "intel" ||
    device.adapterInfo.architecture !== "xe-lpg" ||
    !path.endsWith("/assets/document-worker.js") ||
    !code.includes("const innerElementSize = 4;") ||
    !code.includes("vec4<i32>(batch, xRow, xCol, xCh / 4)")
  ) return descriptor;
  const start = code.indexOf("let outRow = row / outWidth;");
  const end = code.indexOf("var resData", start);
  if (start < 0 || end <= start) return descriptor;

  // ORT shares this shader across spatial sizes. Specialize only integer
  // division/remainder for the most expensive 3x3 convolutions.
  // Keep its bounds checks, FP32 accumulation, bias and activation intact.
  const body = code.slice(start, end).replace(/let (xRow|xCol|xCh) =/g, "$1 =");
  // The SiLU and ReLU programs are compiled separately. Keep the list per
  // shader short to limit the compilation cost on a cold browser.
  const shapes = code.includes("exp(-value)")
    ? [[100, 256], [50, 256]]
    : [[200, 48], [100, 96]];
  const paths = shapes.map(([width, channels]) => {
    const fixed = body.replaceAll("outWidth", String(width))
      .replaceAll("i32(uniforms.w_shape[1])", "3")
      .replaceAll("inChannels", String(channels));
    return `if (outWidth == ${width} && inChannels == ${channels} && uniforms.w_shape[1] == 3u) {
      ${fixed}
    }`;
  });
  const branch = `var xRow:i32; var xCol:i32; var xCh:i32;
    ${paths.join(" else ")} else {
      ${body}
    }
  `;
  return { ...descriptor, code: code.slice(0, start) + branch + code.slice(end) };
}
