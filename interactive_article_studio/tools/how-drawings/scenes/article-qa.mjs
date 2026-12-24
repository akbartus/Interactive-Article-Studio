import { C, picture, page, PAGE, windowed, scroll, bars, rrect, light, dark, scene } from "../kit.mjs";
const SKIN = "#e9bd98", HAIR = "#b4b1aa", KNIT = C.teal;
const grad = (id, a, b) => `<radialGradient id="${id}" cx=".36" cy=".3" r=".85"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`;
// The one person: a mapmaker with grey hair, round green glasses and a pencil behind the ear. 0,0 is the middle of the face.
const guest = (x, y, s) => `<defs>${grad("qs", light(SKIN, 0.2), dark(SKIN, 0.12))}${grad("qh", light(HAIR, 0.3), dark(HAIR, 0.22))}${grad("qk", light(KNIT, 0.14), dark(KNIT, 0.25))}</defs><g transform="translate(${x} ${y}) scale(${s})">
<path d="M-88-8c-16-78 30-122 90-122 62 0 104 46 90 122-2 34-4 62-26 74H-62C-84 54-86 26-88-8Z" fill="${dark(HAIR, 0.24)}"/>
<path d="M-176 262c0-96 48-136 120-146h112c72 10 120 50 120 146v60h-352Z" fill="url(#qk)"/>
<path d="M-34 60h68v62c-8 30-60 30-68 0Z" fill="${dark(SKIN, 0.2)}"/><path d="M-58 112c12 46 104 46 116 0l14 14c-14 62-130 62-144 0Z" fill="${dark(KNIT, 0.18)}"/>
<ellipse cx="-73" cy="8" rx="14" ry="20" fill="${dark(SKIN, 0.1)}"/><ellipse cx="73" cy="8" rx="14" ry="20" fill="${dark(SKIN, 0.14)}"/>
<path d="M-72-24c0-54 34-78 72-78s72 24 72 78c0 66-26 112-72 112S-72 42-72-24Z" fill="url(#qs)"/>
<path d="M-82 2c-14-86 32-128 86-128 52 0 92 38 80 126-10-14-16-34-20-54-40 4-78-6-98-28-8 30-24 58-48 84Z" fill="url(#qh)"/>
<path d="M58-34 108-84l9 9-50 50Z" fill="${C.ochre}"/><path d="m108-84 9 9 6-16Z" fill="${C.ink}"/>
<path d="M-46-30q15-9 28-1M18-31q14-8 28 1" fill="none" stroke="${dark(HAIR, 0.35)}" stroke-width="6" stroke-linecap="round"/>
<circle cx="-31" cy="0" r="6.5" fill="${C.ink}"/><circle cx="31" cy="0" r="6.5" fill="${C.ink}"/>
<g fill="#fff" fill-opacity=".22" stroke="${C.pine}" stroke-width="7"><circle cx="-31" cy="0" r="25"/><circle cx="31" cy="0" r="25"/></g><path d="M-7-2q7-6 14 0M-56-3l-15-4M56-3l15-4" fill="none" stroke="${C.pine}" stroke-width="7" stroke-linecap="round"/>
<path d="M2 12c7 11 6 19-6 18" fill="none" stroke="${dark(SKIN, 0.34)}" stroke-width="5" stroke-linecap="round"/><path d="M-24 47q24 21 48 0" fill="none" stroke="#a8463a" stroke-width="6" stroke-linecap="round"/>
<circle cx="-46" cy="34" r="11" fill="${C.coral}" opacity=".28"/><circle cx="46" cy="34" r="11" fill="${C.coral}" opacity=".28"/></g>`;
// the city tree map: streets, a river and green dots
const map = (x, y, w, h) => `<g filter="url(#card)">${rrect(x - 10, y - 10, w + 20, h + 20, 6, C.wood)}</g>` + windowed(x, y, w, h, 2, rrect(x, y, w, h, 0, "#f3e8cc") + `<g fill="none" stroke="#fff" stroke-width="11"><path d="M${x} ${y + h * 0.3}h${w}M${x} ${y + h * 0.72}h${w}M${x + w * 0.28} ${y}v${h}M${x + w * 0.7} ${y}v${h}"/></g><path d="M${x + w * 0.45} ${y - 9}c${w * 0.2} ${h * 0.35}-${w * 0.15} ${h * 0.6} ${w * 0.1} ${h * 1.1}" fill="none" stroke="${C.water}" stroke-width="17"/>` + [...Array(30).keys()].map((i) => { const u = (i * 0.618 + 0.13 * (i % 5)) % 1, v = (i * i * 0.137 + i * 0.29) % 1; return `<circle cx="${(x + 8 + u * (w - 16)).toFixed(0)}" cy="${(y + 8 + v * (h - 16)).toFixed(0)}" r="${7 + i % 3 * 2}" fill="${i % 3 ? C.green : C.pine}"/>`; }).join(""));
const wall = (x, y, w, h, c = "#e7c98f") => rrect(x, y, w, h, 0, c);
const trees = (cx, y, zoom, list) => { const s = scene({ yaw: 0, pitch: 10, zoom, at: [0, 0, 0], cx, cy: y }); list.forEach(([x, k, c]) => s.tree(x, 0, k, c)); return s.svg(); };
const studio = (x, y, w, h) => wall(x, y, w, h) + map(x + 46, y + 44, 226, 176) + rrect(x + w - 262, y + 206, 216, 14, 3, C.wood) + rrect(x + w - 262, y + 220, 216, 6, 0, dark(C.wood, 0.3)) + [[0, 74, C.coral], [30, 88, C.teal], [58, 66, C.cream], [84, 82, C.navy]].map(([a, k, c]) => rrect(x + w - 250 + a, y + 206 - k, 24, k, 3, c) + rrect(x + w - 250 + a, y + 218 - k, 24, 6, 0, light(c, 0.4))).join("") + trees(x + w - 90, y + 206, 62, [[0, 1, C.pine]]);
const avatar = (cx, cy, r) => `<clipPath id="av${cx}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath><g clip-path="url(#av${cx})"><rect x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" fill="#e7c98f"/>${guest(cx, cy + r * 0.12, r / 150)}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#fff" stroke-width="5"/>`;
const ask = (x, y) => `<circle cx="${x}" cy="${y}" r="34" fill="${C.red}"/><path d="M${x - 10} ${y - 8}c0-15 22-15 22-1 0 10-12 9-12 20" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><circle cx="${x}" cy="${y + 23}" r="4.5" fill="#fff"/>`;
const bubble = (x, y, w, h, fill, side) => `<g filter="url(#card)">${rrect(x, y, w, h, 20, fill)}<path d="${side === "l" ? `M${x + 2} ${y + 30}l-22 14 22 14Z` : `M${x + w - 2} ${y + 30}l22 14-22 14Z`}" fill="${fill}"/></g>`;
export default {
  "2d": [
    { alt: "An article page with a big portrait of a mapmaker in front of a map of city trees, and a headline", draw: () => picture(page(windowed(PAGE.x, PAGE.y, PAGE.w, 440, 20, studio(PAGE.x, PAGE.y, PAGE.w, 440) + guest(544, 262, 1.22)) + rrect(184, 512, 520, 30, 10, C.ink) + rrect(184, 558, 340, 30, 10, C.ink) + bars(184, 616, [640, 600, 420])) + scroll(0)) },
    { alt: "Two questions, each followed by the mapmaker's answer beside a small portrait", draw: () => picture(page(ask(204, 120) + bubble(266, 76, 440, 92, "#f8ddd3", "l") + bars(294, 104, [370, 250], { h: 15, gap: 26, color: C.red }) +
      avatar(856, 262, 62) + bubble(234, 198, 524, 146, "#e3efe9", "r") + bars(264, 228, [460, 430, 464, 280], { gap: 26, h: 12, color: "#7f9a92" }) + ask(204, 430) + bubble(266, 386, 380, 92, "#f8ddd3", "l") + bars(294, 414, [320, 210], { h: 15, gap: 26, color: C.red }) +
      avatar(857, 572, 62) + bubble(234, 508, 524, 128, "#e3efe9", "r") + bars(264, 538, [440, 464, 300], { gap: 28, h: 12, color: "#7f9a92" })) + scroll(0.5)) },
    { alt: "A large pull quote, and below it a box with the mapmaker's portrait and a short biography", draw: () => picture(page(`<g fill="${C.red}"><path id="q" d="M184 158c0-46 20-74 58-86v24c-16 7-24 18-25 32h25v52h-58Z"/><path d="M258 158c0-46 20-74 58-86v24c-16 7-24 18-25 32h25v52h-58Z"/></g>` + bars(184, 212, [690, 620, 400], { h: 28, gap: 48, color: C.ink }) + rrect(184, 362, 60, 6, 3, C.red) + rrect(260, 359, 180, 12, 6, "#b9b0a0") +
      rrect(174, 402, 740, 240, 16, "#f3ead6") + rrect(174, 402, 8, 240, 4, C.red) + windowed(206, 426, 240, 192, 12, wall(206, 426, 240, 192) + `<g transform="translate(222 442) scale(.27)">${map(0, 0, 226, 176)}</g>` + guest(354, 524, 0.6)) + rrect(476, 436, 230, 20, 8, C.ink) + bars(476, 478, [400, 376, 404, 350, 230], { gap: 28, h: 11 })) + scroll(1)) },
  ],
};
