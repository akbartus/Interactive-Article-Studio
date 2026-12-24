import { scene, C, picture, page, PAGE, windowed, sky, scroll, bars, rrect, num, hand, dark, light } from "../kit.mjs";
const BRICK = "#b5583f";
const group = (x, y, z = 0.1, b = 0) => { let i = 0; return (o = {}) => ({ sortAt: [x, y, z], bias: b - 0.004 * i++, ...o }); };
const front = (s, x, y, w, z, h, c, o) => s.add(`<polygon points="${[[x - w / 2, z], [x + w / 2, z], [x + w / 2, z + h], [x - w / 2, z + h]].map(([a, b]) => s.P([a, y, b]).map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="${c}"/>`, o.sortAt, o);
// smaller files: pieces outside the picture window are dropped, the shared outline is written once, points are written as steps
const slim = (svg, x0, x1) => `<g stroke-width=".8" stroke-linejoin="round">` + svg.replace(/<polygon points="([^"]*)"[^>]*>\n?/g, (m, p) => { const X = p.split(" ").map((q) => +q.split(",")[0]); return Math.max(...X) < x0 || Math.min(...X) > x1 ? "" : m; }).replace(/ stroke-width=".8" stroke-linejoin="round"/g, "").replace(/<polygon points="([^"]*)"/g, (m, p) => { const v = p.split(" ").map((q) => q.split(",").map((n) => Math.round(n * 10))), r = (n) => (n < 0 ? "" : " ") + String(n / 10).replace(/^(-?)0\./, "$1."); return `<path d="M${v[0][0] / 10} ${v[0][1] / 10}l` + v.slice(1).map((q, i) => r(q[0] - v[i][0]) + r(q[1] - v[i][1])).join("").trim() + `z"`; }) + "</g>";
// many small tiles on the ground as one shape
const tiles = (s, list, color) => s.add(`<path d="${list.map(([a, b, c, d]) => "M" + [[a, b], [c, b], [c, d], [a, d]].map(([x, y]) => s.P([x, y, 0]).map((v) => v.toFixed(1)).join(" ")).join("L") + "Z").join("")}" fill="${color}"/>`, [0, 0, 0], { layer: 0.2 });
const Y = -1.1; // the tram's lane
function shop(s, x, w, h, color, awning) {
  const y = 1.6, g = group(x, y), n = Math.round(w / 0.55); s.box(x, y, 0, w, 1.3, h, color, g()); s.box(x, y, h, w + 0.12, 1.4, 0.14, dark(color, 0.25), g());
  for (let i = 0; i < n; i++) for (let z = 1.25; z < h - 0.4; z += 0.75) front(s, x + (i + 0.5) / n * w - w / 2, y - 0.66, 0.26, z, 0.44, C.cream, g());
  front(s, x - w * 0.18, y - 0.66, w * 0.46, 0.12, 0.6, C.sky, g()); front(s, x + w * 0.3, y - 0.66, 0.3, 0, 0.74, C.ink, g()); s.box(x - w * 0.18, y - 0.8, 0.76, w * 0.56, 0.3, 0.12, awning, g());
}
function clock(s) { // the town hall with its clock tower: the landmark of every date
  const x = -0.5, y = 1.7, g = group(x, y); s.box(x, y, 0, 2.6, 1.4, 1.75, C.cream, g()); s.box(x, y, 1.75, 2.75, 1.5, 0.12, C.stone, g());
  [-1, -0.55, 0.55, 1].forEach((u) => { front(s, x + u, y - 0.71, 0.24, 0.3, 0.46, C.navy, g()); front(s, x + u, y - 0.71, 0.24, 1.08, 0.42, C.navy, g()); });
  s.box(x, y - 0.1, 0, 0.8, 1.4, 2.8, light(C.sand, 0.3), g()); s.box(x, y - 0.1, 2.8, 0.92, 1.5, 0.1, C.stone, g()); s.cone(x, y - 0.1, 2.9, 0.62, 0.95, C.teal, g({ n: 4 })); front(s, x, y - 0.81, 0.36, 0, 0.8, C.teal, g());
  const p = s.P([x, y - 0.82, 2.3]), k = s.scale / 62; s.add(`<g transform="translate(${p[0].toFixed(1)} ${p[1].toFixed(1)}) scale(${k.toFixed(2)})"><circle r="17" fill="#fffdf8" stroke="${C.ink}" stroke-width="3"/><path d="M0-11V0l8 5" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/></g>`, [x, y, 0.1], g());
}
function tram(s, x, kind) {
  const y = Y, g = group(x, y, 0.3), L = kind === "new" ? 4.6 : kind === "horse" ? 2 : 2.7, h = 0.95; s.shade(x, y, L * 0.52, 0.45);
  const wheels = kind === "new" ? [-1.8, -1.3, 1.3, 1.8] : [-L * 0.28, L * 0.28]; wheels.forEach((u) => s.box(x + u, y, 0, 0.32, 0.72, 0.24, C.ink, g()));
  if (kind === "new") {
    [-1.55, 0, 1.55].forEach((u, i) => { s.box(x + u, y, 0.14, 1.46, 0.78, h + 0.1, C.white, g({ top: C.stone })); front(s, x + u, y - 0.395, 1.36, 0.6, 0.4, C.navy, g()); front(s, x + u, y - 0.395, 1.46, 0.14, 0.2, C.red, g()); front(s, x + u, y - 0.396, 0.36, 0.22, 0.8, C.sky, g()); if (i) s.box(x + u - 0.775, y, 0.2, 0.1, 0.7, 0.92, C.ink, g()); });
    front(s, x + 2.17, y - 0.397, 0.2, 0.42, 0.6, C.red, g());
  } else {
    const c = kind === "horse" ? C.ochre : C.red; s.box(x, y, 0.2, L, 0.72, 0.42, c, g()); s.box(x, y, 0.62, L, 0.72, 0.42, C.cream, g()); const n = kind === "horse" ? 4 : 6; for (let i = 0; i < n; i++) front(s, x + (i + 0.5) / n * L * 0.94 - L * 0.47, y - 0.365, L / n * 0.66, 0.66, 0.3, C.navy, g());
    s.box(x, y, 1.04, L + 0.3, 0.84, 0.1, dark(c, 0.3), g()); s.box(x, y, 1.14, L * 0.6, 0.4, 0.12, C.cream, g());
  }
  if (kind !== "horse") { const p = (a) => a.map((q) => s.P([x + q[0], y, q[1]]).map((v) => v.toFixed(1)).join(",")).join(" "); s.add(`<polyline points="${p([[0, 1.2], [-0.3, 1.53], [0, 1.86], [0.3, 1.53], [0, 1.2]])}" fill="none" stroke="${C.ink}" stroke-width="${(s.scale * 0.06).toFixed(1)}" stroke-linejoin="round"/>`, [x, y, 0.3], g()); }
  else { // the horse walks in front
    const a = x + 1.85, w = "#8a5a3a"; s.shade(a, y, 0.5, 0.2); [-0.28, -0.16, 0.18, 0.3].forEach((u) => s.box(a + u, y, 0, 0.08, 0.16, 0.42, dark(w, 0.2), g())); s.box(a, y, 0.38, 0.78, 0.28, 0.36, w, g()); s.box(a + 0.42, y, 0.6, 0.2, 0.2, 0.42, w, g()); s.box(a + 0.56, y, 0.86, 0.36, 0.18, 0.2, w, g()); s.box(a - 0.42, y, 0.36, 0.08, 0.08, 0.36, C.ink, g()); s.box(a - 0.62, y, 0.5, 0.5, 0.04, 0.05, C.ink, g());
  }
}
// the one scene: the same street in 1895, 1923, 1971 and 2025. Town hall, shops and trees never move.
function street(cam, year) {
  const s = scene(cam), E = 30, strip = (a, b, c) => s.flat([[-E, a], [E, a], [E, b], [-E, b]], c);
  strip(-14, 3, "#e8dcc0"); strip(3, 7, "#cfd9a8"); strip(-2.7, 0.15, year === 1895 ? "#cdb892" : year === 1971 ? "#7d8286" : "#c3bdb0"); strip(0.15, 0.24, C.stone); strip(-2.8, -2.7, C.stone);
  if (year === 1895) { const q = []; for (let r = 0; r < 7; r++) for (let x = -9 + (r % 2) * 0.3; x < 9; x += 0.62) q.push([x, -2.55 + r * 0.38, x + 0.34, -2.43 + r * 0.38]); tiles(s, q, "#bda67e"); }
  if (year === 1971) for (let x = -9; x < 9; x += 1.1) s.flat([[x, -1.32], [x + 0.6, -1.32], [x + 0.6, -1.24], [x, -1.24]], C.white);
  else { if (year === 2025) strip(Y - 0.62, Y + 0.62, "#8fb47a"); [Y - 0.32, Y + 0.28].forEach((y) => strip(y, y + 0.06, C.ink)); }
  clock(s); shop(s, -3.35, 2.5, 2.4, BRICK, C.teal); shop(s, 2.3, 2.3, 2.1, C.ochre, C.red); shop(s, 4.75, 2.2, 2.6, C.mint, C.ochre); shop(s, -5.95, 2.2, 2, C.sand, C.red);
  s.bush(-1.95, 0.55, 0.95); s.bush(3.5, 0.55, 0.95); s.bush(-4.75, 0.55, 0.95); s.bush(6, 0.55, 0.95);
  if (year === 1923 || year === 2025) { [-2.9, 1.15, 5.2].forEach((x) => { s.cyl(x, 0.32, 0, 0.05, 2.3, C.ink, { n: 8 }); s.line([[x, 0.32, 2.2], [x, Y, 1.95]], C.ink, { solid: true, straight: true, w: s.scale * 0.045, layer: 1.2 }); }); s.line([[-E, Y, 1.87], [E, Y, 1.87]], C.ink, { solid: true, straight: true, w: s.scale * 0.035, layer: 1.2 }); }
  else [-2.9, 1.15, 5.2].forEach((x) => s.lamp(x, 0.32, { s: 1.05 }));
  if (year === 1895) { tram(s, -0.9, "horse"); s.person(2.4, 0.35, C.navy); s.person(-3.6, -2.2, C.wood); }
  if (year === 1923) { tram(s, 0.3, "old"); s.person(2.5, 0.35, C.teal); s.person(-3.6, 0.35, C.coral); }
  if (year === 1971) { s.car(-2.4, -0.55, { s: 1.15, color: C.teal }); s.car(1.2, -0.55, { s: 1.15, color: C.cream }); s.car(-0.8, -2, { s: 1.15, color: C.ochre, rot: 180 }); s.car(3.4, -2, { s: 1.15, color: C.red, rot: 180 }); }
  if (year === 2025) { tram(s, 0.2, "new"); [[-3.4, 0], [3.1, 1], [3.45, 2], [4.2, 3]].forEach(([x, i]) => s.person(x, 0.3, [C.coral, C.teal, C.ochre, C.red][i])); }
  return s.svg();
}
const view = (y, x, top, w, h, r, zoom, ax = 0.2, v = 0.74) => windowed(x, top, w, h, r, sky(x, top, w, h) + street({ yaw: 0, pitch: 13, zoom, at: [ax, 0, 0.8], cx: x + w / 2, cy: top + h * v }, y).replace(/^[^]*$/, (q) => slim(q, x, x + w)));
const tag = (x, y, n, on) => `<g filter="url(#card)">${rrect(x - 48, y - 21, 96, 42, 21, on ? C.red : "#fffdf8")}</g>` + num(x, y, n, on ? "#fff" : C.ink, 27);
const dated = (y, x, top, w, h, on) => `<g filter="url(#card)">${rrect(x, top, w, h, 18, "#fffdf8")}</g>` + view(y, x, top, w, h * 0.64, 18, w / 8.1) + tag(y === 2025 ? x + w - 76 : x + 76, top + h * 0.64, y, on) + bars(x + 28, top + h * 0.64 + 42, [w - 56, w - 84, w * 0.5], { gap: h * 0.075 });
export default { "2d": [
  { alt: "A row of dated cards showing one street in 1895, 1923 and 2025, with a hand swiping", draw: () => picture(dated(1895, 34, 170, 310, 330) + dated(2025, 712, 170, 310, 330) + dated(1923, 284, 96, 488, 470, true) + [0, 1, 2, 3, 4].map((i) => `<circle cx="${456 + i * 36}" cy="622" r="${i === 1 ? 10 : 7}" fill="${i === 1 ? C.red : "#c9bda6"}"/>`).join("") + `<path d="M810 566H652m22-20-22 20 22 20" fill="none" stroke="${C.red}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` + hand(838, 552, { s: 1.05 }) + scroll(0)) },
  { alt: "The street in 1971 with cars and no tram; a row of dates below shows how the picture changes", draw: () => picture(page(view(1971, PAGE.x, PAGE.y, PAGE.w, 400, 20, 78, 0.2, 0.72) + tag(208, 88, 1971, true) + rrect(222, 484, 644, 5, 2, C.stone) + [1895, 1923, 1971, 2025].map((y, i) => { const x = 158 + i * 196, on = i === 2; return `<circle cx="${x + 92}" cy="486" r="${on ? 13 : 9}" fill="${on ? C.red : "#a89e8d"}"/>` + rrect(x - 5, 511, 194, 118, 13, on ? C.red : "#e6dcc8") + view(y, x, 516, 184, 108, 9, 22) + num(x + 92, 655, y, on ? C.red : C.ink, 25); }).join("")) + scroll(0.5)) },
  { alt: "The street today with a modern tram and riders; below, the line's map with a dashed red extension to come", nums: ["130 years", "80k riders"], draw: () => {
    const stop = (x, y, next) => `<circle cx="${x}" cy="${y}" r="12" fill="#fffdf8" stroke="${next ? C.red : C.teal}" stroke-width="7"/>`;
    return picture(page(view(2025, PAGE.x, PAGE.y, PAGE.w, 420, 20, 67, 0.2, 0.79) + rrect(184, 490, 300, 20, 8, C.ink) + `<path d="M196 590H400L450 550H590" fill="none" stroke="${C.teal}" stroke-width="12" stroke-linejoin="round" stroke-linecap="round"/><path d="M590 550H690L740 590H872" fill="none" stroke="${C.red}" stroke-width="10" stroke-dasharray="4 20" stroke-linejoin="round" stroke-linecap="round"/>` + stop(196, 590) + stop(310, 590) + stop(480, 550) + stop(590, 550) + stop(745, 590, 1) + stop(884, 590, 1) + bars(184, 640, [700, 520])) + scroll(1)); } },
] };
