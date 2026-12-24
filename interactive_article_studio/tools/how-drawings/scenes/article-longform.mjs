import { scene, C, picture, page, PAGE, windowed, sky, scroll, bars, rrect, mix } from "../kit.mjs";
const group = (x, y, z = 0.1, b = 0) => { let i = 0; return (o = {}) => ({ sortAt: [x, y, z], bias: b - 0.004 * i++, ...o }); };
const poly = (s, q, color, o) => s.add(`<polygon points="${q.map((p) => s.P(p).map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="${color}"/>`, o.sortAt, o);
const front = (s, x, y, w, z, h, c, o) => poly(s, [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y, z + h], [x - w / 2, y, z + h]], c, o);
const tint = (night) => (x, t = 0.45) => night ? mix(x, "#22364a", t) : x;
// kit objects standing higher than the ground (on the deck, on the bank): the same scene shifted up by z
const raised = (s, z, draw) => { const a = s.cam.at, t = scene({ ...s.cam, at: [a[0], a[1], a[2] - z] }); draw(t); return t.svg(); };

// the ferry: red hull, open car deck, white wheelhouse with the ferryman at the window. x = its middle
function ferry(s, x, c, o = {}) {
  const y = -0.7, D = 0.36, g = group(x, y, 0.6), rail = (yy) => { for (let u = -1.5; u <= 1.51; u += 0.5) s.box(x + u, yy, D, 0.04, 0.04, 0.3, c(C.white), g()); s.box(x, yy, D + 0.28, 3.06, 0.04, 0.05, c(C.white), g()); };
  s.shade(x, y - 0.12, 2.05, 0.9, { opacity: 0.24 });
  s.prism([[-1.55, -0.75], [1.55, -0.75], [1.8, -0.5], [1.8, 0.5], [1.55, 0.75], [-1.55, 0.75], [-1.8, 0.5], [-1.8, -0.5]].map(([a, b]) => [x + a, y + b]), 0, D, c(C.red, 0.35), g({ top: c("#c9c2b4") }));
  front(s, x, y - 0.755, 3.1, D - 0.1, 0.06, c(C.white), g());
  // ramps: up while under way, the shore side down at the landing
  [-1, 1].forEach((d) => { const down = o.moored && d < 0, a = x + d * 1.78, b = x + d * (down ? 2.3 : 2.14), z = down ? 0.17 : 0.74, q = (h) => [[a, y - 0.48, D - h], [b, y - 0.48, z - h], [b, y + 0.48, z - h], [a, y + 0.48, D - h]]; poly(s, q(0), c(C.stone), g()); poly(s, [[a, y - 0.48, D - 0.07], [b, y - 0.48, z - 0.07], [b, y - 0.48, z], [a, y - 0.48, D]], down ? c("#8d877b") : c(C.ink, 0.2), g()); });
  rail(y + 0.7);
  // cabin and wheelhouse
  const hx = x + 0.1, hy = y + 0.34, glass = o.lit ? "#ffd56b" : C.sky;
  s.box(hx, hy, D, 1.15, 0.6, 0.66, c(C.cream, 0.3), g()); [-0.36, 0.36].forEach((u) => front(s, hx + u, hy - 0.305, 0.24, D + 0.28, 0.24, glass, g())); front(s, hx, hy - 0.305, 0.24, D, 0.52, c(C.teal), g());
  s.box(hx, hy, D + 0.66, 1.3, 0.72, 0.07, c(C.white), g());
  s.box(hx, hy, D + 0.73, 0.92, 0.5, 0.66, c(C.cream, 0.3), g()); front(s, hx, hy - 0.255, 0.8, D + 0.95, 0.38, glass, g());
  s.add(raised(s, D + 0.78, (t) => t.person(hx - 0.1, hy - 0.27, c(C.navy, 0.2), { s: 0.6, skin: c("#c98f66", 0.2) })), [x, y, 0.6], g());
  front(s, hx, hy - 0.29, 0.94, D + 0.73, 0.24, c(C.cream, 0.3), g()); [-0.44, 0.2, 0.44].forEach((u) => front(s, hx + u, hy - 0.29, 0.05, D + 0.95, 0.42, c(C.cream, 0.3), g()));
  s.box(hx, hy, D + 1.38, 1.1, 0.68, 0.09, c(C.red, 0.35), g()); s.cyl(hx - 0.3, hy, D + 1.47, 0.025, 0.6, c(C.ink, 0.1), g({ n: 8 }));
  const p = s.P([hx - 0.3, hy, D + 2.05]), k = s.scale / 62; s.add(`<path transform="translate(${p[0].toFixed(1)} ${p[1].toFixed(1)}) scale(${k.toFixed(2)})" d="M0 0h24l-7 7 7 7H0Z" fill="${c(C.ochre)}"/>`, [x, y, 0.6], g());
  // on deck: two cars and the deckhand, or nothing on the last crossing
  if (!o.moored) s.add(raised(s, D, (t) => { t.car(x - 1.02, y - 0.12, { s: 0.78, color: C.teal }); t.car(x + 1.18, y - 0.12, { s: 0.78, color: C.ochre }); t.person(x + 0.36, y - 0.36, C.coral, { s: 0.72 }); }), [x, y, 0.6], g());
  rail(y - 0.7);
}
const bike = `<g fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="-14" cy="-10" r="10"/><circle cx="16" cy="-10" r="10"/><path d="M-14-10-6-26H10L0-10H-14M0-10-8-30h-5M16-10 9-32h6"/></g>`;
// the one scene: a river with the village landing on the left, the gravel landing on the right and the ferry between them
function river(cam, night) {
  const s = scene(cam), c = tint(night), G = c("#a9c08a"), B = 0.3;
  s.flat([[-40, -14], [40, -14], [40, 9], [-40, 9]], c("#6fb2bb"));
  [[-7, 10.4, 3.2, 1.3, "#86a98a"], [-2.6, 12.4, 3.8, 0.9, C.mint], [2.4, 10.7, 3.6, 1.2, "#86a98a"], [7.4, 12.2, 3.6, 0.9, C.mint]].forEach(([x, y, r, h, k], i) => s.mountain(x, y, r, h, c(k), { snow: false, turn: i }));
  s.flat([[-40, 7.6], [40, 7.6], [40, 11.2], [-40, 11.2]], c("#93b184"));
  [[-1.9, -2.2], [0.8, -2.9], [2.6, -1.9], [-0.6, 1.6], [1.6, 2.6], [0.2, 4.4], [-2.5, -3.6]].forEach(([x, y]) => s.flat([[x, y], [x + 0.9, y], [x + 0.9, y + 0.07], [x, y + 0.07]], c("#b9dedd")));
  s.prism([[-14, -14], [-4.2, -14], [-3.5, -3], [-3.3, 1], [-2.6, 4], [-1.6, 8], [-14, 8]], 0, B, G, { side: c("#b7a688"), layer: 0.3 });
  s.prism([[14, -14], [4.9, -14], [4.2, -3], [3.9, 1], [3, 4], [2.2, 8], [14, 8]], 0, B, G, { side: c("#b7a688"), layer: 0.3 });
  // landings: stone ramp below the village, gravel on the far side
  [[-1, C.stone, -2.9, -3.45], [1, "#e0cfa6", 3.6, 4.05]].forEach(([d, k, x, e]) => { const o = { layer: 0.38 }, a = x + d * 1.5, g = { sortAt: [0, 0, 0], ...o }; poly(s, [[x, -1.35, 0.02], [x, -0.05, 0.02], [a, -0.05, B], [a, -1.35, B]], c(k), g); poly(s, [[x, -1.35, 0.02], [e, -1.35, 0.02 + (Math.abs(e - x) / 1.5) * 0.28], [e, -1.35, 0]], c("#a8967a"), g); poly(s, [[a, -1.35, B], [a, -0.05, B], [a + d * 9, 0.1, B], [a + d * 9, -1.2, B]], c(k), g); });
  // village and far bank
  const bank = (x, y, draw) => s.add(raised(s, B, draw), [x, y, B]);
  s.house(-4.4, 1.5, { z: B, w: 1.35, d: 1.1, h: 0.85, roofH: 0.6, wall: c(C.cream), roof: c(C.red, 0.35), lit: night });
  s.house(-6, 1.7, { z: B, w: 1.3, d: 1.1, h: 0.95, roofH: 0.65, wall: c(C.sand), roof: c("#5b6f7a"), doorColor: c(C.teal), lit: night });
  s.house(-3.9, 4, { z: B, w: 1.2, d: 1, h: 0.8, roofH: 0.55, wall: c(C.cream), roof: c(C.ochre), lit: night });
  [[-5.3, 3.6, 1.15, 1], [-2.9, 5.4, 0.9, 0], [4.7, 2.2, 1.25, 1], [5.7, 1.3, 1.1, 0], [4, 4.6, 1, 0], [6.2, 3.4, 1.3, 1]].forEach(([x, y, k, a]) => s.tree(x, y, k, c(a ? C.pine : C.green), { z: B }));
  s.bush(-3.5, 1, 0.55, c(C.green), { z: B }); s.bush(4.5, 0.65, 0.6, c(C.green), { z: B });
  bank(-3.75, 0.2, (t) => t.lamp(-3.75, 0.2, { s: 0.95 }));
  if (!night) { bank(-4.9, -0.6, (t) => t.car(-5.3, -0.7, { s: 0.85, color: C.cream })); s.person(-4.15, -0.35, C.teal, { z: B, s: 0.95 }); s.person(5.05, -0.35, C.coral, { z: B, s: 0.95 }); s.sprite([5.55, -0.5, B], bike, { size: 0.85 }); }
  else [[-3.75, "#ffe2a0", 0.16], [-1.35, "#ffd56b", 0.5]].forEach(([x, k, w]) => [0, 1, 2, 3].forEach((i) => s.flat([[x - w / 2, -1.9 - i * 0.42], [x + w / 2, -1.9 - i * 0.42], [x + w / 2, -1.76 - i * 0.42], [x - w / 2, -1.76 - i * 0.42]].map(([a, b]) => [a + (i % 2) * 0.08 + 0.3, b]), k, { opacity: 0.6 - i * 0.12, layer: 0.45 })));
  if (!night) [[-2.35, -1.15, 0.9], [-2.6, -0.5, 1.1], [-2.3, 0.05, 0.8]].forEach(([x, y, w]) => s.flat([[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + 0.07], [x - w / 2, y + 0.07]], "#dff0ee", { layer: 0.45 }));
  ferry(s, night ? -1.45 : 0.35, c, { moored: night, lit: night });
  return s;
}
const cloud = (x, y, k) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${Math.max(0.6, k).toFixed(2)})" fill="#fffdf8" opacity=".85"><rect x="-70" y="-14" width="150" height="28" rx="14"/><circle cx="-18" cy="-16" r="24"/><circle cx="22" cy="-12" r="18"/></g>`;
const day = (x, top, w, h, r, zoom, ax, v) => windowed(x, top, w, h, r, sky(x, top, w, h, C.sky, "#f6e3cc") + cloud(x + w * 0.24, top + h * 0.13, w / 820) + river({ yaw: 0, pitch: 13, zoom, at: [ax, 0, 0.8], cx: x + w / 2, cy: top + h * v }).svg());
const note = (y, on) => `<g filter="url(#card)">${rrect(560, y, 346, 176, 14, "#fffdf8")}</g>` + rrect(586, y + 26, 160, 15, 7, on ? C.red : "#b9b0a0") + bars(586, y + 62, [294, 270, 288, 180], { gap: 26 });
export default { "2d": [
  { alt: "An article page with a big picture of a small red car ferry crossing a river between two landings, and the opening text below", draw: () => picture(page(day(PAGE.x, PAGE.y, PAGE.w, 420, 20, 68, 0.1, 0.65) + rrect(184, 496, 460, 28, 10, C.ink) + rrect(184, 552, 74, 74, 8, C.red) + bars(280, 556, [610, 580, 600], { gap: 28 }) + bars(184, 646, [700, 640], { gap: 28 })) + scroll(0)) },
  { alt: "The picture of the ferry and its ferryman stays on the left while text cards scroll past on the right", draw: () => picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 648, 20, rrect(PAGE.x, PAGE.y, PAGE.w, 648, 0, "#f3ead8") + day(164, 76, 370, 576, 14, 77, 0.35, 0.65) + note(-20) + note(236, true) + note(492)) + `<path d="M930 420V330m-15 17 15-17 15 17" fill="none" stroke="${C.red}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`) + scroll(0.5)) },
  { alt: "A page with large quotation marks above the quote, then the empty ferry moored at the village landing in the evening", draw: () => {
    const q = (x) => `<path transform="translate(${x} 78)" d="M58 0C22 10 0 40 0 76c0 26 16 42 38 42 20 0 35-15 35-34S59 51 41 51c-4 0-7 0-9 1 3-16 14-29 32-37Z" fill="${C.red}"/>`;
    return picture(page(q(196) + q(284) + [560, 520, 330].map((w, i) => rrect(196, 222 + i * 34, w, 18, 9, C.ink)).join("") + rrect(196, 332, 150, 11, 5, "#b9b0a0") + windowed(PAGE.x, 372, PAGE.w, 316, 0, sky(PAGE.x, 372, PAGE.w, 316, "#2a4056", "#d08d78") + [[190, 392], [330, 410], [470, 388], [640, 404], [790, 390], [905, 412]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#fff" opacity=".8"/>`).join("") + river({ yaw: 0, pitch: 13, zoom: 66, at: [-0.5, 0, 0.8], cx: 544, cy: 372 + 316 * 0.68 }, true).svg())) + scroll(1)); } },
] };
