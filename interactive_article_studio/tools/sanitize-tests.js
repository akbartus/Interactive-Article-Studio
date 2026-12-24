/* Unit tests for the pure rules of the shared HTML sanitizer (public/ias-sanitize.js). Plain Node, no packages.
 *   node tools/sanitize-tests.js
 * The DOM part (inert-document parsing, element allowlist, mutation-XSS loop) needs a browser; it is
 * checked in the editor (see the file header). Here: URL, style, attribute and data-field rules.
 */
// package.json says "type": "module"; ias-sanitize.js is a classic browser script, loaded in a vm sandbox.
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";
var here = path.dirname(fileURLToPath(import.meta.url));
var sandbox = { module: { exports: {} }, console: console };
sandbox.globalThis = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(here, "../public/ias-sanitize.js"), "utf8"), sandbox, { filename: "ias-sanitize.js" });
var IAS = sandbox.module.exports;
var R = IAS.sanitizeRules;

var fails = 0, n = 0;
function eq(name, got, want) {
  n++;
  if (got !== want) { fails++; console.log("FAIL " + name + ": got " + JSON.stringify(got) + ", want " + JSON.stringify(want)); }
}

// ── URLs ──
eq("http link", R.urlOk("https://example.com/a?b=1", "href"), true);
eq("relative link", R.urlOk("uploads/pic.jpg", "src"), true);
eq("fragment", R.urlOk("#sec-2", "href"), true);
eq("protocol-relative", R.urlOk("//cdn.example.com/x.png", "src"), true);
eq("mailto", R.urlOk("mailto:desk@example.com", "href"), true);
eq("javascript link", R.urlOk("javascript:alert(1)", "href"), false);
eq("JaVaScRiPt with spaces/tabs", R.urlOk(" java\tscr\nipt:alert(1)", "href"), false);
eq("zero-width in scheme", R.urlOk("java​script:alert(1)", "href"), false);
eq("vbscript", R.urlOk("vbscript:msgbox", "href"), false);
eq("data html link", R.urlOk("data:text/html,<script>alert(1)</script>", "href"), false);
eq("data image link not allowed as href", R.urlOk("data:image/png;base64,AAAA", "href"), false);
eq("AI picture data:image/jpeg", R.urlOk("data:image/jpeg;base64,/9j/4AAQ", "src"), true);
eq("data:image/png", R.urlOk("data:image/png;base64,iVBOR", "src"), true);
eq("data:image/webp", R.urlOk("data:image/webp;base64,UklG", "src"), true);
eq("data:image/svg+xml img src", R.urlOk("data:image/svg+xml,<svg onload=alert(1)>", "src"), false);
eq("data:text/html img src", R.urlOk("data:text/html,x", "src"), false);
eq("blob img", R.urlOk("blob:http://localhost/abc", "src"), true);
eq("blob link", R.urlOk("blob:http://localhost/abc", "href"), false);
eq("file:", R.urlOk("file:///etc/passwd", "src"), false);
eq("video blob", R.urlOk("blob:http://localhost/v", "media"), true);
eq("video data", R.urlOk("data:video/mp4;base64,AAA", "media"), false);
eq("srcset ok", R.srcsetOk("a.jpg 1x, https://x/b.jpg 2x"), true);
eq("srcset js", R.srcsetOk("a.jpg 1x, javascript:alert(1) 2x"), false);

// ── inline style ──
eq("template style", R.styleOk("max-width: 420px; margin: 0 auto; color: #d6452f"), true);
eq("custom property", R.styleOk("--p:42.5"), true);
eq("image url", R.styleOk("background: url('uploads/a.jpg') center/cover"), true);
eq("data image url", R.styleOk("background-image:url(data:image/png;base64,AAAA)"), true);
eq("javascript url", R.styleOk("background:url(javascript:alert(1))"), false);
eq("quoted javascript url", R.styleOk("background:url( \"javascript:alert(1)\" )"), false);
eq("escaped javascript url", R.styleOk("background:url(j\\61vascript:alert(1))"), false);
eq("commented javascript", R.styleOk("background:url(java/**/script:alert(1))"), false);
eq("expression()", R.styleOk("width: expression(alert(1))"), false);
eq("-moz-binding", R.styleOk("-moz-binding:url(x.xml#x)"), false);
eq("@import", R.styleOk("@import 'x.css'"), false);
eq("unbalanced url(", R.styleOk("background:url(javascript:alert(1)"), false);

// ── attributes ──
eq("onerror", R.attrOk("img", "onerror", "alert(1)", false), false);
eq("ONLOAD", R.attrOk("svg", "ONLOAD", "alert(1)", true), false);
eq("data-anim", R.attrOk("p", "data-anim", "reveal-wipe", false), true);
eq("data-ias-role", R.attrOk("div", "data-ias-role", "kicker", false), true);
eq("aria-label", R.attrOk("figure", "aria-label", "Chart", false), true);
eq("class", R.attrOk("span", "class", "ql-size-large", false), true);
eq("img alt", R.attrOk("img", "alt", "x", false), true);
eq("img loading", R.attrOk("img", "loading", "lazy", false), true);
eq("td colspan", R.attrOk("td", "colspan", "2", false), true);
eq("a href js", R.attrOk("a", "href", "javascript:alert(1)", false), false);
eq("a target _blank", R.attrOk("a", "target", "_blank", false), true);
eq("a target weird", R.attrOk("a", "target", "javascript:x", false), false);
eq("formaction", R.attrOk("button", "formaction", "javascript:x", false), false);
eq("srcdoc", R.attrOk("iframe", "srcdoc", "<script>", false), false);
eq("is=", R.attrOk("div", "is", "x-evil", false), false);
eq("clobber id", R.attrOk("div", "id", "IAS", false), false);
eq("normal id", R.attrOk("div", "id", "intro", false), true);
eq("video muted", R.attrOk("video", "muted", "", false), true);
eq("video src data", R.attrOk("video", "src", "data:text/html,x", false), false);
eq("video poster AI picture", R.attrOk("video", "poster", "data:image/jpeg;base64,AA", false), true);
eq("svg fill", R.attrOk("rect", "fill", "#d6452f", true), true);
eq("svg viewBox", R.attrOk("svg", "viewBox", "0 0 10 10", true), true);
eq("svg marker url(#)", R.attrOk("line", "marker-end", "url(#arrow)", true), true);
eq("svg fill url(js)", R.attrOk("rect", "fill", "url(javascript:alert(1))", true), false);
eq("svg use local href", R.attrOk("use", "href", "#icon", true), true);
eq("svg use remote href", R.attrOk("use", "xlink:href", "https://evil/x.svg#a", true), false);
eq("svg use js href", R.attrOk("use", "href", "javascript:alert(1)", true), false);

// ── plain data fields (project JSON, collab ops) ──
eq("bgColor ok", R.dataString("bgColor", "#f4efe6"), "#f4efe6");
eq("bgColor break-out", R.dataString("bgColor", 'red;" onmouseover="alert(1)'), "");
eq("image url quote", R.dataString("image", 'x.png" onerror="alert(1)'), "x.png%22 onerror=%22alert(1)");
eq("image js", R.dataString("image", "javascript:alert(1)"), "");
eq("image data html", R.dataString("image", "data:text/html,<b>"), "");
eq("audio data url kept", R.dataString("audioUrl", "data:audio/wav;base64,UklGR"), "data:audio/wav;base64,UklGR");
eq("AI picture kept", R.dataString("src", "data:image/jpeg;base64,/9j/4A"), "data:image/jpeg;base64,/9j/4A");
eq("id quote", R.dataString("id", "a1');alert(1);('"), "a1);alert(1);(");
eq("frameNumber", R.dataString("frameNumber", '12"><img src=x onerror=alert(1)>'), "12");
eq("frameNumber ok", R.dataString("frameNumber", "120"), "120");
eq("plain title untouched", R.dataString("title", 'The "best" day'), 'The "best" day');
eq("title attribute break-out", R.dataString("title", '" autofocus onfocus="alert(1)'), "” autofocus onfocus=”alert(1)");

// ── interactive 2D blocks (svgSteps / mapRoute SVG, scrubber frames) ──
eq("svg style local url", R.attrOk("path", "style", "fill:url(#grad);stroke:#333", true), true);
eq("svg style remote url", R.attrOk("rect", "style", "fill:url(https://evil.example/t.png)", true), false);
eq("svg style escaped remote url", R.attrOk("rect", "style", "fill:u\\72l(https://evil.example/t.png)", true), false);
eq("svg style data url", R.attrOk("rect", "style", "background:url(data:image/png;base64,AAAA)", true), false);
eq("svg plain style", R.attrOk("g", "style", "opacity:.5", true), true);
eq("svg filter attr dropped", R.attrOk("g", "filter", "url(https://evil/x.svg#f)", true), false);
eq("svg onclick", R.attrOk("circle", "onclick", "alert(1)", true), false);
eq("svg begin (animation)", R.attrOk("rect", "begin", "0s", true), false);
eq("svg data-step attr", R.attrOk("g", "data-step", "2", true), true);
eq("svg script element dropped", R.classify({ namespaceURI: "http://www.w3.org/2000/svg", localName: "script" }, { namespaceURI: "http://www.w3.org/2000/svg" }), "drop");
eq("svg animate element dropped", R.classify({ namespaceURI: "http://www.w3.org/2000/svg", localName: "animate" }, { namespaceURI: "http://www.w3.org/2000/svg" }), "drop");
eq("svg foreignObject dropped", R.classify({ namespaceURI: "http://www.w3.org/2000/svg", localName: "foreignObject" }, { namespaceURI: "http://www.w3.org/2000/svg" }), "drop");
eq("svg image element dropped", R.classify({ namespaceURI: "http://www.w3.org/2000/svg", localName: "image" }, { namespaceURI: "http://www.w3.org/2000/svg" }), "drop");
eq("svg a element dropped", R.classify({ namespaceURI: "http://www.w3.org/2000/svg", localName: "a" }, { namespaceURI: "http://www.w3.org/2000/svg" }), "drop");
eq("svg path kept", R.classify({ namespaceURI: "http://www.w3.org/2000/svg", localName: "path" }, { namespaceURI: "http://www.w3.org/2000/svg" }), "keep");
eq("scrubber frame js", R.dataString("frames", "javascript:alert(1)"), "");
eq("scrubber frame ok", R.dataString("frames", "uploads/f1.jpg"), "uploads/f1.jpg");
eq("scrubber frame svg script", R.dataString("frames", "data:image/svg+xml,<svg onload=alert(1)>"), "");
var fr = { block: "scrubber", frames: ["a.jpg", "javascript:alert(1)", 'b.jpg" onerror="x'] };
IAS.sanitizeData(fr);
eq("sanitizeData frames[1]", fr.frames[1], "");
eq("sanitizeData frames[2]", fr.frames[2], "b.jpg%22 onerror=%22x");

// renderer (ias-2d-blocks.js) in a bare sandbox: no DOM sanitizer → text only; URLs checked
var bsb = { console: console, setTimeout: setTimeout, clearTimeout: clearTimeout };
bsb.window = bsb;
bsb.document = { readyState: "complete", documentElement: { classList: { contains: function () { return false; }, add: function () {} } }, querySelectorAll: function () { return []; }, querySelector: function () { return null; }, getElementById: function () { return null; }, addEventListener: function () {} };
vm.runInNewContext(fs.readFileSync(path.join(here, "../public/ias-2d-blocks.js"), "utf8"), bsb, { filename: "ias-2d-blocks.js" });
var B = bsb.IAS.blocks2d;
eq("blocks: 10 names", B.names.length, 10);
eq("blocks url js", B.sanitizeURL("javascript:alert(1)"), "");
eq("blocks url spaced js", B.sanitizeURL(" jav\tascript:alert(1)"), "");
eq("blocks url data html", B.sanitizeURL("data:text/html,<script>"), "");
eq("blocks url svg picture", B.sanitizeURL("data:image/svg+xml,%3Csvg%3E"), "data:image/svg+xml,%3Csvg%3E");
eq("blocks url relative", B.sanitizeURL("uploads/a.jpg"), "uploads/a.jpg");
var evil = B.renderBody({ title: '"><script>alert(1)</script>', content: "<img src=x onerror=alert(1)>", data: { block: "hotspots", src: "javascript:alert(1)", alt: '" onload="x', spots: [{ x: 0.5, y: 0.5, title: "<b onmouseover=alert(1)>t</b>", text: "<script>alert(2)</script>" }] } }, 0);
eq("blocks: no script tag", /<script/i.test(evil), false);
eq("blocks: no event handler", /\son[a-z]+\s*=/i.test(evil), false);
eq("blocks: no javascript: url", /javascript:/i.test(evil), false);
var evilSvg = B.renderBody({ data: { block: "svgSteps", svg: '<svg onload="alert(1)"><script>alert(1)</script><rect id="a"/></svg>', steps: [{ show: ['a"><script>'], text: "x" }] } }, 1);
eq("blocks svg: no script", /<script/i.test(evilSvg), false);
eq("blocks svg: no onload", /onload/i.test(evilSvg), false);
eq("blocks svg: id list cleaned", /data-show="ias2d-1-ascript"/.test(evilSvg), true);
var ch = B.renderBody({ data: { block: "chartSteps", type: "bar", options: { suffix: '"><script>' }, steps: [{ data: [["<img src=x onerror=1>", 3]], title: "</p><script>alert(1)</script>" }] } }, 2);
eq("blocks chart: no script", /<script/i.test(ch), false);
eq("blocks chart: no raw img", /<img/i.test(ch), false);
var ctr = B.renderBody({ data: { block: "counter", items: [{ value: "1,200", prefix: "$", suffix: "+", label: "jobs" }] } }, 3);
eq("blocks counter: static final value", /\$1,200\+/.test(ctr), true);

// ── no DOM in node: sanitizeHTML must fail closed ──
eq("no DOM escapes", IAS.sanitizeHTML("<img src=x onerror=alert(1)>"), "&lt;img src=x onerror=alert(1)&gt;");
eq("no DOM plain text", IAS.sanitizeHTML("Fish & chips"), "Fish & chips");

console.log(fails ? fails + " of " + n + " sanitizer checks FAILED" : "All " + n + " sanitizer checks passed");
process.exit(fails ? 1 : 0);
