// Drawing kit for the "How it works" pictures (templates/<id>/how/*.svg). Plain JavaScript, no libraries.
// One small 3D scene per template; every step is the SAME scene with another camera, so objects never change.
// World units: x right, y away from the viewer, z up. The scene is about 10 x 10 units, centred on 0,0.
export const W = 1088, H = 688;
export const C = { cream: "#fbf4e4", paper: "#f3e8d0", sand: "#e9cf9c", ochre: "#d9a24e", coral: "#e0745c", red: "#cb4335", teal: "#3b8b86", mint: "#86beb4", sky: "#a9d3d2",
  green: "#4f8a5b", pine: "#2c5f4c", navy: "#2b4a5a", ink: "#2a2622", grey: "#9a958b", stone: "#cfc7b8", white: "#ffffff", wood: "#b9824f", water: "#5fa9b5", night: "#23394a" };
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a, b, t) => { const p = hex(a), q = hex(b); return "#" + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
export const dark = (c, t = 0.2) => mix(c, "#2a2622", t), light = (c, t = 0.25) => mix(c, "#ffffff", t);
const f = (n) => (Math.round(n * 10) / 10).toString();
const pts = (a) => a.map((p) => f(p[0]) + "," + f(p[1])).join(" ");

/* ───────── 3D scene ─────────
 * cam: { yaw (degrees, turns the scene), pitch (90 = straight above, 8 = almost level), zoom (px per unit), at: [x,y,z] shown at (cx, cy) } */
export function scene(cam) {
  const yaw = (cam.yaw || 0) * Math.PI / 180, pit = (cam.pitch ?? 32) * Math.PI / 180, Z = cam.zoom || 62, at = cam.at || [0, 0, 0], cx = cam.cx ?? W / 2, cy = cam.cy ?? H / 2 + 20;
  const cY = Math.cos(yaw), sY = Math.sin(yaw), cP = Math.cos(pit), sP = Math.sin(pit);
  const view = ([x, y, z]) => { x -= at[0]; y -= at[1]; z -= at[2]; const X = x * cY - y * sY, Y = x * sY + y * cY; return [X, Y * sP + z * cP, Y * cP - z * sP]; }; // right, up, away
  const P = (p) => { const v = view(p); return [cx + v[0] * Z, cy - v[1] * Z]; };
  const items = []; // {d: depth, layer, svg}
  const add = (svg, at3, o = {}) => { items.push({ d: view(at3)[2] + (o.bias || 0), layer: o.layer ?? 1, svg }); };
  const L = [-0.45, 0.62, -0.64]; // light in view space (from the upper left, in front)
  function mesh(verts, faces, color, o = {}) {
    const c = verts.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]).map((v) => v / verts.length), vc = view(c);
    let s = "";
    faces.forEach((fc) => {
      const idx = fc.i || fc, V = idx.map((i) => view(verts[i]));
      const u = [0, 1, 2].map((k) => V[1][k] - V[0][k]), w = [0, 1, 2].map((k) => V[2][k] - V[0][k]);
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const m = Math.hypot(...n) || 1; n = n.map((k) => k / m);
      const mid = V.reduce((a, v) => a.map((k, j) => k + v[j] / V.length), [0, 0, 0]);
      if (n[0] * (mid[0] - vc[0]) + n[1] * (mid[1] - vc[1]) + n[2] * (mid[2] - vc[2]) < 0) n = n.map((k) => -k); // outward
      if (n[2] > -0.005) return; // turned away
      const lit = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]), base = fc.c || color, col = lit > 0.62 ? light(base, (lit - 0.62) * 0.5) : dark(base, (0.62 - lit) * 0.62);
      s += `<polygon points="${pts(idx.map((i) => P(verts[i])))}" fill="${col}" stroke="${col}" stroke-width=".8" stroke-linejoin="round"/>`;
    });
    if (o.opacity) s = `<g opacity="${o.opacity}">${s}</g>`;
    if (s) add(s, o.sortAt || c, o);
  }
  const spin = (x, y, px, py, r) => { r = (r || 0) * Math.PI / 180; const a = px - x, b = py - y; return [x + a * Math.cos(r) - b * Math.sin(r), y + a * Math.sin(r) + b * Math.cos(r)]; };
  // footprint (array of [x,y]) pulled up from z to z+h
  function prism(foot, z, h, color, o = {}) {
    const n = foot.length, v = [...foot.map((p) => [p[0], p[1], z]), ...foot.map((p) => [p[0], p[1], z + h])], fs = [];
    for (let i = 0; i < n; i++) fs.push({ i: [i, (i + 1) % n, n + (i + 1) % n, n + i], c: o.side });
    fs.push({ i: [...Array(n).keys()].map((i) => n + i), c: o.top }); mesh(v, fs, color, o);
  }
  const rect = (x, y, w, d, r) => [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]].map((p) => spin(x, y, p[0], p[1], r));
  const ring = (x, y, r, n = 32, ry) => [...Array(n).keys()].map((i) => [x + r * Math.cos(i / n * 2 * Math.PI), y + (ry || r) * Math.sin(i / n * 2 * Math.PI)]);
  const S = {
    cam, P, add, mesh, prism, rect, ring, scale: Z,
    // box centred on x,y standing on z
    box: (x, y, z, w, d, h, color, o = {}) => prism(rect(x, y, w, d, o.rot), z, h, color, o),
    cyl: (x, y, z, r, h, color, o = {}) => prism(ring(x, y, r, o.n || 32), z, h, color, o),
    cone: (x, y, z, r, h, color, o = {}) => { const n = o.n || 24, b = ring(x, y, r, n), v = [...b.map((p) => [p[0], p[1], z]), [x, y, z + h]]; mesh(v, b.map((_, i) => [i, (i + 1) % n, n]), color, o); },
    // roof with a ridge along the width (rot turns it)
    gable: (x, y, z, w, d, h, color, o = {}) => { const b = rect(x, y, w, d, o.rot), a = spin(x, y, x - w / 2, y, o.rot), e = spin(x, y, x + w / 2, y, o.rot); mesh([...b.map((p) => [p[0], p[1], z]), [a[0], a[1], z + h], [e[0], e[1], z + h]], [[0, 1, 5, 4], [2, 3, 4, 5], { i: [1, 2, 5], c: o.end }, { i: [3, 0, 4], c: o.end }], color, o); },
    ball: (x, y, z, r, color, o = {}) => { const p = P([x, y, z]), R = r * Z, id = "b" + color.slice(1); add(`<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(R)}" fill="url(#${id})"/>`, [x, y, z], o); balls.add(color); },
    // flat shape lying on the ground (paths, water, lawns): points [x,y]; drawn under everything
    flat: (points, color, o = {}) => add(`<polygon points="${pts(points.map((p) => P([p[0], p[1], o.z || 0])))}" fill="${color}" stroke="${o.stroke || "none"}" stroke-width="${o.sw || 0}" stroke-linejoin="round" ${o.opacity ? `opacity="${o.opacity}"` : ""}/>`, [0, 0, 0], { layer: o.layer ?? 0.2 }),
    // smooth band on the ground (road, river, trail) through points [x,y]; width in units
    band: (points, width, color, o = {}) => { const q = smooth(points, 10), a = [], b = []; q.forEach((p, i) => { const n = q[Math.min(i + 1, q.length - 1)], m = q[Math.max(i - 1, 0)], dx = n[0] - m[0], dy = n[1] - m[1], l = Math.hypot(dx, dy) || 1; a.push([p[0] - dy / l * width / 2, p[1] + dx / l * width / 2]); b.unshift([p[0] + dy / l * width / 2, p[1] - dx / l * width / 2]); }); S.flat([...a, ...b], color, o); },
    // line in space: points [x,y,z]; dashed by default (the camera's or a walker's route)
    line: (points, color = C.red, o = {}) => { const q = o.straight ? points : smooth(points, 12); add(`<polyline points="${pts(q.map(P))}" fill="none" stroke="${color}" stroke-width="${o.w || 6}" stroke-linecap="round" stroke-linejoin="round" ${o.solid ? "" : `stroke-dasharray="${o.dash || "14 13"}"`}/>`, points[0], { layer: o.layer ?? 0.5, bias: o.bias }); },
    // soft shadow on the ground under an object
    shade: (x, y, rx, ry, o = {}) => { const p = ring(x, y, rx, 28, ry).map((q) => P([q[0] + 0.12, q[1] - 0.06, o.z || 0])); add(`<polygon points="${pts(p)}" fill="#3a2c18" opacity="${o.opacity || 0.16}" filter="url(#soft)"/>`, [0, 0, 0], { layer: 0.4 }); },
    // 2D drawing that always faces the reader, its foot at a point in space. svg is drawn around 0,0 with y up as negative; size: px of the drawing per unit
    sprite: (p3, svg, o = {}) => { const p = P(p3), k = (o.px || Z / 62) * (o.size || 1); add(`<g transform="translate(${f(p[0])} ${f(p[1])}) scale(${f(k * 100) / 100})">${svg}</g>`, p3, { bias: -0.2, ...o }); },
    // the thick paper board every 3D scene stands on (top at z = 0)
    board: (w = 11, d = 9, top = C.cream, o = {}) => { const lay = o.layers || [C.teal, C.sand, C.coral, C.cream]; const h = 0.17; lay.forEach((c, i) => { const k = (lay.length - 1 - i); S.box(0, 0, -h * (k + 1), w + k * 0.1, d + k * 0.1, h, c, { layer: -2 + i * 0.1, top: k ? undefined : top }); }); const g = ring(0, 0, w * 0.6, 40, d * 0.66).map((q) => P([q[0], q[1], -h * lay.length - 0.3])); add(`<polygon points="${pts(g)}" fill="#4a3617" opacity=".26" filter="url(#softer)"/>`, [0, 0, 0], { layer: -3 }); },
    /* ready-made objects; the same call gives the same object in every step */
    tree: (x, y, s = 1, color = C.pine, o = {}) => { const z = o.z || 0; S.shade(x, y, 0.45 * s, 0.4 * s, { z }); S.cyl(x, y, z, 0.07 * s, 0.35 * s, C.wood, { n: 10 }); [[0.52, 0.3, 0.75], [0.42, 0.72, 0.65], [0.3, 1.1, 0.6]].forEach(([r, b, h], i) => S.cone(x, y, z + b * s, r * s, h * s, i % 2 ? light(color, 0.08) : color, { n: 14, bias: -0.02 * i })); },
    bush: (x, y, s = 1, color = C.green, o = {}) => { const z = o.z || 0; S.shade(x, y, 0.5 * s, 0.42 * s, { z }); S.cyl(x, y, z, 0.07 * s, 0.5 * s, C.wood, { n: 10 }); S.ball(x, y, z + 0.85 * s, 0.5 * s, color, { bias: -0.05 }); },
    house: (x, y, o = {}) => { const w = o.w || 1.5, d = o.d || 1.2, h = o.h || 0.95, r = o.rot || 0, z = o.z || 0, wall = o.wall || C.cream, roof = o.roof || C.red, rh = o.roofH || 0.65; S.shade(x, y, w * 0.75, d * 0.75, { z }); S.box(x, y, z, w, d, h, wall, { rot: r, sortAt: [x, y, z + 0.1] });
      const front = (u, v0, v1, w2, col) => { const q = [[u - w2 / 2, v0], [u + w2 / 2, v0], [u + w2 / 2, v1], [u - w2 / 2, v1]].map(([a, b]) => { const g = spin(x, y, x + a, y - d / 2 - 0.01, r); return [g[0], g[1], z + b]; }); quad(q, col, x, y, z, r); };
      front(o.door ?? 0, 0, h * 0.62, w * 0.17, o.doorColor || dark(roof, 0.1)); [-0.32, 0.32].forEach((k) => front(k * w, h * 0.38, h * 0.72, w * 0.17, o.lit ? "#ffd56b" : C.sky));
      S.gable(x, y, z + h, w * 1.14, d * 1.16, rh, roof, { rot: r, end: wall, sortAt: [x, y, z + 0.15], bias: -0.03 }); if (o.chimney !== false) { const g = spin(x, y, x + w * 0.27, y + d * 0.12, r); S.box(g[0], g[1], z + h + rh * 0.35, 0.18, 0.18, rh * 0.85, dark(wall, 0.2), { sortAt: [x, y, z + 0.2], bias: -0.06, rot: r }); } },
    // building with rows of windows
    tower: (x, y, w, d, h, color, o = {}) => { const z = o.z || 0, r = o.rot || 0; S.shade(x, y, w * 0.75, d * 0.75, { z }); S.box(x, y, z, w, d, h, color, { rot: r, sortAt: [x, y, z + 0.1], top: o.top }); const nx = o.cols || Math.max(2, Math.round(w / 0.42)), nz = o.rows || Math.max(2, Math.round(h / 0.5)); for (const side of [0, 1]) { const ww = side ? d : w, n = side ? Math.max(2, Math.round(d / 0.42)) : nx; for (let i = 0; i < n; i++) for (let j = 0; j < nz; j++) { const u = (i + 0.5) / n * ww - ww / 2, a = ww / n * 0.26, v = z + (j + 0.55) / nz * h, b = h / nz * 0.24; const q = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([e, g]) => { const k = side ? spin(x, y, x + w / 2 + 0.01, y + u + e, r) : spin(x, y, x + u + e, y - d / 2 - 0.01, r); return [k[0], k[1], v + g]; }); quad(q, o.win || light(color, 0.55), x, y, z, r); } } },
    mountain: (x, y, r, h, color = C.mint, o = {}) => { const n = 7, a0 = o.turn || 0.4, b = [...Array(n).keys()].map((i) => { const a = a0 + i / n * 2 * Math.PI, k = r * (0.86 + 0.2 * Math.abs(Math.sin(i * 2.3 + a0))); return [x + k * Math.cos(a), y + k * Math.sin(a) * 0.8]; }); S.shade(x, y, r * 1.05, r * 0.85, { opacity: 0.12 }); const top = [x, y, h], sn = o.snow === false ? 0 : 0.3; mesh([...b.map((p) => [p[0], p[1], 0]), top], b.map((_, i) => [i, (i + 1) % n, n]), color, { bias: o.bias }); if (sn) mesh([...b.map((p) => [x + (p[0] - x) * sn, y + (p[1] - y) * sn, h * (1 - sn)]), top], b.map((_, i) => [i, (i + 1) % n, n]), C.white, { sortAt: [x, y, h / 2], bias: (o.bias || 0) - 0.4 }); },
    car: (x, y, o = {}) => { const r = o.rot || 0, k = o.s || 1, c = o.color || C.red, long = o.long || 1.3; S.shade(x, y, long * 0.6 * k, 0.4 * k); [[-0.34, -0.29], [0.34, -0.29], [-0.34, 0.29], [0.34, 0.29]].forEach(([a, b]) => { const p = spin(x, y, x + a * long * k, y + b * k, r); S.box(p[0], p[1], 0, 0.26 * k, 0.1 * k, 0.24 * k, C.ink, { rot: r }); }); S.box(x, y, 0.13 * k, long * k, 0.6 * k, 0.28 * k, c, { rot: r, sortAt: [x, y, 0.1], bias: -0.05 }); const m = spin(x, y, x - 0.05 * long * k, y, r); S.box(m[0], m[1], 0.41 * k, long * 0.56 * k, 0.52 * k, 0.26 * k, C.sky, { rot: r, sortAt: [x, y, 0.1], bias: -0.1, top: c }); },
    truck: (x, y, o = {}) => { const r = o.rot || 0, k = o.s || 1, c = o.color || C.ochre; S.shade(x, y, 1.1 * k, 0.55 * k); [-0.62, 0.62].forEach((a) => [-0.36, 0.36].forEach((b) => { const p = spin(x, y, x + a * k, y + b * k, r); S.box(p[0], p[1], 0, 0.3 * k, 0.1 * k, 0.3 * k, C.ink, { rot: r }); })); const a = spin(x, y, x - 0.25 * k, y, r), b = spin(x, y, x + 0.8 * k, y, r); S.box(a[0], a[1], 0.18 * k, 1.5 * k, 0.76 * k, 1.0 * k, c, { rot: r, sortAt: [a[0], a[1], 0.1], bias: -0.05 }); S.box(b[0], b[1], 0.18 * k, 0.5 * k, 0.74 * k, 0.72 * k, light(c, 0.3), { rot: r, sortAt: [b[0], b[1], 0.1], bias: -0.05 }); const g = [[0.255, -0.3, 0.45], [0.255, 0.3, 0.45], [0.255, 0.3, 0.78], [0.255, -0.3, 0.78]].map(([u, v, w]) => { const p = spin(x, y, x + (0.8 + u) * k, y + v * k, r); return [p[0], p[1], w * k]; }); quad(g, C.sky, b[0], b[1], 0, r); },
    person: (x, y, color = C.coral, o = {}) => { const z = o.z || 0, k = o.s || 1; S.shade(x, y, 0.16 * k, 0.14 * k, { z }); S.cyl(x, y, z, 0.1 * k, 0.3 * k, C.navy, { n: 12 }); S.cone(x, y, z + 0.26 * k, 0.17 * k, 0.5 * k, color, { n: 14, bias: -0.03 }); S.ball(x, y, z + 0.8 * k, 0.12 * k, o.skin || "#c98f66", { bias: -0.06 }); },
    coins: (x, y, n = 5, o = {}) => { const k = o.s || 1, z = o.z || 0; S.shade(x, y, 0.34 * k, 0.3 * k, { z }); for (let i = 0; i < n; i++) S.cyl(x, y, z + i * 0.11 * k, 0.28 * k, 0.09 * k, i % 2 ? C.ochre : light(C.ochre, 0.18), { n: 24, bias: -0.03 * i }); },
    lamp: (x, y, o = {}) => { const k = o.s || 1; S.shade(x, y, 0.14 * k, 0.12 * k); S.cyl(x, y, 0, 0.045 * k, 1.5 * k, C.ink, { n: 10 }); S.ball(x, y, 1.6 * k, 0.15 * k, "#ffe2a0", { bias: -0.05 }); },
    bench: (x, y, o = {}) => { const r = o.rot || 0, k = o.s || 1; S.shade(x, y, 0.5 * k, 0.24 * k); [-0.32, 0.32].forEach((a) => { const p = spin(x, y, x + a * k, y, r); S.box(p[0], p[1], 0, 0.07 * k, 0.28 * k, 0.24 * k, C.ink, { rot: r }); }); S.box(x, y, 0.24 * k, 0.9 * k, 0.32 * k, 0.07 * k, C.wood, { rot: r, bias: -0.05 }); const b = spin(x, y, x, y + 0.16 * k, r); S.box(b[0], b[1], 0.34 * k, 0.9 * k, 0.05 * k, 0.26 * k, C.wood, { rot: r }); },
    // boat with a cabin, heading along its width
    boat: (x, y, o = {}) => { const r = o.rot || 0, k = o.s || 1, z = o.z || 0, c = o.color || C.red, hull = [[-0.9, -0.3], [0.55, -0.34], [1.05, 0], [0.55, 0.34], [-0.9, 0.3]].map(([a, b]) => spin(x, y, x + a * k, y + b * k, r)); S.shade(x, y, 1.05 * k, 0.42 * k, { z }); S.prism(hull, z, 0.34 * k, c, { top: C.wood }); const m = spin(x, y, x - 0.25 * k, y, r); S.box(m[0], m[1], z + 0.34 * k, 0.62 * k, 0.4 * k, 0.42 * k, C.cream, { rot: r, top: C.teal, bias: -0.08 }); S.cyl(m[0], m[1], z + 0.76 * k, 0.03 * k, 0.55 * k, C.ink, { n: 8, bias: -0.1 }); },
    // public building with columns and a flag (city hall, courthouse, museum)
    hall: (x, y, o = {}) => { const k = o.s || 1, w = 3 * k, d = 1.5 * k, c = o.color || C.cream; S.shade(x, y, w * 0.62, d * 0.8); S.box(x, y, 0, w * 1.1, d * 1.2, 0.16 * k, C.stone, { sortAt: [x, y + 0.2, 0] }); S.box(x, y + 0.15 * k, 0.16 * k, w * 0.94, d * 0.7, 1.05 * k, dark(c, 0.1), { sortAt: [x, y + 0.2, 0.1] }); for (let i = 0; i < 6; i++) S.cyl(x + (i - 2.5) * w * 0.17, y - d * 0.42, 0.16 * k, 0.09 * k, 1.05 * k, light(c, 0.3), { n: 14, sortAt: [x, y - 0.1, 0.3], bias: -0.02 * i }); S.wall([[-0.18, 0.16], [0.18, 0.16], [0.18, 0.85], [-0.18, 0.85]].map(([a, b]) => [x + a * k, y - 0.21 * k, b * k]), C.teal, { sortAt: [x, y + 0.1, 0.2] }); S.box(x, y, 1.21 * k, w * 1.04, d * 1.1, 0.14 * k, c, { sortAt: [x, y - 0.2, 0.5], bias: -0.1 }); const zt = 1.35 * k, a = w * 0.52, b = d * 0.55; S.mesh([[x - a, y - b, zt], [x + a, y - b, zt], [x, y - b, zt + 0.55 * k], [x - a, y + b, zt], [x + a, y + b, zt], [x, y + b, zt + 0.55 * k]], [{ i: [0, 1, 2], c }, { i: [3, 4, 5], c }, [0, 2, 5, 3], [1, 2, 5, 4]], o.roof || C.teal, { sortAt: [x, y - 0.3, 0.6], bias: -0.2 }); S.cyl(x, y, zt + 0.5 * k, 0.03 * k, 0.9 * k, C.ink, { n: 8, sortAt: [x, y - 0.3, 0.6], bias: -0.25 }); S.sprite([x, y, zt + 1.4 * k], `<path d="M0 0h34l-9 10 9 10H0Z" fill="${C.red}"/>`, { size: k, bias: -0.6 }); },
    // standing board with a drawing: w x h units, foot at x,y; svg is drawn in a 100-px-per-unit box from its top left corner
    sign: (x, y, w, h, o = {}) => { const z = o.z ?? 0.5; S.shade(x, y, w * 0.5, 0.18); [-0.4, 0.4].forEach((a) => S.cyl(x + a * w, y + 0.03, 0, 0.04, z + 0.1, C.wood, { n: 8 })); S.box(x, y, z, w, 0.08, h, o.color || "#fffdf8", { bias: -0.02 }); if (o.svg) { const p = P([x - w / 2, y - 0.05, z + h]), q = P([x + w / 2, y - 0.05, z + h]), r = P([x - w / 2, y - 0.05, z]), k = 100; add(`<g transform="matrix(${[(q[0] - p[0]) / (w * k), (q[1] - p[1]) / (w * k), (r[0] - p[0]) / (h * k), (r[1] - p[1]) / (h * k), p[0], p[1]].map((v) => v.toFixed(4)).join(" ")})">${o.svg}</g>`, [x, y, z + h / 2], { bias: -0.1 }); } },
    // 3D bar chart: columns side by side from x; hot = index of the red column
    columns: (x, y, vals, o = {}) => { const g = o.gap || 1.1, w = o.w || 0.75; vals.forEach((v, i) => { S.shade(x + i * g, y, w * 0.6, w * 0.55); S.box(x + i * g, y, 0, w, w, v, i === o.hot ? C.red : (o.colors || [C.teal, C.mint, C.ochre, C.green])[i % 4]); }); },
    // numbered map pin, plain pin, and the film camera of the 3D version (sprites)
    pin: (x, y, z = 0, n, o = {}) => S.sprite([x, y, z], pinSvg(n, o.color), { layer: 3, px: 1, ...o }),
    camera: (x, y, z = 0, o = {}) => S.sprite([x, y, z], cameraSvg(o.flip), { layer: 3, px: 1, ...o }),
    svg: () => items.sort((a, b) => a.layer - b.layer || b.d - a.d).map((i) => i.svg).join("\n"),
  };
  function quad(q, col, x, y, z, r) { // a flat patch on a wall, only when that wall faces the reader
    const V = q.map(view), n = (V[1][0] - V[0][0]) * (V[2][1] - V[0][1]) - (V[1][1] - V[0][1]) * (V[2][0] - V[0][0]); if (n <= 0.0001) return;
    add(`<polygon points="${pts(q.map(P))}" fill="${col}"/>`, [x, y, z + 0.1], { bias: -0.02 });
  }
  S.wall = (q, col, o = {}) => { const m = o.sortAt || q[0]; quad(q, col, m[0], m[1], m[2] - 0.1); };
  return S;
}
const balls = new Set();
function smooth(p, k) { if (p.length < 3) return p; const out = []; for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]; for (let j = 0; j < k; j++) { const t = j / k; out.push(b.map((_, n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t))); } } out.push(p[p.length - 1]); return out; }

/* ───────── flat pieces, in picture pixels (1088 x 688) ───────── */
const shadow = 'filter="url(#card)"';
export const rrect = (x, y, w, h, r, fill, extra = "") => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${r}" fill="${fill}" ${extra}/>`;
export const pinSvg = (n, color = C.red) => `<ellipse cx="0" cy="1" rx="11" ry="4" fill="#3a2c18" opacity=".25"/><path d="M0 0C-9-20-25-29-25-49a25 25 0 0 1 50 0C25-29 9-20 0 0Z" fill="${color}"/><circle cy="-49" r="16" fill="#fff"/>` + (n ? num(0, -49, n, C.ink, 21) : "");
export const cameraSvg = (flip) => `<g ${flip ? 'transform="scale(-1 1)"' : ""}><path d="M0-34-20 0M0-34 20 0M0-34V0" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/><rect x="-24" y="-64" width="42" height="30" rx="5" fill="${C.ink}"/><path d="M18-56 36-65v32L18-42Z" fill="${C.ink}"/><circle cx="-14" cy="-74" r="12" fill="${C.ink}"/><circle cx="9" cy="-76" r="14" fill="${C.ink}"/><circle cx="-14" cy="-74" r="4" fill="${C.sand}"/><circle cx="9" cy="-76" r="5" fill="${C.sand}"/></g>`;
export const num = (x, y, n, color = "#fff", size = 26) => `<text x="${f(x)}" y="${f(y + size * 0.36)}" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-weight="700" font-size="${size}" fill="${color}">${n}</text>`;
// numbered note on a picture
export const dot = (x, y, n, o = {}) => `<g ${shadow}><circle cx="${f(x)}" cy="${f(y)}" r="${o.r || 25}" fill="${o.color || C.red}" stroke="#fff" stroke-width="4"/></g>` + (n ? num(x, y, n) : "");
// a line of text drawn as bars (never real words)
export const bars = (x, y, widths, o = {}) => widths.map((w, i) => rrect(x, y + i * (o.gap || 22), w, o.h || 10, 5, o.color || "#b9b0a0")).join("");
// the caption card of an article: a dark heading bar and grey text bars
export const card = (x, y, w = 270, lines = 3, o = {}) => { const h = 58 + lines * 22; return `<g ${shadow}>${rrect(x, y, w, h, 12, "#fffdf8")}</g>` + rrect(x + 22, y + 22, w * (o.head || 0.52), 14, 7, o.accent || C.red) + bars(x + 22, y + 52, [...Array(lines).keys()].map((i) => (w - 44) * (i === lines - 1 ? 0.62 : 1 - (i % 2) * 0.08))); };
// "you are here" scroll bar at the right edge: the same place in every picture, t = 0 top, 1 bottom
export const scroll = (t) => rrect(W - 34, 150, 10, 388, 5, "#2a2622", 'opacity=".14"') + rrect(W - 37, 150 + t * 268, 16, 120, 8, C.red);
// the article page of the 2D version. pic: svg for the picture window [x,y,w,h]; everything outside is cut off
export const PAGE = { x: 134, y: 40, w: 820, h: 648 };
export const page = (inner) => `<g ${shadow}><path d="M${PAGE.x} ${PAGE.y + 20}a20 20 0 0 1 20-20h${PAGE.w - 40}a20 20 0 0 1 20 20V${H}H${PAGE.x}Z" fill="#fffdf8"/></g>${inner}`;
let clipN = 0;
export const windowed = (x, y, w, h, r, inner) => { const id = "w" + ++clipN; return `<clipPath id="${id}"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${r}"/></clipPath><g clip-path="url(#${id})">${inner}</g>`; };
export const sky = (x, y, w, h, a = C.sky, b = "#e6efe4") => { const id = "s" + ++clipN; return `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="url(#${id})"/>`; };
// pointing hand (tap, drag), its fingertip at x,y
export const hand = (x, y, o = {}) => `<g transform="translate(${f(x)} ${f(y)}) scale(${o.s || 1})" ${shadow}><path d="M-9 4c0-13 18-13 18 0v38l4 1c3-9 17-8 18 1l1 3c4-7 16-5 17 4l1 4c5-5 14-2 14 6v28c0 22-14 36-36 36H20C6 125-2 119-9 108l-22-34c-6-10 6-20 14-12l8 9Z" fill="#fffdf8" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/></g>`;
// slider line between two pictures (before/after)
export const slider = (x, y, h) => `<g ${shadow}>${rrect(x - 4, y, 8, h, 0, "#fff")}<circle cx="${f(x)}" cy="${f(y + h / 2)}" r="30" fill="#fff"/></g><path d="M${f(x - 8)} ${f(y + h / 2 - 9)}l-9 9 9 9M${f(x + 8)} ${f(y + h / 2 - 9)}l9 9-9 9" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
// flat bar chart; on: index of the bright bar (others pale), or null
export const chart = (x, y, w, h, vals, o = {}) => { const m = Math.max(...vals), n = vals.length, bw = w / n * 0.62; return vals.map((v, i) => rrect(x + (i + 0.5) * w / n - bw / 2, y + h - v / m * h, bw, v / m * h, 5, o.on == null || o.on === i ? (o.colors ? o.colors[i % o.colors.length] : i === (o.hot ?? -1) || o.on === i ? C.red : C.teal) : "#d8d0c0")).join("") + rrect(x, y + h, w, 5, 2, C.ink); };
// one finished picture
export function picture(inner, o = {}) {
  const bg = o.bg || ["#f8f0df", "#ecdfc5"];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs><linearGradient id="bg" x2=".7" y2="1"><stop stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient>` +
    `<filter id="soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5"/></filter><filter id="softer" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="16"/></filter><filter id="card" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#4a3617" flood-opacity=".28"/></filter>` +
    [...balls].map((c) => `<radialGradient id="b${c.slice(1)}" cx=".36" cy=".32" r=".75"><stop stop-color="${light(c, 0.22)}"/><stop offset=".6" stop-color="${c}"/><stop offset="1" stop-color="${dark(c, 0.24)}"/></radialGradient>`).join("") + `</defs><rect width="${W}" height="${H}" fill="url(#bg)"/>\n${inner}\n</svg>\n`;
}
export const resetIds = () => { clipN = 0; balls.clear(); };
