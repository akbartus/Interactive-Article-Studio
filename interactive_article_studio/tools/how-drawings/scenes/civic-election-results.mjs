import { scene, C, picture, page, PAGE, windowed, sky, scroll, bars, rrect, dot, light, dark } from "../kit.mjs";
import { ballotBox } from "../objects/ballot-box.mjs";
const A = C.red, B = C.teal; // the winner is red in every picture
// five wards of the town, ward 1 holds the town hall square
const WARDS = [
  { p: [[-3.7, -4.4], [3.1, -4.4], [3.4, -0.4], [2.2, 2.2], [-2.4, 2], [-3.6, -0.6]], c: "#dfe3bd", at: [2.35, -1.2] },
  { p: [[-7.4, -4.4], [-3.7, -4.4], [-3.6, -0.6], [-7.6, 0.2]], c: C.sand, at: [-4.7, -2.9] },
  { p: [[-7.6, 0.2], [-3.6, -0.6], [-2.4, 2], [-1.6, 5.2], [-7, 5]], c: C.mint, at: [-4.9, 2.7] },
  { p: [[-1.6, 5.2], [-2.4, 2], [2.2, 2.2], [3.4, -0.4], [7.5, 0.6], [7, 5.1]], c: "#a9bf93", at: [4, 2.9] },
  { p: [[3.1, -4.4], [7.3, -4.4], [7.5, 0.6], [3.4, -0.4]], c: "#c9d9d2", at: [4.5, -2.9] },
];
// the one scene: town hall, the two candidates for mayor on columns as high as their share of the vote (53.1 and 46.9 %), the ballot box
function town(cam, o = {}) {
  const s = scene(cam);
  if (o.wards) { s.flat([[-40, -40], [40, -40], [40, 40], [-40, 40]], "#efe5cc"); s.prism(WARDS.reduce((a, w) => a, [[-7.4, -4.4], [7.3, -4.4], [7.5, 0.6], [7, 5.1], [-1.6, 5.2], [-7, 5], [-7.6, 0.2]]), -0.3, 0.29, C.wood, { layer: 0.1 }); WARDS.forEach((w) => s.flat(w.p, w.c, { stroke: "#fffdf8", sw: 5 })); }
  else s.flat([[-40, -40], [40, -40], [40, 7.5], [-40, 7.5]], "#dfe3bd");
  s.hall(0, 1.1, { s: 1.15 });
  [[-0.72, 53.1, A], [0.72, 46.9, B]].forEach(([x, v, c]) => { const h = v * 0.026; s.shade(x, -2.4, 0.75, 0.6); s.box(x, -2.4, 0, 1.25, 0.9, h, c); s.person(x, -2.4, c, { z: h, s: 1.25 }); });
  ballotBox(s, -2.65, -2.5, { s: 0.85 });
  [[-2.7, 1.2, 1.05], [2.75, 1.2, 1.05], [-4.9, 0.6, 1.2], [4.9, 0.6, 1.2]].forEach(([x, y, k], i) => s.tree(x, y, k, i % 2 ? C.pine : C.green));
  if (o.wards) [[-6.2, -3.2, C.teal], [-6.1, -1.1, C.ochre], [-6.2, 1.6, C.ochre], [-3.1, 3.7, C.teal], [2, 3.8, C.ochre], [5.9, 3.6, C.teal], [6.3, -3.3, C.ochre], [6.2, -0.6, C.teal]].forEach(([x, y, c]) => s.house(x, y, { w: 1, d: 0.8, h: 0.65, roofH: 0.45, roof: c }));
  return s;
}
const check = (x, y, r) => dot(x, y, "", { r }) + `<path d="M${x - r * 0.42} ${y + r * 0.02}l${r * 0.3} ${r * 0.32} ${r * 0.55}-${r * 0.62}" fill="none" stroke="#fff" stroke-width="${r * 0.2}" stroke-linecap="round" stroke-linejoin="round"/>`;
// a candidate's round portrait: the kit person, close up
const face = (x, y, r, c) => { const s = scene({ pitch: 10, zoom: r * 3.6, at: [0, 0, 0.7], cx: x, cy: y }); s.person(0, 0, c); return `<circle cx="${x}" cy="${y}" r="${r}" fill="#efe5cc"/>` + windowed(x - r, y - r, r * 2, r * 2, r, s.svg()); };
const row = (x, y, w, v, max, won, pic) => pic + rrect(x + 44, y - 11, w, 22, 6, "#efe8d8") + rrect(x + 44, y - 11, w * v / max, 22, 6, won ? C.red : "#a9b9b5");
export default {
  "2d": [
    { alt: "The winner stands on the taller red column, marked with a tick, beside the runner-up, a ballot box and the town hall", draw: () => { const cam = { yaw: 0, pitch: 13, zoom: 97, at: [0, -1, 1.5], cx: 544, cy: 272 }, s = town(cam), p = s.P([-0.72, -2.4, 53.1 * 0.026 + 1.6]); return picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, sky(PAGE.x, PAGE.y, PAGE.w, 440) + s.svg() + check(p[0], p[1], 27)) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)); } },
    { alt: "Four races, each with a bar for every candidate; the winners' bars are red", draw: () => {
      const panel = (x, y, h, head, inner) => `<g filter="url(#card)">${rrect(x, y, 362, h, 14, "#fffdf8")}</g>` + rrect(x + 22, y + 22, head, 15, 7, C.ink) + inner;
      const race = (x, y, h, head, vals, wins, max, pics) => panel(x, y, h, head, vals.map((v, i) => row(x + 22, y + 72 + i * 48, 272, v, max, i < wins, pics(x + 38, y + 72 + i * 48, i))).join(""));
      const ppl = (...c) => (x, y, i) => face(x, y, 20, c[i]);
      const choice = (x, y, i) => rrect(x - 17, y - 17, 34, 34, 7, "#fffdf8", `stroke="${C.navy}" stroke-width="4"`) + (i ? `<path d="M${x - 7} ${y - 7}l14 14m0-14-14 14" stroke="${C.navy}" stroke-width="5" stroke-linecap="round"/>` : `<path d="M${x - 8} ${y}l6 7 11-13" fill="none" stroke="${C.navy}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`);
      return picture(page(rrect(170, 74, 330, 24, 8, C.ink) + bars(170, 116, [520]) + race(170, 156, 160, 110, [53.1, 46.9], 1, 100, ppl(A, B)) + race(556, 156, 160, 180, [58.4, 41.6], 1, 100, ppl(C.ochre, C.pine)) + race(170, 340, 304, 210, [37.1, 36.1, 32.5, 21.9, 15.1], 3, 100, ppl(C.navy, C.mint, C.coral, C.green, C.sand)) + race(556, 340, 160, 140, [59.6, 40.4], 1, 100, choice) + (() => { const s = scene({ pitch: 20, zoom: 62, at: [0, 0, 0.9], cx: 737, cy: 590 }); ballotBox(s, 0, 0, { s: 1 }); return s.svg(); })()) + scroll(0.5)); } },
    { alt: "The town from above, divided into five numbered wards, with a results row for every ward below", draw: () => {
      const s = town({ yaw: 0, pitch: 48, zoom: 52, at: [0, 0.3, 0], cx: 544, cy: 262 }, { wards: true }); WARDS.forEach((w, i) => s.pin(...w.at, 0.05, i + 1, { size: 0.95, color: C.navy }));
      const rows = [53, 58, 56, 61, 54].map((v, i) => { const x = i < 3 ? 184 : 564, y = 522 + (i % 3) * 52; return dot(x + 16, y, i + 1, { r: 19, color: C.navy }) + rrect(x + 50, y - 10, 290, 20, 6, "#a9b9b5") + rrect(x + 50, y - 10, 290 * v / 100, 20, 6, C.red); }).join("");
      return picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, s.svg()) + rows) + scroll(1)); } },
  ],
};
