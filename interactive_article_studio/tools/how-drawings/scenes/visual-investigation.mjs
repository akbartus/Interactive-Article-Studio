import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot, hand, mix, dark } from "../kit.mjs";
const ROAD = "#8d9695", PAINT = "#f6f1e4", LANE = "#86b096", X0 = 1; // X0: middle of the crossing
const KEY = [1.02, -1.5]; // where truck and bicycle come closest
const TRUCK = [-0.32, -0.72, -24], BIKE = [1.72, -1.5, 0]; // the same places in every step
const EYES = [[-1.4, 2.2, 1.35], [2.85, -2.2, 1.9]]; // the two street cameras

// a bicycle with its rider, heading along x; also used by article-before-after
export function cyclist(s, x, y, o = {}) {
  const k = o.s || 1, r = (o.rot || 0) * Math.PI / 180, z0 = o.z || 0, Z = s.scale * k;
  const at = (a, b, z) => [x + (a * Math.cos(r) - b * Math.sin(r)) * k, y + (a * Math.sin(r) + b * Math.cos(r)) * k, z0 + z * k];
  const px = (p) => s.P(at(...p)).map((v) => v.toFixed(1)).join(",");
  const ln = (p, c, w) => `<polyline points="${p.map(px).join(" ")}" fill="none" stroke="${c}" stroke-width="${(w * Z).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const wheel = (a) => ln([...Array(21).keys()].map((i) => [a + 0.21 * Math.cos(i * Math.PI / 10), 0, 0.23 + 0.21 * Math.sin(i * Math.PI / 10)]), C.ink, 0.045);
  const coat = o.color || C.teal, hip = [-0.13, 0, 0.64], neck = [0.1, 0, 0.94], bar = [0.27, 0, 0.62], ped = [0, 0, 0.24];
  s.shade(x, y, 0.5 * k, 0.16 * k, { z: z0 });
  s.add(wheel(-0.34) + wheel(0.36) + ln([[-0.14, 0.07, 0.6], [0.1, 0.07, 0.45], [0.03, 0.07, 0.17]], dark(C.navy, 0.3), 0.08) +
    ln([[-0.34, 0, 0.23], ped, [0.24, 0, 0.5], [-0.12, 0, 0.5], ped], C.red, 0.04) + ln([[-0.34, 0, 0.23], [-0.12, 0, 0.5], [-0.14, 0, 0.58]], C.red, 0.04) + ln([[0.36, 0, 0.23], [0.24, 0, 0.5], bar], C.red, 0.04) + ln([[0.27, 0.13, 0.63], [0.27, -0.13, 0.63]], C.ink, 0.045) +
    ln([hip, neck], coat, 0.2) + ln([[-0.13, -0.07, 0.6], [0.13, -0.07, 0.5], [0, -0.07, 0.13]], C.navy, 0.085) + ln([[0.1, -0.1, 0.88], [0.27, -0.12, 0.65]], dark(coat, 0.18), 0.07), [x, y, z0 + 0.1], { bias: o.bias || 0 });
  const h = at(0.17, 0, 1.12), t = at(0.15, 0, 1.18);
  s.ball(h[0], h[1], h[2], 0.115 * k, "#c98f66", { sortAt: 0, bias: -0.3 }); s.ball(t[0], t[1], t[2], 0.12 * k, C.red, { bias: -0.36 });
}
// a see-through copy of a truck or cyclist, at an earlier second
function ghost(s, x, y, make) { const g = scene(s.cam); make(g); s.add(`<g opacity=".55">${g.svg()}</g>`, [x, y, 0.1], { bias: 0.05 }); }
const truck = (s, [x, y, rot]) => s.truck(x, y, { rot, s: 1.05 });
const bike = (s, [x, y, rot]) => cyclist(s, x, y, { rot, s: 1.12 });

// the one scene: a crossing with a truck turning right and a cyclist going straight on
export function crossing(cam, o = {}) {
  const s = scene(cam), back = o.part !== "front" && o.part !== "move", fore = !o.part || o.part === "front", b = o.board !== false, ex = b ? 5.5 : 30, y0 = b ? -4.5 : -14, y1 = b ? 4.5 : 9, q = (a, c, d, e, col) => s.flat([[a, d], [c, d], [c, e], [a, e]], col);
  if (back) {
  if (b) s.board(11, 9, "#efe5cd"); else q(-40, 40, -14, 9, "#efe5cd");
  q(-ex, ex, -2, 2, "#ddd2ba"); q(X0 - 1.65, X0 + 1.65, y0, y1, "#ddd2ba"); // pavements
  q(-ex, ex, -1.75, 1.75, ROAD); q(X0 - 1.35, X0 + 1.35, y0, y1, ROAD);
  [[-1.72, -1.25], [1.25, 1.72]].forEach(([a, c]) => { q(-ex, X0 - 2.2, a, c, LANE); q(X0 + 2.2, ex, a, c, LANE); for (let i = 0; i < 4; i++) q(X0 - 1.25 + i * 0.7, X0 - 0.9 + i * 0.7, a, c, LANE); });
  const near = b ? 5.4 : 9; // lines on the road
  for (let x = X0 - 2.75; x > -near; x -= 0.8) q(x - 0.45, x, -0.035, 0.035, PAINT);
  for (let x = X0 + 2.75; x < near; x += 0.8) q(x, Math.min(x + 0.45, near), -0.035, 0.035, PAINT);
  for (let y = 2.95; y < 4.4; y += 0.8) { q(X0 - 0.035, X0 + 0.035, y, Math.min(y + 0.45, 4.45), PAINT); q(X0 - 0.035, X0 + 0.035, -Math.min(y + 0.45, 4.45), -y, PAINT); }
  for (let i = 0; i < 9; i++) { const y = -1.62 + i * 0.39; q(X0 - 2.05, X0 - 1.45, y, y + 0.2, PAINT); q(X0 + 1.45, X0 + 2.05, y, y + 0.2, PAINT); }
  for (let i = 0; i < 7; i++) { const x = X0 - 1.25 + i * 0.385; q(x, x + 0.2, 1.85, 2.45, PAINT); q(x, x + 0.2, -2.45, -1.85, PAINT); }
  q(X0 - 2.3, X0 - 2.2, -1.72, -0.05, PAINT); q(X0 - 1.3, X0 - 0.05, 2.6, 2.7, PAINT);
  // the four corners
  s.tower(-4.1, 3.4, 1.7, 1.5, 2.3, C.coral, { cols: 4, rows: 4 }); s.house(-1.95, 3.1, { w: 1.7, d: 1.3, h: 1.1, roof: C.teal });
  s.tower(3.5, 3.45, 1.1, 1.3, 2.0, C.mint, { cols: 3, rows: 4 }); s.house(4.8, 3.2, { w: 0.95, d: 1.1, h: 0.9, chimney: false, roof: C.ochre });
  s.bench(4.1, 2.25, { rot: 0, s: 0.8 }); s.person(3.4, 2.4, C.ochre, { s: 1.05 }); s.car(X0 - 0.66, 3.45, { rot: -90, color: C.navy, s: 0.95 }); // witnesses 2 and 3
  signal(s); eye(s, 0);
  if (o.ring !== false) s.flat(s.ring(KEY[0], KEY[1], 0.42, 36), "none", { stroke: C.red, sw: 0.075 * s.scale, layer: 0.45 });
  }
  if (fore) {
  s.tree(-4.7, -3.5, 0.9); s.bush(-3.9, -3.9, 0.7); s.tree(4.8, -3.4, 0.95, C.green); s.bush(3.7, -3.9, 0.75);
  s.shade(-2.9, -3, 0.5, 0.4); s.cyl(-2.9, -3, 0, 0.26, 0.36, C.cream, { n: 20 }); s.cyl(-2.9, -3, 0.36, 0.03, 0.75, C.wood, { n: 8, bias: -0.02 }); s.cone(-2.9, -3, 1, 0.62, 0.32, C.coral, { n: 10, bias: -0.06 }); // café table
  s.shade(EYES[1][0], EYES[1][1], 0.12, 0.1); s.cyl(EYES[1][0], EYES[1][1], 0, 0.045, 1.9, C.ink, { n: 8 }); eye(s, 1);
  s.person(-2.1, -2.65, C.green, { s: 1.05 }); // witness 1
  }
  if (!o.part || o.part === "move") { truck(s, o.truck || TRUCK); bike(s, o.bike || BIKE); }
  return s;
}
// the traffic light, and a street camera
function signal(s) { s.shade(2.65, 2.15, 0.12, 0.1); s.cyl(2.65, 2.15, 0, 0.04, 1.15, C.ink, { n: 8 }); s.box(2.65, 2.15, 1.15, 0.2, 0.16, 0.55, C.ink, { bias: -0.03 }); [["#7c3a33", 1.59], ["#80683a", 1.43], ["#6fd08c", 1.27]].forEach(([c, z]) => s.ball(2.65, 2.06, z, 0.065, c, { bias: -0.2 })); }
function eye(s, i) { const [x, y, z] = EYES[i], rot = i ? 160 : 245, a = rot * Math.PI / 180; s.box(x, y, z, 0.52, 0.25, 0.24, C.white, { rot, bias: -0.3 }); s.box(x + 0.29 * Math.cos(a), y + 0.29 * Math.sin(a), z + 0.02, 0.09, 0.2, 0.2, C.ink, { rot, bias: -0.32 }); }
const clock = (deg) => `<g filter="url(#card)"><circle cy="-30" r="25" fill="#fffdf8" stroke="${C.ink}" stroke-width="5"/></g><path d="M0-46V-30" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" transform="rotate(${deg / 6} 0 -30)"/><path d="M0-47V-30" stroke="${C.red}" stroke-width="4" stroke-linecap="round" transform="rotate(${deg} 0 -30)"/>`;
// what a camera sees: a beam from the lens to the road
function beam(s, [x, y, z], [tx, ty], len, half, color) { const a = Math.atan2(ty - y, tx - x), g = [...Array(9).keys()].map((i) => { const t = a + (i / 4 - 1) * half; return [x + len * Math.cos(t), y + len * Math.sin(t), 0]; }); const p = [[x, y, z + 0.1], ...g].map((v) => s.P(v).map((n) => n.toFixed(1)).join(",")).join(" "); s.add(`<polygon points="${p}" fill="${color}" opacity=".36"/><polygon points="${p}" fill="none" stroke="${C.ochre}" stroke-width="3" stroke-linejoin="round"/>`, [0, 0, 0], { layer: 1.5 }); }

const WIN = [PAGE.x, PAGE.y, PAGE.w, 440];
const front = (win, zoom, at, o = {}) => windowed(...win, 20, sky(...win, o.skyA, o.skyB) + crossing({ yaw: 0, pitch: 17, zoom, at, cx: win[0] + win[2] / 2, cy: win[1] + win[3] / 2 }, { board: false, ...o }).svg());
const HERO = () => front(WIN, 88, [0.35, 0, 1.15]);
const SPOT = [[-0.6, -0.7, 1.55], [KEY[0], KEY[1], 0], [-2.1, -2.65, 1.3]].map((p) => scene({ yaw: 0, pitch: 17, zoom: 88, at: [0.35, 0, 1.15], cx: 544, cy: 260 }).P(p));
// timeline picture: the street is drawn once and shown four times; only truck and bicycle differ
const REF = { yaw: 0, pitch: 17, zoom: 88, at: [0.35, 0, 1.15], cx: 0, cy: 0 }, part = (p, o = {}) => crossing(REF, { board: false, ring: false, part: p, ...o }).svg();
const shot = ([x, y, w, h], k, dx, dy, o = {}) => windowed(x, y, w, h, 14, sky(x, y, w, h, o.skyA, o.skyB) + `<g transform="translate(${x + w / 2 + dx} ${y + h / 2 + dy}) scale(${k})"><use href="#back"/>${part("move", o)}<use href="#fore"/></g>`);
export default {
  "3d": [
    { alt: "A street crossing seen from straight above, with a truck turning and a cyclist beside it", draw: () => picture(crossing({ yaw: 0, pitch: 84, zoom: 66, at: [0, 0, 0], cx: 530, cy: 344 }).svg() + scroll(0)) },
    { alt: "The same crossing with see-through copies of the truck and the cyclist at earlier seconds, and clocks above them", draw: () => {
      const s = crossing({ yaw: 14, pitch: 34, zoom: 73, at: [0, 0, 0.5], cx: 520, cy: 350 });
      s.line([[-4.4, -0.62, 0.03], [-2, -0.62, 0.03], [-0.9, -0.62, 0.03]], C.ochre, { w: 7 }); s.line([[-5.2, -1.5, 0.03], [-2, -1.5, 0.03], [1.2, -1.5, 0.03]]);
      ghost(s, -3.5, -0.62, (g) => truck(g, [-3.5, -0.62, 0])); ghost(s, -4.7, -1.5, (g) => bike(g, [-4.7, -1.5, 0])); ghost(s, -1.75, -1.5, (g) => bike(g, [-1.75, -1.5, 0]));
      [[-4.7, -1.5, 1.45, 120], [-1.75, -1.5, 1.45, 210], [1.72, -1.5, 1.45, 330]].forEach(([x, y, z, d]) => s.sprite([x, y, z], clock(d), { layer: 3, px: 1 }));
      return picture(s.svg() + scroll(0.5)); } },
    { alt: "The same crossing with the view of two street cameras and three marked witnesses", draw: () => {
      const s = crossing({ yaw: -16, pitch: 38, zoom: 71, at: [0, 0, 0.5], cx: 530, cy: 348 });
      beam(s, EYES[0], [-2.9, -1.2], 4.1, 0.24, "#ffe08a"); beam(s, EYES[1], [-0.6, -1.1], 4.8, 0.24, "#ffe08a");
      [[-2.1, -2.65, 1.1], [3.4, 2.4, 1.1], [X0 - 0.66, 3.45, 0.7]].forEach(([x, y, z], i) => { s.line([[x, y, z * 0.8], [KEY[0], KEY[1], 0.1]], C.red, { straight: true, w: 4, dash: "9 9", layer: 0.7 }); s.pin(x, y, z, i + 1); });
      return picture(s.svg() + card(40, 540, 250, 3) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the truck and the cyclist at the crossing, and a headline", draw: () => picture(page(HERO() + rrect(184, 512, 560, 30, 10, C.ink) + rrect(184, 558, 380, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same picture with three numbered notes, one of them tapped and open", draw: () => picture(page(HERO() + dot(SPOT[0][0], SPOT[0][1], 1) + dot(SPOT[1][0], SPOT[1][1], 2, { r: 31 }) + dot(SPOT[2][0], SPOT[2][1], 3) + bars(184, 530, [700, 660, 690, 480])) + card(716, 440, 270, 3) + hand(SPOT[1][0] + 12, SPOT[1][1] + 22, { s: 1 }) + scroll(0.5)) },
    { alt: "A timeline of three moments with small pictures of the crossing, then a wide closing picture", draw: () => {
      const T = [[[-2.2, -0.62, 0], [-3.5, -1.5, 0]], [[-1.4, -0.62, 0], [-1.75, -1.5, 0]], [TRUCK, BIKE]];
      return picture(`<defs><g id="back">${part("back")}</g><g id="fore">${part("front")}</g></defs>` + page(rrect(184, 86, 720, 6, 3, "#d8d0c0") + T.map(([t, b], i) => { const x = 184 + i * 248; return shot([x, 118, 224, 150], 0.34, 26, 2, { truck: t, bike: b }) + `<circle cx="${x + 14}" cy="89" r="14" fill="${i === 2 ? C.red : C.ink}" stroke="#fffdf8" stroke-width="4"/>` + bars(x, 286, [110], { h: 13, color: i === 2 ? C.red : C.ink }) + bars(x, 312, [215, 160]); }).join("") + shot([PAGE.x, 366, PAGE.w, 340], 0.9, 0, -6, { skyA: "#e9b98d", skyB: "#f6e3c4" })) + scroll(1)); } },
  ],
};
