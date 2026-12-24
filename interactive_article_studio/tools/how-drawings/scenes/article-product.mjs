// "Product story": Field 2, a sage-green portable speaker (woven cylinder, three buttons, a carry loop), on a rock by a
// mountain lake; the older Field 1 (a grey box with a handle and a metal grille) joins it for the comparison.
import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot, hand, slider, light, dark } from "../kit.mjs";
const SAGE = "#8ea488", DARK = "#3b403a", PALE = "#d9ddd4", GREY = "#8d9297";
// smaller files: nothing drawn that lies fully left or right of x0..x1, and every polygon as a short relative path
const slim = (s, x0 = 0, x1 = 1088) => { const g = (n) => String(Math.round(n * 10) / 10); return `<g stroke-width=".8" stroke-linejoin="round">` + s.svg().replace(/<polygon points="([^"]+)" fill="([^"]+)"( stroke="[^"]+" stroke-width=".8" stroke-linejoin="round")?\/>\n?/g, (m, p, c, st) => { const q = p.split(" ").map((v) => v.split(",").map(Number)), xs = q.map((v) => v[0]); if (Math.max(...xs) < x0 || Math.min(...xs) > x1) return ""; return `<path fill="${c}"${st ? ` stroke="${c}"` : ""} d="M${q[0].map(g).join(" ")}l${q.slice(1).map((v, i) => g(v[0] - q[i][0]) + " " + g(v[1] - q[i][1])).join(" ")}z"/>`; }).replace(/(<path fill="[^"]+" stroke="[^"]+" d=")([^"]+)"\/>(?:\1[^"]+"\/>)+/g, (m, h) => h + m.split(h).slice(1).map((v) => v.slice(0, -3)).join("") + '"/>') + "</g>"; };
const f1 = (n) => n.toFixed(1), PY = -0.9, RZ = 0.62; // where the product stands
const face = (s, q, color, at, bias = 0) => { const p = q.map(s.P); let a = 0; p.forEach((u, i) => { const v = p[(i + 1) % p.length]; a += u[0] * v[1] - v[0] * u[1]; }); if (a < 0) s.add(`<polygon points="${p.map((u) => f1(u[0]) + "," + f1(u[1])).join(" ")}" fill="${color}"/>`, at || q[0], { bias }); };
const dots = (s, list, color, w, at, bias) => s.add(`<path d="${list.map((q) => { const p = s.P(q); return `M${f1(p[0])} ${f1(p[1])}h.1`; }).join("")}" stroke="${color}" stroke-width="${f1(s.scale * w)}" stroke-linecap="round" fill="none"/>`, at, { bias });
const drumZ = (s, x, y, z, r1, r2, h, color, o) => { const n = r1 < 0.2 ? 14 : 40, a = s.ring(x, y, r1, n), b = s.ring(x, y, r2, n), fs = [...Array(n).keys()].map((i) => [i, (i + 1) % n, n + (i + 1) % n, n + i]); fs.push([...Array(n).keys()].map((i) => n + i)); s.mesh([...a.map((p) => [...p, z]), ...b.map((p) => [...p, z + h])], fs, color, o); };
// half ring standing up in the x-z plane (handle, loop)
const arch = (s, x, y, z, rx, rz, t, d, color, at, bias) => { const n = 18; for (let i = 0; i < n; i++) { const a = i / n * Math.PI, b = (i + 1) / n * Math.PI, q = [[a, 1], [b, 1], [b, 0], [a, 0]].map(([g, k]) => [x + (rx - (k ? 0 : t)) * Math.cos(g), z + (rz - (k ? 0 : t)) * Math.sin(g)]); s.mesh([...q.map((p) => [p[0], y - d / 2, p[1]]), ...q.map((p) => [p[0], y + d / 2, p[1]])], [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6]], color, { sortAt: at, bias }); } };
const R = 0.78, BH = 2.5; // Field 2: radius, height of the woven body
function field2(s, x, y, z) {
  const at = [x, y, z + 1.5], b = (i) => ({ sortAt: at, bias: -0.01 * i });
  drumZ(s, x, y, z, R * 0.86, R * 0.95, 0.1, DARK, b(0)); drumZ(s, x, y, z + 0.1, R * 0.95, R * 0.95, 0.14, DARK, b(1));
  drumZ(s, x, y, z + 0.24, R * 0.95, R, 0.08, SAGE, b(2)); drumZ(s, x, y, z + 0.32, R, R, BH, SAGE, b(3)); drumZ(s, x, y, z + 0.32 + BH, R, R * 0.95, 0.08, SAGE, b(4));
  const yaw = (s.cam.yaw || 0) * Math.PI / 180, weave = []; for (let j = 0; j < 20; j++) for (let i = 0; i < 40; i++) { const a = (i + (j % 2) / 2) / 40 * 2 * Math.PI; if (Math.sin(a + yaw) < -0.12) weave.push([x + R * Math.cos(a), y + R * Math.sin(a), z + 0.42 + j * (BH - 0.14) / 19]); }
  dots(s, weave, dark(SAGE, 0.26), 0.038, at, -0.05);
  const zt = z + 0.4 + BH; drumZ(s, x, y, zt, R * 0.95, R * 0.95, 0.1, PALE, b(6)); drumZ(s, x, y, zt + 0.1, R * 0.95, R * 0.86, 0.07, PALE, b(7));
  arch(s, x, y + 0.42, zt + 0.15, 0.34, 0.46, 0.1, 0.16, DARK, at, -0.08);
  [-0.31, 0, 0.31].forEach((u) => { drumZ(s, x + u, y - 0.14, zt + 0.17, 0.125, 0.115, 0.06, "#8f978a", b(9)); });
}
function field1(s, x, y, z) {
  const at = [x, y, z + 1.4], w = 1.9, d = 1.25, h = 2.5, yf = y - d / 2, b = (i) => ({ sortAt: at, bias: -0.01 * i }), F = (u, v, ww, hh, c, i) => face(s, [[u - ww / 2, v], [u + ww / 2, v], [u + ww / 2, v + hh], [u - ww / 2, v + hh]].map((p) => [x + p[0], yf - 0.01, z + p[1]]), c, at, -0.01 * i);
  [-0.65, 0.65].forEach((u) => s.box(x + u, y, z, 0.3, d * 0.8, 0.12, C.ink, b(0))); s.box(x, y, z + 0.1, w, d, h, GREY, b(1));
  F(0, 0.24, w - 0.26, h - 0.28, "#4b5157", 2); const g = []; for (let j = 0; j < 15; j++) for (let i = 0; i < 11; i++) g.push([x - 0.72 + i * 0.144, yf - 0.012, z + 0.35 + j * 0.146]); dots(s, g, "#a9aeb2", 0.05, at, -0.03);
  [[-0.88, 0.17], [0.88, 0.17], [-0.88, h + 0.03], [0.88, h + 0.03]].forEach(([u, v]) => dots(s, [[x + u, yf - 0.012, z + v]], "#4b5157", 0.07, at, -0.03));
  arch(s, x, y, z + 0.1 + h, 0.68, 0.5, 0.13, 0.26, C.ink, at, -0.05);
}
const rock = (s, x, y, h, r, o = {}) => { const n = 9, p = (k) => [...Array(n).keys()].map((i) => { const a = i / n * 2 * Math.PI + 0.3, q = r * k * (0.92 + 0.13 * Math.sin(i * 2.7 + 1)); return [x + q * Math.cos(a), y + q * 0.88 * Math.sin(a)]; }), a = p(1), b = p(0.84), fs = [...Array(n).keys()].map((i) => [i, (i + 1) % n, n + (i + 1) % n, n + i]); fs.push({ i: [...Array(n).keys()].map((i) => n + i), c: light("#b5a78f", 0.2) }); s.shade(x, y, r * 1.12, r * 0.98); s.mesh([...a.map((q) => [...q, 0]), ...b.map((q) => [...q, h])], fs, "#b5a78f", { layer: 0.8, ...o }); };

/* the one scene: a rock on the shore of a mountain lake. who: "new" (Field 2), "old" (Field 1) or "both" */
function lake(cam, who = "new", o = {}) {
  const s = scene(cam), flat = o.board === false, ex = flat ? 30 : 5.5;
  if (flat) s.flat([[-40, -12], [40, -12], [40, 5], [-40, 5]], "#cfd9a8"); else s.board(11, 9, "#dfe3bd");
  const shore = [[-ex, 1.75], [-3.4, 1.55], [-1.6, 1.95], [0.6, 1.6], [2.6, 1.95], [ex, 1.6]];
  s.flat([...shore.map(([x, y], i) => [x, y - (i % 5 ? 0.22 : 0.22)]), [ex, 4.5], [-ex, 4.5]], "#f2dcae"); s.flat([...shore, [ex, 4.5], [-ex, 4.5]], C.water);
  [[-2.6, 2.35, 0.9], [1.7, 2.2, 1.1], [3.6, 2.6, 0.7], [-0.5, 2.6, 0.6]].forEach(([x, y, w]) => s.flat([[x - w, y], [x + w, y], [x + w, y + 0.07], [x - w, y + 0.07]], "#a9d3d2"));
  s.mountain(-3.4, 3.6, 1.7, 2.3, C.mint, { turn: 0.2, bias: 2 }); s.mountain(-0.9, 3.9, 1.8, 3.0, "#74aaa6", { turn: 1, bias: 2 }); s.mountain(3.0, 3.8, 2.0, 2.5, C.sand, { turn: 0.7, snow: false, bias: 2 });
  if (flat) { s.mountain(-7.4, 4, 2.4, 2.6, "#74aaa6", { turn: 1, bias: 2 }); s.mountain(7, 4, 2.4, 2.8, C.mint, { turn: 0.5, bias: 2 }); }
  [[-4.7, 0.6, 1.15], [-4.4, -1.6, 0.95], [4.7, 0.5, 1.2], [4.5, -1.5, 0.9], ...(who === "both" ? [] : [[-3.4, 0.7, 0.9]])].forEach(([x, y, k], i) => s.tree(x, y, k, i % 2 ? C.green : C.pine));
  const nx = who === "both" ? 1.5 : 0;
  rock(s, nx, PY, RZ, 1.65); if (who === "both") rock(s, -1.95, PY, RZ, 1.75);
  const sh = (x, w, d) => face(s, s.ring(x + 0.14, PY - 0.08, w, 30, d).map((p) => [...p, RZ + 0.004]), "#93866f", [x, PY, RZ], 1);
  if (who !== "old") { sh(nx, 0.88, 0.8); field2(s, nx, PY, RZ); } if (who === "both") { sh(-1.95, 1.12, 0.78); field1(s, -1.95, PY, RZ); } if (who === "old") { sh(0, 1.12, 0.78); field1(s, 0, PY, RZ); }
  return s;
}
const SPOTS = [[-0.35, PY - 0.72, RZ + 1.75], [0.31, PY - 0.14, RZ + 3.1], [-0.44, PY + 0.42, RZ + 3.5], [0.3, PY - 0.7, RZ + 0.2]];
const win = (x, y, w, h, zoom, z, who = "new", cx = 544, x0 = x, x1 = x + w) => sky(x, y, w, h, "#f3cf9b", "#fbeed4") + `<circle cx="${x + w * 0.79}" cy="${y + h * 0.24}" r="${h * 0.09}" fill="#fff6dd"/>` + slim(lake({ yaw: 0, pitch: 13, zoom, at: [0, PY, z], cx, cy: y + h / 2 }, who, { board: false }), x0, x1);
export default {
  "3d": [
    { alt: "A sage-green portable speaker stands big on a rock by a mountain lake", draw: () => { const s = lake({ yaw: 22, pitch: 27, zoom: 88, at: [0, -0.6, 1.8], cx: 556, cy: 350 }); s.camera(-3.1, -3.3, 0, { size: 1.05 }); return picture(slim(s) + scroll(0)); } },
    { alt: "The camera circles the speaker, and four numbered pins mark its features", draw: () => { const s = lake({ yaw: -24, pitch: 33, zoom: 98, at: [0, -0.9, 1.8], cy: 360 }); const r = 2.35, ring = [...Array(41).keys()].map((i) => { const a = i / 40 * 2 * Math.PI; return [r * Math.cos(a), PY + r * Math.sin(a), 0.05]; }); s.line(ring, C.red, { layer: 0.75, w: 7, straight: true }); s.camera(r * Math.cos(-2.35), PY + r * Math.sin(-2.35), 0.05, { size: 1.2 }); SPOTS.forEach((p, i) => { const q = s.P(p); s.add(dot(q[0], q[1], i + 1, { r: 19 }), p, { layer: 4 }); }); return picture(slim(s) + scroll(0.5)); } },
    { alt: "The old grey box speaker with a handle next to the new round green one", draw: () => { const s = lake({ yaw: 10, pitch: 24, zoom: 100, at: [-0.2, -0.9, 1.75], cy: 336 }, "both"); return picture(slim(s) + card(48, 530, 250, 2, { accent: C.grey }) + card(760, 530, 250, 2) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the green speaker by the lake and a headline", draw: () => picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, win(PAGE.x, PAGE.y, PAGE.w, 440, 92, 1.95)) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The speaker close up with four numbered notes; the note on its buttons is open", draw: () => { const y = PAGE.y, z = 108, cam = scene({ yaw: 0, pitch: 13, zoom: z, at: [0, PY, 2.25], cx: 440, cy: y + 220 }); const d = [[-0.3, PY - 0.72, RZ + 1.5], [0.31, PY - 0.14, RZ + 3.2], [-0.32, PY + 0.42, RZ + 3.45], [0.3, PY - 0.7, RZ + 0.2]].map(cam.P), b = d[1]; return picture(page(windowed(PAGE.x, y, PAGE.w, 440, 20, win(PAGE.x, y, PAGE.w, 440, z, 2.25, "new", 440)) + `<path d="M${f1(b[0] + 26)} ${f1(b[1])}H626" stroke="#fffdf8" stroke-width="5"/>` + d.map((p, i) => dot(p[0], p[1], i + 1, { r: 22, color: i === 1 ? C.red : C.navy })).join("") + card(620, b[1] - 34, 280, 3) + hand(b[0] + 12, b[1] + 16, { s: 0.8 }) + rrect(184, 512, 300, 22, 8, C.ink) + bars(184, 556, [700, 660, 690, 480])) + scroll(0.5)); } },
    { alt: "A slider between the old grey speaker and the new green one in the same place, and a closing picture below", draw: () => { const x = PAGE.x, y = PAGE.y, w = PAGE.w, h = 390; return picture(page(windowed(x, y, w, h, 20, windowed(x, y, w / 2, h, 0, win(x, y, w, h, 90, 2.15, "old", 544, x, 544)) + windowed(x + w / 2, y, w / 2, h, 0, win(x, y, w, h, 90, 2.15, "new", 544, 544, x + w))) + slider(544, y, h) + bars(184, 454, [200], { h: 12, color: C.grey }) + bars(704, 454, [200], { h: 12, color: C.red }) + windowed(184, 490, 720, 176, 16, win(184, 490, 720, 176, 38, 2.2))) + scroll(1)); } },
  ],
};
