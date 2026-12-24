import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, slider, light, dark } from "../kit.mjs";
import { group, patch, ground } from "./architecture-tour.mjs"; // building helpers

/* ── the one scene: a car park between two brick shops; the plan puts a five-storey building on it ── */
const X0 = -1.95, X1 = 1.95, Y0 = -1.2, Y1 = 1.4, H = 3.9, ALLOWED = 2.83; // 62 ft and the 45 ft allowed today
function shop(s, x, aw) {
  group(s, [x, 0.1, 0.5], (g) => {
    const w = 2.3, d = 2.5, h = 1.6, y = 0.1, yf = y - d / 2;
    g.shade(x, y, w * 0.7, d * 0.7); g.box(x, y, 0, w, d, h, C.coral, { layer: 1 }); g.box(x, y, h, w + 0.1, d + 0.1, 0.1, C.cream, { layer: 2 });
    const f = (u, v, a, b, c, l = 3) => patch(g, [[x + u - a / 2, yf - 0.01, v], [x + u + a / 2, yf - 0.01, v], [x + u + a / 2, yf - 0.01, v + b], [x + u - a / 2, yf - 0.01, v + b]], c, l);
    [-0.7, 0, 0.7].forEach((u) => { f(u, 1.0, 0.42, 0.42, C.cream); f(u, 1.04, 0.34, 0.34, C.sky, 3.1); });
    f(0.3, 0.12, 1.35, 0.5, C.cream); f(0.3, 0.16, 1.27, 0.42, C.sky, 3.1); f(-0.75, 0, 0.36, 0.64, dark(aw, 0.25));
    const side = Math.sin((s.cam.yaw || 0) * Math.PI / 180), sx = side > 0 ? x - w / 2 - 0.01 : x + w / 2 + 0.01; if (Math.abs(side) > 0.05) [-0.7, 0, 0.7].forEach((v) => patch(g, [[sx, y + v - 0.18, 1.02], [sx, y + v + 0.18, 1.02], [sx, y + v + 0.18, 1.4], [sx, y + v - 0.18, 1.4]], C.sky, 3));
    g.mesh([[x - w / 2, yf, 0.86], [x + w / 2, yf, 0.86], [x + w / 2, yf - 0.34, 0.66], [x - w / 2, yf - 0.34, 0.66], [x - w / 2, yf, 0.66], [x + w / 2, yf, 0.66]], [[0, 1, 2, 3], [0, 3, 4], [1, 2, 5]], aw, { layer: 4 });
  });
}
function plan(s) {
  const x = 0, y = (Y0 + Y1) / 2, w = X1 - X0, d = Y1 - Y0, sl = Math.sin((s.cam.yaw || 0) * Math.PI / 180) > 0;
  s.shade(x, y, w * 0.72, d * 0.8);
  group(s, [x, y, 0.8], (g) => {
    const F = H / 5, f = (u, v, a, b, c, l) => patch(g, [[u - a / 2, Y0 - 0.01, v], [u + a / 2, Y0 - 0.01, v], [u + a / 2, Y0 - 0.01, v + b], [u - a / 2, Y0 - 0.01, v + b]], c, l);
    g.box(x, y, 0, w, d, H - 0.12, "#fbf4e4", { layer: 1 }); g.box(x, y, H - 0.12, w + 0.12, d + 0.12, 0.12, C.teal, { layer: 2 }); g.box(0.5, y + 0.3, H, 0.9, 0.8, 0.22, C.stone, { layer: 2.1 });
    f(0, 0, w, F - 0.06, C.teal, 3); for (let i = 0; i < 5; i++) if (i !== 2) f(-1.56 + i * 0.78, 0.1, 0.62, 0.5, C.sky, 3.1); f(0, 0, 0.5, 0.62, C.cream, 3.1); f(0, 0, 0.4, 0.57, C.navy, 3.2);
    for (let k = 1; k < 5; k++) for (let i = 0; i < 5; i++) { const u = -1.56 + i * 0.78, v = k * F; f(u, v + 0.12, 0.42, 0.5, C.sky, 3); f(u, v + 0.12, 0.03, 0.5, "#fbf4e4", 3.1); if (i % 2 === 0) g.box(u, Y0 - 0.12, v + 0.06, 0.6, 0.24, 0.2, C.ochre, { layer: 4 + k * 0.1 }); }
    const sx = sl ? X0 - 0.01 : X1 + 0.01; if (Math.abs(s.cam.yaw) > 3) for (let k = 0; k < 5; k++) for (let i = 0; i < 3; i++) { const v = y + (i - 1) * 0.8; patch(g, [[sx, v - 0.2, k * F + 0.14], [sx, v + 0.2, k * F + 0.14], [sx, v + 0.2, k * F + 0.6], [sx, v - 0.2, k * F + 0.6]], C.sky, 3); }
  });
}
function site(cam, o = {}) {
  const s = scene(cam), on = (x) => !o.half || x * o.half > -0.8, far = o.board === false, X = far ? Math.min(40, 5 / Math.abs(Math.sin((cam.yaw || 0) * Math.PI / 180) || 0.01)) : 5.5;
  if (!far) s.board(11, 9, "#dfe3bd"); else ground(s, "#cfd9a8");
  s.flat([[-X, -4], [X, -4], [X, -2.35], [-X, -2.35]], "#a9a498"); for (let x = far ? -12.1 : -5.1; x < (far ? 12 : 5); x += 1.3) s.flat([[x, -3.22], [x + 0.65, -3.22], [x + 0.65, -3.12], [x, -3.12]], C.cream, { layer: 0.21 });
  s.flat([[-X, -2.35], [X, -2.35], [X, -1.45], [-X, -1.45]], "#f3dfba");
  [-4.7, -3.1, -1.4, 0.2, 1.8, 3.4, 4.8].forEach((x, i) => on(x) && s.tree(x, 3 + (i % 2) * 0.6, 1.0 + (i % 3) * 0.1, i % 2 ? C.pine : C.green));
  if (on(-3)) shop(s, -3.55, C.teal); if (on(3)) shop(s, 3.55, C.ochre);
  if (o.plan) { plan(s); [-1.7, 1.7].forEach((x) => s.bush(x, -1.85, 0.6)); }
  else {
    s.flat([[-2.2, -1.45], [2.2, -1.45], [2.2, 1.7], [-2.2, 1.7]], "#bdb7aa"); [-1.75, -0.85, 0.05, 0.95, 1.85].forEach((x) => s.flat([[x - 0.03, 0], [x + 0.03, 0], [x + 0.03, 1.55], [x - 0.03, 1.55]], C.white, { layer: 0.22 }));
    s.car(-0.4, 0.75, { rot: 90, color: C.teal }); s.car(0.5, 0.75, { rot: 90, color: C.cream }); s.car(1.4, 0.75, { rot: 90, color: C.navy });
    s.sign(-1.5, -1.1, 0.95, 0.7, { z: 0.45, svg: rrect(12, 12, 71, 14, 4, C.red) + bars(12, 36, [66, 50], { gap: 14, h: 7 }) });
  }
  s.lamp(-2.35, -1.9, { s: 0.85 }); s.lamp(2.35, -1.9, { s: 0.85 });
  if (o.street) { s.car(-3.6, -2.75, { color: C.navy }); s.person(0.9, -1.9, C.coral, { s: 0.75 }); }
  return s;
}
// red height mark beside the building and the teal line of the height allowed today
function heights(s) {
  const x = X0 - 0.22, y = Y0 - 0.1, l = (p, c, o) => s.line(p, c, { straight: true, solid: true, layer: 2, ...o });
  l([[x, y, 0.02], [x, y, H]], C.red, { w: 8 }); [0.02, H].forEach((z) => l([[x - 0.2, y, z], [x + 0.2, y, z]], C.red, { w: 8 }));
  const t = Y0 - 0.02; l([[X0 - 0.45, t, ALLOWED], [X1 + 0.35, t, ALLOWED]], C.navy, { w: 6, solid: false, dash: "16 12" });
}
const bubble = (c, w, inner = "") => `<g filter="url(#card)"><path d="M0 0l-6-24H${-w / 2 + 12}a12 12 0 0 1-12-12v-38a12 12 0 0 1 12-12H${w / 2 - 12}a12 12 0 0 1 12 12v38a12 12 0 0 1-12 12H16Z" fill="${c}"/></g>` + inner;
const say = (c, w, t) => bubble(c, w, bars(-w / 2 + 16, -72, [w - 32, (w - 32) * 0.6], { gap: 20, h: 9, color: t }));
function meeting(s, k = 1) { // residents at the notice board in front of the site
  s.sign(0.15, -1.75, 1.15, 0.8, { z: 0.5, svg: rrect(14, 12, 87, 16, 4, C.red) + bars(14, 38, [84, 70, 50], { gap: 14, h: 7 }) });
  [[-1.45, -2.05, C.coral], [-0.95, -2.25, C.teal], [1.25, -2.0, C.ochre], [1.8, -2.25, C.green], [0.72, -2.3, C.navy], [-0.45, -2.3, C.ochre]].forEach(([x, y, c]) => s.person(x, y, c, { s: 0.85 }));
  s.sprite([-1.45, -2.05, 0.95], say(C.white, 120, "#b9b0a0"), { layer: 3, px: k }); s.sprite([1.8, -2.25, 0.95], say(C.red, 120, "#ffe9dc"), { layer: 3, px: k });
}
const { x: PX, y: PY, w: PW } = PAGE;
const flat = (o = {}) => ({ yaw: 0, pitch: 12, zoom: 78, at: [0, 0, 1.6], cx: 544, cy: 282, ...o });
export default {
  "3d": [
    { alt: "A car park with a planning notice between two brick shops, seen from above by a film camera", draw: () => { const s = site({ yaw: 26, pitch: 33, zoom: 76, at: [0, -0.2, 0.7] }, { street: true }); s.camera(2.6, -3.5, 0, { flip: true, size: 1.1 }); return picture(s.svg() + scroll(0)); } },
    { alt: "The planned five-storey building stands on the same site; a red mark shows its height above the dashed line allowed today", draw: () => { const s = site({ yaw: 16, pitch: 20, zoom: 86, at: [0, -0.3, 1.6] }, { plan: true, street: true }); heights(s); return picture(s.svg() + scroll(0.5)); } },
    { alt: "Residents talk at a notice board in front of the planned building, with a caption card", draw: () => { const s = site({ yaw: -14, pitch: 22, zoom: 97, at: [-0.1, -1, 1.75] }, { plan: true }); meeting(s, 1.15); return picture(s.svg() + card(48, 500, 270, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the car park between two shops and a headline", draw: () => picture(page(windowed(PX, PY, PW, 440, 20, sky(PX, PY, PW, 440) + site(flat(), { board: false, street: true }).svg()) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "A slider on the same picture: the car park today on the left, the planned building on the right", draw: () => picture(page(windowed(PX, PY, PW, 440, 20, sky(PX, PY, PW, 440) + site(flat(), { board: false, half: -1 }).svg() + windowed(544, PY, PW, 440, 0, sky(PX, PY, PW, 440) + site(flat(), { board: false, plan: true, half: 1 }).svg()) + slider(544, PY, 440)) + rrect(184, 512, 300, 22, 8, C.ink) + bars(184, 556, [700, 660, 690, 480])) + scroll(0.5)) },
    { alt: "Space for the big numbers above a closing picture of residents in front of the planned building", nums: ["142 homes", "62 ft", "$48M"], draw: () => { const y = 178, h = 404; const s = site({ yaw: -14, pitch: 13, zoom: 78, at: [0, 0, 1.6], cx: 544, cy: 388 }, { board: false, plan: true }); meeting(s, 0.85); return picture(page(windowed(PX, y, PW, h, 0, sky(PX, y, PW, h) + s.svg()) + bars(184, 612, [640, 420])) + scroll(1)); } },
  ],
};
