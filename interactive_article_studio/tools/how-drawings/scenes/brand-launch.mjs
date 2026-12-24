// "Product launch": one pair of over-ear headphones on a white plinth on a small stage, then its four colours.
import { scene, C, picture, page, PAGE, windowed, card, scroll, bars, rrect, dot, hand, light, dark } from "../kit.mjs";
const COLORS = ["#c8743c", "#4b4f5a", "#e48a92", "#7f9a5e"]; // copper (the hero), graphite, rose, moss
// smaller files: nothing drawn that lies fully left or right of x0..x1, and every polygon as a short relative path
const slim = (s, x0 = 0, x1 = 1088) => { const g = (n) => String(Math.round(n * 10) / 10); return `<g stroke-width=".8" stroke-linejoin="round">` + s.svg().replace(/<polygon points="([^"]+)" fill="([^"]+)"( stroke="[^"]+" stroke-width=".8" stroke-linejoin="round")?\/>\n?/g, (m, p, c, st) => { const q = p.split(" ").map((v) => v.split(",").map(Number)), xs = q.map((v) => v[0]); if (Math.max(...xs) < x0 || Math.min(...xs) > x1) return ""; return `<path fill="${c}"${st ? ` stroke="${c}"` : ""} d="M${q[0].map(g).join(" ")}l${q.slice(1).map((v, i) => g(v[0] - q[i][0]) + " " + g(v[1] - q[i][1])).join(" ")}z"/>`; }).replace(/(<path fill="[^"]+" stroke="[^"]+" d=")([^"]+)"\/>(?:\1[^"]+"\/>)+/g, (m, h) => h + m.split(h).slice(1).map((v) => v.slice(0, -3)).join("") + '"/>') + "</g>"; };
const PAD = "#3a3532", METAL = "#cfd0cc", WHITE = "#f1eee6", f1 = (n) => n.toFixed(1), rad = Math.PI / 180;
const face = (s, q, color, at, o = {}) => { const p = q.map(s.P); let a = 0; p.forEach((u, i) => { const v = p[(i + 1) % p.length]; a += u[0] * v[1] - v[0] * u[1]; }); if (a < 0) s.add(`<polygon points="${p.map((u) => f1(u[0]) + "," + f1(u[1])).join(" ")}" fill="${color}"/>`, at || q[0], o); };

/* the headphones, standing on z; rot turns them */
function headphones(s, x, y, z, color, o = {}) {
  const r = (o.rot || 0) * rad, L = ([a, b, c]) => [x + a * Math.cos(r) - b * Math.sin(r), y + a * Math.sin(r) + b * Math.cos(r), z + c], n = o.n || 26;
  const ov = (px, k) => [...Array(n).keys()].map((i) => { const a = i / n * 2 * Math.PI; return L([px, 0.5 * k * Math.cos(a), 0.62 + 0.6 * k * Math.sin(a)]); });
  // oval slab across the x axis, from size k1 at x1 to size k2 at x2
  const slab = (x1, k1, x2, k2, c, bias = 0) => { const fs = [...Array(n).keys()].map((i) => [i, (i + 1) % n, n + (i + 1) % n, n + i]); fs.push([...Array(n).keys()], [...Array(n).keys()].map((i) => n + i)); s.mesh([...ov(x1, k1), ...ov(x2, k2)], fs, c, { bias }); };
  // piece of the head band between two angles
  const seg = (a, b, r0, r1, d, c, bias) => { const q = [[a, r1], [b, r1], [b, r0], [a, r0]].map(([g, k]) => [k * Math.cos(g), 1.62 + k * 0.98 * Math.sin(g)]); s.mesh([...q.map((p) => L([p[0], -d, p[1]])), ...q.map((p) => L([p[0], d, p[1]]))], [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6]], c, { bias }); };
  const N = o.n || 22; for (let i = 0; i < N; i++) { const a = i / N * Math.PI, b = (i + 1) / N * Math.PI; seg(a, b, 0.98, 1.1, 0.17, color, 0); if (i > 3 && i < N - 4) seg(a, b, 0.86, 0.98, 0.14, PAD, -0.45); }
  for (const m of [-1, 1]) {
    const bx = (u0, u1, d, z0, z1, c, bias) => s.mesh([[u0, -d, z0], [u1, -d, z0], [u1, d, z0], [u0, d, z0], [u0, -d, z1], [u1, -d, z1], [u1, d, z1], [u0, d, z1]].map((p) => L([p[0] * m, p[1], p[2]])), [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]], c, { bias });
    bx(1.0, 1.08, 0.1, 1.1, 1.64, METAL, 0.01); bx(0.96, 1.12, 0.19, 1.42, 1.66, color, -0.02);
    slab(0.66 * m, 0.86, 0.72 * m, 0.93, PAD); slab(0.72 * m, 0.93, 0.9 * m, 0.93, PAD); slab(0.9 * m, 0.98, 0.95 * m, 0.98, METAL); slab(0.95 * m, 1, 1.16 * m, 1, color); slab(1.16 * m, 1, 1.27 * m, 0.8, color); slab(1.27 * m, 0.56, 1.3 * m, 0.54, light(color, 0.28));
  }
}
const plinth = (s, x, y, r, h, puck) => { s.shade(x, y, r * 1.15, r * 1.05); s.cyl(x, y, 0, r, h, WHITE, { n: puck ? 36 : 56, layer: 0.9, sortAt: [x, y, 0] }); if (puck) s.cyl(x, y, h, r * 0.9, 0.07, puck, { n: 36, layer: 0.9, sortAt: [x, y, 0], bias: -0.1 }); face(s, s.ring(x + 0.05, y - 0.03, r * 0.83, 32, r * 0.42).map((p) => [...p, h + (puck ? 0.075 : 0.005)]), puck ? dark(puck, 0.22) : "#d3ccbd", [x, y, 0], { layer: 0.9, bias: -0.2 }); };
const curtain = (s, x0, x1, y, h) => { const n = Math.round(Math.abs(x1 - x0) / 0.3), d = (x1 - x0) / n; for (let i = 0; i < n; i++) s.cyl(x0 + (i + 0.5) * d, y + (i % 2 ? 0.08 : 0), 0, 0.2, h, i % 2 ? C.coral : C.red, { n: 10, layer: 0.6 }); };

/* the one scene: a stage with a curtain, two spotlights and the plinth. o.colors: the four colours side by side */
const PH = 0.95, ROT = 20;
function stage(cam, o = {}) {
  const s = scene(cam), flat = o.board === false, floor = "#efe0c2";
  if (flat) { s.flat([[-30, -12], [30, -12], [30, 3.6], [-30, 3.6]], floor); s.box(0, 3.7, 0, 40, 0.1, 9, C.teal, { layer: 0.3 }); } else { s.board(11, 8, floor); s.box(0, 3.7, 0, 11, 0.16, 4.9, C.teal, { layer: 0.3 }); }
  const half = flat ? 9 : 5.4; curtain(s, -half, -3.3, 3.2, flat ? 9 : 4.7); curtain(s, 3.3, half, 3.2, flat ? 9 : 4.7); if (!flat) s.box(0, 3.15, 4.45, 11, 0.6, 0.5, dark(C.red, 0.12), { layer: 0.62 });
  // soft round light on the back wall and on the floor
  const wy = 3.6, disc = [...Array(48).keys()].map((i) => [2.75 * Math.cos(i / 48 * 2 * Math.PI), wy, 2.55 + 1.75 * Math.sin(i / 48 * 2 * Math.PI)]); face(s, disc, light(C.teal, 0.26), [0, wy, 2], { layer: 0.4 }); face(s, disc.map(([x, y, z]) => [x * 0.72, y, 2.55 + (z - 2.55) * 0.72]), light(C.teal, 0.42), [0, wy, 2], { layer: 0.41 });
  s.flat(s.ring(0, 0, o.colors ? 5 : 2.7, 48, 2.3), "#fbf0d6"); 
  if (!o.colors) for (const m of [-1, 1]) { // two spotlights hanging from the beam above the curtain
    const x = 2.7 * m, y = 2.7, a = { layer: 0.63, sortAt: [x, y, 4] }; s.box(x, y + 0.1, 4.35, 0.12, 0.12, 0.3, C.ink, a); s.box(x, y, 3.95, 0.56, 0.6, 0.46, C.ink, { ...a, bias: -0.1 }); s.box(x - 0.06 * m, y - 0.32, 3.98, 0.44, 0.06, 0.36, "#ffe2a0", { ...a, bias: -0.2 });
    if (o.beams) { const q = [[x - 0.2, y - 0.36, 4.1], [x + 0.2, y - 0.36, 4.1], [1.5, 0, PH], [-1.5, 0, PH]].map(s.P); s.add(`<polygon points="${q.map((p) => f1(p[0]) + "," + f1(p[1])).join(" ")}" fill="#ffe9ad" opacity=".3"/>`, [0, 0, 0], { layer: 0.95 }); }
  }
  if (o.colors) COLORS.forEach((c, i) => { const x = (i - 1.5) * 2.75, y = -0.7; plinth(s, x, y, 1.18, 0.7, c); headphones(s, x, y, 0.77, c, { rot: ROT, n: 16 }); });
  else { plinth(s, 0, 0, 1.55, PH); headphones(s, 0, 0, PH, COLORS[0], { rot: ROT }); }
  return s;
}
const TAG = `<path d="M0 0 26 22V96a8 8 0 0 1-8 8H-18a8 8 0 0 1-8-8V22Z" fill="${C.red}"/><circle cy="22" r="7" fill="${C.cream}"/>`;
// the offer: price tag, two lines and the pre-order button
const offer = () => `<g filter="url(#card)">${rrect(48, 496, 330, 160, 14, "#fffdf8")}</g><g transform="translate(152 548) rotate(90) scale(.72)">${TAG}</g>` + rrect(176, 522, 130, 14, 7, C.ink) + bars(176, 552, [170, 120]) + button(72, 594, 210) + hand(262, 604, { s: 0.42 });
const button = (x, y, w) => rrect(x, y, w, 44, 22, C.red) + rrect(x + w * 0.24, y + 17, w * 0.52, 10, 5, "#fff");
const win = (x, y, w, h, zoom, z, o = {}, cx = 544) => windowed(x, y, w, h, o.r ?? 20, slim(stage({ yaw: o.yaw ?? 0, pitch: 13, zoom, at: [0, 0, z], cx, cy: y + h / 2 }, { board: false, ...o }), x, x + w));
// points on the headphones: cushion, microphone, battery band, touch plate, hinge
const SPOTS = [[0.78, -0.42, 0.34], [-1.08, -0.42, 0.3], [0, -0.17, 2.66], [1.1, -0.48, 0.84], [-1.04, -0.19, 1.55]].map(([a, b, c]) => [a * Math.cos(ROT * rad) - b * Math.sin(ROT * rad), a * Math.sin(ROT * rad) + b * Math.cos(ROT * rad), PH + c]);
export default {
  "3d": [
    { alt: "Copper-coloured headphones on a white plinth, lit by two spotlights on a stage", draw: () => { const s = stage({ yaw: 14, pitch: 22, zoom: 86, at: [0, 0, 2.1], cy: 356 }, { beams: true }); return picture(slim(s) + scroll(0)); } },
    { alt: "The camera moves round the headphones past five numbered details", draw: () => { const s = stage({ yaw: -40, pitch: 27, zoom: 110, at: [0, 0, 2.05], cy: 350 }); const r = 2.3, arc = [...Array(31).keys()].map((i) => { const a = (-175 + i * 5.4) * rad; return [r * Math.cos(a), r * Math.sin(a), 0.05]; }); s.line(arc, C.red, { layer: 2, w: 7, straight: true }); s.camera(...arc[6], { size: 1.25 }); SPOTS.forEach((p, i) => { const q = s.P(p); s.add(dot(q[0], q[1], i + 1, { r: 20 }), p, { layer: 4 }); }); return picture(slim(s) + scroll(0.5)); } },
    { alt: "The same headphones in four colours on four plinths, with a price tag and a pre-order button", draw: () => { const s = stage({ yaw: 12, pitch: 24, zoom: 86, at: [0, -0.7, 1.5], cy: 292 }, { colors: true }); return picture(slim(s) + offer() + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the headphones and a headline", draw: () => picture(page(win(PAGE.x, PAGE.y, PAGE.w, 440, 112, 2.2) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The headphones close up with five numbered notes; the note on the touch controls is open", draw: () => { const cam = { yaw: 0, pitch: 13, zoom: 132, at: [0, 0, 2.3], cx: 430, cy: 260 }, d = SPOTS.map(scene(cam).P), b = d[3]; return picture(page(win(PAGE.x, PAGE.y, PAGE.w, 440, 132, 2.3, {}, 430) + d.map((p, i) => dot(p[0], p[1], i + 1, { r: 22, color: i === 3 ? C.red : C.navy })).join("") + card(640, b[1] - 60, 270, 3) + hand(b[0] + 12, b[1] + 16, { s: 0.8 }) + rrect(184, 512, 300, 22, 8, C.ink) + bars(184, 556, [700, 660, 690, 480])) + scroll(0.5)); } },
    { nums: ["60 h", "250 g", "$349"], alt: "Three big numbers for battery life, weight and price, and a closing picture of the headphones", draw: () => {
      const cx = [286, 544, 802], cap = cx.map((x) => bars(x - 60, 268, [120, 80].map((w) => w)).replace(/x="[\d.]+"(?= y="290)/, `x="${x - 40}"`)).join("");
      const bat = rrect(cx[0] - 54, 178, 100, 58, 12, C.ink) + rrect(cx[0] + 48, 194, 9, 26, 4, C.ink) + rrect(cx[0] - 46, 186, 84, 42, 6, "#fffdf8") + [0, 1, 2].map((i) => rrect(cx[0] - 41 + i * 26, 191, 22, 32, 4, C.green)).join("");
      const kg = `<path d="M${cx[1] - 34} 194h68l14 46h-96Z" fill="${C.navy}"/><circle cx="${cx[1]}" cy="184" r="12" fill="none" stroke="${C.navy}" stroke-width="7"/>`;
      const tag = `<g transform="translate(${cx[2] + 46} 208) rotate(90) scale(.95)">${TAG}</g>`;
      return picture(page(bat + kg + tag + cap + win(184, 334, 720, 326, 84, 2.2, { r: 16 })) + scroll(1)); } },
  ],
};
