import { readFile } from "node:fs/promises";
import examples from "../../client/samples.json";

export function getStaticPaths() {
  const files = examples.flatMap(({id}) => [id + "-page.png", id + ".pdf"]);
  files.push("ridge-art.png");
  return files.map(asset => ({ params: { asset } }));
}

export async function GET({ params }) {
  const file = "samples/" + params.asset;
  const data = await readFile(file);
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": params.asset.endsWith(".pdf") ? "application/pdf" : "image/png" },
  });
}
