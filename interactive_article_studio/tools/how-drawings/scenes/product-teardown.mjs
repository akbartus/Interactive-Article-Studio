// "Product teardown": one smart speaker (a dark box with a knitted front and a light bar) on a coffee table at home,
// the same speaker as six parts in a row, and what it costs to make.
import { scene, C, W, picture, page, PAGE, windowed, card, scroll, bars, rrect, dot, hand, light, dark } from "../kit.mjs";
const SHELL = "#3b434c", GRILLE = "#70767c", GLOW = "#8fe6ea", PCB = "#3f8a63", CHIP = "#24292e", METAL = "#c3c7ca";
const T = 1, TY = -1.6; // table top height, table line
const SW = 1.3, SD = 0.92, SH = 1.7; // the speaker
// smaller files: nothing drawn that lies fully left or right of x0..x1, and every polygon as a short relative path
const slim = (s, x0 = 0, x1 = 1088) => { const g = (n) => String(Math.round(n * 10) / 10); return `<g stroke-width=".8" stroke-linejoin="round">` + s.svg().replace(/<polygon points="([^"]+)" fill="([^"]+)"( stroke="[^"]+" stroke-width=".8" stroke-linejoin="round")?\/>\n?/g, (m, p, c, st) => { const q = p.split(" ").map((v) => v.split(",").map(Number)), xs = q.map((v) => v[0]); if (Math.max(...xs) < x0 || Math.min(...xs) > x1) return ""; return `<path fill="${c}"${st ? ` stroke="${c}"` : ""} d="M${q[0].map(g).join(" ")}l${q.slice(1).map((v, i) => g(v[0] - q[i][0]) + " " + g(v[1] - q[i][1])).join(" ")}z"/>`; }).replace(/(<path fill="[^"]+" stroke="[^"]+" d=")([^"]+)"\/>(?:\1[^"]+"\/>)+/g, (m, h) => h + m.split(h).slice(1).map((v) => v.slice(0, -3)).join("") + '"/>') + "</g>"; };
const f1 = (n) => n.toFixed(1);
// a flat patch in space (points run anticlockwise as the reader sees them), hidden when it faces away
const face = (s, q, color, at, bias = 0, layer = 1) => { const p = q.map(s.P); let a = 0; p.forEach((u, i) => { const v = p[(i + 1) % p.length]; a += u[0] * v[1] - v[0] * u[1]; }); if (a < 0) s.add(`<polygon points="${p.map((u) => f1(u[0]) + "," + f1(u[1])).join(" ")}" fill="${color}"/>`, at || q[0], { bias, layer }); };
const front = (s, x, y, z, w, h, color, at, bias) => face(s, [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y, z + h], [x - w / 2, y, z + h]], color, at, bias);
const ringY = (x, y, z, r, n = 36) => [...Array(n).keys()].map((i) => [x + r * Math.cos(i / n * 2 * Math.PI), y, z + r * Math.sin(i / n * 2 * Math.PI)]);
const disc = (s, x, y, z, r, color, at, bias) => face(s, ringY(x, y, z, r), color, at, bias);
// a drum lying on its side: front radius r1 at y, back radius r2 at y + d
const drum = (s, x, y, z, r1, r2, d, color, o = {}) => { const n = 36, v = [...ringY(x, y, z, r1, n), ...ringY(x, y + d, z, r2, n)], fs = [...Array(n).keys()].map((i) => [i, (i + 1) % n, n + (i + 1) % n, n + i]); fs.push([...Array(n).keys()], [...Array(n).keys()].map((i) => n + i)); s.mesh(v, fs, color, o); };
const knit = (s, x, y, z, w, h, at, bias, skip) => { let d = ""; const nx = Math.round(w / 0.1), nz = Math.round(h / 0.1); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const u = x - w / 2 + (i + (j % 2 ? 0.75 : 0.25)) * w / nx, v = z + (j + 0.5) * h / nz; if (skip && skip(u - x, v)) continue; const p = s.P([u, y, v]); d += `M${f1(p[0])} ${f1(p[1])}h.1`; } s.add(`<path d="${d}" stroke="${dark(GRILLE, 0.42)}" stroke-width="${f1(s.scale * 0.042)}" stroke-linecap="round" fill="none"/>`, at, { bias }); };

/* the finished speaker, standing on z */
function speaker(s, x, y, z) {
  const at = [x, y, z + SH / 2], yf = y - SD / 2;
  s.shade(x, y, SW * 0.72, SD * 0.8, { z }); // under the table top, see ground()
  s.box(x, y, z, SW * 0.86, SD * 0.8, 0.07, C.ink, { sortAt: at, bias: 0.05 });
  s.box(x, y, z + 0.07, SW, SD, SH - 0.07, SHELL, { sortAt: at });
  front(s, x, yf - 0.01, z + 0.14, SW - 0.12, SH - 0.21, GRILLE, at, -0.02);
  knit(s, x, yf - 0.012, z + 0.17, SW - 0.18, SH - 0.27, at, -0.03);
  const bar = (w, d, c, b) => face(s, [[x - w, yf + 0.19 - d, z + SH + 0.005], [x + w, yf + 0.19 - d, z + SH + 0.005], [x + w, yf + 0.19 + d, z + SH + 0.005], [x - w, yf + 0.19 + d, z + SH + 0.005]], c, at, b);
  bar(0.42, 0.1, "#4f7f88", -0.04); bar(0.36, 0.055, GLOW, -0.05);
}
/* the six parts, back to front; each stands on z at x, y */
const cradle = (s, x, y, z, w = 0.6) => s.box(x, y, z, w, 0.36, 0.13, C.wood, { sortAt: [x, y, z + 0.8], bias: -0.12 });
const PARTS = [
  function cabinet(s, x, y, z) {
    const at = [x, y, z + SH / 2], t = 0.09, b = (i) => ({ sortAt: at, bias: -0.01 * i });
    s.box(x, y + SD / 2 - t / 2, z, SW, t, SH, SHELL, b(0));
    front(s, x, y + SD / 2 - t - 0.01, z + t, SW - 2 * t, SH - 2 * t, "#7d8790", at, -0.015);
    drum(s, x, y + SD / 2 - t - 0.3, z + 0.48, 0.17, 0.17, 0.28, "#59636d", b(2)); disc(s, x, y + SD / 2 - t - 0.31, z + 0.48, 0.12, C.ink, at, -0.025);
    s.box(x, y, z, SW, SD, t, light(SHELL, 0.1), b(3));
    s.box(x - SW / 2 + t / 2, y, z, t, SD, SH, SHELL, b(4)); s.box(x + SW / 2 - t / 2, y, z, t, SD, SH, SHELL, b(5));
    s.box(x, y, z + SH - t, SW, SD, t, SHELL, b(6));
  },
  function battery(s, x, y, z) {
    const at = [x, y, z + 0.8]; cradle(s, x, y, z, 0.7);
    s.box(x, y, z + 0.1, 0.84, 0.3, 0.78, "#4a525b", { sortAt: at }); s.box(x + 0.2, y, z + 0.88, 0.24, 0.16, 0.09, C.cream, { sortAt: at, bias: -0.01 });
    front(s, x, y - 0.16, z + 0.24, 0.84, 0.5, C.ochre, at, -0.02);
    const m = (p) => [x + p[0], y - 0.17, z + 0.49 + p[1]]; face(s, [[0.04, 0.2], [-0.14, -0.03], [-0.01, -0.03], [-0.04, -0.2], [0.14, 0.03], [0.01, 0.03]].map(m), C.cream, at, -0.03);
  },
  function board(s, x, y, z) {
    const at = [x, y, z + 0.8]; cradle(s, x, y, z, 0.7); s.box(x, y, z + 0.08, 1.12, 0.06, 1.16, PCB, { sortAt: at });
    const yy = y - 0.035, ch = (u, v, w, h, c) => { s.box(x + u, yy - 0.03, z + v, w, 0.06, h, c, { sortAt: at, bias: -0.02 }); };
    [[-0.45, 0.35, 0.03, 0.75], [-0.3, 0.36, 0.45, 0.03], [0.12, 0.42, 0.03, 0.3], [0.44, 0.7, 0.03, 0.4], [-0.35, 1.14, 0.75, 0.03]].forEach(([u, v, w, h]) => front(s, x + u + (w > h ? w / 2 : 0), yy, z + v, w, h, "#9fd0a6", at, -0.01));
    ch(-0.14, 0.62, 0.42, 0.42, METAL); front(s, x - 0.14, yy - 0.07, z + 0.71, 0.24, 0.24, dark(METAL, 0.18), at, -0.03);
    ch(0.3, 0.92, 0.24, 0.13, CHIP); ch(0.3, 0.7, 0.24, 0.13, CHIP); ch(0.32, 0.36, 0.26, 0.24, METAL); ch(-0.28, 0.3, 0.26, 0.16, CHIP);
  },
  function woofer(s, x, y, z) {
    const at = [x, y, z + 0.8], zc = z + 0.68; cradle(s, x, y, z, 0.6);
    drum(s, x, y + 0.22, zc, 0.27, 0.27, 0.2, "#6b737a", { sortAt: at, bias: 0.05 }); drum(s, x, y, zc, 0.58, 0.28, 0.24, "#9aa1a5", { sortAt: at, bias: 0.03 }); drum(s, x, y - 0.08, zc, 0.6, 0.6, 0.08, METAL, { sortAt: at, bias: 0 });
    [[0.54, CHIP], [0.46, "#8a6a4c"], [0.38, "#9c7a58"], [0.29, "#7e6046"], [0.17, CHIP]].forEach(([r, c], i) => disc(s, x, y - 0.09, zc, r, c, at, -0.02 - i * 0.002)); disc(s, x - 0.04, y - 0.09, zc + 0.05, 0.06, "#6b737a", at, -0.04);
  },
  function tweeter(s, x, y, z) {
    const at = [x, y, z + 0.8], zc = z + 0.86; cradle(s, x, y, z, 0.5); s.box(x, y, z + 0.1, 0.1, 0.08, 0.45, C.wood, { sortAt: at, bias: 0.04 });
    drum(s, x, y - 0.04, zc, 0.44, 0.44, 0.08, PCB, { sortAt: at });
    [[0.42, GLOW], [0.35, PCB], [0.21, CHIP], [0.15, METAL], [0.08, "#eef0f0"]].forEach(([r, c], i) => disc(s, x, y - 0.05, zc, r, c, at, -0.02 - i * 0.002));
    [45, 135, 225, 315].forEach((a) => disc(s, x + 0.28 * Math.cos(a * Math.PI / 180), y - 0.05, zc + 0.28 * Math.sin(a * Math.PI / 180), 0.045, C.sand, at, -0.04));
  },
  function grille(s, x, y, z) {
    const at = [x, y, z + 0.85]; s.box(x, y, z, SW, 0.1, SH, SHELL, { sortAt: at }); front(s, x, y - 0.06, z + 0.07, SW - 0.12, SH - 0.14, GRILLE, at, -0.01);
    knit(s, x, y - 0.062, z + 0.1, SW - 0.18, SH - 0.2, at, -0.02);
    [-0.4, 0.4].forEach((a) => s.box(x + a, y, z, 0.16, 0.4, 0.13, C.wood, { sortAt: at, bias: -0.03 }));
  },
];
const PX = [-3.85, -2.4, -0.98, 0.52, 1.95, 3.55];
const COST = [10, 5, 4, 4, 3, 2]; // coins per part: logic board, speakers, assembly, cabinet, battery, mics

/* the one scene: a living room with a sofa and a long coffee table */
function room(cam, o = {}) {
  const s = scene(cam), flat = o.board === false, ww = flat ? 40 : 12, FLOOR = "#ecd9b4";
  if (flat) s.flat([[-20, -12], [20, -12], [20, 4.3], [-20, 4.3]], FLOOR); else s.board(12, 9, FLOOR);
  s.flat([[-5.4, -3.7], [5.4, -3.7], [5.4, 0.9], [-5.4, 0.9]], "#e9b29e"); s.flat([[-5.15, -3.5], [5.15, -3.5], [5.15, 0.7], [-5.15, 0.7]], "#f3cfbd");
  s.box(0, 4.35, 0, ww, 0.16, 4.7, "#f0dfbf", { layer: 0.3 });
  face(s, [[-ww / 2, 4.26, 0], [ww / 2, 4.26, 0], [ww / 2, 4.26, 4.7], [-ww / 2, 4.26, 4.7]], "#ecd6ab", null, 0, 0.305);
  s.box(0, 4.24, 0, ww, 0.06, 0.22, "#fffaf0", { layer: 0.31 });
  const wall = (x, z, w, h, c, i) => s.box(x, 4.22 - i * 0.03, z, w, 0.03, h, c, { layer: 0.32 + i * 0.01 });
  wall(-3.9, 2.15, 2.2, 1.9, "#fffaf0", 0); wall(-3.9, 2.27, 1.96, 1.66, C.sky, 1); wall(-3.9, 2.27, 0.09, 1.66, "#fffaf0", 2); wall(-3.9, 3.05, 1.96, 0.09, "#fffaf0", 3); // window
  wall(1.1, 2.75, 1.5, 1.15, C.wood, 0); wall(1.1, 2.85, 1.3, 0.95, C.cream, 1); wall(0.9, 2.85, 0.5, 0.55, C.coral, 2); wall(1.35, 2.85, 0.36, 0.75, C.ochre, 3); // framed picture
  // sofa
  const so = "#86beb4", sy = 2.6; s.shade(0, sy, 3.9, 1.3);
  s.box(0, sy, 0.2, 6.6, 1.9, 0.7, dark(so, 0.12), { layer: 0.5, sortAt: [0, sy, 0], bias: 0.3 }); s.box(0, sy + 0.75, 0.6, 6.6, 0.5, 1.75, so, { layer: 0.5, sortAt: [0, sy, 0], bias: 0.2 });
  [-1.5, 1.5].forEach((x) => s.box(x, sy - 0.2, 0.9, 2.92, 1.5, 0.3, light(so, 0.14), { layer: 0.5, sortAt: [0, sy, 0], bias: 0.1 }));
  [-3.35, 3.35].forEach((x) => s.box(x, sy, 0, 0.5, 2, 1.45, so, { layer: 0.5, sortAt: [0, sy, 0], bias: (x < 0) === ((cam.yaw || 0) > 0) ? -0.1 : 0.05 }));
  s.box(-2.45, sy + 0.25, 1.2, 0.9, 0.3, 0.8, C.ochre, { layer: 0.5, sortAt: [0, sy, 0], bias: -0.05 }); s.box(2.4, sy + 0.25, 1.2, 0.9, 0.3, 0.8, C.coral, { layer: 0.5, sortAt: [0, sy, 0], bias: -0.05 });
  // floor lamp and plant
  s.shade(4.9, 2.6, 0.4, 0.35); s.cyl(4.9, 2.6, 0, 0.34, 0.08, C.ink, { n: 20, layer: 0.5 }); s.cyl(4.9, 2.6, 0.08, 0.04, 2.7, C.ink, { n: 8, layer: 0.5 }); s.cone(4.9, 2.6, 2.6, 0.62, 1.15, "#f6cf7c", { bias: -0.05, layer: 0.5 });
  s.shade(-4.8, 2.6, 0.5, 0.4); s.cyl(-4.8, 2.6, 0, 0.36, 0.6, C.coral, { n: 20, layer: 0.5 }); s.bush(-4.8, 2.6, 1.15, C.green, { z: 0.6 });
  // coffee table
  s.shade(0, TY, 5, 1.4);
  [[-4.4, 0.85], [4.4, 0.85], [-4.4, -0.85], [4.4, -0.85]].forEach(([x, y]) => s.box(x, TY + y, 0, 0.18, 0.18, T - 0.14, dark(C.wood, 0.25), { layer: 0.6 }));
  s.box(0, TY, T - 0.16, 9.5, 2.2, 0.16, C.wood, { layer: 0.7, top: "#d3a06a" });
  const spot = (x, y, w, d) => face(s, s.ring(x + 0.1, y - 0.06, w, 28, d).map((p) => [p[0], p[1], T + 0.004]), "#a87440", [x, y, T], 1);
  if (o.parts) PX.forEach((x, i) => { if (o.only != null && o.only !== i) return; spot(x, TY + 0.1, [0.8, 0.5, 0.5, 0.45, 0.4, 0.75][i], [0.62, 0.28, 0.26, 0.28, 0.26, 0.3][i]); PARTS[i](s, x, TY + 0.1, T); });
  else { const x = o.x || 0; spot(x, TY + 0.1, 0.82, 0.62); speaker(s, x, TY + 0.1, T); }
  return s;
}
// price tag on a string, hung on the speaker's top corner
const TAG = `<path d="M0 0C6 8 24 6 30 24" fill="none" stroke="${C.ink}" stroke-width="3"/><g transform="translate(30 20) rotate(8)"><path d="M0 0 20 18V74a7 7 0 0 1-7 7H-13a7 7 0 0 1-7-7V18Z" fill="${C.red}"/><circle cy="17" r="5" fill="${C.cream}"/>${bars(-11, 34, [22, 22, 14], { gap: 12, h: 6, color: "#f7d9cf" })}</g>`;
const flatCam = (zoom, at, cy = 280) => ({ yaw: 0, pitch: 13, zoom, at, cx: 544, cy });
const pic = (s) => windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, slim(s, PAGE.x, PAGE.x + PAGE.w));
export default {
  "3d": [
    { alt: "A dark smart speaker with a light bar stands on a coffee table in a living room", draw: () => { const s = room({ yaw: 24, pitch: 28, zoom: 76, at: [0, -0.5, 1.6] }); s.camera(3.4, -3.7, 0, { flip: true, size: 1.05 }); return picture(slim(s) + scroll(0)); } },
    { alt: "The speaker is taken apart into six parts in a row, and the camera moves along them", draw: () => { const s = room({ yaw: 8, pitch: 24, zoom: 92, at: [0, -1.6, 1.4], cy: 352 }, { parts: true }); s.line([[-4.6, -3.5, 0.05], [0, -3.5, 0.05], [4.6, -3.5, 0.05]], C.red, { layer: 2, w: 7 }); s.camera(-0.98, -3.5, 0.02, { size: 1.15 }); return picture(slim(s) + scroll(0.5)); } },
    { alt: "The speaker in one piece with a price tag, next to six stacks of coins, one for each cost", draw: () => { const s = room({ yaw: -16, pitch: 27, zoom: 86, at: [0.1, -1.6, 1.5], cy: 350 }, { x: -3.3 }); COST.forEach((n, i) => { const x = -1.45 + i * 1.08, y = TY - 0.1; face(s, s.ring(x, y, 0.46, 30, 0.46).map((p) => [p[0], p[1], T + 0.005]), i ? "#f0d3a4" : C.red, [x, y, T], 1); for (let k = 0; k < n; k++) s.cyl(x, y, T + k * 0.14, 0.35, 0.115, k % 2 ? C.ochre : light(C.ochre, 0.18), { n: 26, bias: -0.03 * k }); }); s.sprite([-3.3 + SW / 2, TY + 0.1 - SD / 2, T + SH - 0.1], TAG, { layer: 2, px: 1.25 }); return picture(slim(s) + card(48, 520, 270, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the speaker at home and a headline", draw: () => picture(page(pic(room(flatCam(100, [0, -1.6, 2.3]), { board: false })) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The six parts in a row, each with a numbered note; the note on the logic board is open", draw: () => { const s = room(flatCam(85, [0, -1.6, 2.0]), { board: false, parts: true }), d = PX.map((x) => [s.P([x, TY, T])[0], 408]); const b = d[2]; return picture(page(pic(s) + d.map((p, i) => dot(p[0], p[1], i + 1, { r: 22, color: i === 2 ? C.red : C.navy })).join("") + card(b[0] + 92, 452, 330, 3) + hand(b[0] + 14, b[1] + 14, { s: 0.85 }) + bars(184, 622, [640, 600])) + scroll(0.5)); } },
    { alt: "A bar chart of what each part costs with the logic board in red, and below it the finished speaker at home", draw: () => {
      const vals = [24.5, 11.2, 10.7, 9.4, 6.1, 3.8], X = 190, CW = 470, base = 300;
      const ch = vals.map((v, i) => { const x = X + (i + 0.5) * CW / 6, h = v / 24.5 * 205; return (i ? "" : `<rect x="${x - 34}" y="76" width="68" height="${base - 76}" rx="10" fill="${C.red}" opacity=".12"/>`) + rrect(x - 24, base - h, 48, h, 5, i ? "#a9c8c2" : C.red) + rrect(x - 22, base + 18, 44, 9, 4, i ? "#b9b0a0" : C.red); }).join("") + rrect(X, base, CW, 5, 2, C.ink);
      const steps = [0, 1, 2].map((i) => `<circle cx="${724 + i * 26}" cy="292" r="7" fill="${i ? "#d8d0c0" : C.red}"/>`).join("") + `<path d="M856 278l14 14-14 14" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
      return picture(page(ch + card(694, 96, 214, 4) + steps + windowed(184, 362, 720, 296, 16, slim(room({ yaw: 0, pitch: 13, zoom: 80, at: [0, -1.6, 1.85], cx: 544, cy: 514 }, { board: false }), 184, 904))) + scroll(1)); } },
  ],
};
