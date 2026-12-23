import { readFile } from "node:fs/promises";
import examples from "../../client/samples.json";

export function getStaticPaths() {
  const files = new Set(examples.flatMap(({ id }) => [id + "-page.webp", id + ".pdf"]));
  for (const doc of examples) {
    for (const rec of doc.records) {
      if (rec.type === "image" && typeof rec.img_path === "string" && rec.img_path.startsWith("/examples/")) {
        files.add(rec.img_path.slice("/examples/".length));
      }
    }
  }
  return [...files].map((asset) => ({ params: { asset } }));
}

export async function GET({ params }) {
  const file = "samples/" + params.asset;
  const data = await readFile(file);
  const type = params.asset.endsWith(".pdf")
    ? "application/pdf"
    : params.asset.endsWith(".webp")
      ? "image/webp"
      : "image/png";
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": type },
  });
}
