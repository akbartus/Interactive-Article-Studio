// Gets the Transformers.js browser file (0.5 MB, Apache 2.0) that runs the text AI, from the official
// npm package through the jsDelivr CDN, and checks its SHA-256. It is not stored in git because
// GitHub's secret scanner mistakes a model name inside it for an API key.
// Runs after `npm install`; by hand: npm run get-ai-runtime
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const URL_ = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.web.min.js";
const SHA256 = "ecaf2c7dce4bcbe882d1ec6e67c2f537720e0e47169e5f7e60f2c019fba91682";
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "ai", "vendor", "transformers.web.min.js");
const good = (data) => createHash("sha256").update(data).digest("hex") === SHA256;

try {
  const have = await fs.readFile(OUT).catch(() => null);
  if (have && good(have)) {
    console.log("AI runtime: already there.");
  } else {
    const r = await fetch(URL_, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    const data = Buffer.from(await r.arrayBuffer());
    if (!good(data)) throw new Error("the downloaded file is not the expected version");
    await fs.writeFile(OUT + ".part", data);
    await fs.rename(OUT + ".part", OUT);
    console.log("AI runtime: downloaded.");
  }
} catch (err) {
  console.warn(`AI runtime not downloaded (${err.message}). Everything except AI writing works. Try again: npm run get-ai-runtime`);
  // During `npm install` a missing connection must not stop the install
  if (process.env.npm_lifecycle_event !== "postinstall") process.exitCode = 1;
}
