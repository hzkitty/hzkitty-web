import { mountViewer } from "@file-viewer/web";
import word from "@file-viewer/renderer-word";
import sheet from "@file-viewer/renderer-spreadsheet";
import slides from "@file-viewer/renderer-presentation";
export const mount = (
  host: HTMLElement,
  file: File,
  onEvent: NonNullable<Parameters<typeof mountViewer>[1]>["onEvent"],
) =>
  mountViewer(host, {
    file,
    filename: file.name,
    options: {
      renderers: [word, sheet, slides],
      locale: "zh-CN",
      theme: "light",
      toolbar: false,
      presentation: {
        workerUrl: new URL("./pptx-worker.js", import.meta.url).href,
      },
    },
    onEvent,
  });
