import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, mix } from "../kit.mjs";
import { stepCards } from "./data-story.mjs";
// the template's example data: new rooftop solar systems per year, 2020-2025. 2022, the jump, is red in every picture
const YEARS = [820, 1140, 1960, 2610, 2830, 3040], HOT = 2, MAX = 3040, TALL = 3.9;
const gx = (i) => (i - 2.5) * 1.95, fade = (c) => mix(c, "#efe6d2", 0.62), SUN = "#f0bd4f";
const WALLS = ["#ecd9b0", C.cream, C.mint, C.cream, "#ecd9b0", C.cream], ROOFS = [C.ochre, C.wood, C.ochre, C.wood, C.ochre, C.wood];

// a house with solar panels on the front of its roof
function solarHouse(s, x, y, i = 0, k = 1) {
  const w = 1.3 * k, d = 1.1 * k, h = 0.75 * k, rh = 0.68 * k, e = d * 0.58;
  s.house(x, y, { w, d, h, roofH: rh, roof: ROOFS[i], wall: WALLS[i], chimney: false, doorColor: C.navy });
  const on = (u, t) => [x + u * w * 1.14, y - e * (1 - t) - 0.012, h + rh * t + 0.012], o = { sortAt: [x, y - 0.3, 0.6] };
  s.wall([on(-0.42, 0.12), on(0.42, 0.12), on(0.42, 0.9), on(-0.42, 0.9)], "#e8f0ee", o);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 2; r++) { const a = -0.4 + c * 0.2025, b = 0.16 + r * 0.365; s.wall([on(a, b), on(a + 0.19, b), on(a + 0.19, b + 0.335), on(a, b + 0.335)], "#274a6b", o); }
}
// the one scene: a street of six solar houses, a column for each year behind it. grown: height of each column, 0 to 1
function street(cam, o = {}) {
  const s = scene(cam), grown = o.grown || [1, 1, 1, 1, 1, 1];
  if (o.board !== false) s.board(12.6, 7.8, "#dfe3bd"); else s.flat([[-40, -14], [40, -14], [40, 7], [-40, 7]], "#cfd9a8");
  s.flat([[-5.95, 1], [5.95, 1], [5.95, 2.6], [-5.95, 2.6]], "#f2e6c8");
  s.flat([[-6.3, -3.2], [6.3, -3.2], [6.3, -2.45], [-6.3, -2.45]].map(([x, y]) => [o.board === false ? x * 6 : x, y]), C.stone);
  YEARS.forEach((v, i) => {
    const full = v / MAX * TALL, h = Math.max(0.1, full * grown[i]), c = i === HOT ? C.red : C.teal;
    s.shade(gx(i), 1.8, 0.6, 0.55); s.box(gx(i), 1.8, 0, 0.98, 0.98, h, o.focus && i !== HOT ? fade(c) : c);
    if (o.ghost && grown[i] < 1) { // dashed outline up to the full height
      const p = [[-0.49, h], [-0.49, full], [0.49, full], [0.49, h]].map(([u, z]) => [gx(i) + u, 1.8, z]);
      s.line(p, C.ink, { straight: true, w: 3.5, dash: "8 9", layer: 1, bias: 0.9 });
    }
    solarHouse(s, gx(i), -1.35, i);
  });
  return s;
}
/* ── the same data as a flat chart. state 1: the columns start to grow, 2: all of them, 3: only the red one stays bright ── */
const flatChart = (x, y, w, h, state, r = 5) => { const g = w / 6, bw = g * 0.62, H = (v) => v / MAX * h * (state === 1 ? 0.35 : 1); return YEARS.map((v, i) => rrect(x + (i + 0.5) * g - bw / 2, y + h - H(v), bw, H(v), r, i === HOT ? C.red : state === 3 ? fade(C.teal) : C.teal)).join("") + rrect(x, y + h, w, r > 3 ? 5 : 3, 1.5, C.ink); };
const icon = (cx, cy, zoom, draw) => { const s = scene({ yaw: 0, pitch: 12, zoom, at: [0, 0, 0], cx, cy }); draw(s); return s.svg(); };
const sun = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r * 1.5}" fill="#fff3cf" opacity=".55"/><circle cx="${x}" cy="${y}" r="${r}" fill="${SUN}"/>`;
const front = (x, y, w, h, zoom, cy) => windowed(x, y, w, h, 20, sky(x, y, w, h) + sun(x + w * 0.15, y + h * 0.2, zoom * 0.55) + street({ yaw: 0, pitch: 19, zoom, at: [0, 0, 1.5], cx: 544, cy }, { board: false }).svg());
export default {
  "3d": [
    { alt: "A street of six houses with solar panels on their roofs; the columns behind them have not grown yet", draw: () => { const s = street({ yaw: 24, pitch: 35, zoom: 63, at: [0, 0, 0.8], cx: 528 }, { grown: [0, 0, 0, 0, 0, 0] }); s.camera(-3.4, 1.8, 2.6); return picture(s.svg() + scroll(0)); } },
    { alt: "Columns grow behind the houses, one for each year; dashed outlines show how high the last ones will be", draw: () => { const s = street({ yaw: 8, pitch: 29, zoom: 71, at: [0, 0, 1.3], cx: 528 }, { grown: [1, 1, 1, 0.8, 0.5, 0.2], ghost: true }); return picture(s.svg() + scroll(0.5)); } },
    { alt: "All columns are full height and the red one, the year of the jump, stands out beside a caption card", draw: () => { const s = street({ yaw: -8, pitch: 22, zoom: 86, at: [0, 0, 1.75], cx: 526 }, { focus: true }); const p = s.P([gx(HOT), 1.8, YEARS[HOT] / MAX * TALL]); return picture(s.svg() + `<path d="M${p[0]} ${p[1] - 34}l-24-32h14v-52h20v52h14Z" fill="${C.red}" stroke="#fffdf8" stroke-width="5" stroke-linejoin="round" paint-order="stroke"/>` + card(48, 72, 280, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the solar houses and the columns, and a headline", draw: () => picture(page(front(PAGE.x, PAGE.y, PAGE.w, 440, 66, 296) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same numbers as a flat chart, with three small pictures showing how it changes from step to step", draw: () => picture(page(rrect(184, 76, 330, 20, 8, C.ink) + flatChart(184, 116, 720, 290, 2) + stepCards(184, 446, 208, 156, 48, 2, (x, y, w, h, n) => flatChart(x, y, w, h, n, 2)) + bars(184, 630, [640, 600, 420])) + scroll(0.5)) },
    { alt: "Three big numbers with a small drawing under each, above a closing picture of the same street", nums: ["12,400", "61 MW", "18%"], draw: () => picture(page(
      icon(285, 240, 62, (s) => solarHouse(s, 0, 0, 0)) + icon(555, 240, 62, (s) => { s.sign(0, 0, 1.9, 1, { z: 0.35, color: "#e8f0ee", svg: [...Array(8).keys()].map((i) => `<rect x="${6 + (i % 4) * 45}" y="${6 + (i >> 2) * 45}" width="42" height="42" fill="#274a6b"/>`).join("") }); }) +
      icon(825, 240, 34, (s) => { for (let i = 0; i < 6; i++) i ? s.house((i - 2.5) * 0.98, 0, { w: 0.8, d: 0.7, h: 0.62, roofH: 0.5, roof: C.stone, wall: "#ece4d3", doorColor: C.grey, chimney: false }) : s.house(-2.5 * 0.98, 0, { w: 0.8, d: 0.7, h: 0.62, roofH: 0.5, roof: C.ochre, wall: "#ecd9b0", doorColor: C.navy, chimney: false }); }) +
      [285, 555, 825].map((x) => rrect(x - 90, 268, 180, 12, 6, "#b9b0a0") + rrect(x - 55, 290, 110, 12, 6, "#b9b0a0")).join("") + front(PAGE.x, 336, PAGE.w, 372, 58, 540)) + scroll(1)) },
  ],
};
