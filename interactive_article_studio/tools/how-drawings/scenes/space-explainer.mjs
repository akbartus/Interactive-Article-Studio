import { scene, C, picture, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot, hand, light, dark } from "../kit.mjs";
// the one scene: the Earth with a launch pad on top, the Moon with a rover on top, and the route between them
const EARTH = [-3, 0, 2.15], ER = 1.75, MOON = [3.2, 0.3, 2.05], MR = 1.5, TOP = EARTH[2] + ER, MT = MOON[2] + MR;
const UP = [-0.72, 0, 0.694], SITE = MOON.map((m, i) => m + UP[i] * (MR - 0.02)); // where the rocket lands, and its way up
const ROUTE = [[-3, 0, TOP + 0.15], [-2.85, 0, TOP + 1.3], [-1.7, 0, TOP + 2.15], [-0.1, 0.1, TOP + 2.1], [1.4, 0.2, TOP + 1.3], SITE.map((m, i) => m + UP[i] * 0.7), SITE];
const LAND = [
  [[-165, 65], [-155, 71], [-125, 70], [-95, 72], [-80, 73], [-62, 60], [-55, 52], [-66, 45], [-75, 38], [-81, 31], [-80, 25], [-84, 30], [-95, 29], [-97, 22], [-88, 16], [-80, 8], [-84, 9], [-95, 16], [-106, 22], [-115, 31], [-123, 38], [-125, 48], [-135, 58], [-152, 59]],
  [[-78, 8], [-70, 12], [-60, 9], [-50, 1], [-35, -6], [-39, -15], [-48, -26], [-58, -36], [-65, -43], [-68, -53], [-74, -50], [-72, -35], [-70, -18], [-81, -5]],
  [[-16, 15], [-16, 22], [-9, 32], [10, 37], [20, 32], [32, 31], [43, 12], [51, 11], [40, -4], [40, -16], [32, -27], [20, -35], [12, -17], [9, 0], [8, 5], [-8, 5]],
  [[-9, 37], [-9, 43], [0, 48], [8, 56], [5, 60], [18, 69], [40, 67], [70, 72], [60, 50], [45, 40], [35, 36], [28, 37], [15, 40], [10, 44], [0, 38]],
  [[-45, 60], [-22, 70], [-30, 82], [-60, 81], [-55, 70]],
];
const CRATERS = [[-38, 22, 13], [22, 8, 17], [-8, -18, 9], [50, 38, 10], [-62, -8, 11], [4, 42, 8], [-28, -42, 12], [38, -34, 10], [72, 2, 9], [-88, 30, 12], [-115, 5, 14], [100, 25, 12]];
const unit = (v) => { const m = Math.hypot(...v) || 1; return v.map((k) => k / m); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const n1 = (n) => n.toFixed(1);
// a ball with patches painted on it; list: [points as unit vectors, colour]
function globe(s, c, r, color, list, id) {
  const y = (s.cam.yaw || 0) * Math.PI / 180, p = s.cam.pitch * Math.PI / 180, o = s.P(c), R = r * s.scale;
  let g = `<circle cx="${n1(o[0])}" cy="${n1(o[1])}" r="${n1(R)}" fill="${color}"/>`;
  list.forEach(([pt, col]) => {
    let seen = false;
    const q = pt.map(([a, b, h]) => { const X = a * Math.cos(y) - b * Math.sin(y), Y = a * Math.sin(y) + b * Math.cos(y); let U = Y * Math.sin(p) + h * Math.cos(p), V = X; if (Y * Math.cos(p) - h * Math.sin(p) > 0) { const m = Math.hypot(V, U) || 1; V /= m; U /= m; } else seen = true; return n1(o[0] + V * R) + "," + n1(o[1] - U * R); });
    if (seen) g += `<polygon points="${q.join(" ")}" fill="${col}" stroke="${col}" stroke-width="3" stroke-linejoin="round"/>`;
  });
  g = `<defs><clipPath id="c${id}"><circle cx="${n1(o[0])}" cy="${n1(o[1])}" r="${n1(R)}"/></clipPath><radialGradient id="g${id}" cx=".36" cy=".3" r=".78"><stop stop-color="#fff" stop-opacity=".3"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset=".55" stop-color="#14202a" stop-opacity="0"/><stop offset="1" stop-color="#14202a" stop-opacity=".5"/></radialGradient></defs><g clip-path="url(#c${id})">${g}</g><circle cx="${n1(o[0])}" cy="${n1(o[1])}" r="${n1(R)}" fill="url(#g${id})"/>`;
  s.add(g, c, { layer: 1 });
}
const onBall = (lon, lat) => { const a = lon * Math.PI / 180, b = lat * Math.PI / 180; return [Math.cos(b) * Math.sin(a), -Math.cos(b) * Math.cos(a), Math.sin(b)]; };
const fine = (pts) => pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length]; return [0, 1, 2].map((k) => [p[0] + (q[0] - p[0]) * k / 3, p[1] + (q[1] - p[1]) * k / 3]); });
function crater(lon, lat, size) { const n = onBall(lon, lat), u = unit(cross(n, [0, 0, 1])), v = cross(n, u), k = size * Math.PI / 180; return [...Array(22).keys()].map((i) => { const a = i / 22 * 2 * Math.PI; return unit(n.map((m, j) => m + Math.tan(k) * (Math.cos(a) * u[j] + Math.sin(a) * v[j]))); }); }
// the rocket: its foot at p, pointing along dir, k = size (height about 1.55 k)
function rocket(s, p, dir, k, fire, layer = 2) {
  const a = unit(dir), u = unit(cross(a, Math.abs(a[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(a, u), at = (h, r, t) => [0, 1, 2].map((j) => p[j] + k * (a[j] * h + r * (Math.cos(t) * u[j] + Math.sin(t) * v[j])));
  let step = 0; const part = (verts, faces, col) => s.mesh(verts, faces, col, { layer: layer + 0.01 * step++ });
  const tube = (h0, r0, h1, r1, col) => { const n = 20, A = [...Array(n).keys()].map((i) => at(h0, r0, i / n * 2 * Math.PI)), B = [...Array(n).keys()].map((i) => at(h1, r1, i / n * 2 * Math.PI)); part([...A, ...B], [...A.map((_, i) => [i, (i + 1) % n, n + (i + 1) % n, n + i]), A.map((_, i) => i), A.map((_, i) => n + i)], col); };
  if (fire) { tube(-0.75, 0.01, -0.02, 0.17, C.ochre); tube(-0.42, 0.01, -0.01, 0.1, "#ffe2a0"); }
  tube(-0.03, 0.17, 0.08, 0.13, C.ink);
  const fin = (t) => { const w = 0.03, m = [[0.42, 0.18], [0.16, 0.42], [-0.08, 0.42], [0.08, 0.18]]; const vs = [-w, w].flatMap((d) => m.map(([h, r]) => { const q = at(h, r, t); return q.map((c, j) => c + k * d * (-Math.sin(t) * u[j] + Math.cos(t) * v[j])); })); part(vs, [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6]], C.red); };
  fin(Math.PI / 2 * (cross(a, u)[1] < 0 ? -1 : 1));
  tube(0.06, 0.2, 0.5, 0.23, "#f6f1e6"); tube(0.5, 0.23, 1.0, 0.2, "#f6f1e6"); tube(1.0, 0.2, 1.22, 0.13, C.red); tube(1.22, 0.13, 1.42, 0.01, C.red);
  fin(0); fin(Math.PI);
  const front = v[1] < 0 ? Math.PI / 2 : -Math.PI / 2, w = at(0.78, 0.2, front); s.ball(...w, 0.115 * k, C.ink, { layer: layer + 0.3 }); s.ball(...w, 0.082 * k, C.sky, { layer: layer + 0.31 });
}
// the rover: body, six wheels, mast with a camera, solar panel, drill
function rover(s, x, y, z, k) {
  let i = 0; const b = (dx, dy, dz, w, d, h, c) => s.box(x + dx * k, y + dy * k, z + dz * k, w * k, d * k, h * k, c, { layer: 2 + 0.01 * i++ });
  const wheel = (dx, dy) => { const n = 18, R = 0.15, ring = (yy, r) => [...Array(n).keys()].map((q) => [x + (dx + r * Math.cos(q / n * 2 * Math.PI)) * k, y + yy * k, z + (R + r * Math.sin(q / n * 2 * Math.PI)) * k]); const put = (r, y0, y1, c) => { const A = ring(y0, r), B = ring(y1, r); s.mesh([...A, ...B], [...A.map((_, q) => [q, (q + 1) % n, n + (q + 1) % n, n + q]), A.map((_, q) => q)], c, { layer: 2 + 0.01 * i++ }); }; put(R, dy - 0.06, dy + 0.06, C.ink); put(0.07, dy - 0.07, dy - 0.05, C.stone); };
  [-0.42, 0, 0.42].forEach((d) => wheel(d, 0.3));
  b(0, 0, 0.2, 1.0, 0.5, 0.09, C.navy); b(0, 0, 0.29, 0.92, 0.46, 0.24, "#f6f1e6");
  [-0.42, 0, 0.42].forEach((d) => wheel(d, -0.3));
  b(-0.16, 0, 0.53, 0.07, 0.07, 0.14, C.ink); b(-0.2, 0, 0.67, 0.62, 0.5, 0.05, C.teal);
  b(0.33, 0, 0.53, 0.07, 0.07, 0.42, C.stone); b(0.35, 0, 0.93, 0.26, 0.17, 0.16, "#f6f1e6"); s.ball(x + 0.41 * k, y - 0.1 * k, z + 1.01 * k, 0.05 * k, C.ink, { layer: 2.4 });
}
function mission(cam, o = {}) {
  const s = scene(cam);
  if (o.board !== false) {
    s.board(11.4, 6.6, C.night);
    [[-5, -2.6], [-3.9, 2.6], [-1.2, 2.4], [-0.4, -0.6], [0.9, -2.5], [0.8, 1.9], [4.9, 2.6], [5, -2.4], [2, -1.9], [-1.5, -2.7], [-5.2, 0.8], [0.2, 0.8]].forEach(([x, y], i) => s.flat(s.ring(x, y, i % 3 ? 0.05 : 0.08, 10), "#f3e8d0"));
    [[EARTH, 0.8], [MOON, 0.62]].forEach(([c, r]) => { s.shade(c[0], c[1], r * 1.9, r * 1.6, { opacity: 0.5 }); s.cyl(c[0], c[1], 0, r, 0.16, C.ochre, { layer: 0.6 }); s.cyl(c[0], c[1], 0.16, r * 0.45, 0.6, C.ochre, { layer: 0.61 }); });
  }
  globe(s, EARTH, ER, C.water, LAND.map((l) => [fine(l).map(([a, b]) => onBall(a + 52, b)), C.green]), "e" + (o.id || ""));
  globe(s, MOON, MR, "#b9b4aa", CRATERS.flatMap(([a, b, r]) => [[crater(a, b, r), "#9a958b"], [crater(a + 1.5, b - 2, r * 0.78), "#aaa59b"]]), "m" + (o.id || ""));
  // launch pad and its tower
  const [x, y] = EARTH; s.cyl(x, y, TOP - 0.2, 0.82, 0.24, C.stone, { layer: 1.2 }); s.cyl(x, y, TOP + 0.04, 0.4, 0.07, C.grey, { layer: 1.21 });
  const tx = x + 0.55, z0 = TOP + 0.04; let i = 0; const t = (dx, dy, z, w, d, h) => s.box(tx + dx, y + 0.12 + dy, z0 + z, w, d, h, C.ochre, { layer: 1.3 + 0.002 * i++ });
  [[-0.11, 0.11], [0.11, 0.11]].forEach(([a, b]) => t(a, b, 0, 0.045, 0.045, 1.6)); for (let j = 1; j < 6; j++) t(0, 0, j * 0.3, 0.26, 0.26, 0.035); [[-0.11, -0.11], [0.11, -0.11]].forEach(([a, b]) => t(a, b, 0, 0.045, 0.045, 1.6)); t(0, 0, 1.6, 0.3, 0.3, 0.05); t(-0.2, 0, 1.2, 0.26, 0.06, 0.05);
  s.cyl(MOON[0] - 0.22, MOON[1] + 0.4, MT - 0.15, 0.022, 1.25, C.stone, { n: 8, layer: 1.4 }); s.sprite([MOON[0] - 0.22, MOON[1] + 0.4, MT + 1.1], `<path d="M0 0h30l-8 9 8 9H0Z" fill="${C.red}"/>`, { layer: 1.41 });
  rover(s, MOON[0] + 0.52, MOON[1], MT - 0.09, 0.95);
  if (o.route) s.line(ROUTE, C.red, { layer: 1.45 });
  if (o.at === "pad") { rocket(s, [x - 0.05, y, TOP + 0.86], [0, 0, 1], 1, true); [[-0.62, -0.12, 0.2], [-0.4, -0.38, 0.23], [0.36, -0.42, 0.22], [0.62, -0.2, 0.17], [-0.05, -0.5, 0.25], [-0.82, -0.3, 0.13]].forEach(([a, b, r], j) => s.ball(x + a, y + b, TOP + 0.1 + r * 0.6, r, "#fffdf8", { layer: 2.5 + j * 0.01 })); }
  if (o.at === "way") rocket(s, [-1.75, 0, TOP + 2.12], [1, 0.05, 0.12], 1, true);
  if (o.at === "moon") rocket(s, SITE, UP, 1, false, 1.5);
  return s;
}
const three = (cam, o, t, more, over = "") => { const s = mission(cam, o); if (more) more(s); return picture(s.svg() + over + scroll(t)); };
const stars = (y0, h) => [[180, 70], [262, 150], [420, 60], [505, 210], [620, 330], [560, 95], [700, 70], [905, 90], [840, 150], [170, 380], [480, 400], [920, 400], [640, 180]].filter((p) => p[1] < h).map(([x, y], i) => `<circle cx="${x}" cy="${y0 - 40 + y}" r="${i % 3 ? 2.5 : 4}" fill="#f3e8d0"/>`).join("");
const night = (y, h) => sky(PAGE.x, y, PAGE.w, h, "#1d3040", "#3d6474") + stars(y, h);
const wide = { yaw: 0, pitch: 13, zoom: 68, at: [0, 0, 3.25], cx: 544, cy: 272 };
const spot = (p) => scene(wide).P(p);
export default {
  "3d": [
    { alt: "A white and red rocket lifts off from the launch pad on top of the Earth", draw: () => three({ yaw: 40, pitch: 20, zoom: 93, at: [-3, 0, 3.5], cx: 390, cy: 340 }, { at: "pad" }, 0, (s) => s.camera(-0.75, -1.5, 0, { size: 1.4, flip: true })) },
    { alt: "The rocket flies along a dashed red route from the Earth to the Moon", draw: () => three({ yaw: 6, pitch: 25, zoom: 73, at: [0, 0, 2.9], cx: 526, cy: 318 }, { at: "way", route: true }, 0.5, (s) => s.camera(0, -1.4, 0, { size: 1.3 })) },
    { alt: "The rover stands at the Moon's south pole with the Earth behind it", draw: () => three({ yaw: -36, pitch: 16, zoom: 94, at: MOON, cx: 725, cy: 462 }, { at: "moon", route: true }, 1, null, card(48, 524, 290, 3)) },
  ],
  "2d": [
    { alt: "An article page with a big picture of the Earth, the rocket and the Moon above a headline", draw: () => picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, night(PAGE.y, 440) + mission(wide, { board: false, at: "pad" }).svg()) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same picture with the route and three numbered notes; a hand taps note 2 and its text opens", draw: () => { const a = spot([-3, 0, TOP + 0.55]), b = spot([0.55, 0.1, TOP + 1.9]), c = spot(SITE); return picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, night(PAGE.y, 440) + mission(wide, { board: false, at: "way", route: true }).svg() + dot(a[0], a[1], 1) + dot(c[0], c[1], 3)) + bars(184, 616, [640, 600, 420]) + dot(b[0], b[1], 2, { r: 31 }) + hand(b[0] + 6, b[1] + 22, { s: 0.8 }) + card(b[0] - 150, 420, 300, 3)) + scroll(0.5)); } },
    { nums: ["384,400 km", "3 days"], alt: "Two big numbers, then a closing picture of the rover on the Moon with the Earth in the sky", draw: () => picture(page(rrect(184, 168, 330, 12, 6, C.red) + rrect(184, 192, 220, 10, 5, "#b9b0a0") + rrect(574, 168, 330, 12, 6, "#d8d0c0") + rrect(574, 168, 110, 12, 6, C.red) + rrect(574, 192, 220, 10, 5, "#b9b0a0") + windowed(PAGE.x, 236, PAGE.w, 452, 0, night(236, 452) + mission({ yaw: -36, pitch: 13, zoom: 80, at: MOON, cx: 725, cy: 590 }, { board: false, at: "moon" }).svg())) + scroll(1)) },
  ],
};
