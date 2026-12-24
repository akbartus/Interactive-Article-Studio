import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, hand, slider, light } from "../kit.mjs";
import { cyclist } from "./visual-investigation.mjs";
// the one scene: a shopping street. Houses, street lamps and pavement stay; o.after swaps four lanes of cars for one lane, a bike path, trees and people
function street(o = {}) {
  const s = scene({ yaw: 0, pitch: 18, zoom: 76, at: [0, 0, 0.9], cx: 544, cy: 338 }), q = (a, b, c, d, col) => s.flat([[a, c], [b, c], [b, d], [a, d]], col);
  q(-9, 9, -9, 9, o.after ? "#ecdfc0" : "#cfc8b8");
  const keep = ([x]) => x >= (o.from ?? -9) && x <= (o.to ?? 9); // behind the slider only the visible half is drawn
  [[-4.3, 1.7, 2.5, C.coral], [-0.3, 1.6, 2.1, C.ochre], [3.9, 1.9, 2.6, C.mint]].filter(keep).forEach(([x, w, h, c]) => s.tower(x, 3, w, 1.2, h, c, { cols: 4, rows: 4 }));
  [[-2.3, C.teal], [1.75, C.red]].filter(keep).forEach(([x, roof]) => s.house(x, 3, { w: 1.7, d: 1.2, h: 1.35, roof }));
  [-3.35, 0.72, 2.85].filter((x) => keep([x])).forEach((x) => s.lamp(x, 1.75, { s: 1 }));
  if (!o.after) {
    q(-9, 9, -2.75, 1.35, "#858c8c"); q(-9, 9, -0.74, -0.66, "#f0c873"); for (const y of [0.32, -1.72]) for (let x = -5.4; x < 5.4; x += 0.9) q(x, x + 0.5, y - 0.03, y + 0.03, "#f6f1e4");
    [[-4.2, 0.85, C.navy], [-2.2, 0.85, C.stone], [-0.1, 0.85, C.red], [2.1, 0.85, C.teal], [4.3, 0.85, C.navy], [-3.3, -0.2, C.ochre], [-1.1, -0.2, C.navy], [1.2, -0.2, C.stone], [3.3, -0.2, C.coral],
      [-4.4, -1.2, C.stone], [-2.3, -1.2, C.red], [0.2, -1.2, C.teal], [2.4, -1.2, C.navy], [4.5, -1.2, C.ochre], [-3.4, -2.25, C.teal], [-1.0, -2.25, C.navy], [1.3, -2.25, C.coral], [3.5, -2.25, C.stone]].filter(keep).forEach(([x, y, color], i) => s.car(x, y, { color, rot: y > -0.7 ? 180 : 0, s: 1.05 }));
    s.person(-1.35, 1.8, C.stone, { s: 1.05 });
  } else {
    q(-9, 9, 0.25, 1.35, "#858c8c"); for (let x = -5.4; x < 5.4; x += 0.9) q(x, x + 0.5, 0.77, 0.83, "#f6f1e4");
    q(-9, 9, -0.75, 0.15, "#86b096"); for (let x = -5.4; x < 5.4; x += 0.9) q(x, x + 0.5, -0.33, -0.27, "#f6f1e4");
    q(-9, 9, -1.55, -0.85, "#b9cf9c");
    s.car(2.1, 0.8, { color: C.teal, rot: 180, s: 1.05 }); s.car(-3.6, 0.8, { color: C.navy, rot: 180, s: 1.05 });
    cyclist(s, -0.75, -0.35, { s: 1.12 }); cyclist(s, 3.6, -0.35, { s: 1.12, color: C.ochre });
    [-4.5, -2.6, 0.6, 2.4, 4.7].filter((x) => keep([x])).forEach((x) => { const small = x === -2.6 || x === 2.4; s.bush(x, -1.2, small ? 1.15 : 1.3, small ? C.pine : C.green); });
    s.bench(-0.9, -1.95, { s: 1.1 }); s.bench(3.5, -1.95, { s: 1.1 });
    [[-3.6, -2.2, C.coral], [-3.25, -2.3, C.ochre], [0.7, -2.3, C.red], [1.6, -2.05, C.teal], [2.0, -2.15, C.coral], [4.5, -2.4, C.ochre], [-1.35, 1.8, C.stone], [1.6, 1.8, C.ochre]].filter(keep).forEach(([x, y, c]) => s.person(x, y, c, { s: 1.05 }));
  }
  return s.svg();
}
const W4 = [PAGE.x, PAGE.y, PAGE.w, 440];
const was = (o, w = W4) => windowed(...w, 20, sky(...w, "#c3c8c0", "#e6e0d0") + street(o)), now = (o, w = W4) => windowed(...w, 20, sky(...w) + street({ after: true, ...o }));
const CUT = 544;
const icon = (x, y, make) => { const s = scene({ yaw: 0, pitch: 14, zoom: 60, at: [0, 0, 0], cx: x, cy: y }); make(s); return s.svg(); };
const pair = (y, a, b, col) => rrect(300, y, a * 3.2, 20, 6, "#cbc2b1") + rrect(300, y + 27, b * 3.2, 26, 6, col);
export default {
  "2d": [
    { alt: "An article page with a picture of a grey street packed with cars", draw: () => picture(page(was() + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same street behind a slider: cars on the left, trees, cyclists and people on the right", draw: () => picture(page(was({ to: 1.3 }) + windowed(CUT, PAGE.y, PAGE.x + PAGE.w - CUT, 440, 0, now({ from: -1.35 })) + slider(CUT, PAGE.y, 440) + bars(184, 530, [700, 660, 690, 480])) + hand(CUT + 6, 274, { s: 1.15 }) + scroll(0.5)) },
    { alt: "The street today, and bars that show fewer cars and more people on foot", nums: ["−41% cars", "+63% on foot"], draw: () => picture(page(now() + icon(236, 562, (s) => s.car(0, 0, { color: C.teal, s: 1.05 })) + pair(512, 100, 59, C.red) + icon(236, 658, (s) => s.person(0, 0, C.coral, { s: 1.15 })) + pair(598, 100, 163, C.teal)) + scroll(1)) },
  ],
};
