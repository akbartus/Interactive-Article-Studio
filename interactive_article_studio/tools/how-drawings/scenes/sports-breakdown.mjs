import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot } from "../kit.mjs";
// 1 unit = 10 m, pitch 105 x 68 m. The five touches of template.js (Marsh, Brandt, Mensah twice, Ferreira) and the ball in the net.
const T = [[-0.6, -0.3], [1.4, 0.6], [3.1, 2.4], [4.62, 1.5], [3.6, -0.2]], NET = [5.55, -0.45];
const ROUTE = [...T, NET];
const HOME = [[-0.85, -0.12], [1.15, 0.85], [4.72, 1.8], [4.62, -0.75], [3.3, 0.1], [4.0, -1.85]]; // white shirts
const AWAY = [[4.6, 0.75], [4.05, 1.55], [4.55, -1.4], [3.5, 1.0], [2.75, -1.2], [2.35, 0.3], [0.7, -0.75]]; // ochre shirts
const KEEPER = [5.02, 0.25];
const GRASS = "#5c9a63", GRASS2 = "#69a86e", HL = 5.25, HW = 3.4;
const football = (s, p, o = {}) => s.sprite(p, `<circle cy="-9" r="9.5" fill="#fff" stroke="${C.ink}" stroke-width="1.4"/><path d="M0-13.2 4-10.3 2.5-5.6h-5L-4-10.3Z" fill="${C.ink}"/><path d="M0-13.2V-18M4-10.3l4.6-1.6M2.5-5.6 5.4-1.7M-2.5-5.6-5.4-1.7M-4-10.3l-4.6-1.6" stroke="${C.ink}" stroke-width="1.6"/>`, { layer: 1, bias: -0.3, ...o });
function goal(s, side) {
  const x = side * HL, b = side * (HL + 0.6), w = 1, h = 0.95, hb = 0.5, at = [side * (HL + 0.3), 0, 0.3], z = s.scale;
  const ln = (a, c, wd, op) => { const p = s.P(a), q = s.P(c); return `<path d="M${p.map((n) => n.toFixed(1)).join(" ")} ${q.map((n) => n.toFixed(1)).join(" ")}" stroke="#fff" stroke-width="${wd.toFixed(1)}" stroke-linecap="round" opacity="${op}"/>`; };
  let net = ""; const t = z * 0.014, n = 12;
  for (let i = 0; i <= n; i++) { const y = -w + 2 * w * i / n; net += ln([x, y, h], [b, y, hb], t, 0.75) + ln([b, y, hb], [b, y, 0], t, 0.75); }
  for (let i = 1; i <= 4; i++) { const k = i / 4, xx = x + (b - x) * k, zz = h + (hb - h) * k; net += ln([xx, -w, zz], [xx, w, zz], t, 0.75); for (const y of [-w, w]) net += ln([xx, y, zz], [xx, y, 0], t, 0.75); }
  for (let i = 0; i < 3; i++) { const zz = hb * i / 3; net += ln([b, -w, zz], [b, w, zz], t, 0.75); for (const y of [-w, w]) net += ln([x, y, zz], [b, y, zz], t, 0.75); }
  s.add(net, at, { bias: s.view === "behind" ? -1.2 : 0 });
  for (const y of [-w, w]) s.cyl(x, y, 0, 0.045, h, C.white, { n: 10 });
  s.box(x, 0, h - 0.04, 0.09, 2 * w + 0.09, 0.09, C.white, { bias: s.view === "behind" ? -0.3 : 0 });
}
// the one scene: pitch, two goals, 14 players, the ball's route
function match(cam, o = {}) {
  const s = scene(cam), Z = s.scale; s.view = o.view;
  if (o.board !== false) s.board(12.7, 8, "#dfe3bd"); else { const a = -(cam.yaw || 0) * Math.PI / 180, far = o.far ?? 60; s.flat([[-60, -60], [60, -60], [60, far], [-60, far]].map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]), "#cfd9a8"); }
  for (let i = 0; i < 10; i++) s.flat([[-HL + i * 1.05, -HW], [-HL + (i + 1) * 1.05, -HW], [-HL + (i + 1) * 1.05, HW], [-HL + i * 1.05, HW]], i % 2 ? GRASS : GRASS2, { stroke: i % 2 ? GRASS : GRASS2, sw: 1 });
  const mark = (p) => s.line(p.map((q) => [...q, 0]), "#f7f6ea", { solid: true, straight: true, w: Math.max(1.6, Z * 0.045), layer: 0.3 });
  const arc = (x, y, r, a, b) => [...Array(41).keys()].map((i) => { const t = (a + (b - a) * i / 40) * Math.PI / 180; return [x + r * Math.cos(t), y + r * Math.sin(t)]; });
  mark([[-HL, -HW], [HL, -HW], [HL, HW], [-HL, HW], [-HL, -HW]]); mark([[0, -HW], [0, HW]]); mark(arc(0, 0, 0.915, 0, 360));
  for (const e of [-1, 1]) { mark([[e * HL, -2.2], [e * 3.6, -2.2], [e * 3.6, 2.2], [e * HL, 2.2]]); mark([[e * HL, -1.35], [e * 4.6, -1.35], [e * 4.6, 1.35], [e * HL, 1.35]]); mark(arc(e * 4.15, 0, 0.915, e > 0 ? 127 : -53, e > 0 ? 233 : 53)); }
  if (!o.small) { goal(s, -1); goal(s, 1); }
  // seen from straight above a player is a shirt-coloured disc with the head on it
  const player = o.flat ? (x, y, c) => s.sprite([x, y, 0], o.small ? `<circle r="20" fill="${c}"/>` : `<circle r="14" fill="${c}" stroke="${C.ink}" stroke-width="1.6"/><circle r="6.5" fill="#c98f66"/>`) : (x, y, c) => s.person(x, y, c, { s: 0.78 });
  HOME.forEach(([x, y]) => player(x, y, "#fbfaf5")); AWAY.forEach(([x, y]) => player(x, y, C.ochre)); player(...KEEPER, C.teal);
  const n = o.upTo ?? 5; // how many legs of the route are red
  if (n < 5 && !o.small) s.line(ROUTE.slice(n).map((p) => [...p, 0.03]), "#ffffff", { straight: true, w: o.w || 6, layer: 0.5, dash: "3 13" });
  if (n > 0) s.line(ROUTE.slice(0, n + 1).map((p) => [...p, 0.03]), C.red, { straight: true, w: o.w || 6, layer: 0.52, solid: o.small });
  const b = o.ball === undefined ? T[0] : o.ball; football(s, [...b, o.ballZ || 0.02], { size: o.ballSize || 1 });
  return s;
}
const pins = (s, size, list = [0, 1, 2, 3, 4]) => list.forEach((i) => s.pin(T[i][0], T[i][1], 0.05, i + 1, { size }));
const win = (y, h, cam, o) => windowed(PAGE.x, y, PAGE.w, h, 20, sky(PAGE.x, y, PAGE.w, h) + match(cam, { board: false, ...o }).svg());
const top = (cx, cy, zoom, o) => match({ yaw: 0, pitch: 90, zoom, at: [0, 0, 0], cx, cy }, { board: false, flat: true, ...o });
export default {
  "3d": [
    { alt: "The whole football pitch from high above, with both goals, all the players and the ball's route in red", draw: () => { const s = match({ yaw: 24, pitch: 42, zoom: 62, at: [0, 0, 0] }); s.camera(-2.2, -0.2, 3.2); return picture(s.svg() + scroll(0)); } },
    { alt: "The camera stands behind the ball; five numbered pins mark the five touches on the way to the goal", draw: () => { const s = match({ yaw: 50, pitch: 30, zoom: 98, at: [2.75, 0.55, 0.3], cx: 590 }); pins(s, 1.05); s.camera(-2.35, -1.75, 0, { size: 1.25 }); return picture(s.svg() + card(48, 470, 270, 3) + scroll(0.5)); } },
    { alt: "The goal seen from the goal line: the ball is in the net behind the keeper", draw: () => { const s = match({ yaw: -52, pitch: 17, zoom: 195, at: [4.75, 0.05, 0.5], cx: 640, cy: 385 }, { view: "behind", ball: NET, ballZ: 0.12, w: 9 }); return picture(s.svg() + card(48, 528, 270, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the attack in front of the goal and a headline", draw: () => picture(page(win(PAGE.y, 440, { yaw: 62, pitch: 15, zoom: 128, at: [3.9, 0.2, 0.5], cx: 544, cy: 300 }, { ball: T[4], far: 6.3 }) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "A flat diagram of the pitch; three small diagrams below show the red route growing touch by touch", draw: () => {
      const s = top(544, 268, 61, { upTo: 3, ball: T[3], w: 7 }); pins(s, 0.9, [0, 1, 2, 3]);
      const small = [1, 3, 5].map((n, i) => { const x = 184 + i * 250; return windowed(x, 508, 220, 146, 10, top(x + 110, 581, 17.6, { upTo: n, ball: ROUTE[n], w: 5, small: true, ballSize: 2.2 }).svg()) + (n === 3 ? `<rect x="${x}" y="508" width="220" height="146" rx="10" fill="none" stroke="${C.red}" stroke-width="6"/>` : "") + dot(x, 508, i + 1, { r: 20, color: n === 3 ? C.red : C.navy }); }).join("");
      return picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, s.svg()) + small) + scroll(0.5)); } },
    { alt: "Space for the match numbers above a closing picture of the ball in the net", nums: ["34 s", "9.4 m", "0.38 xG"], draw: () => picture(page(win(160, 400, { yaw: -52, pitch: 15, zoom: 165, at: [4.75, 0.05, 0.5], cx: 544, cy: 405 }, { far: 5, view: "behind", ball: NET, ballZ: 0.12, w: 8 }) + rrect(184, 590, 380, 22, 8, C.ink) + bars(184, 632, [640, 560])) + scroll(1)) },
  ],
};
