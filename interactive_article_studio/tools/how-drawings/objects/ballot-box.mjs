// The ballot box of the civic templates (election results, ballot measure): the same wooden box, lid, label and ballot everywhere.
// ballotBox(s, x, y, { s: size, z: height of its foot, lift: how far the ballot sticks out of the slot (0 … 1), false = no ballot })
import { C, dark, light } from "../kit.mjs";
export const BOX = "#d8a869";
export function ballotBox(s, x, y, o = {}) {
  const k = o.s || 1, z = o.z || 0, w = 1.7 * k, d = 1.25 * k, h = 1.25 * k, top = z + h + 0.2 * k, here = [x, y, z + 0.6 * k];
  const face = (a, b, c, e, col, bias) => s.wall([[a, c], [b, c], [b, e], [a, e]].map(([u, v]) => [x + u * k, y - d / 2 - 0.01, z + v * k]), col, { sortAt: here, bias });
  s.shade(x, y, w * 0.68, d * 0.74, { z, opacity: 0.22 });
  s.box(x, y, z, w, d, h, BOX, { sortAt: here });
  // paper label with a sealed-envelope stripe: no tick or cross, so it favours no side
  const label = (a, b, c, e, col) => { const q = [[a, c], [b, c], [b, e], [a, e]].map(([u, v]) => s.P([x + u * k, y - d / 2 - 0.01, z + v * k]).map((n) => n.toFixed(1)).join(",")).join(" "); s.add(`<polygon points="${q}" fill="${col}"/>`, here, { bias: -0.05 }); };
  if (Math.abs(s.cam.yaw || 0) < 80) { label(-0.5, 0.5, 0.3, 0.88, "#fffdf8"); label(-0.5, 0.5, 0.74, 0.88, C.teal); label(-0.36, 0.36, 0.56, 0.62, "#b9b0a0"); label(-0.36, 0.12, 0.42, 0.48, "#b9b0a0"); }
  s.box(x, y, z + h, w * 1.1, d * 1.14, 0.2 * k, light(BOX, 0.12), { sortAt: here, bias: -0.1 });
  const flat = (hw, hd, col) => { const q = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => s.P([x + u * k, y + v * k, top + 0.005]).map((n) => n.toFixed(1)).join(",")).join(" "); s.add(`<polygon points="${q}" fill="${col}"/>`, here, { bias: -0.15 }); };
  flat(0.56, 0.1, dark(BOX, 0.75));
  if (o.lift !== false) ballot(s, x, y, top, { s: k, lift: o.lift ?? 0.7, sortAt: here, bias: -0.2 });
}
// a ballot paper standing upright, its foot at z: two empty choice boxes with a line each
export function ballot(s, x, y, z, o = {}) {
  const k = o.s || 1, L = 1.05 * (o.lift ?? 1), at = o.sortAt || [x, y, z];
  const part = (a, b, c, e, col, extra = "") => { c = Math.max(0, c); if (e <= c) return ""; const q = [[a, c], [b, c], [b, e], [a, e]].map(([u, v]) => s.P([x + u * k, y, z + v * k]).map((n) => n.toFixed(1)).join(",")).join(" "); return `<polygon points="${q}" fill="${col}" ${extra}/>`; };
  let g = part(-0.42, 0.42, 0, L, "#fffdf8", `stroke="#d9cdb4" stroke-width="1.5" stroke-linejoin="round"`) + part(-0.3, 0.16, L - 0.2, L - 0.12, C.ink);
  [0.42, 0.66].forEach((t) => { if (L - t > 0.02) g += part(-0.3, -0.16, L - t, L - t + 0.14, C.navy) + part(-0.27, -0.19, L - t + 0.03, L - t + 0.11, "#fffdf8") + part(-0.06, 0.3, L - t + 0.04, L - t + 0.1, "#b9b0a0"); });
  s.add(`<g filter="url(#card)">${g}</g>`, at, { bias: o.bias ?? -0.1 });
}
