import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, pinSvg, light } from "../kit.mjs";
const TRAIL = [[4.6, -3.6], [2.6, -2.7], [0.6, -2.4], [-1.2, -1.3], [-0.9, 0.3], [0.9, 0.9], [2.5, 0.9]];
// the one scene: a valley with three mountains, a river, a trail and a red-roofed cabin
function valley(cam, o = {}) {
  const s = scene(cam);
  if (o.board !== false) s.board(11, 9, "#dfe3bd"); else s.flat([[-40, -14], [40, -14], [40, 9], [-40, 9]], "#cfd9a8");
  s.band([[-2.6, 4.2], [-2.3, 2], [-3.2, 0], [-2.7, -2], [-3.7, -4.3]], 0.8, C.water);
  s.band(TRAIL, 0.42, "#f2dcae");
  s.mountain(-3.4, 3.3, 1.7, 3.0, C.mint, { turn: 0.2 }); s.mountain(0, 3.5, 2.1, 4.1, "#74aaa6", { turn: 1 }); s.mountain(3.6, 3.2, 1.7, 2.8, C.sand, { turn: 0.7, snow: false });
  s.house(3.2, 1.5, { w: 1.7, d: 1.3, rot: 0 });
  [[-4.6, 0.8, 1.1], [-4.4, -1.2, 0.9], [-1.4, 1.7, 1], [0.4, 1.9, 0.9], [4.8, 0.2, 1.05], [1.6, -0.6, 0.8], [-1.6, -3, 1], [4.3, -1.6, 0.85]].forEach(([x, y, k], i) => s.tree(x, y, k, i % 3 ? C.pine : C.green));
  if (o.walker) s.person(o.walker[0], o.walker[1], C.coral, { s: 1.15 });
  return s;
}
const three = (cam, t, more) => { const s = valley(cam); more(s); return picture(s.svg() + scroll(t)); };
const flatCam = (x, zoom, cx, cy) => ({ yaw: 0, pitch: 13, zoom, at: [x, 0, 1.4], cx, cy });
export default {
  "3d": [
    { alt: "A valley with three mountains, a river and a red-roofed cabin, seen from high above", draw: () => three({ yaw: 28, pitch: 38, zoom: 60, at: [0, 0.2, 1.1] }, 0, (s) => s.camera(-1, -1, 5.4)) },
    { alt: "The camera follows a dashed trail towards the cabin", draw: () => three({ yaw: 6, pitch: 30, zoom: 73, at: [0.5, -0.2, 1.2] }, 0.5, (s) => { s.line(TRAIL.map((p) => [...p, 0.05])); s.camera(-1.2, -1.3, 0.1, { size: 1.15 }); }) },
    { alt: "The trail with four numbered stops and a caption card", draw: () => { const s = valley({ yaw: -14, pitch: 26, zoom: 90, at: [0.9, 0.2, 1.4], cx: 590 }); s.line(TRAIL.map((p) => [...p, 0.05])); [[-1.2, -1.3], [0.9, 0.9], [2.6, -2.7], [3.2, 0.5]].forEach(([x, y], i) => s.pin(x, y, 0.05, [2, 3, 1, 4][i], { size: 1.1 })); return picture(s.svg() + card(48, 470, 280, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the valley and a headline", draw: () => picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, sky(PAGE.x, PAGE.y, PAGE.w, 440) + valley(flatCam(0, 74, 544, 312), { board: false, walker: [0.6, -2.4] }).svg()) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same picture with a red frame zooming in on the cabin", draw: () => picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, sky(PAGE.x, PAGE.y, PAGE.w, 440) + valley(flatCam(0, 74, 544, 312), { board: false, walker: [0.6, -2.4] }).svg() + `<path d="M${PAGE.x} ${PAGE.y}h${PAGE.w}v440h-${PAGE.w}ZM650 160v200h260V160Z" fill="#fffdf8" opacity=".55" fill-rule="evenodd"/>`) + `<rect x="650" y="160" width="260" height="200" rx="12" fill="none" stroke="${C.red}" stroke-width="7"/>` + card(184, 420, 300, 3) + bars(184, 616, [640, 600, 420])) + scroll(0.5)) },
    { alt: "A flat map of the valley with the trail and three numbered stops", draw: () => { const s = scene({ yaw: 0, pitch: 90, zoom: 58, at: [0.6, 0.4, 0], cx: 544, cy: 262 }); s.flat([[-9, -9], [9, -9], [9, 9], [-9, 9]], "#e4e6c4"); s.band([[-2.6, 6], [-2.3, 2], [-3.2, 0], [-2.7, -2], [-3.7, -6]], 0.8, C.water); s.band(TRAIL, 0.42, "#f7e8c6"); s.mountain(-3.4, 3.3, 1.7, 3.0, C.mint, { turn: 0.2 }); s.mountain(0, 3.5, 2.1, 4.1, "#74aaa6", { turn: 1 }); s.mountain(3.6, 3.2, 1.7, 2.8, C.sand, { turn: 0.7, snow: false }); s.house(3.2, 1.5, { w: 1.7, d: 1.3 }); s.line(TRAIL.map((p) => [...p, 0.05]), C.red, { w: 7 }); [[4.6, -3.0, 1], [-1.2, -1.3, 2], [2.6, 0.9, 3]].forEach(([x, y, n]) => s.pin(x, y, 0, n)); return picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, s.svg()) + rrect(184, 512, 300, 22, 8, C.ink) + bars(184, 556, [700, 660, 690, 480])) + scroll(1)); } },
  ],
};
