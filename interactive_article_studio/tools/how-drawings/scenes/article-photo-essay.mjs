import { scene, C, picture as frame, windowed, sky, scroll, bars, rrect, hand } from "../kit.mjs";
const SW1 = ' stroke-width=".8" stroke-linejoin="round"', picture = (svg) => frame(`<g${SW1}>${svg.replaceAll(SW1, "")}</g>`); // the shared stroke once instead of on every face: keeps the files small
const X = 60, Y = 40, SW = 940, SH = 608; // the reader's screen: the same in all three steps
const gull = (x, y, k = 1) => `<path d="M-30-8C-18-22-8-16 0-4 8-16 18-22 30-8 18-12 8-6 0 6-8-6-18-12-30-8Z" transform="translate(${x} ${y}) scale(${k})" fill="#fffdf8"/>`;
const EARTH = "#b89671", PINK = "#eba9a8", SALT = "#f6efe9", PALE = "#a9d3d6";
// the shallow pans: [x from, x to, y from, y to, colour]; the earth between them is the dykes
const PANS = [[-9, -1.9, -8, -2.75, PINK], [-1.6, 9, -8, -2.75, "#f0b9b3"], [-9, -3.6, -2.45, 0.05, PALE], [-3.3, 1.0, -2.45, 0.05, SALT], [1.3, 9, -2.45, 0.05, PALE],
  [-9, -3.4, 2.0, 3.3, SALT], [-3.1, 0.6, 2.0, 3.3, PINK], [0.9, 9, 2.0, 3.3, PALE], [-9, -1.6, 3.55, 4.6, PALE], [-1.35, 2.9, 3.55, 4.6, SALT], [3.15, 9, 3.55, 4.6, PINK]];
const SUN = 2.7, CONES = [2.0, 3.35, 4.7], RAKER = [-1.7, -1.2], HELPER = [0.45, 1.0];
// the one scene: a low sun over the salt pans, with a shed, a row of salt cones and two workers. frame = [x, y, w, h] of the photo
function pans(cam, frame) {
  const [x, y, w, h] = frame, s = scene(cam), hor = s.P([0, 8, 0])[1], sun = s.P([SUN, 8, 0]), Z = s.scale;
  s.flat([[-40, -20], [40, -20], [40, 5], [-40, 5]], EARTH); s.flat([[-40, 5], [40, 5], [40, 8], [-40, 8]], "#7fb3ba");
  const k = 0.12, sk = (px, py) => [px + py * k, py]; // the grid leans a little
  for (const [x0, x1, y0, y1, c] of PANS) {
    s.flat([sk(x0, y0), sk(x1, y0), sk(x1, y1), sk(x0, y1)], "#8a6d50", { stroke: "#fffaf2", sw: 0.05 * Z }); // the bank, with its crust of salt
    s.flat([sk(x0 + 0.06, y0), sk(x1 - 0.06, y0), sk(x1 - 0.06, y1 - 0.2), sk(x0 + 0.06, y1 - 0.2)], c);
  }
  const streak = (cx, yy, a, c, o) => s.line([[cx - a, yy, 0], [cx + a, yy, 0]], c, { solid: true, straight: true, w: o || 0.07 * Z, layer: 0.3 });
  [[7.6, 1.25], [7.0, 1.0], [6.4, 1.1], [5.8, 0.75], [5.3, 0.9]].forEach(([yy, a], i) => streak(SUN + i % 2 * 0.12, yy, a, "#fbd9a6", 0.1 * Z)); // the sun on the sea and in the pans
  [[4.15, 0.55], [2.95, 0.7], [2.4, 0.5]].forEach(([yy, a]) => streak(SUN + 1.05, yy, a, "#fff0cf"));
  [[-4.6, -3.7, 0.7], [-3.3, -4.9, 0.9], [0.6, -3.5, 0.8], [3.7, -4.3, 0.9], [1.3, -5.3, 0.6], [5.0, -3.4, 0.4], [-5.2, -5.6, 0.5]].forEach(([a, b, l]) => streak(a, b, l, "#f8d3cb", 0.05 * Z));
  [[-2.4, -1.9, 0.35], [0.4, -2.0, 0.45], [-2.2, -0.55, 0.3], [0.6, -0.6, 0.35]].forEach(([a, b, l]) => streak(a, b, l, "#ded3d3", 0.045 * Z)); // rake marks in the salt
  // the bank: shed, cones, helper
  s.house(-3.95, 1.15, { w: 1.9, d: 1.1, h: 1.05, roofH: 0.6, wall: C.wood, roof: "#8d8a83", doorColor: C.ink, chimney: false });
  [[-2.72, 0.62, 0.2], [-2.36, 0.55, 0.17]].forEach(([a, b, r]) => { s.shade(a, b, r, r * 0.7); s.ball(a, b, r * 0.9, r, C.sand); });
  CONES.forEach((a) => { s.shade(a, 1.0, 0.7, 0.5); s.cone(a, 1.0, 0, 0.66, 1.25, "#fbf7f3", { n: 9 }); s.flat([[a - 0.5, -0.17], [a + 0.5, -0.17], [a + 0.04, -1.6]], "#ffffff", { layer: 0.3, opacity: 0.35 }); });
  s.person(...HELPER, C.teal, { s: 1.65 });
  // the raker, the long rake and the salt it gathers
  const [rx, ry] = RAKER; s.flat([[rx - 0.16, ry - 0.1], [rx + 0.16, ry - 0.1], [rx + 0.1, ry - 1.1], [rx - 0.1, ry - 1.1]], C.coral, { layer: 0.35, opacity: 0.22 });
  s.person(rx, ry, C.coral, { s: 1.9 });
  s.line([[rx - 0.12, ry - 0.3, 1.12], [rx + 1.35, ry - 0.3, 0.08]], C.ink, { solid: true, straight: true, w: 0.06 * Z, layer: 1, bias: -0.4 }); s.box(rx + 1.38, ry - 0.3, 0, 0.62, 0.1, 0.16, C.wood, { bias: -0.3 });
  [[2.05, -0.3, 0.32], [2.4, -0.1, 0.22]].forEach(([a, b, r]) => s.cone(rx + a, ry + b, 0, r, r * 0.8, "#fbf7f3", { n: 7 }));
  const g = [[-2.3, 4, 3.3, 1], [-1.4, 4, 2.7, 0.7], [5.0, 4, 3.0, 0.8]].map(([a, b, c, q]) => { const e = s.P([a, b, c]); return gull(e[0], e[1], q * Z / 80); }).join("");
  return sky(x, y, w, h, "#ee9f74", "#fbe3b4") + `<circle cx="${sun[0].toFixed(1)}" cy="${(hor - 0.45 * Z).toFixed(1)}" r="${(1.0 * Z).toFixed(1)}" fill="#e2664a"/>` + s.svg() + g;
}
const cam = (o = {}) => ({ yaw: 0, pitch: 20, zoom: 84, at: [0, 0, 1.3], cx: X + SW / 2, cy: 360, ...o });
const screen = (inner, fill = "#fffdf8") => `<g filter="url(#card)">${rrect(X, Y, SW, SH, 22, fill)}</g>` + windowed(X, Y, SW, SH, 22, inner);
const photo = (x, y, w, h, c) => `<g filter="url(#card)">${rrect(x - 10, y - 10, w + 20, h + 20, 12, "#fffdf8")}</g>` + windowed(x, y, w, h, 5, pans({ yaw: 0, pitch: 20, cx: x + w / 2, cy: y + h / 2, ...c }, [x, y, w, h]));
const full = () => pans(cam(), [X, Y, SW, SH]);
export default {
  "2d": [
    { alt: "One photo of salt pans at sunset, with a shed, white salt cones and two workers, fills the whole screen", draw: () => picture(screen(full()) + scroll(0)) },
    { alt: "The same photo stays in place while a short text moves up over it", draw: () => picture(screen(full() + rrect(X, Y, SW, SH, 0, C.night, 'opacity=".2"') + `<g filter="url(#card)">${rrect(330, 84, 440, 164, 16, "#fffdf8")}</g>` + rrect(364, 116, 200, 18, 9, C.red) + bars(364, 154, [372, 346, 230], { gap: 28, h: 13 }) + `<g opacity=".9">${rrect(330, 556, 440, 140, 16, "#fffdf8")}${rrect(364, 588, 160, 18, 9, C.red)}${bars(364, 626, [372, 346], { h: 13 })}</g>` + `<path d="M880 600V490M846 524l34-34 34 34" fill="none" stroke="#fffdf8" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`) + scroll(0.5)) },
    { alt: "A row of photos from the same salt pans, the salt cones, a worker raking and the shed, with a hand swiping sideways", draw: () => picture(screen(rrect(100, 84, 330, 26, 9, C.ink) + bars(100, 130, [440]) +
      photo(-60, 190, 300, 330, { zoom: 66, at: [1.8, 1, 0.75] }) + photo(286, 190, 488, 330, { zoom: 108, at: [-0.55, -1.2, 0.9] }) + photo(820, 190, 300, 330, { zoom: 72, at: [-3.1, 1, 0.85] }) +
      bars(286, 556, [300, 200]) + [0, 1, 2].map((i) => `<circle cx="${506 + i * 28}" cy="622" r="8" fill="${i === 1 ? C.red : "#d8d0c0"}"/>`).join("")) +
      `<path d="M770 566H640M668 538l-30 28 30 28" fill="none" stroke="${C.red}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>` + hand(806, 552, { s: 0.95 }) + scroll(1)) },
  ],
};
