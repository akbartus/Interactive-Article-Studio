import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot, hand, dark } from "../kit.mjs";
import { group, patch, openings, walls, opened, F, route, ground } from "./architecture-tour.mjs"; // building helpers and furniture

/* ── the one scene: the red-roofed family house, its front path and drive, and the garden behind it ── */
const B = { x0: -1.9, x1: 1.9, y0: -1.25, y1: 1.25, h: 2.4, mid: 0.1, wall: C.cream }, RH = 1.15;
const DOOR = dark(C.red, 0.1);
function house(g, o) {
  const glass = o.night ? "#ffd56b" : C.sky, win = (u, v, w, h, panes = 2) => ({ u, v, w, h, panes, col: glass, frame: C.white });
  const front = [{ u: 1.9, v: 0, w: 0.56, h: 0.95, col: DOOR, frame: C.white, door: true }, win(0.78, 0.35, 0.95, 0.65, 3), win(3.02, 0.35, 0.95, 0.65, 3), win(0.78, 1.5, 0.7, 0.6), win(1.9, 1.5, 0.5, 0.6), win(3.02, 1.5, 0.7, 0.6)];
  if (o.open) opened(g, { ...B, front, inside: ["#f3dcae", "#bfdcd5", "#f0c9b6", "#cfe3e6"], rooms: [
    (r, z) => { F.sofa(r, -1.0, 0.8, z, C.teal, 0.95); F.table(r, -1.0, -0.1, z, 0.65, 0.2); F.lamp(r, -0.35, 0.95, z); F.frame(r, -1.0, 1.15, 0.72, 0.6, 0.34, C.coral); },
    (r, z) => { F.counter(r, 0.68, 0.94, z, 0.98, C.teal); F.frame(r, 0.68, 1.15, 0.68, 0.6, 0.36, C.sky); F.stairs(r, 1.2, 0.95, z, 0.6, 1.1, 6); F.table(r, 0.85, -0.1, z, 0.65, 0.3); [0.36, 1.34].forEach((x) => r.box(x, -0.15, z, 0.22, 0.24, 0.24, C.ochre)); },
    (r, z) => { F.bed(r, -1.0, 0.55, z, C.coral); F.shelf(r, -0.25, 1.0, z, 0.85); },
    (r, z) => { F.bath(r, 0.95, 0.75, z); F.frame(r, 0.95, 1.15, z + 0.52, 0.5, 0.36, C.white); r.box(1.6, 0.7, z, 0.24, 0.34, 0.38, C.white); r.flat([[0.6, -0.5], [1.3, -0.5], [1.3, -0.05], [0.6, -0.05]], C.mint, { z, layer: 0.5 }); },
  ] }, 118);
  else { g.box(0, 0, 0, 3.8, 2.5, B.h, B.wall, { layer: 5 }); const m = walls(B); openings(g, m.front, front, 5.1); openings(g, m.right, [win(1.25, 0.35, 0.8, 0.65), win(1.25, 1.5, 0.7, 0.6)], 5.1); openings(g, m.left, [win(1.25, 0.35, 0.8, 0.65), win(1.25, 1.5, 0.7, 0.6)], 5.1); openings(g, m.back, [{ u: 1.9, v: 0, w: 1.3, h: 1.0, panes: 2, col: glass, frame: C.white, edge: 0.06 }, win(0.65, 0.4, 0.6, 0.6), win(3.15, 0.4, 0.6, 0.6), win(0.78, 1.5, 0.7, 0.6), win(1.9, 1.5, 0.5, 0.6), win(3.02, 1.5, 0.7, 0.6)], 5.1); }
  // roof and chimney: the chimney stands on the slope behind the ridge
  const back = Math.cos((g.cam.yaw || 0) * Math.PI / 180) < 0, ch = () => g.box(1.05, 0.3, B.h + 0.45, 0.34, 0.34, 1.15, dark(C.cream, 0.2), { layer: back ? 6.2 : 5.8 });
  ch(); g.gable(0, 0, B.h, 4.25, 2.95, RH, o.night ? "#a83a30" : C.red, { layer: 6, end: dark(B.wall, 0.12) });
}
function table(s, x, y) { s.shade(x, y, 0.75, 0.6); [[-0.6, 0], [0.6, 0]].forEach(([a, b]) => s.box(x + a, y + b, 0, 0.26, 0.28, 0.26, C.ochre)); s.cyl(x, y, 0, 0.05, 1.45, C.wood, { n: 8 }); s.cyl(x, y, 0.36, 0.4, 0.05, C.white); s.cone(x, y, 1.25, 0.85, 0.42, C.teal, { n: 10, bias: -0.3 }); }
function apple(s, x, y, k, night) { s.bush(x, y, k, night ? "#33604c" : C.green); const a = (s.cam.yaw || 0) * Math.PI / 180, rx = Math.cos(a), ry = -Math.sin(a); [[-0.24, 0.1], [0.08, 0.27], [0.27, -0.02], [-0.04, -0.14], [-0.3, -0.18], [0.16, -0.3]].forEach(([u, v]) => s.ball(x + rx * u * k, y + ry * u * k, (0.85 + v) * k, 0.055 * k, C.red, { bias: -0.6 * k })); }
function lot(cam, o = {}) {
  const s = scene(cam), far = o.board === false, n = o.night, X = far ? Math.min(40, 5 / Math.abs(Math.sin((cam.yaw || 0) * Math.PI / 180) || 0.01)) : 5.5, grey = n ? "#7d8480" : "#f3dfba";
  if (!far) s.board(11, 9, "#dfe3bd"); else ground(s, n ? "#5d7a68" : "#cfd9a8");
  s.flat([[-X, -4.4], [X, -4.4], [X, -3.45], [-X, -3.45]], n ? "#46535a" : "#a9a498");
  s.flat([[-0.36, -3.45], [0.36, -3.45], [0.36, -1.2], [-0.36, -1.2]], grey); s.flat([[2.5, -3.45], [3.9, -3.45], [3.9, 0.6], [2.5, 0.6]], n ? "#6c7674" : "#d9d0bd");
  s.flat([[-1.7, 1.2], [1.7, 1.2], [1.7, 2.9], [-1.7, 2.9]], n ? "#8d6a4a" : "#dcb582"); for (let y = 1.45; y < 2.9; y += 0.25) s.line([[-1.7, y, 0], [1.7, y, 0]], n ? "#7a5a3e" : "#c4975f", { solid: true, straight: true, w: 1.8, layer: 0.3 });
  s.shade(0, 0, 2.6, 1.9);
  group(s, [0, 0, 0.8], (g) => house(g, o));
  if (!o.open) s.car(3.2, -1.3, { rot: 90, color: C.teal, s: 1.05 });
  table(s, -0.75, 2.2); apple(s, 3.1, 2.7, 1.55, n);
  s.tree(-4.4, 3.5, 1.15, n ? "#24483f" : C.pine); s.tree(-4.7, 1.2, 0.95, n ? "#33604c" : C.green); s.tree(4.8, -2.5, 0.85, n ? "#24483f" : C.pine);
  if (!o.open) [[-1.35, -1.75, 0.55], [-0.8, -1.75, 0.5], [0.95, -1.75, 0.5], [1.5, -1.75, 0.55]].forEach(([x, y, k]) => s.bush(x, y, k, n ? "#33604c" : C.green));
  return s;
}
const { x: PX, y: PY, w: PW } = PAGE;
const flat = (o = {}) => ({ yaw: 0, pitch: 12, zoom: 86, at: [0, 0, 1.5], cx: 544, cy: 282, ...o });
const f0 = 0.12, f1 = 1.32; // floor levels
// the way through the rooms: front door, living room, kitchen, stairs, bathroom, bedroom
const WALK = [[[-1.9, -3.1, 0.05], [-1.0, -2.3, 0.05], [-0.7, -1.3, f0], [-1.0, -0.75, f0], [0, -0.85, f0], [0.85, -0.75, f0], [1.45, -0.75, f0 + 0.2], [1.6, -0.75, f1 - 0.2], [1.1, -0.75, f1], [0, -0.8, f1], [-1.0, -0.75, f1]]];
const calendar = (x, y) => { let d = ""; for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) d += rrect(x + 22 + c * 31, y + 64 + r * 28, 20, 17, 4, "#ddd4c3"); return `<g filter="url(#card)">${rrect(x, y, 218, 190, 14, "#fffdf8")}</g><path d="M${x} ${y + 44}v-30a14 14 0 0 1 14-14h190a14 14 0 0 1 14 14v30Z" fill="${C.teal}"/>` + rrect(x + 50, y - 12, 10, 28, 5, C.ink) + rrect(x + 158, y - 12, 10, 28, 5, C.ink) + d + rrect(x + 22 + 3 * 31, y + 64 + 56, 20, 17, 4, C.red) + `<circle cx="${x + 125}" cy="${y + 128.5}" r="22" fill="none" stroke="${C.red}" stroke-width="5"/>`; };
// key facts: bed, floor area, price tag, each with a bar of text
const facts = (x, y) => { const i = (k, svg) => `<g transform="translate(${x + 24} ${y + 24 + k * 50})">${svg}</g>` + rrect(x + 84, y + 28 + k * 50, [126, 96, 146][k], 13, 6, k === 2 ? C.red : "#b9b0a0"); return `<g filter="url(#card)">${rrect(x, y, 262, 172, 14, "#fffdf8")}</g>` + i(0, `<path d="M0 0v26M0 19h40v7M40 19v-7H12v7" fill="none" stroke="${C.navy}" stroke-width="5" stroke-linejoin="round"/>`) + i(1, `<rect x="2" y="0" width="34" height="24" fill="none" stroke="${C.teal}" stroke-width="5"/><path d="M19 0v24M19 12h17" stroke="${C.teal}" stroke-width="4"/>`) + i(2, `<path d="M0 0h20l20 13-20 13H0Z" fill="${C.red}" transform="translate(0 -1)"/><circle cx="24" cy="12" r="4" fill="#fff"/>`); };
export default {
  "3d": [
    { alt: "A red-roofed family house with a dashed red line sweeping round it and a film camera on the line", draw: () => { const s = lot({ yaw: 26, pitch: 29, zoom: 74, at: [0, -0.1, 1] }); route(s, (t) => { const a = (-118 - 325 * t) * Math.PI / 180; return [0.35 + 4.25 * Math.cos(a), -0.05 + 3.15 * Math.sin(a), 0.06]; }, 66); s.camera(-1.65, -2.83, 0.05, { size: 1.15 }); return picture(s.svg() + scroll(0)); } },
    { alt: "The same house with its front wall open; a dashed red line leads through the living room, kitchen, bathroom and bedroom", draw: () => { const s = lot({ yaw: 13, pitch: 17, zoom: 104, at: [0.95, -0.6, 1.55] }, { open: true }); WALK.forEach((w) => s.line(w, C.red, { layer: 2, w: 7 })); s.camera(-2.05, -3.1, 0.02, { size: 1.05 }); [[-1.0, -0.75, f0], [0.85, -0.75, f0], [1.0, -0.75, f1], [-0.9, -0.75, f1]].forEach(([x, y, z], i) => s.pin(x, y, z, i + 1, { size: 0.9 })); return picture(s.svg() + scroll(0.5)); } },
    { alt: "The garden behind the same house, with a card of key facts and a calendar with the viewing day in red", draw: () => { const s = lot({ yaw: 205, pitch: 27, zoom: 84, at: [0, 0.8, 1.05] }); s.person(1.0, 3.6, C.coral, { s: 1.05 }); s.person(1.5, 3.45, C.ochre, { s: 1.05 }); return picture(s.svg() + facts(44, 470) + calendar(796, 452) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the red-roofed house and a headline", draw: () => picture(page(windowed(PX, PY, PW, 440, 20, sky(PX, PY, PW, 440) + lot(flat(), { board: false }).svg()) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same house opened up, with a numbered note in every room; a hand taps note 2 and its text opens", draw: () => { const cam = flat({ zoom: 88, at: [0.45, 0, 1.75], cy: 262 }), s = lot(cam, { board: false, open: true }), D = [[-1.2, -0.4, 0.75], [1.0, -0.4, 0.72], [1.3, -0.4, 1.95], [-0.65, -0.4, 1.95]].map(s.P); return picture(page(windowed(PX, PY, PW, 440, 20, sky(PX, PY, PW, 440) + s.svg()) + bars(184, 616, [300, 280, 200])) + card(600, 490, 310, 3) + D.map((p, i) => dot(p[0], p[1], i + 1, { color: i === 1 ? C.red : C.navy })).join("") + hand(D[1][0] + 8, D[1][1] + 16, { s: 0.85 }) + scroll(0.5)); } },
    { alt: "Space for the big numbers above a closing picture of the garden and the house at dusk", nums: ["4 beds", "186 m²", "€895,000"], draw: () => { const y = 178, h = 404; return picture(page(windowed(PX, y, PW, h, 0, sky(PX, y, PW, h, "#2f4a63", "#e8a88a") + lot({ yaw: 205, pitch: 14, zoom: 80, at: [0, 0.4, 1.5], cx: 544, cy: 392 }, { board: false, night: true }).svg()) + bars(184, 612, [640, 420])) + scroll(1)); } },
  ],
};
