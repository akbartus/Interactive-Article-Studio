import { scene, C, picture, page, PAGE, windowed, sky, scroll, bars, rrect, dark, light } from "../kit.mjs";
// what the council decides about: a house, its two carts and the collection truck. The board in the chamber shows this same street
const cart = (s, x, y, color) => { s.shade(x, y, 0.3, 0.24); s.cyl(x + 0.17, y + 0.12, 0, 0.09, 0.14, C.ink, { n: 10 }); s.mesh([[-0.19, -0.18, 0.06], [0.19, -0.18, 0.06], [0.19, 0.18, 0.06], [-0.19, 0.18, 0.06], [-0.25, -0.24, 0.8], [0.25, -0.24, 0.8], [0.25, 0.24, 0.8], [-0.25, 0.24, 0.8]].map(([a, b, z]) => [x + a, y + b, z]), [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], color, { sortAt: [x, y, 0.1] }); s.box(x, y, 0.8, 0.58, 0.56, 0.1, dark(color, 0.22), { sortAt: [x, y, 0.1], bias: -0.05 }); s.wall([[-0.1, 0.36], [0.1, 0.36], [0.1, 0.56], [-0.1, 0.56]].map(([a, z]) => [x + a, y - 0.24, z]), C.white, { sortAt: [x, y - 0.3, 0.2] }); };
function street(win, zoom, cx, cy, r = 8) {
  const s = scene({ yaw: 0, pitch: 16, zoom, at: [0, 0, 0.9], cx, cy });
  s.flat([[-20, -9], [20, -9], [20, 4], [-20, 4]], "#cfd9a8"); s.flat([[-20, -1.5], [20, -1.5], [20, -0.95], [-20, -0.95]], "#e4dac3"); s.flat([[-20, -4], [20, -4], [20, -1.5], [-20, -1.5]], "#8d9695");
  s.house(-1.9, 0.6, { w: 2.2, d: 1.4, h: 1.3, roofH: 0.85 }); s.tree(-3.7, 0.9, 1.35); s.bush(-3.4, -0.4, 0.8); s.tree(3.7, 1.3, 1.3); s.bush(0.2, 1.1, 1.15); s.tree(1.6, 1.8, 1.2, C.green);
  cart(s, -0.35, -0.9, C.green); cart(s, 0.4, -0.9, C.red);
  s.truck(2.5, -2.1, { s: 1.35, color: C.teal });
  return windowed(...win, r, sky(...win) + s.svg());
}
// the one room: the council chamber with seven members behind a curved desk
const COATS = [C.coral, C.green, C.ochre, C.navy, C.teal, C.coral, C.ochre], VOTES = [1, 1, 0, 1, 1, 0, 1]; // seat order as in the article's vote drawing
const seat = (i, r) => { const a = (152 - i * 124 / 6) * Math.PI / 180; return [r * Math.cos(a), -2.6 + r * 0.72 * Math.sin(a)]; };
function chamber(cam, win, o = {}) {
  const s = scene({ yaw: 0, pitch: 20, ...cam });
  s.flat([[-12, -9], [12, -9], [12, 2.4], [-12, 2.4]], "#d8b98a"); s.flat(s.ring(0, -2.6, 4.1, 48, 2.95), C.coral); s.flat(s.ring(0, -2.6, 3.95, 48, 2.8), light(C.coral, 0.16));
  s.box(0, 2.5, 0, 24, 0.2, 7, "#efe3c8", { layer: 0.05 }); s.box(0, 2.35, 0, 24, 0.1, 0.9, C.wood, { layer: 0.06 });
  [-3.6, 3.6].forEach((x) => { s.cyl(x, 1.9, 0, 0.05, 2.7, C.ink, { n: 8 }); s.sprite([x, 1.9, 2.65], `<path d="M0 0h${x < 0 ? 46 : -46}v68l${x < 0 ? -23 : 23}-13L0 68Z" fill="${x < 0 ? C.teal : C.red}"/>`, { bias: -0.1 }); });
  const p = s.P([-2.15, 2.35, 3.95]), q = s.P([2.15, 2.35, 1.35]), w = q[0] - p[0], h = q[1] - p[1];
  s.add(rrect(p[0] - 9, p[1] - 9, w + 18, h + 18, 10, C.ink) + street([p[0], p[1], w, h], w / 9.4, p[0] + w * 0.5, p[1] + h * 0.56), [0, 2.3, 2], { layer: 0.3 });
  if (o.passed) { const c = [q[0] - 4, p[1] + 8], r = s.scale * 0.46; s.add(`<g filter="url(#card)"><circle cx="${c[0]}" cy="${c[1]}" r="${r}" fill="${C.teal}" stroke="#fff" stroke-width="5"/></g><path d="M${c[0] - r * 0.42} ${c[1] + r * 0.02}l${r * 0.3} ${r * 0.32} ${r * 0.52}-${r * 0.62}" fill="none" stroke="#fff" stroke-width="${r * 0.2}" stroke-linecap="round" stroke-linejoin="round"/>`, [0, 0, 0], { layer: 3 }); }
  for (let i = 0; i < 7; i++) {
    const [x, y] = seat(i, 3.55); s.box(x, y + 0.3, 0, 0.62, 0.12, 1.25, C.teal, { bias: 0.1 }); s.person(x, y, COATS[i], { s: 1.5 });
    if (o.votes) s.sprite([x, y, 1.62], `<g filter="url(#card)"><path d="M0 8V-8" stroke="${C.wood}" stroke-width="7"/><circle cy="-30" r="26" fill="${VOTES[i] ? C.teal : C.red}" stroke="#fff" stroke-width="4"/></g><path d="${VOTES[i] ? "M-11-30l8 9 15-18" : "M-9-39l18 18M9-39l-18 18"}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`, { layer: 2.5, px: 1 });
  }
  // the desk: one curved piece, with a paper and a microphone for each member
  const A = [...Array(29).keys()].map((i) => i / 28 * 6.7 - 0.35), out = A.map((i) => seat(i, 3.15)), inn = A.map((i) => seat(i, 2.6));
  for (let j = 0; j < 28; j++) { const f = [inn[j], inn[j + 1], out[j + 1], out[j]]; s.prism(f, 0, 0.72, C.wood, { sortAt: [...seat(A[j] + 0.12, 2.9), 0.1] }); s.prism(f, 0.72, 0.07, light(C.sand, 0.2), { sortAt: [...seat(A[j] + 0.12, 2.9), 0.1], bias: -0.04 }); }
  for (let i = 0; i < 7; i++) { const [x, y] = seat(i, 2.85); s.box(x - 0.08, y, 0.79, 0.3, 0.2, 0.015, C.white, { bias: -0.3 }); s.cyl(x + 0.2, y, 0.79, 0.018, 0.26, C.ink, { n: 6, bias: -0.3 }); s.ball(x + 0.2, y, 1.07, 0.045, C.ink, { bias: -0.32 }); }
  return windowed(...win, 20, rrect(...win, 0, "#efe3c8") + s.svg());
}
const WIN = [PAGE.x, PAGE.y, PAGE.w, 440];
const cal = (x, y) => `<g filter="url(#card)">${rrect(x, y, 150, 138, 12, "#fffdf8", `stroke="#d8d0c0" stroke-width="2"`)}</g><path d="M${x} ${y + 34}V${y + 12}a12 12 0 0 1 12-12h126a12 12 0 0 1 12 12v22Z" fill="${C.red}"/>` + rrect(x + 34, y - 9, 8, 22, 4, C.ink) + rrect(x + 108, y - 9, 8, 22, 4, C.ink) + [...Array(15).keys()].map((i) => rrect(x + 16 + i % 5 * 25, y + 48 + Math.floor(i / 5) * 28, 18, 18, 4, i === 7 ? C.red : "#ddd5c5")).join("") + `<circle cx="${x + 75}" cy="${y + 85}" r="19" fill="none" stroke="${C.red}" stroke-width="4"/>`;
export default {
  "2d": [
    { alt: "A council chamber with seven members; the board behind them shows a house, two carts and a collection truck, marked as approved", draw: () => picture(page(chamber({ zoom: 72, at: [0, 0, 1.55], cx: 544, cy: 300 }, WIN, { passed: true }) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same seven members, each with a vote sign: five yes, two no", draw: () => picture(page(chamber({ zoom: 102, at: [0, -0.8, 1.25], cx: 544, cy: 290 }, WIN, { votes: true }) + rrect(184, 520, 500, 34, 8, C.teal) + rrect(692, 520, 200, 34, 8, C.red) + bars(184, 580, [480, 430, 300]) + bars(692, 580, [200, 150])) + scroll(0.5)) },
    { alt: "The house with its two carts and the collection truck, above a calendar and a timeline of three dates", nums: ["$18.50 → $21.75"], draw: () => picture(page(street(WIN, 92, 544, 318, 20) + cal(184, 520) + rrect(384, 546, 500, 6, 3, "#d8d0c0") + [0, 1, 2].map((i) => `<circle cx="${398 + i * 175}" cy="549" r="15" fill="${i === 1 ? C.red : C.ink}" stroke="#fffdf8" stroke-width="4"/>` + bars(384 + i * 175, 582, [90], { h: 13, color: i === 1 ? C.red : C.ink }) + bars(384 + i * 175, 610, [150, 135, 95])).join("")) + scroll(1)) },
  ],
};
