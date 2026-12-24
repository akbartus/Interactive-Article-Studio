// Downloads the Kokoro voice model (about 120 MB, Apache 2.0) into models/kokoro/.
// Run: npm run get-voice. Files that are already complete are skipped.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const REPO = "onnx-community/Kokoro-82M-v1.0-ONNX";
const COMMIT = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const MODEL = "onnx/model_quantized.onnx";
const OUT = process.env.IAS_VOICE_DIR ||
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "models", "kokoro");

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}: ${url}`);
  return r;
}

const tree = await (await get(`https://huggingface.co/api/models/${REPO}/tree/${COMMIT}?recursive=true`)).json();
const files = tree.filter((f) => f.type === "file" &&
  (/^(config|tokenizer|tokenizer_config)\.json$/.test(f.path) || f.path === MODEL || /^voices\/[\w-]+\.bin$/.test(f.path)));
if (!files.some((f) => f.path === MODEL)) throw new Error("The voice model file is not in the list from Hugging Face.");

let fetched = 0;
for (const f of files) {
  const to = path.join(OUT, f.path);
  const have = await fs.stat(to).catch(() => null);
  if (have && have.size === f.size) continue;
  console.log(`${f.path} (${(f.size / 1e6).toFixed(1)} MB)`);
  const data = Buffer.from(await (await get(`https://huggingface.co/${REPO}/resolve/${COMMIT}/${f.path}`)).arrayBuffer());
  if (data.length !== f.size) throw new Error(`Incomplete download: ${f.path}`);
  if (f.lfs?.oid && createHash("sha256").update(data).digest("hex") !== f.lfs.oid) throw new Error(`Damaged download: ${f.path}`);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.writeFile(to + ".part", data);
  await fs.rename(to + ".part", to);
  fetched++;
}
console.log(`Voice model ready in ${OUT} (${fetched} downloaded, ${files.length - fetched} already there).`);
