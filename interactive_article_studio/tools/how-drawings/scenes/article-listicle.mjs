import { scene, C, picture, page, PAGE, windowed, sky, scroll, bars, rrect, num, hand, light, dark } from "../kit.mjs";
// the one scene: a bicycle and its rider in a street; and the four numbered cards of the list
function street(cam) {
  const s = scene(cam);
  s.flat([[-40, -14], [40, -14], [40, 9], [-40, 9]], "#cfd9a8"); s.flat([[-40, -1.5], [40, -1.5], [40, 0.9], [-40, 0.9]], "#c9c2b4"); s.flat([[-40, -0.95], [40, -0.95], [40, -0.86], [-40, -0.86]], "#fffdf8");
  s.house(-4.7, 2.6, { w: 1.9, d: 1.3 }); s.tower(-2.3, 3, 1.5, 1.2, 2.9, C.coral); s.house(3.0, 2.6, { w: 1.9, d: 1.3, roof: C.teal }); s.tower(5.2, 3, 1.5, 1.2, 2.5, C.mint);
  s.tree(-3.45, 1.7, 1); s.tree(1.3, 2.2, 1.15, C.green); s.tree(4.2, 1.6, 0.95); s.tree(-6.2, 1.8, 1.1, C.green); s.tree(6.4, 1.7, 1); s.lamp(-1.2, 1.3, { s: 1.35 }); s.bench(2.6, 1.3);
  s.person(-0.95, 0.15, C.teal, { s: 1.9 });
  bike(s, 0.45, -0.25, 1.25);
  return s;
}
function bike(s, x, y, k) {
  const p = (a, b) => [x + a * k, y, b * k], ln = (q, c, w, b = 0) => s.add(`<polyline points="${q.map((v) => s.P(p(...v)).map((n) => n.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${c}" stroke-width="${(w * k * s.scale / 100).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`, [x, y, 0], { bias: -0.4 - b });
  s.shade(x, y, 1.1 * k, 0.16 * k);
  const ring = (cx, r) => [...Array(33).keys()].map((i) => [cx + r * Math.cos(i / 16 * Math.PI), 0.36 + r * Math.sin(i / 16 * Math.PI)]);
  [-0.58, 0.58].forEach((c) => { for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI; ln([[c - 0.33 * Math.cos(a), 0.36 - 0.33 * Math.sin(a)], [c + 0.33 * Math.cos(a), 0.36 + 0.33 * Math.sin(a)]], "#8d877b", 1.2); } ln(ring(c, 0.33), C.ink, 6.5, 0.01); });
  ln([[-0.58, 0.36], [-0.08, 0.34], [-0.22, 0.86], [-0.58, 0.36]], C.red, 6.5, 0.02); ln([[-0.08, 0.34], [0.42, 0.8], [-0.2, 0.8]], C.red, 6.5, 0.02); ln([[0.58, 0.36], [0.38, 0.98]], C.red, 6.5, 0.02);
  ln([[0.38, 0.98], [0.52, 1.02], [0.56, 0.94]], C.ink, 6, 0.03); ln([[-0.22, 0.86], [-0.24, 0.95]], C.ink, 5, 0.03); ln([[-0.36, 0.97], [-0.12, 0.96]], C.ink, 10, 0.04); ln(ring(-0.08, 0.09).map(([a, b]) => [a, b - 0.02]), C.ink, 4, 0.04); ln([[-0.18, 0.24], [0.02, 0.44]], C.ink, 4, 0.04);
}
// the pictures on the cards, 80 x 80 around 0,0
const ICON = [
  `<rect x="-32" y="-28" width="64" height="58" rx="8" fill="#fffdf8" stroke="${C.ink}" stroke-width="4"/><path d="M-32-12V-20a8 8 0 0 1 8-8H24a8 8 0 0 1 8 8V-12Z" fill="${C.ink}"/><path d="M-16-36V-24M16-36V-24" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/>` + [0, 1, 2, 3, 4, 5].map((i) => `<rect x="${-23 + (i % 3) * 17}" y="${-4 + (i > 2) * 16}" width="11" height="10" rx="2" fill="${i === 1 ? C.red : "#cfc7b8"}"/>`).join(""),
  `<path d="M-36-22-12-32 12-22 36-32V24L12 34-12 24-36 34Z" fill="#dfe3bd" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/><path d="M-12-32V24M12-22V34" stroke="${C.ink}" stroke-width="2" opacity=".35"/><path d="M-26 20C-10 4-6 22 4 8S14-2 20-6" fill="none" stroke="${C.red}" stroke-width="5" stroke-dasharray="7 7" stroke-linecap="round"/><circle cx="22" cy="-10" r="7" fill="${C.red}"/>`,
  [-90, -45, 0, -135, -180].map((a) => `<path d="M0-31V-41" transform="translate(0 -4) rotate(${a + 90})" stroke="${C.ochre}" stroke-width="6" stroke-linecap="round"/>`).join("") + `<path d="M-8 18H8V32H-8Z" fill="${C.ink}"/><rect x="-22" y="29" width="44" height="10" rx="5" fill="${C.ink}"/><circle cy="-4" r="25" fill="${C.ink}"/><circle cy="-4" r="17" fill="#ffd56b"/><path d="M-9-7a10 10 0 0 1 8-7" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`,
  `<path d="M-18-4V-16a18 18 0 0 1 36 0V-4" fill="none" stroke="${C.ink}" stroke-width="8"/><rect x="-28" y="-6" width="56" height="42" rx="8" fill="${C.ochre}" stroke="${C.ink}" stroke-width="4"/><circle cy="11" r="6" fill="${C.ink}"/><path d="M0 12V23" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/>`,
];
const COL = [C.teal, C.ochre, C.coral, C.green];
const shadow = 'filter="url(#card)"';
const icon = (x, y, i, k) => `<g transform="translate(${x} ${y}) scale(${k})">${ICON[i]}</g>`;
// numbered card number i (0–3): colour block with the number, picture, two or three lines
function listCard(x, y, w, h, i, o = {}) {
  const b = h * 0.86, tx = x + b + h * 1.02, tw = w - (tx - x) - 26 - (o.room || 0);
  return `<g ${o.tilt ? `transform="rotate(${o.tilt} ${x + w / 2} ${y + h / 2})"` : ""}><g ${shadow}>${rrect(x, y, w, h, 14, "#ffffff")}</g><path d="M${x + b} ${y}H${x + 14}a14 14 0 0 0-14 14v${h - 28}a14 14 0 0 0 14 14h${b - 14}Z" fill="${COL[i]}"/>` + num(x + b / 2, y + h / 2, i + 1, "#fff", h * 0.56) + icon(x + b + h * 0.5, y + h / 2, i, h / 108) + rrect(tx, y + h * 0.24, tw * 0.62, h * 0.13, h * 0.06, C.ink) + bars(tx, y + h * 0.5, h > 90 ? [tw, tw * 0.8] : [tw * 0.9], { gap: h * 0.2, h: h * 0.09 }) + "</g>";
}
// the same card, small and upright: number on top, picture below
const mini = (x, y, w, i) => `<g ${shadow}>${rrect(x, y, w, 190, 14, "#ffffff")}</g><path d="M${x} ${y + 62}V${y + 14}a14 14 0 0 1 14-14H${x + w - 14}a14 14 0 0 1 14 14v48Z" fill="${COL[i]}"/>` + num(x + w / 2, y + 31, i + 1, "#fff", 42) + icon(x + w / 2, y + 116, i, 1.05);
const pic = (h, cam) => windowed(PAGE.x, PAGE.y, PAGE.w, h, 20, sky(PAGE.x, PAGE.y, PAGE.w, h) + street({ yaw: 0, pitch: 13, cx: 544, ...cam }).svg());
const box = (x, y, on) => rrect(x, y, 46, 46, 10, on ? C.red : "#fffdf8", `stroke="${on ? C.red : "#9a958b"}" stroke-width="4"`) + (on ? `<path d="M${x + 11} ${y + 24}l9 10 16-21" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` : "");
const speed = (x, y, dir) => [36, 54, 36].map((w, i) => rrect(dir > 0 ? x : x - w, y + i * 26, w, 7, 3, C.red, 'opacity=".75"')).join("");
export default {
  "2d": [
    { alt: "An article page with a rider and a bicycle, a headline, and the four numbered cards of the list below it", draw: () => picture(page(pic(340, { zoom: 84, at: [0, 0, 1.5], cy: 222 }) + rrect(184, 404, 560, 30, 10, C.ink) + rrect(184, 448, 360, 30, 10, C.ink) + [0, 1, 2, 3].map((i) => mini(184 + i * 184, 506, 168, i)).join("")) + scroll(0)) },
    { alt: "The numbered cards slide in one after another from the left and the right", draw: () => picture(page(rrect(184, 76, 300, 24, 8, C.ink)) + listCard(184, 126, 720, 118, 0) + listCard(184, 262, 720, 118, 1) + listCard(240, 398, 720, 118, 2, { tilt: 1.5 }) + speed(976, 432, 1) + listCard(92, 542, 720, 118, 3, { tilt: -1.5 }) + speed(76, 580, -1) + scroll(0.5)) },
    { alt: "The same four cards as a checklist: all are ticked, and a hand has just ticked the last one", draw: () => picture(page(pic(170, { zoom: 66, at: [0, 0, 1.05], cy: 126 }) + rrect(184, 232, 300, 24, 8, C.ink) + [0, 1, 2, 3].map((i) => box(184, 292 + i * 88, i < 4) + listCard(252, 276 + i * 88, 652, 80, i)).join("") + hand(214, 586, { s: 0.7 })) + scroll(1)) },
  ],
};
