// The pinned local SDK ships this module for its PDF pipeline.
import { openLayout } from "/sdk/layout-engine.mjs";
self.onmessage = async ({ data: file }) => {
  let model;
  try {
    model = await openLayout(
      location.origin,
      (progress) => postMessage({ progress }),
      undefined,
      true,
    );
    postMessage({ progress: { stage: "inference" } });
    const { width, height, regions } = await model.analyze(
      new Uint8Array(await file.arrayBuffer()),
    );
    postMessage({ result: { width, height, regions } });
  } catch (e) {
    postMessage({ error: (e as Error).message });
  } finally {
    await model?.release();
  }
};
