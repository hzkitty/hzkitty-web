export interface Progress {
  provider?: string;
  stage: string;
  role?: string;
  completed?: number;
  total?: number;
}
export type Report = (event: Progress) => void;
export interface Line {
  points: number[][];
  text: string;
  confidence: number;
  gap?: boolean;
}
export interface Region {
  label: string;
  order: number;
  score: number;
  coordinate: number[];
  polygon_points?: number[][];
}
export interface Table {
  cell_bboxes: number[][];
  logic_points?: number[][];
  tokens: string[];
  values?: string[];
  html?: string;
}
export interface TableInput {
  tokens?: { text: string; bbox: number[] }[];
}
export interface Recognition {
  order: number;
  kind: string;
  value: unknown;
}
export interface RegionResults {
  error?: { message: string; code?: string; name: string };
  providers?: string[];
  recognized: Recognition[];
  diagnostics: string[];
}
export interface RegionRequest {
  layoutBusy: boolean;
  tasks: {
    kind: keyof typeof import("./modelSpecs").modelSpecs;
    id: string;
    region: string;
    previous?: unknown;
    bbox?: number[];
    pdfFormula?: { nodes: unknown[]; bmps: Uint8Array };
    tokens?: TableInput["tokens"];
    order: number;
  }[];
  index: number;
  port: MessagePort;
  assets: Map<string, Uint8Array<ArrayBuffer>>;
}
export interface Block {
  type: string;
  img_path?: string;
  text?: string;
  text_level?: number;
  bbox?: number[];
  blocks?: Block[];
  original_label?: string | null;
  original_order?: number;
  original_label_zh?: string;
  processed_label?: string;
  processed_label_zh?: string;
  recognition?: unknown;
  recognitionType?: string;
}
export interface ParsedDoc {
  markdown: string;
  assets: Map<string, Uint8Array<ArrayBuffer>>;
  diagnostics: string[];
  metadata: Record<string, unknown>;
  source_page_count: number;
  content_list_json: Block[];
  middle_json: {
    page_idx?: number;
    page_size: number[];
    para_blocks: Block[];
    discarded_blocks: Block[];
  }[];
  math_regions?: {
    original_label: string;
    original_label_zh: string;
    coordinate: number[];
    order: number;
    recognition?: unknown;
  }[];
}
export interface Page {
  index: number;
  count: number;
  width: number;
  height: number;
  method: string;
  backend: string;
  ocrBackend?: string;
  regionBackend?: string;
  timings: Record<string, number>;
  regions: Region[];
  diagnostics: string[];
  recognized?: Recognition[];
  doc: ParsedDoc;
  warm: boolean;
  prefetched: boolean;
  host?: HTMLElement;
}
export type RangeInfo = {
  first: number;
  end: number;
  count: number;
  lanes: number;
};
