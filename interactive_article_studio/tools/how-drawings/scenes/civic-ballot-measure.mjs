import { scene, C, picture, page, PAGE, windowed, sky, scroll, bars, rrect } from "../kit.mjs";
import { ballotBox } from "../objects/ballot-box.mjs";
// Yes and No: same size, same place left and right of the middle, two colours equally dark. No red or green, so no side looks "right".
const YES = C.teal, NO = "#a97526";
const mark = (yes, x, y, k = 1) => `<path d="${yes ? "M-34 2-10 27 36-26" : "M-28-27 28 27M28-27-28 27"}" transform="translate(${x} ${y}) scale(${k})" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>`;
const X0 = 4.6; // the house of step 2
function school(s) { // the building the measure would repair
  s.tower(0, 2.3, 5, 1.5, 1.35, C.coral, { cols: 10, rows: 2 }); s.gable(0, 2.3, 1.35, 5.3, 1.8, 0.7, C.navy, { end: C.coral, sortAt: [0, 2.3, 0.2], bias: -0.05 });
  s.box(0, 1.6, 0, 1.3, 0.5, 1.75, C.cream, { sortAt: [0, 1.4, 0.2] }); s.mesh([[-0.8, 1.3, 1.75], [0.8, 1.3, 1.75], [0, 1.3, 2.35], [-0.8, 2.3, 1.75], [0.8, 2.3, 1.75], [0, 2.3, 2.35]], [{ i: [0, 1, 2], c: C.cream }, [0, 2, 5, 3], [1, 2, 5, 4]], C.navy, { sortAt: [0, 1.4, 0.3], bias: -0.1 });
}
// the one scene: school in the middle, the same house on both sides, the ballot box in front
function place(cam, o = {}) {
  const s = scene(cam);
  s.flat([[-40, -40], [40, -40], [40, 8.5], [-40, 8.5]], "#dfe3bd");
  school(s); [-1, 1].forEach((e) => { s.house(e * X0, 0.9, { w: 1.7, d: 1.3 }); s.tree(e * 3.2, 1.8, 1.1, C.pine); s.tree(e * 6.1, 1.5, 1.2, C.green); });
  if (o.box !== false) ballotBox(s, 0, -2, { s: 1.35, lift: o.lift ?? 0.75 });
  if (o.signs) [-1, 1].forEach((e) => s.sign(e * 2.75, -2, 2.2, 2.2, { z: 0.4, color: e < 0 ? YES : NO, svg: mark(e < 0, 110, 110, 1.5) }));
  return s;
}
const win = (y, h, s, extra = "") => windowed(PAGE.x, y, PAGE.w, h, 20, sky(PAGE.x, y, PAGE.w, h) + s.svg() + extra);
const tick = (x, y) => rrect(x, y, 26, 26, 6, "#fffdf8", `stroke="${C.navy}" stroke-width="4"`) + `<path d="M${x + 6} ${y + 13}l5 6 9-11" fill="none" stroke="${C.navy}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
export default {
  "2d": [
    { alt: "A ballot box between two boards of the same size, one with a tick for yes and one with a cross for no", draw: () => { const col = (x, yes) => rrect(x, 506, 330, 48, 10, yes ? YES : NO) + mark(yes, x + 165, 530, 0.42) + bars(x, 578, [330, 310, 324, 220]); return picture(page(win(PAGE.y, 440, place({ pitch: 13, zoom: 77, at: [0, -1, 1.4], cx: 544, cy: 300 }, { signs: true })) + col(184, true) + col(574, false)) + scroll(0)); } },
    { alt: "A house with two stacks of coins: the yearly tax now, and one coin higher if the measure passes", nums: ["$1,410", "$1,496"], draw: () => { // 1,496 is 6 % more than 1,410: 17 coins next to 16
      const s = place({ pitch: 13, zoom: 138, at: [X0, 0, 1.25], cx: 395, cy: 272 }); const k = 0.95, y = -0.75; [[X0 + 1.45, 16], [X0 + 2.3, 16]].forEach(([x, n]) => s.coins(x, y, n, { s: k })); s.cyl(X0 + 2.3, y, 16 * 0.11 * k, 0.28 * k, 0.09 * k, C.red, { n: 24, bias: -0.6 });
      return picture(page(win(PAGE.y, 440, s) + rrect(184, 512, 420, 24, 8, C.ink) + bars(184, 562, [700, 660, 690, 480])) + scroll(0.5)).replaceAll('stroke-width=".8" stroke-linejoin="round"', 'stroke-width=".8"'); /* 33 coins: keeps the file under 90 KB */ } },
    { alt: "A voter at the ballot box, a line of five dates with election day in red, and a checklist", draw: () => {
      const s = place({ pitch: 13, zoom: 92, at: [0.9, -1.4, 1.3], cx: 544, cy: 222 }, { lift: 0.55 }); [[1.75, C.ochre], [2.6, C.teal], [3.45, C.green], [4.3, C.navy]].forEach(([x, c]) => s.person(x, -2.1, c, { s: 1.9 }));
      const day = (x, on) => `<g filter="url(#card)">${rrect(x - 42, 432, 84, 84, 10, "#fffdf8")}</g><path d="M${x - 42} 456v-14a10 10 0 0 1 10-10h64a10 10 0 0 1 10 10v14Z" fill="${on ? C.red : C.navy}"/>` + rrect(x - 24, 426, 6, 14, 3, C.ink) + rrect(x + 18, 426, 6, 14, 3, C.ink) + [0, 1, 2, 3, 4, 5].map((i) => rrect(x - 27 + (i % 3) * 20, 468 + Math.floor(i / 3) * 20, 14, 13, 3, i === 4 ? (on ? C.red : C.navy) : "#dcd3c1")).join("");
      const xs = [214, 344, 474, 670, 874];
      return picture(page(win(PAGE.y, 350, s) + rrect(184, 548, 720, 6, 3, "#cfc7b8") + xs.map((x, i) => day(x, i === 3) + `<circle cx="${x}" cy="551" r="${i === 3 ? 13 : 9}" fill="${i === 3 ? C.red : C.navy}" stroke="#fffdf8" stroke-width="4"/>`).join("") + [0, 1].map((r) => [0, 1].map((c) => tick(184 + c * 370, 588 + r * 46) + bars(226 + c * 370, 596 + r * 46, [[[270, 230], [240, 280]][r][c]])).join("")).join("")) + scroll(1)); } },
  ],
};
