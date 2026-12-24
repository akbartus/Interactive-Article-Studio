// node tools/how-drawings/build.mjs [--json] [template-id …]   (--json also updates HOW-IT-WORKS.json)   draws public/templates/<id>/how/*.svg from scenes/<id>.mjs
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { resetIds } from "./kit.mjs";
const here = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(here, "../../public/templates");
const args = process.argv.slice(2), json = args.includes("--json"), want = args.filter((a) => a !== "--json"), jf = path.join(pub, "HOW-IT-WORKS.json"), J = JSON.parse(fs.readFileSync(jf, "utf8"));
const ids = want.length ? want : fs.readdirSync(path.join(here, "scenes")).filter((f) => f.endsWith(".mjs")).map((f) => f.slice(0, -4));
for (const id of ids) {
  const m = await import("./scenes/" + id + ".mjs"), out = path.join(pub, id, "how");
  fs.mkdirSync(out, { recursive: true });
  for (const [mode, list] of Object.entries(m.default)) list.forEach((step, i) => { resetIds(); const svg = step.draw(); if (/NaN|undefined/.test(svg)) throw new Error(`${id} ${mode}${i + 1}: NaN or undefined in the drawing`); fs.writeFileSync(path.join(out, `${mode}${i + 1}.svg`), svg); console.log(`${id}/how/${mode}${i + 1}.svg ${(svg.length / 1024).toFixed(0)} KB`); });
  if (json) for (const [mode, list] of Object.entries(m.default)) { const old = J[id][mode] || []; J[id][mode] = list.map((st, i) => { const o = old.find((p, k) => (p.n || k + 1) === i + 1) || {}, e = { src: `templates/${id}/how/${mode}${i + 1}.svg?v=3` }; if (mode === "2d") e.n = i + 1; if (o.label) e.label = o.label; e.alt = st.alt || ""; if (st.nums) e.nums = st.nums; return e; }); }
}
if (json) fs.writeFileSync(jf, JSON.stringify(J, null, 1) + "\n");
