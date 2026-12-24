import { scene, C, picture as frame, page, PAGE, windowed, sky, card, scroll, bars, rrect, dot, hand } from "../kit.mjs";
const SW = ' stroke-width=".8" stroke-linejoin="round"', picture = (svg) => frame(`<g${SW}>${svg.replaceAll(SW, "")}</g>`); // the shared stroke once instead of on every face: keeps the files small
/* The animals: one side-view drawing each, feet on y = 0, about 100 px to one unit. Far legs are darker. */
const p = (d, fill, x = "") => `<path d="${d}" fill="${fill}" ${x}/>`, eye = (x, y, r = 2.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${C.ink}"/>`;
const GREY = "#7d8288", GREY_D = "#5d636a", RUST = "#b9683f", RUST_D = "#8f4c2d", BROWN = "#6b4a36", BROWN_D = "#4d3426", FOX = "#dd7a35", FOX_D = "#a9551f", CREAM = "#f4e6cf", BONE = "#8a6038";
const ART = {
  wolf: p("M-36-44-22-40-25-22-32-14-28 0h-11l-4-15 5-10ZM14-42 28-40 24-16 26 0H15l-3-18Z", GREY_D) +
    p("M-50-58C-70-58-82-38-84-14-70-18-56-34-46-44Z", GREY_D) +
    p("M-54-52C-52-66-36-68-18-66 0-65 14-70 26-78L38-90 41-108 51-94 62-90 70-80 88-73 87-66 68-61 54-54C48-44 42-32 32-29L-16-34-28-30-36-28-46-17-42 0h-13l-4-18 6-14Z", GREY) +
    p("M20-40 38-36 35-17 38 0H25l-3-18Z", GREY) + p("M70-73 88-70 87-66 68-61 54-54C48-44 42-34 34-30 34-46 48-62 70-73Z", CREAM) + p("M83-75l7 2-1 5-6-1Z", C.ink) + eye(63, -80),
  deer: p("M-34-68-20-64-27-36-23 0h-8l-6-36ZM22-66 34-64 30-34 31 0h-8l-2-34Z", RUST_D) +
    `<path d="M54-138C48-152 36-158 34-178M42-159 26-164M35-170 46-182M62-139C64-154 76-160 80-178M71-159 86-162M78-170 68-184" fill="none" stroke="${BONE}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>` +
    p("M-52-80C-52-96-36-100-16-97 6-95 20-98 30-106L46-134 40-142 52-141 64-141 78-126 86-119 83-112 68-113 60-113C56-94 50-74 38-64L-14-64-32-62-42-38-38 0h-9l-6-38 4-24Z", RUST) +
    p("M26-68 40-66 36-34 38 0h-9l-3-34Z", RUST) + p("M-52-82c-8 4-8 14-5 20 5-2 9-8 9-16Z", CREAM) + p("M60-113 54-96C50-84 44-72 38-66 38-86 46-102 52-114Z", CREAM) + p("M81-122l6 3-2 5-6-1Z", C.ink) + eye(66, -130),
  bear: p("M-46-44-18-40-24-12-18 0h-22l-4-16ZM20-44 46-40 42-12 48 0H24l-4-20Z", BROWN_D) +
    p("M-70-46C-72-84-46-98-18-96 4-95 14-106 34-104 40-104 44-103 48-105 46-117 62-119 62-105L76-94 94-86 95-76 78-71 64-67C58-52 50-40 40-34L-26-32-34-26-32 0h-26l-4-22Z", BROWN) +
    p("M16-46 44-42 40-14 46 0H20l-4-18Z", BROWN) + p("M78-90 94-86 95-76 78-71C72-76 72-86 78-90Z", "#b98d63") + p("M89-88l7 2v6l-7-1Z", C.ink) + eye(70, -92),
  fox: p("M-26-32-14-28-18-10-14 0h-9l-4-12ZM12-32 22-30 19-12 21 0h-9l-2-14Z", FOX_D) +
    p("M-32-40C-52-52-78-46-92-24-76-14-50-18-32-28Z", FOX) + p("M-92-24C-88-32-82-38-74-42-76-32-74-24-70-18-80-17-87-19-92-24Z", CREAM) +
    p("M-38-36C-36-48-20-48-6-46 6-45 14-50 22-58L26-78 36-68 45-66 52-56 70-48 68-44 50-40 38-36C34-28 28-22 22-22L-14-24-26-20-30-12-26 0h-10l-3-14Z", FOX) +
    p("M12-30 24-28 22-12 24 0H14l-2-14Z", FOX) + p("M52-50 70-48 68-44 50-40 38-36C34-30 28-26 24-26 26-38 38-46 52-50Z", CREAM) + p("M66-50l5 2-2 4-4-1Z", C.ink) + eye(46, -57, 2.3),
  rabbit: p("M6-40C0-62 2-74 8-76 14-72 16-56 14-42Z", "#a58d72") + p("M12-40C10-62 16-74 22-74 27-68 24-52 20-40Z", "#c9b190") +
    p("M-30-10C-32-32-14-38 0-32 4-44 24-48 32-34 36-28 32-22 24-20 22-12 20-6 22 0H-22C-28-2-30-6-30-10Z", "#c9b190") + `<circle cx="-32" cy="-12" r="8" fill="#fffdf8"/>` + p("M-20 0C-24-16-6-24 2-10L4 0Z", "#a58d72") + eye(22, -34, 2.4),
  trout: `<g transform="rotate(-28)">` + p("M-40-30-64-46-58-28-64-12-40-24Z", "#d98a6a") + p("M-10-44 6-54 14-42Z", "#d98a6a") + p("M-46-27C-26-50 20-52 46-28 22-8-24-8-46-27Z", "#8fa9a4") + p("M-40-25C-20-14 22-12 46-28 22-8-24-8-40-25Z", CREAM) + `<g fill="#cb4335"><circle cx="-18" cy="-32" r="3"/><circle cx="-4" cy="-36" r="3"/><circle cx="10" cy="-33" r="3"/></g>` + eye(31, -31, 3) + `</g><ellipse cx="-42" cy="4" rx="27" ry="7" fill="#e8f5f4"/>`,
};
// where each animal stands (the same in every picture): [x, y, size, faces left]
const AT = { wolf: [-3.0, 0.5, 0.95], deer: [3.85, -1.7, 0.85, true], bear: [2.15, 1.75, 0.95, true], fox: [-3.9, -2.6, 0.95], rabbit: [-1.5, -3.1, 0.9], trout: [0.1, 0.75, 0.95] };
const RIVER = [[0, 3], [0.35, 1.8], [-0.2, 0.4], [0.5, -1.2], [-0.1, -2.7], [0.6, -4.6]];
// the one scene: a wooded valley with a waterfall, a river and six animals
function valley(cam, o = {}) {
  const s = scene(cam);
  if (o.board !== false) s.board(11, 9, "#d3dcaa"); else { s.flat([[-40, -14], [40, -14], [40, 9], [-40, 9]], "#cfd9a8"); s.mountain(-6.2, 5.6, 2, 2.6, "#a9cbb9", { turn: 0.3, snow: false }); s.mountain(6.2, 5.6, 2, 2.4, "#a9cbb9", { turn: 1.1, snow: false }); }
  s.band(RIVER, 1.35, "#e9dcb4"); s.band(RIVER, 0.95, C.water);
  s.flat(s.ring(0.05, 2.35, 0.95, 28, 0.5), C.water, { layer: 0.25 });
  s.mountain(-3.7, 3.3, 1.75, 2.9, C.mint, { turn: 0.2 }); s.mountain(-1.75, 3.7, 1.5, 3.3, "#74aaa6", { turn: 1 }); s.mountain(1.8, 3.7, 1.5, 3.0, "#74aaa6", { turn: 0.6 }); s.mountain(3.8, 3.3, 1.7, 2.5, C.sand, { turn: 0.7, snow: false });
  s.box(0, 3.3, 0, 1.5, 1.0, 1.75, "#8d8a83", { sortAt: [0, 2.95, 0.5], top: "#9db277" }); // the cliff and its waterfall
  s.wall([[-0.42, 2.78, 0], [0.42, 2.78, 0], [0.42, 2.78, 1.76], [-0.42, 2.78, 1.76]], "#bfe0e4", { sortAt: [0, 2.6, 0.5] }); [-0.22, 0.02, 0.25].forEach((x) => s.line([[x, 2.77, 1.7], [x, 2.77, 0.1]], "#fff", { solid: true, straight: true, w: 0.07 * s.scale, layer: 1, bias: -0.6 }));
  s.flat(s.ring(0, 2.6, 0.62, 20, 0.2), "#ffffff", { layer: 0.3, opacity: 0.8 });
  [[-5, 1.6, 1.05], [-4.6, -0.7, 0.95], [-1.5, 1.7, 0.75], [4.7, 1.0, 1.05], [5, -0.4, 0.9], [-5, -1.9, 0.85], [4.7, -3.4, 0.9], [2.0, -3.6, 0.75]].forEach(([x, y, k], i) => s.tree(x, y, k, i % 3 ? C.pine : C.green));
  [[1.5, -1.5, 0.6], [-1.0, -1.7, 0.55], [3.1, -3.4, 0.55], [-2.6, -3.7, 0.55]].forEach(([x, y, k]) => s.bush(x, y, k, "#7f9c5a"));
  for (const k of Object.keys(AT)) { const [x, y, z, left] = AT[k], big = z * (o.big || 1); if (k !== "trout") s.shade(x, y, 0.62 * big, 0.2 * big, { opacity: 0.24 }); s.sprite([x, y, 0], `<g transform="scale(${left ? -0.62 : 0.62} .62)">${ART[k]}</g>`, { size: big, bias: -0.25 }); }
  return s;
}
// a curved red arrow over the ground from the food to the animal that eats it
function eats(s, a, b, from, to, lift = 1) {
  const A = s.P([AT[a][0] + from[0], AT[a][1], from[1]]), B = s.P([AT[b][0] + to[0], AT[b][1], to[1]]), M = [(A[0] + B[0]) / 2, Math.min(A[1], B[1]) - lift * s.scale];
  const at = (t) => [0, 1].map((i) => (1 - t) ** 2 * A[i] + 2 * t * (1 - t) * M[i] + t * t * B[i]), q = at(1), r = at(0.9), g = Math.atan2(q[1] - r[1], q[0] - r[0]) * 180 / Math.PI, n = (v) => v.map((k) => k.toFixed(1)).join(" ");
  const shape = (c, w) => `<path d="M${n(A)}Q${n(M)} ${n(at(1))}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/><path d="M-20-15 4 0-20 15" transform="translate(${n(q)}) rotate(${g.toFixed(1)})" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return shape("#fffdf8", 17) + shape(C.red, 9);
}
const flat = (o = {}) => ({ yaw: 0, pitch: 20, zoom: 72, at: [0, -0.2, 1.1], cx: 544, cy: 300, ...o });
const pic = (cam) => sky(PAGE.x, PAGE.y, PAGE.w, 440) + valley(flat(cam), { board: false, big: 1.15 }).svg();
const top = (inner) => windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, inner);
export default {
  "3d": [
    { alt: "A wooded valley with a waterfall, a river and small animals, seen from high above", draw: () => { const s = valley({ yaw: 28, pitch: 40, zoom: 57, at: [0, 0.1, 0.8], cy: 352 }); s.camera(-4, 1, 6.3); return picture(s.svg() + scroll(0)); } },
    { alt: "The camera follows the river along a dashed line, past the wolf, the bear, the deer, the fox and the rabbit", draw: () => { const s = valley({ yaw: 8, pitch: 34, zoom: 74, at: [0, -0.4, 0.8] }, { big: 1.15 }); s.line(RIVER.slice(1).map((q) => [...q, 0.03]), C.red, { layer: 0.5 }); s.camera(0.1, -2.3, 0.05, { size: 1.15 }); return picture(s.svg() + scroll(0.5)); } },
    { alt: "Red arrows lead from each food to the animal that eats it: rabbit to fox, deer to wolf, trout to bear", draw: () => { const s = valley({ yaw: -8, pitch: 34, zoom: 74, at: [0, -0.4, 0.8] }, { big: 1.15 }); return picture(s.svg() + eats(s, "deer", "wolf", [-0.95, 0.6], [1.15, 0.45], 0.05) + eats(s, "rabbit", "fox", [-0.1, 1.05], [0, 0.95], 0.7) + eats(s, "trout", "bear", [0.45, 0.75], [0, 1.4], 0.8) + scroll(1)); } },
  ],
  "2d": [
    { alt: "An article page with a big picture of the valley and its animals and a headline", draw: () => picture(page(top(pic()) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "The same picture with four numbered notes; a finger taps one and its text opens", draw: () => { const s = scene(flat()), d = [["wolf", -0.55, 1.2], ["bear", 0.5, 1.45], ["deer", 0.7, 1.25], ["fox", -0.3, 1.05]].map(([k, x, h], i) => [...s.P([AT[k][0] + x, AT[k][1], h]), i + 1]); return picture(page(top(pic()) + d.map(([x, y, n]) => dot(x, y, n)).join("") + bars(184, 616, [640, 600, 420])) + card(500, 440, 300, 3) + hand(d[2][0] + 8, d[2][1] + 16, { s: 0.9 }) + scroll(0.5)); } },
    { alt: "Three big numbers with short notes, then a closing picture of the animals by the river", nums: ["7", "420", "60%"], draw: () => picture(page([254, 484, 714].map((x) => bars(x, 158, [120, 84], { gap: 20 })).join("") + windowed(PAGE.x, 226, PAGE.w, 462, 0, sky(PAGE.x, 226, PAGE.w, 462, "#f0b98a", "#f8e6c4") + valley(flat({ zoom: 76, cy: 500 }), { board: false, big: 1.15 }).svg())) + scroll(1)) },
  ],
};
