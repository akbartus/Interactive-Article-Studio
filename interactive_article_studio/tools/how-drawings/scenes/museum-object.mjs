import { scene, C, picture, page, PAGE, windowed, card, scroll, bars, rrect, dot, hand, light, dark } from "../kit.mjs";
const CLAY = "#c9744d", SLIP = "#5b3128", PALE = "#efd6a8", WALL = "#2f5355", FLOOR = "#c9b28c", TOP = 1.15, HA = 0; // HA: side of the handle
const f = (n) => n.toFixed(1);
const PROF = [[0, 0.4], [0.1, 0.41], [0.2, 0.36], [0.5, 0.54], [0.9, 0.78], [1.2, 0.85], [1.5, 0.76], [1.75, 0.5], [1.95, 0.31], [2.2, 0.28], [2.4, 0.34], [2.6, 0.47]];
const rad = (z) => { let i = 0; while (i < PROF.length - 2 && PROF[i + 1][0] < z) i++; const [a, b, c, d] = [PROF[Math.max(0, i - 1)], PROF[i], PROF[i + 1], PROF[Math.min(PROF.length - 1, i + 2)]], t = Math.min(1, Math.max(0, (z - b[0]) / (c[0] - b[0]))), h = c[0] - b[0], m = (c[1] - a[1]) / (c[0] - a[0] || 1) * h, n = (d[1] - b[1]) / (d[0] - b[0] || 1) * h; return (2 * t ** 3 - 3 * t * t + 1) * b[1] + (t ** 3 - 2 * t * t + t) * m + (3 * t * t - 2 * t ** 3) * c[1] + (t ** 3 - t * t) * n; };
const paint = (z) => z < 0.14 ? SLIP : z < 0.3 ? PALE : z < 0.38 ? SLIP : z < 0.98 ? CLAY : z < 1.05 ? SLIP : z < 1.47 ? PALE : z < 1.54 ? SLIP : z < 1.8 ? CLAY : z < 2.5 ? SLIP : CLAY;
// The jug: rings stacked from foot to rim, painted bands, a handle and an old mended crack. Always this one function.
export function jug(s, x, y, z0, o = {}) {
  const k = o.s || 1, Z = s.scale * k, yaw = (s.cam.yaw || 0) * Math.PI / 180, sp = Math.sin((s.cam.pitch ?? 32) * Math.PI / 180);
  const at = (th, z, r = rad(z)) => [x + k * r * Math.cos(th), y + k * r * Math.sin(th), z0 + k * z], face = (th) => -(Math.cos(th) * Math.sin(yaw) + Math.sin(th) * Math.cos(yaw));
  const c0 = s.P([x, y, z0]), grads = {}, L = f(c0[0] - 0.86 * Z), R = f(c0[0] + 0.86 * Z);
  const g = (c) => { const id = "j" + c.slice(1) + "x" + Math.round(c0[0]) + "z" + Math.round(Z); grads[id] = `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${L}" x2="${R}" y1="0" y2="0"><stop stop-color="${dark(c, 0.06)}"/><stop offset=".3" stop-color="${light(c, 0.24)}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${dark(c, 0.42)}"/></linearGradient>`; return `url(#${id})`; };
  let body = ""; const N = Z < 60 ? 26 : 52;
  for (let i = 0; i < N; i++) { const a = i / N * 2.6, b = (i + 1) / N * 2.6, p = s.P(at(0, a, 0)), q = s.P(at(0, b, 0)), ra = rad(a) * Z, rb = rad(b) * Z, c = g(paint((a + b) / 2)); body += `<path d="M${f(p[0] - ra)} ${f(p[1])}A${f(ra)} ${f(ra * sp)} 0 0 0 ${f(p[0] + ra)} ${f(p[1])}L${f(q[0] + rb)} ${f(q[1])}A${f(rb)} ${f(rb * sp)} 0 0 0 ${f(q[0] - rb)} ${f(q[1])}Z" fill="${c}" stroke="${c}" stroke-width="1"/>`; }
  const m = s.P(at(0, 2.6, 0)), mr = rad(2.6) * Z; body += `<ellipse cx="${f(m[0])}" cy="${f(m[1])}" rx="${f(mr)}" ry="${f(mr * sp)}" fill="${light(CLAY, 0.2)}"/><ellipse cx="${f(m[0])}" cy="${f(m[1] + mr * sp * 0.06)}" rx="${f(mr * 0.86)}" ry="${f(mr * sp * 0.82)}" fill="#3a1e18"/>`;
  const path = (points, col, w, extra = "") => { let d = "", on = 0; points.forEach(([th, z]) => { if (face(th) > 0.06) { const p = s.P(at(th, z)); d += (on ? "L" : "M") + f(p[0]) + " " + f(p[1]); on = 1; } else on = 0; }); return d ? `<path d="${d}" fill="none" stroke="${col}" stroke-width="${f(w * Z)}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>` : ""; };
  const wave = (z, amp, ph) => [...Array(145).keys()].map((i) => { const th = i / 144 * 2 * Math.PI; return [th, z + amp * Math.sin(th * 9 + ph)]; });
  body += path(wave(1.32, 0.075, 0), SLIP, 0.045) + path(wave(1.18, 0.075, 0), CLAY, 0.045);
  if (o.crack !== false) { const cr = [[-1.75, 1.0], [-1.62, 0.9], [-1.68, 0.8], [-1.48, 0.7], [-1.52, 0.6], [-1.36, 0.48]]; body += path(cr, "#2a1510", 0.028); cr.slice(1, 5).forEach(([th, z]) => { body += path([[th - 0.09, z + 0.03], [th + 0.09, z - 0.03]], "#c9d0d0", 0.05); }); }
  body += `<ellipse cx="${f(c0[0] - 0.36 * Z)}" cy="${f(s.P(at(0, 1.25, 0))[1])}" rx="${f(0.09 * Z)}" ry="${f(0.26 * Z)}" fill="#fff" opacity=".2" filter="url(#soft)"/>`;
  const hp = [[0.33, 2.36], [0.62, 2.5], [0.9, 2.42], [1.02, 2.15], [0.98, 1.85], [0.86, 1.62], [0.7, 1.52]], pts = []; for (let i = 0; i < hp.length - 1; i++) for (let j = 0; j < 6; j++) { const [a, b, c, d] = [hp[Math.max(0, i - 1)], hp[i], hp[i + 1], hp[Math.min(hp.length - 1, i + 2)]], t = j / 6; pts.push([0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3))); } pts.push(hp[6]);
  const hd = "M" + pts.map(([r, z]) => { const p = s.P(at(HA, z, r)); return f(p[0]) + " " + f(p[1]); }).join("L"), line = (c, w, dx = 0) => `<path d="${hd}" fill="none" stroke="${c}" stroke-width="${f(w * Z)}" stroke-linecap="round" stroke-linejoin="round" transform="translate(${f(dx * Z)} ${f(dx * Z)})"/>`;
  const handle = line(dark(SLIP, 0.3), 0.17) + line(SLIP, 0.14) + line(light(SLIP, 0.22), 0.035, -0.025);
  s.add(`<defs>${Object.values(grads).join("")}</defs>` + (face(HA) > 0 ? body + handle : handle + body), [x, y, z0 + k], { layer: o.layer ?? 2 });
  return { at, handle: at(HA, 2.15, 1.02), band: at(-2.3, 1.32), mend: at(-1.55, 0.72), foot: at(-1.4, 0.2) };
}
// The one scene: a dark gallery wall, a plinth, the jug and one lamp above it
function room(cam, o = {}) {
  const s = scene(cam), wide = o.board === false, ww = wide ? 40 : 8.6, wh = wide ? 9 : 5.3;
  if (wide) s.flat([[-20, -9], [20, -9], [20, 2.4], [-20, 2.4]], FLOOR); else s.board(8.6, 6.4, FLOOR);
  s.box(0, 2.5, 0, ww, 0.24, wh, WALL, { layer: 0.1 }); s.box(0, 2.36, 0, ww, 0.06, 0.2, dark(WALL, 0.25), { layer: 0.12 });
  const q = (x, z, w, h, c, n) => s.wall([[x, 2.37 - n * 0.002, z], [x + w, 2.37 - n * 0.002, z], [x + w, 2.37 - n * 0.002, z + h], [x, 2.37 - n * 0.002, z + h]], c, { layer: 0 });
  s.flat(s.ring(0, 0, 1.75, 40, 1.45), "#f3dfb4", { opacity: 0.75, layer: 0.21 });
  const back = s.svg(), t = scene(cam); // drawn after the wall
  const panel = scene(cam), pq = (x, z, w, h, c) => panel.add(`<polygon points="${[[x, z], [x + w, z], [x + w, z + h], [x, z + h]].map(([a, b]) => panel.P([a, 2.37, b]).map(f).join(",")).join(" ")}" fill="${c}"/>`, [0, 0, 0]);
  if (o.panel !== false) { pq(1.75, 2.2, 1.7, 1.15, "#f2ebdd"); pq(1.92, 3.0, 0.9, 0.14, C.ink); pq(1.92, 2.75, 1.3, 0.07, "#b9b0a0"); pq(1.92, 2.58, 1.2, 0.07, "#b9b0a0"); pq(1.92, 2.41, 0.8, 0.07, "#b9b0a0"); }
  if (o.orbit) t.line([...Array(49).keys()].map((i) => { const a = i / 48 * 2 * Math.PI; return [2.25 * Math.cos(a), 2.1 * Math.sin(a), 0.03]; }), C.red, { layer: 0.3 });
  t.shade(0, 0, 0.95, 0.85, { opacity: 0.3 });
  const lx = -1.35, ly = 0.2, lz = 4.75, a = t.P([lx, ly, lz - 0.1]), r = t.ring(0, 0, 0.72, 40).map((p) => t.P([...p, TOP])), xs = r.map((p) => p[0]), i0 = xs.indexOf(Math.min(...xs)), i1 = xs.indexOf(Math.max(...xs)), low = r.slice(i0).concat(r.slice(0, i0)), arc = low.slice(0, (i1 - i0 + 40) % 40 + 1);
  if (o.lamp !== false) t.add(`<defs><linearGradient id="beam" gradientUnits="userSpaceOnUse" x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(t.P([0, 0, TOP])[0])}" y2="${f(t.P([0, 0, TOP])[1])}"><stop stop-color="#ffeeb8" stop-opacity=".75"/><stop offset="1" stop-color="#ffeeb8" stop-opacity=".22"/></linearGradient></defs><polygon points="${[[a[0] - 5, a[1]], ...arc, [a[0] + 5, a[1]]].map((p) => p.map(f).join(",")).join(" ")}" fill="url(#beam)"/>`, [0, 0, 0], { layer: 1.6 });
  t.box(0, 0, 0, 1.45, 1.45, TOP - 0.12, "#efe7d8", { layer: 1.1 }); t.box(0, 0, TOP - 0.12, 1.6, 1.6, 0.12, "#f7f1e4", { layer: 1.2 }); t.shade(0.1, 0, 0.52, 0.42, { z: TOP }); // (shade sits under, see below)
  t.add(`<polygon points="${t.ring(0.16, -0.02, 0.55, 28, 0.46).map((p) => t.P([...p, TOP]).map(f).join(",")).join(" ")}" fill="#3a2c18" opacity=".28" filter="url(#soft)"/>`, [0, 0, 0], { layer: 1.3 });
  const spots = jug(t, 0, 0, TOP, o);
  if (o.lamp !== false) { t.box(lx, 1.3, lz + 0.32, 0.09, 2.2, 0.09, C.ink, { layer: 2.5 }); t.cyl(lx, ly, lz + 0.1, 0.05, 0.25, C.ink, { layer: 2.55, n: 10 }); t.cyl(lx, ly, lz - 0.2, 0.24, 0.4, C.ink, { layer: 2.6 }); const b = t.P([lx, ly - 0.05, lz - 0.2]); t.add(`<ellipse cx="${f(b[0])}" cy="${f(b[1])}" rx="${f(0.2 * t.scale)}" ry="${f(0.09 * t.scale)}" fill="#ffe9a8"/>`, [0, 0, 0], { layer: 2.7 }); }
  t.done = () => back + panel.svg() + t.svg(); t.spots = spots; return t;
}
const ringAt = (p, r) => `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${r}" fill="none" stroke="#fff" stroke-width="11"/><circle cx="${f(p[0])}" cy="${f(p[1])}" r="${r}" fill="none" stroke="${C.red}" stroke-width="6"/>`;
const front = (more = {}) => ({ yaw: 0, pitch: 11, zoom: 92, at: [0, 0, 2.5], cx: 544, cy: 262, ...more });
const pic = (cam, win, o = {}, more = () => {}) => { const s = room(cam, { board: false, ...o }); more(s); return windowed(...win, o.r ?? 20, s.done()); };
const WIN = [PAGE.x, PAGE.y, PAGE.w, 440];
export default {
  "3d": [
    { alt: "A painted jug on a plinth in a dark gallery, lit by one lamp", draw: () => picture(room({ yaw: 24, pitch: 22, zoom: 70, at: [0, 0, 2.1], cx: 526, cy: 344 }).done() + scroll(0)) },
    { alt: "A film camera circles the jug on a dashed ring; three details of the jug are ringed in red", draw: () => { const s = room({ yaw: -8, pitch: 25, zoom: 77, at: [0, -0.2, 2.2], cx: 526, cy: 352 }, { orbit: true }); s.camera(-1.6, -1.48, 0.03, { size: 1.35 }); [[s.spots.handle, 26], [s.spots.band, 24], [s.spots.mend, 26]].forEach(([p, r]) => s.add(ringAt(s.P(p), r), [0, 0, 0], { layer: 4 })); [[1.6, -1.48], [0, -2.1]].forEach(([x, y]) => s.flat(s.ring(x, y, 0.15, 24), "#fff", { stroke: C.red, sw: 5, layer: 0.35 })); return picture(s.done() + scroll(0.5)); } },
    { alt: "A close-up of the jug with three numbered pins; a hand taps one and its card opens", draw: () => { const s = room({ yaw: -20, pitch: 17, zoom: 172, at: [0, 0, 2.55], cx: 640, cy: 372 }, { panel: false, lamp: false }); s.pin(...s.spots.handle, 1, { size: 1.4 }); s.pin(...s.spots.band, 2, { size: 1.15 }); s.pin(...s.spots.mend, 3, { size: 1.15 }); const p = s.P(s.spots.handle); return picture(s.done() + hand(p[0] + 10, p[1] - 50, { s: 1.1 }) + card(48, 420, 320, 5) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the jug under one lamp and a headline", draw: () => picture(page(pic(front({ zoom: 84, at: [0, 0, 2.55] }), WIN) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The jug closer up with four numbered notes; a hand taps note one and its text opens", draw: () => { const cam = front({ zoom: 142, at: [0.75, 0, 2.42] }), s = room(cam, { board: false, panel: false, lamp: false }), q = [s.spots.handle, s.spots.band, s.spots.mend, s.spots.foot].map((p) => s.P(p)); return picture(page(windowed(...WIN, 20, s.done()) + q.map((p, i) => i === 0 ? `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="40" fill="${C.red}" opacity=".3"/>` + dot(...p, 1) : dot(...p, i + 1, { color: C.ink, r: 23 })).join("") + hand(q[0][0] + 6, q[0][1] + 18) + card(684, 96, 246, 4) + bars(184, 540, [640, 690, 600, 420])) + scroll(0.5)); } },
    { alt: "A timeline of four dated events with small pictures, then a closing picture of visitors looking at the jug", draw: () => {
      const cw = 168, xs = [164, 361, 558, 755], y = 78, h = 158, w = (i, inner) => windowed(xs[i], y, cw, h, 12, inner), cx = (i) => xs[i] + cw / 2, mini = (i, more = {}) => scene({ yaw: 0, pitch: 14, zoom: 46, at: [0, 0, 1.3], cx: cx(i), cy: y + h / 2, ...more });
      const a = mini(0); a.cyl(0, 0, -0.35, 0.95, 0.2, C.wood); a.cyl(0, 0, -1, 0.2, 0.65, dark(C.wood, 0.2), { bias: 0.5 }); jug(a, 0, 0, -0.15, { crack: false });
      const b = mini(1), bx = xs[1]; jug(b, 0, 0, 0, { crack: true });
      const c = mini(2, { zoom: 43, at: [0, 0, 0.95] }); c.flat([[-9, -9], [9, -9], [9, 4], [-9, 4]], "#cfd9a8"); c.hall(0, 0, { s: 1.05 });
      const pics = w(0, rrect(xs[0], y, cw, h, 0, "#f0d9a6") + a.svg()) + w(1, rrect(bx, y, cw, h, 0, C.sky) + rrect(bx, y + 20, cw, h, 0, C.green) + rrect(bx, y + 28, cw, h, 0, "#a8764a") + rrect(bx, y + 100, cw, h, 0, "#7d5436") + `<g transform="rotate(68 ${cx(1)} ${y + 88}) translate(0 6) translate(${cx(1)} ${y + 88}) scale(.78) translate(${-cx(1)} ${-y - 88})">${b.svg()}</g>` + [[16, 60], [30, 132], [140, 50], [150, 125], [84, 146]].map(([p, q], i) => `<ellipse cx="${bx + p}" cy="${y + q}" rx="${8 + i % 3 * 2}" ry="6" fill="${C.stone}"/>`).join("")) + w(2, rrect(xs[2], y, cw, h, 0, C.sky) + c.svg()) + w(3, room({ yaw: 0, pitch: 11, zoom: 42, at: [0, 0, 2.45], cx: cx(3), cy: y + h / 2 }, { board: false, panel: false, lamp: false }).done());
      const ln = 268, line = rrect(164, ln - 3, 759, 6, 3, C.ink) + xs.map((x, i) => `<circle cx="${cx(i)}" cy="${ln}" r="13" fill="${C.red}" stroke="#fffdf8" stroke-width="5"/>` + rrect(cx(i) - 34, ln + 24, 68, 14, 7, C.red) + bars(cx(i) - 66, ln + 50, [132, 96], { gap: 18, h: 9 })).join("");
      return picture(page(pics + line + pic(front({ zoom: 55, at: [0, 0, 2.45], cy: 508 }), [164, 372, 760, 280], { r: 16 }, (s) => { s.person(-2.3, -0.9, C.coral, { s: 2.1 }); s.person(-3.2, -0.6, C.ochre, { s: 1.95 }); s.person(2.4, -0.8, C.mint, { s: 2.05 }); })) + scroll(1)); } },
  ],
};
