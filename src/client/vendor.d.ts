// External modules are served from the pinned RapidDoc release.
declare module "*/sdk/layout-engine.mjs" {
  export function openLayout(
    base: string,
    report: (progress: import("./types").Progress) => void,
    options?: unknown,
    parallel?: boolean,
  ): Promise<{
    release(): Promise<void>;
    analyze(bytes: Uint8Array): Promise<{
      regions: import("./types").Region[];
      width: number;
      height: number;
      turns: number;
    }>;
    exportPage(
      bytes: Uint8Array,
      request: object,
    ): import("./types").ParsedDoc & { jobs: unknown[] };
  }>;
}
declare module "*/sdk/ocr-engine.js";
declare module "*/sdk/ort/ort.wasm.min.mjs";
declare module "*/gpu/ort.webgpu.min.mjs";
declare module "*/sdk/pdf/pdf.mjs";
interface Navigator {
  deviceMemory?: number;
  gpu?: {
    requestAdapter(): Promise<{
      info?: { isFallbackAdapter?: boolean };
    } | null>;
  };
}
declare const DOMPurify: typeof import("dompurify").default;
declare const katex: typeof import("katex");
declare const fflate: typeof import("fflate");
declare function markdownit(opts: object): {
  renderer: {
    rules: {
      image: (tokens: { attrGet(key: string): string }[], i: number) => string;
    };
  };
  utils: { escapeHtml(s: string): string };
  render(s: string): string;
};
