/* ias-ai.js — local AI: Draft article from text (IAS.ai, IAS.draft) + its sample texts
 * One file instead of 2 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   ias-draft.js, ias-draft-samples.js
 */

/* ===== was ias-draft.js ===== */
try {
/* ias-draft.js — "Draft article from text": a local AI model (Gemma 4 E2B, WebGPU) turns
 * pasted text into an article plan, which is built into the studio as a normal project.
 *
 *   IAS.draft.open()        open the dialog
 *   IAS.draft.build(plan)   build an article from a plan object (also usable without AI)
 *   IAS.draft.parse(text)   tolerant JSON parse of a model reply → { json, repaired }
 *
 * Two modes: "Text article" (the AI plans every section) or a template (its 3D scene, camera,
 * layouts and pictures are kept; only its words are rewritten from the user's text).
 * The AI writes text only; writers add their own pictures (the local picture models were removed 2026-12-24).
 * Everything runs in the browser: the model files are read from ai/models/<dir>/
 * (served by the studio). If they are missing the user may download them from Hugging Face
 * (≈ 2.9 GB, cached by the browser). Nothing is sent to a server.
 * The runtime (ai/vendor/transformers.web.min.js + onnxruntime-web) is imported only when
 * the user starts a draft, so editor startup is unaffected.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.draft) return;

  // Local models (text-only 4-bit ONNX). dir is under ai/ (local copy); remote = Hugging Face fallback.
  var MODELS = {
    // plain label first (shown), the technical name after " — " (tooltip / Details)
    e2b: { label: "Faster, good quality — Gemma 4 E2B", plain: "Faster, good quality", dir: "models/gemma-4-e2b-it-onnx", remote: "onnx-community/gemma-4-E2B-it-ONNX", size: "2.9 GB" },
    e4b: { label: "Best quality, slower — Gemma 4 E4B", plain: "Best quality, slower", dir: "models/gemma-4-e4b-it-onnx", remote: "onnx-community/gemma-4-E4B-it-ONNX", size: "4.9 GB" },
  };
  var DTYPE = { embed_tokens: "q4f16", decoder_model_merged: "q4f16" };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var STYLES = {
    auto: "Let the AI choose",
    article: "Text article (quotes, numbers, chapters)",
    timeline: "Timeline story",
    data: "Data brief (numbers first)",
  };

  var SYSTEM =
    "You turn a news text into a plan for a scroll-driven interactive article. Reply with ONE JSON object only, no markdown, matching:\n" +
    '{"title":string,"kicker":string,"dek":string,\n' +
    ' "motion":"calm"|"newspaper"|"longread"|"magazine"|"documentary"|"cinematic"|"datadesk"|"explainer"|"broadcast"|"swiss"|"bold"|"playful",\n' +
    ' "sections":[ one of:\n' +
    '   {"type":"text","heading":string,"body":string}\n' +
    '   | {"type":"chapter","label":string,"title":string}\n' +
    '   | {"type":"quote","text":string,"name":string,"role":string}\n' +
    '   | {"type":"stats","items":[{"value":number,"prefix":string,"suffix":string,"label":string}]}\n' +
    '   | {"type":"timeline","events":[{"when":string,"text":string}]}\n' +
    '   | {"type":"3d","scene":string,"captions":[string]} ]}\n' +
    "Rules: use only facts from the text, never invent names or numbers. 6-9 sections. " +
    'Body text 2-4 sentences. "when" is a year or a date exactly as written in the text. ' +
    "Stats values are plain numbers (38000000, not 38 million); put units in prefix/suffix. " +
    "At most one 3d section, describing a scene that could be built in 3D. Captions max 22 words.";

  var STYLE_HINT = {
    auto: "",
    article: "Prefer chapters, quotes and text sections.",
    timeline: "Lead with a timeline section of the dated events.",
    data: "Lead with a stats section, then explain each number.",
  };

  var state = { tf: null, tok: null, model: null, modelKey: null, loading: null, busy: false, stopper: null, plan: null, fill: null };

  /* ── helpers ── */
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs)
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === "text") e.textContent = v;
        else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? "" : v);
      });
    (kids || []).forEach(function (c) {
      if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function toast(msg, kind) {
    try {
      if (typeof window.showNotification === "function") return window.showNotification(msg, kind || "info");
    } catch (e) {}
    if (IAS.toast) IAS.toast(msg, { kind: kind || "info" });
  }
  function base() {
    // folder of the editor page, so this works under any path (server, static, Electron)
    return new URL("./", location.href);
  }

  /* ── tolerant JSON parse: small models sometimes add or drop a closing bracket ── */
  function parse(text) {
    var t0 = String(text || "").replace(/```json|```/g, "").trim();
    // valid JSON is never "repaired" (the slip fixes below could damage e.g. empty "" values)
    try {
      var s0 = t0.indexOf("{");
      if (s0 >= 0) return { json: JSON.parse(t0.slice(s0, t0.lastIndexOf("}") + 1)), repaired: false };
    } catch (e) {}
    var t = t0
      // small-model slip: {"type":"stats":[…]} → {"type":"stats","items":[…]}
      .replace(/"type"\s*:\s*"(\w+)"\s*:\s*(?=[\[{])/g, '"type":"$1","items":')
      // doubled closing quote after a word or punctuation: "… in action.""] → "… in action."]
      // (never touches empty strings like "suffix":"" — the char before must not be : , [ { or space)
      .replace(/([^\\":,\[{\s])""(\s*[\],}])/g, '$1"$2');
    // escaped quotes around keys/values outside strings: {\"value\":11,\"label\":\"x\"} → {"value":11,"label":"x"}
    if (/[{,]\s*\\"\w+\\"\s*:/.test(t)) {
      t = t.replace(/([{,]\s*)\\"(\w+)\\"(\s*:)/g, '$1"$2"$3')
        .replace(/(:\s*)\\"((?:[^"\\]|\\[^"])*)\\"(\s*[,}\]])/g, '$1"$2"$3');
    }
    var start = t.indexOf("{");
    if (start < 0) return { json: null, repaired: false };
    try {
      return { json: JSON.parse(t.slice(start, t.lastIndexOf("}") + 1)), repaired: false };
    } catch (e) {}
    var src = t.slice(start), out = "", stack = [], inStr = false, escp = false;
    for (var i = 0; i < src.length; i++) {
      var ch = src[i];
      if (inStr) {
        out += ch;
        if (escp) escp = false;
        else if (ch === "\\") escp = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; out += ch; continue; }
      if (ch === "{" || ch === "[") { stack.push(ch === "{" ? "}" : "]"); out += ch; continue; }
      if (ch === "}" || ch === "]") {
        var premature = stack.length === 1 && /^\s*[\],]/.test(src.slice(i + 1));
        if (!premature && stack.length && stack[stack.length - 1] === ch) {
          stack.pop();
          out += ch;
          if (!stack.length) break;
        }
        continue; // unmatched / premature closer: drop it
      }
      out += ch;
    }
    if (inStr) out += '"';
    out = out.replace(/,\s*$/, "") + stack.reverse().join("");
    try {
      return { json: JSON.parse(out.replace(/,(\s*[}\]])/g, "$1")), repaired: true };
    } catch (e) {
      return { json: null, repaired: false };
    }
  }

  /* ── clean the plan: drop empty bits, fix numbers, keep only known section types ── */
  function num(v) {
    if (typeof v === "number" && isFinite(v)) return v;
    var s = String(v == null ? "" : v).toLowerCase().replace(/,/g, "");
    var m = /(-?\d+(?:\.\d+)?)\s*(thousand|million|billion|k|m|bn)?/.exec(s);
    if (!m) return null;
    var n = parseFloat(m[1]);
    var mul = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9 }[m[2]] || 1;
    return n * mul;
  }
  // Small models misuse prefix/suffix ("million" as prefix, "euros" as suffix) and turn
  // years into statistics. Normalise units and drop year "stats".
  var CUR = { euro: "€", euros: "€", eur: "€", dollar: "$", dollars: "$", usd: "$", pound: "£", pounds: "£", gbp: "£", yen: "¥" };
  var SCALE = { thousand: " thousand", million: " million", billion: " billion", k: "k", m: " million", bn: " billion" };
  function fixStat(v, pre, suf, label) {
    var words = (pre + " " + suf).toLowerCase().split(/\s+/).filter(Boolean);
    var isYearUnit = words.indexOf("year") >= 0 || words.indexOf("years") >= 0 && v >= 1000;
    if ((isYearUnit || /\byear\b/i.test(label)) && v >= 1000 && v <= 2100 && Math.round(v) === v) return null;
    var prefix = "", suffix = "";
    if (/^[€$£¥]$/.test(pre)) prefix = pre;
    words.forEach(function (w) {
      w = w.replace(/[^a-z%]/g, "");
      if (CUR[w]) prefix = CUR[w];
      else if (SCALE[w] && !suffix) suffix = SCALE[w] + suffix;
      else if (w === "percent" || w === "%" || w === "pct") suffix += "%";
      else if (w && w !== "year" && w !== "years" && !suffix) suffix = " " + w; // e.g. " people"
    });
    if (/^[€$£¥]/.test(suf)) prefix = prefix || suf[0];
    if (!suffix && !prefix && suf && !/^(year|years)$/i.test(suf)) suffix = (/^[%a-z]/i.test(suf) && suf !== "%" ? " " : "") + suf;
    // huge raw numbers read better as millions
    if (!suffix && v >= 1e6 && v % 1e5 === 0) { suffix = v >= 1e9 ? " billion" : " million"; v = v >= 1e9 ? v / 1e9 : v / 1e6; }
    return { value: v, prefix: prefix, suffix: suffix, label: label };
  }
  function clean(p) {
    p = p && typeof p === "object" ? p : {};
    var out = {
      title: String(p.title || "Untitled story").trim(),
      kicker: String(p.kicker || "").trim(),
      dek: /^(calm|documentary|bold|playful)$/i.test(String(p.dek || "").trim()) || String(p.dek || "").trim().length < 12 ? "" : String(p.dek).trim(),
      motion: ["calm", "newspaper", "longread", "magazine", "documentary", "cinematic", "datadesk", "explainer", "broadcast", "swiss", "bold", "playful"].indexOf(p.motion) >= 0 ? p.motion : "calm",
      sections: [],
      ideas: [],
    };
    var list = [];
    (Array.isArray(p.sections) ? p.sections : []).forEach(function (s) {
      if (!s || typeof s !== "object") return;
      // after the parse repair: timeline/quote content may arrive under "items"
      if (s.type === "timeline" && !s.events && Array.isArray(s.items)) s = Object.assign({}, s, { events: s.items });
      if (s.type === "quote" && !s.text && Array.isArray(s.items)) {
        var who = s.items[0] || {};
        s.items.forEach(function (q) { if (q && q.text) list.push({ type: "quote", text: q.text, name: q.name || who.name || "", role: q.role || who.role || "" }); });
        return;
      }
      list.push(s);
    });
    list.forEach(function (s) {
      var t = s.type;
      if (t === "text" && (s.body || s.heading)) out.sections.push({ type: "text", heading: String(s.heading || ""), body: String(s.body || "") });
      else if (t === "chapter" && s.title) out.sections.push({ type: "chapter", label: String(s.label || ""), title: String(s.title) });
      else if (t === "quote" && s.text) out.sections.push({ type: "quote", text: String(s.text), name: String(s.name || ""), role: String(s.role || "") });
      else if (t === "stats" && Array.isArray(s.items)) {
        var items = s.items
          .map(function (it) {
            if (!it) return null;
            var v = num(it.value);
            if (v == null) return null;
            return fixStat(v, String(it.prefix || "").trim(), String(it.suffix || "").trim(), String(it.label || "").trim());
          })
          .filter(Boolean)
          .slice(0, 3); // the stats grid shows 3 per row
        if (items.length) out.sections.push({ type: "stats", items: items });
      } else if (t === "timeline" && Array.isArray(s.events)) {
        var ev = s.events
          .map(function (e) {
            if (!e || !e.text) return null;
            var when = String(e.when != null ? e.when : e.year != null ? e.year : "").trim();
            // a bare small number is almost always a day of the month misread as a year
            if (/^\d{1,2}$/.test(when)) when = "";
            return { when: when, text: String(e.text) };
          })
          .filter(Boolean);
        if (ev.length) out.sections.push({ type: "timeline", events: ev });
      } else if (t === "3d" && (s.scene || (s.captions && s.captions.length))) {
        out.ideas.push({ scene: String(s.scene || ""), captions: (Array.isArray(s.captions) ? s.captions : []).map(String).slice(0, 6) });
      }
    });
    return out;
  }

  /* ── plan → studio project (through the template api, so undo/save/export all work) ── */
  function paragraphs(text) {
    return String(text || "")
      .split(/\n{2,}|\r\n\r\n/)
      .map(function (p) { return p.trim(); })
      .filter(Boolean)
      .map(function (p) { return "<p>" + esc(p) + "</p>"; })
      .join("");
  }
  async function build(plan, applyOpts) {
    if (!IAS.templates || !IAS.templates.register) {
      toast("The studio is still starting. Try again in a moment.", "warning");
      return false;
    }
    if (IAS.templates.ready) await IAS.templates.ready;
    var p = clean(plan);
    IAS.templates.register({
      id: "ai-draft",
      title: p.title,
      category: "Draft",
      description: "Article drafted from your text by the local AI model.",
      hidden: true,
      landing: "publish",
      build: async function (api) {
        api.setProjectName(p.title);
        await api.setTitleCard({ kicker: p.kicker, title: p.title, dek: p.dek, byline: "By [Your name]" });
        if (api.setMotionStyle) await api.setMotionStyle(p.motion);
        var chapterNo = 0;
        for (var i = 0; i < p.sections.length; i++) {
          var s = p.sections[i];
          if (s.type === "text") {
            await api.addSection("text", { title: s.heading, html: paragraphs(s.body) });
          } else if (s.type === "chapter") {
            chapterNo++;
            await api.addChapter({ number: chapterNo, kicker: s.label || undefined, title: s.title });
          } else if (s.type === "quote") {
            await api.addQuote({ quote: s.text, attribution: s.name, role: s.role });
          } else if (s.type === "stats") {
            await api.addStats({ title: "By the numbers", items: s.items });
          } else if (s.type === "timeline") {
            var html = '<ul class="ias-draft-timeline">' + s.events.map(function (e) {
              return "<li>" + (e.when ? "<strong>" + esc(e.when) + "</strong> — " : "") + esc(e.text) + "</li>";
            }).join("") + "</ul>";
            await api.addSection("text", { title: "Timeline", html: html, anim: { preset: "fade-up", stagger: 120 } });
          }
        }
        if (p.ideas.length) {
          var notes = '<p><em>Notes from the AI draft. Use them as a starting point, then delete this section before publishing.</em></p>';
          if (p.ideas.length) {
            notes += "<h3>Ideas for a 3D scene</h3><ul>" + p.ideas.map(function (d) {
              return "<li>" + esc(d.scene) + (d.captions.length ? "<br><small>Captions: " + d.captions.map(esc).join(" · ") + "</small>" : "") + "</li>";
            }).join("") + "</ul><p><small>Build it in the <strong>Scene</strong> stage (or start from a 3D template) and add it as a 3D section.</small></p>";
          }
          await api.addSection("text", { title: "Notes for the editor (delete before publishing)", html: notes, background: "#fff8e6" });
        }
      },
    });
    return IAS.templates.apply("ai-draft", applyOpts); // applyOpts {force:true}: the assistant already asked
  }

  /* ── model ── */
  async function hasLocalModel(key) {
    try {
      var dir = key && key.dir ? key.dir : MODELS[key].dir;
      var r = await fetch(new URL("ai/" + dir + "/config.json", base()), { method: "HEAD", cache: "no-store" });
      return r.ok;
    } catch (e) {
      return false;
    }
  }
  async function loadModel(key, allowDownload, onProgress) {
    if (state.model && state.modelKey === key) return;
    if (state.loading) await state.loading.catch(function () {});
    if (state.model && state.modelKey !== key) {
      // free GPU memory before loading the other model
      try { await state.model.dispose(); } catch (e) {}
      state.model = state.tok = null;
      state.modelKey = null;
    }
    var M = MODELS[key];
    state.loading = (async function () {
      var tf = state.tf || (state.tf = await import(new URL("ai/vendor/transformers.web.min.js", base()).href));
      var env = tf.env;
      env.backends.onnx.wasm.wasmPaths = new URL("ai/vendor/", base()).href;
      var local = await hasLocalModel(key);
      var id;
      if (local) {
        env.allowLocalModels = true;
        env.allowRemoteModels = false;
        // must be a path, not a full http:// URL (transformers.js skips local files for URLs)
        env.localModelPath = new URL("ai/", base()).pathname;
        id = M.dir;
      } else if (allowDownload) {
        env.allowLocalModels = false;
        env.allowRemoteModels = true;
        id = M.remote;
      } else {
        throw Object.assign(new Error("model-missing"), { code: "missing" });
      }
      var last = -1;
      state.tok = await tf.AutoTokenizer.from_pretrained(id);
      // progress_callback makes transformers.js pre-check every file the model *could* have
      // (image/audio parts we don't ship) → harmless 404s in the console. Only use it when
      // downloading, where those files exist and a progress bar matters.
      state.model = await tf.Gemma4ForCausalLM.from_pretrained(id, {
        dtype: DTYPE,
        device: "webgpu",
        progress_callback: local ? undefined : function (i) {
          if (i && (i.status === "progress_total" || i.status === "progress")) {
            var pc = Math.round(i.progress || 0);
            if (pc !== last) { last = pc; onProgress && onProgress(pc, local); }
          }
        },
      });
      state.modelKey = key;
    })();
    try {
      await state.loading;
    } catch (e) {
      state.model = null;
      throw e;
    } finally {
      state.loading = null;
    }
  }
  // House style (ias-style.js): a short brief nudges the model; the rules engine then fixes/checks its text
  function styleBrief() { try { return IAS.style && IAS.style.brief ? "\n" + IAS.style.brief() : ""; } catch (e) { return ""; } }
  function styleDraft(obj, text) { try { return IAS.style && IAS.style.processDraft ? IAS.style.processDraft(obj, text) : null; } catch (e) { console.warn("[IAS.draft] style", e); return null; } }
  function styleReport(r) { try { if (r && ui && IAS.style && IAS.style.draftReport) IAS.style.draftReport(ui.outline, r); } catch (e) {} }
  // opt-in "Check facts online" (ias-web.js): claims not in the user's text, checked on Wikipedia/Wikidata; nothing is inserted
  function webReport() { try { if (ui && IAS.web && IAS.web.draftHook) IAS.web.draftHook(ui.outline, ui.text.value, state); } catch (e) {} }
  function planMessages(text, style) {
    return [
      { role: "system", content: SYSTEM + (STYLE_HINT[style] ? " " + STYLE_HINT[style] : "") + styleBrief() },
      { role: "user", content: "Text:\n\n" + text },
    ];
  }
  // true once the first {…} in the text is closed (quotes and escapes respected)
  function jsonDone(t) {
    var i = t.indexOf("{");
    if (i < 0) return false;
    var depth = 0, inStr = false, esc = false;
    for (; i < t.length; i++) {
      var c = t[i];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") { depth--; if (depth === 0) return true; }
    }
    return false;
  }
  async function generate(messages, onText, maxTokens) {
    var tf = state.tf;
    var inputs = state.tok.apply_chat_template(messages, { add_generation_prompt: true, enable_thinking: false, return_dict: true });
    var out = "";
    state.stopper = new tf.InterruptableStoppingCriteria();
    var streamer = new tf.TextStreamer(state.tok, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: function (s) {
        out += s;
        onText && onText(out);
        // stop as soon as the top-level JSON object is complete (models otherwise keep going)
        // (only after the last field we ask for has appeared, so a stray "}" mid-plan can't cut it short)
        if (state.stopper && /"(sections|slots)"\s*:/.test(out) && jsonDone(out)) try { state.stopper.interrupt(); } catch (e) {}
      },
    });
    await state.model.generate(Object.assign({}, inputs, {
      max_new_tokens: maxTokens || 1600,
      do_sample: false,
      streamer: streamer,
      stopping_criteria: state.stopper,
    }));
    state.stopper = null;
    return out;
  }

  async function freeTextModel() {
    if (state.model) { try { await state.model.dispose(); } catch (e) {} }
    state.model = state.tok = null;
    state.modelKey = null;
  }
  // image paths inside template call arguments (photos the article shows), in order
  var IMG_RE = /\.(jpe?g|png|webp)(\?.*)?$/i;
  function collectImages(args, into) {
    (function walk(v, depth) {
      if (depth > 6 || v == null) return;
      if (typeof v === "string") {
        if (IMG_RE.test(v) && !/thumb\.png$/i.test(v) && v.indexOf("<") < 0) { if (into.indexOf(v) < 0) into.push(v); }
        else if (v.indexOf("<img") >= 0) v.replace(/<img[^>]+src="([^"]+)"/gi, function (m, src) { if (IMG_RE.test(src) && into.indexOf(src) < 0) into.push(src); return m; });
        return;
      }
      if (Array.isArray(v)) { v.forEach(function (x) { walk(x, depth + 1); }); return; }
      if (typeof v === "object") Object.keys(v).forEach(function (k) { walk(v[k], depth + 1); });
    })(args, 0);
  }
  var NO_SWAP = { addBeforeAfter: 1 }; // a before/after pair must stay a matching pair
  /* ══ Template mode: keep a template's 3D scene, camera, layouts and images; replace its words ══
   * 1. record: run the template's build() against a fake api that touches nothing and only
   *    notes every piece of text (title card, sections, quotes, stats, chapters, steps,
   *    gallery captions, hotspot notes, 3D captions) as "slots".
   * 2. the model fills the slots from the user's text (same order, same counts).
   * 3. build the real template through a proxy api that swaps the filled text in. */
  var BLANK = (function () {
    var f = function () {};
    var p = new Proxy(f, {
      get: function (t, k) {
        if (k === "then") return undefined; // never look like a promise
        if (k === Symbol.toPrimitive) return function () { return 0; };
        if (k === Symbol.iterator) return function* () {};
        if (k === "length") return 0;
        return p;
      },
      apply: function () { return p; },
    });
    return p;
  })();
  // parse in an inert document (ias-sanitize.js): a detached div of the live page runs onerror
  function plain(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div");
    d.innerHTML = String(html || "");
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  }
  function words(t) { return String(t || "").split(/\s+/).filter(Boolean).length; }
  function clip(t, n) { t = String(t || ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  // media paragraphs/figures and records (tables, <details> lists such as "Every race" or "Roll call")
  // in a template's html survive the swap (appended after the new text)
  var KEEP_SEL = "figure, img, video, iframe, table, details";
  function mediaOf(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div");
    d.innerHTML = String(html || "");
    var keep = [];
    Array.prototype.forEach.call(d.children, function (c) {
      if (c.querySelector && (c.matches(KEEP_SEL) || c.querySelector(KEEP_SEL))) keep.push(c.outerHTML);
    });
    return keep.join("");
  }
  function slideHtml(orig, filled) {
    var hadHeading = /<h[1-6][\s>]/i.test(orig || "");
    var hd = filled && typeof filled === "object" ? filled.heading : "";
    var tx = filled && typeof filled === "object" ? filled.text : filled;
    if (hadHeading && hd) return "<h2>" + esc(hd) + "</h2><p>" + esc(tx || "") + "</p>";
    return "<p>" + esc(tx || hd || "") + "</p>";
  }

  // "By the numbers" styled numbers (2D-BLOCKS.md Changes 3): counter blocks (api.blocks2d.add("counter", data, o))
  // and stats sections with a style become "numbers" slots: per item the number, its label and the style's own fields
  var NUM_FIELDS = { callout: [], withChart: ["series", "seriesLabel"], change: ["from", "fromLabel", "toLabel"], versus: ["compare", "compareLabel", "toLabel"], units: ["unit"], ratio: ["of"], list: [] };
  var NUM_NUMERIC = { from: 1, compare: 1, of: 1, unit: 1 };
  function numStyleOf(d) { var st = d && typeof d.style === "string" ? d.style : ""; return Object.prototype.hasOwnProperty.call(NUM_FIELDS, st) ? st : "callout"; }
  function numParse(v) {
    if (typeof v === "number") return isFinite(v) ? { value: v, prefix: "", suffix: "" } : null;
    var m = /^(\D*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/.exec(String(v == null ? "" : v).trim());
    return m ? { value: parseFloat(m[2].replace(/,/g, "")), prefix: m[1], suffix: m[3] } : null;
  }
  function numbersRec(d, title) {
    d = d || {};
    var style = numStyleOf(d);
    var items = (Array.isArray(d.items) ? d.items : []).map(function (it) {
      it = it && typeof it === "object" ? it : { value: it };
      var o = { value: it.value, prefix: it.prefix || "", suffix: it.suffix || "", label: plain(it.label || "") };
      NUM_FIELDS[style].forEach(function (k) { if (it[k] != null && it[k] !== "") o[k] = it[k]; });
      return o;
    });
    return { type: "numbers", style: style, heading: title || "", count: items.length, items: items, source: plain(d.source || ""), fields: NUM_FIELDS[style].slice() };
  }
  // fill f: AI {heading, source, items:[{value, prefix, suffix, label, from…}]} or story sheet flat keys {"n0.value": "$1,496", "n0.from": "1410"…}
  function numbersSub(d, title, f) {
    d = Object.assign({}, d || {});
    var style = numStyleOf(d), fi = Array.isArray(f.items) ? f.items : [];
    d.items = (Array.isArray(d.items) ? d.items : []).map(function (it0, k) {
      var it = Object.assign({}, it0 && typeof it0 === "object" ? it0 : { value: it0 });
      var src = Object.assign({}, fi[k] && typeof fi[k] === "object" ? fi[k] : {});
      Object.keys(f).forEach(function (key) { var m = /^n(\d+)\.(\w+)$/.exec(key); if (m && +m[1] === k) src[m[2]] = f[key]; });
      var changed = false;
      if (src.value != null && src.value !== "") {
        var p = numParse(src.value);
        if (p) {
          it.value = p.value; changed = true;
          if (typeof src.value === "number") { if (src.prefix != null) it.prefix = String(src.prefix).trim(); if (src.suffix != null) it.suffix = String(src.suffix); }
          else { it.prefix = p.prefix; it.suffix = p.suffix; }
        }
      }
      if (typeof src.label === "string" && src.label.trim()) { it.label = src.label.trim(); changed = true; }
      NUM_FIELDS[style].forEach(function (key) {
        var v = src[key];
        if (v == null || v === "") return;
        if (NUM_NUMERIC[key]) { var q = numParse(v); if (q) { it[key] = q.value; changed = true; } }
        else if (key === "series") {
          var list = (Array.isArray(v) ? v : String(v).split(/[,;]|\s{2,}/)).map(function (x) { var q2 = numParse(x); return q2 ? q2.value : null; }).filter(function (x) { return x != null; });
          if (list.length) { it.series = list; changed = true; }
        } else { it[key] = String(v).trim(); changed = true; }
      });
      if (changed) { delete it.sr; if (style === "change") delete it.change; } // their own texts describe the old numbers
      return it;
    });
    if (typeof f.source === "string" && f.source.trim()) d.source = f.source.trim();
    return { data: d, title: typeof f.heading === "string" && f.heading.trim() ? f.heading.trim() : title };
  }
  function styledStats(o) { return !!(o && typeof o.style === "string" && o.style && o.style !== "callout" && NUM_FIELDS[o.style]); }

  // which api calls carry words, and how to read / replace them
  var SLOTTERS = {
    // api.blocks2d.add("counter", data, o) (the proxies route blocks2d.add here; other blocks carry no slots)
    counter: {
      rec: function (a) { return a[0] === "counter" ? numbersRec(a[1], (a[2] || {}).title) : null; },
      sub: function (a, f) {
        var r = numbersSub(a[1], (a[2] || {}).title, f);
        var o = Object.assign({}, a[2] || {});
        if (r.title) o.title = r.title;
        return [a[0], r.data, o].concat(Array.prototype.slice.call(a, 3));
      },
    },
    setTitleCard: {
      rec: function (a) { var o = a[0] || {}; return { type: "title", kicker: o.kicker || "", title: o.title || "", dek: o.dek || "" }; },
      sub: function (a, f) { var o = Object.assign({}, a[0]); if (f.title) o.title = f.title; if (f.kicker != null) o.kicker = f.kicker; if (f.dek != null) o.dek = f.dek; o.byline = "By [Your name]"; return [o]; },
    },
    addSection: {
      rec: function (a) {
        var type = a[0], o = a[1] || {};
        if (type === "text" && !o.layout) { var pt = plain(String(o.html || "").replace(/<(table|details)\b[\s\S]*?<\/\1>/gi, " ")); return { type: "text", heading: o.title || "", words: Math.max(25, Math.min(160, words(pt))), was: clip(pt, 90) }; }
        if (type === "3d") return o.title ? { type: "heading", text: o.title } : null;
        if (type === "hotspot" && Array.isArray(o.hotspots) && o.hotspots.length)
          return { type: "notes", heading: o.title || "", items: o.hotspots.map(function (x) { return clip(x.text || x.title || "", 80); }) };
        return null;
      },
      sub: function (a, f) {
        var type = a[0], o = Object.assign({}, a[1]);
        if (type === "text") { if (f.heading != null) o.title = f.heading; if (f.body) o.html = paragraphs(f.body) + mediaOf(o.html); }
        else if (type === "3d") { if (f.text) o.title = f.text; }
        else if (type === "hotspot" && Array.isArray(f.items)) {
          if (f.heading) o.title = f.heading;
          o.hotspots = o.hotspots.map(function (x, i) { var t = f.items[i]; return t ? Object.assign({}, x, { title: clip(t, 40), text: t }) : x; });
        }
        return [type, o];
      },
    },
    addQuote: {
      rec: function (a) { var o = a[0] || {}; return { type: "quote", quote: clip(o.quote, 90), name: o.attribution || "", role: o.role || "" }; },
      sub: function (a, f) { var o = Object.assign({}, a[0]); if (f.quote) o.quote = f.quote; if (f.name != null) o.attribution = f.name; if (f.role != null) o.role = f.role; return [o]; },
    },
    addStats: {
      rec: function (a) { var o = a[0] || {}; return styledStats(o) ? numbersRec(o, o.title) : { type: "stats", heading: o.title || "", count: (o.items || []).length }; },
      sub: function (a, f) {
        if (styledStats(a[0])) { var r = numbersSub(a[0], (a[0] || {}).title, f); if (r.title) r.data.title = r.title; return [r.data]; }
        var o = Object.assign({}, a[0]);
        if (f.heading) o.title = f.heading;
        var gen = (Array.isArray(f.items) ? f.items : []).map(function (it) {
          var v = num(it && it.value);
          return v == null ? null : fixStat(v, String(it.prefix || "").trim(), String(it.suffix || "").trim(), String(it.label || "").trim());
        }).filter(Boolean);
        if (gen.length) o.items = gen.slice(0, Math.max(1, (o.items || []).length)).map(function (g, i) {
          var orig = (o.items || [])[i] || {};
          var it = { value: g.value, prefix: g.prefix, suffix: g.suffix, label: g.label };
          if (orig.display && orig.display !== "bar") it.display = orig.display; // ring/card; bars need a max that fits
          return it;
        });
        return [o];
      },
    },
    addChapter: {
      rec: function (a) { var o = a[0] || {}; return { type: "chapter", title: o.title || "", subtitle: o.subtitle || "" }; },
      sub: function (a, f) { var o = Object.assign({}, a[0]); if (f.title) o.title = f.title; if (f.subtitle != null) o.subtitle = f.subtitle; return [o]; },
    },
    addStickySplit: {
      rec: function (a) { var o = a[0] || {}; return { type: "steps", heading: o.title || "", items: (o.steps || []).map(function (x) { return clip(typeof x === "string" ? x : plain(x.html || x.text), 70); }) }; },
      sub: function (a, f) {
        var o = Object.assign({}, a[0]);
        if (f.heading) o.title = f.heading;
        if (Array.isArray(f.items)) o.steps = (o.steps || []).map(function (x, i) {
          var t = f.items[i];
          if (!t) return x;
          return typeof x === "string" ? t : Object.assign({}, x, { html: "<p>" + esc(t) + "</p>", text: undefined });
        });
        return [o];
      },
    },
    addGallery: {
      rec: function (a) { var o = a[0] || {}; return { type: "captions", heading: o.title || "", items: (o.items || []).map(function (x) { return clip(x && x.caption || "", 60); }) }; },
      sub: function (a, f) {
        var o = Object.assign({}, a[0]);
        if (f.heading) o.title = f.heading;
        if (Array.isArray(f.items)) o.items = (o.items || []).map(function (x, i) { var t = f.items[i]; if (!t) return x; return typeof x === "string" ? { src: x, caption: t } : Object.assign({}, x, { caption: t }); });
        return [o];
      },
    },
    addBeforeAfter: {
      rec: function (a) { var o = a[0] || {}; return { type: "heading", text: o.title || "", caption: o.caption || "" }; },
      sub: function (a, f) { var o = Object.assign({}, a[0]); if (f.text) o.title = f.text; if (f.caption) o.caption = f.caption; return [o]; },
    },
    addSlides: {
      rec: function (a) { return { type: "captions3d", items: (a[1] || []).map(function (x) { return clip(plain(x.html != null ? x.html : x.text), 90); }) }; },
      sub: function (a, f) {
        if (!Array.isArray(f.items)) return a;
        return [a[0], (a[1] || []).map(function (x, i) {
          var t = f.items[i];
          return t ? Object.assign({}, x, { html: slideHtml(x.html, t), text: undefined }) : x;
        })];
      },
    },
  };
  var HELPER_INTRO = { addQuote: 1, addStats: 1, addChapter: 1, addStickySplit: 1, addGallery: 1, addBeforeAfter: 1 };

  async function recordSlots(def) {
    var slots = [];
    var real = IAS.templates.api || null;
    function record(k, args) {
      var r = SLOTTERS[k].rec(args);
      if (!r) return;
      r.fn = k;
      r.raw = Array.prototype.slice.call(args); // full call arguments (story sheets read the untrimmed words)
      r.images = [];
      if (!NO_SWAP[k] && !(k === "addSection" && args[0] === "hotspot")) collectImages(Array.prototype.slice.call(args), r.images);
      slots.push(r);
    }
    var fake = new Proxy({}, {
      get: function (t, k) {
        if (k === "then") return undefined;
        if (SLOTTERS[k] && k !== "counter") return function () { record(k, arguments); return BLANK; };
        if (k === "blocks2d") return new Proxy({}, {
          get: function (t2, k2) {
            if (k2 === "then") return undefined;
            if (k2 === "add") return function () { record("counter", arguments); return BLANK; };
            return BLANK;
          },
        });
        if (k === "url") return function (f) { return "templates/" + def.id + "/" + f; };
        if (k === "esc") return esc;
        if (k === "lib") return function (id) { return "lib:" + id; };
        if (k === "wait") return function () { return Promise.resolve(); };
        if (k === "assets") return real && real.assets ? real.assets : BLANK;
        return BLANK;
      },
    });
    await Promise.race([
      Promise.resolve().then(function () { return def.build(fake); }),
      new Promise(function (_, rej) { setTimeout(function () { rej(new Error("timeout")); }, 4000); }),
    ]);
    return slots;
  }
  function slotSkeleton(slots) {
    // what the model sees: type, counts and (for roles only) what the template said
    return slots.map(function (s, i) {
      var o = { i: i, type: s.type };
      if (s.type === "title") { o.title = ""; o.kicker = ""; o.dek = ""; }
      else if (s.type === "text") { o.heading = ""; o.body = ""; o.words = s.words; }
      else if (s.type === "heading") { o.text = ""; }
      else if (s.type === "quote") { o.quote = ""; o.name = ""; o.role = ""; }
      else if (s.type === "stats") { o.heading = ""; o.items = s.count; }
      else if (s.type === "numbers") { o.style = s.style; o.heading = ""; o.items = s.count; o.fields = s.fields.slice(); o.source = ""; }
      else if (s.type === "chapter") { o.title = ""; o.subtitle = ""; }
      else if (s.type === "steps" || s.type === "captions" || s.type === "notes") { o.heading = ""; o.items = s.items.length; }
      else if (s.type === "captions3d") { o.items = s.items.length; o.was = s.items.slice(0, 3); }
      return o;
    });
  }
  var FILL_SYSTEM =
    "You rewrite an interactive-article template with the facts of a news text. You get the template's slots in order. " +
    "Reply with ONE JSON object only, no markdown: {\"slots\":[...]} with one entry per slot, same order, same \"i\" and \"type\". Fill:\n" +
    "title: {title,kicker,dek}; text: {heading,body} (body about \"words\" words, plain sentences); heading: {text}; quote: {quote,name,role} (a real quote from the text, or leave quote empty); " +
    "stats: {heading,items:[{value:number,prefix,suffix,label}]} (exactly \"items\" entries, plain numbers, units in prefix/suffix); " +
    "numbers: {heading,source,items:[{value:number,prefix,suffix,label, plus each name in \"fields\"}]} (exactly \"items\" entries; from/compare/of/unit are plain numbers, series is a list of earlier numbers oldest first, the other fields are short labels); chapter: {title,subtitle}; " +
    "steps/captions/notes: {heading,items:[string]} (exactly \"items\" short strings); captions3d: {items:[{heading,text}]} (exactly \"items\" captions, max 22 words each, they appear over the template's 3D scene described by \"was\").\n" +
    "Rules: use only facts from the text; never invent names or numbers; if the text has nothing for a slot, write a short [bracketed placeholder].";

  function fillMessages(text, def, skeleton) {
    return [
      { role: "system", content: FILL_SYSTEM + styleBrief() },
      { role: "user", content: "Template: " + def.title + " — " + (def.description || "") + "\nSlots:\n" + JSON.stringify(skeleton) + "\n\nText:\n\n" + text },
    ];
  }
  function chooseMessages(text, defs) {
    return [
      { role: "system", content: "Pick the best template for the text. Reply with the template id only." },
      { role: "user", content: "Templates:\n" + defs.map(function (d) { return d.id + ": " + d.title + " (" + d.category + ") — " + (d.description || ""); }).join("\n") + "\n\nText:\n" + text.slice(0, 1500) + "\n\nId:" },
    ];
  }
  function templateDefs() {
    try { return IAS.templates.list().filter(function (d) { return d.id !== "ai-draft" && d.id.indexOf("ai-draft") !== 0; }); } catch (e) { return []; }
  }
  function getDef(id) {
    try { return IAS.templates.list({ includeHidden: true }).filter(function (d) { return d.id === id; })[0] || null; } catch (e) { return null; }
  }
  // Map a free-form article plan onto a template's slots, without asking the model again.
  // Used for the small model (which plans well but fumbles long slot lists) and as a fallback.
  function sentences(t) {
    return String(t || "").replace(/\s+/g, " ").match(/[^.!?]+[.!?]+["”’]?|[^.!?]+$/g) || [];
  }
  function mapPlanToSlots(plan, slots) {
    var p = clean(plan);
    var texts = p.sections.filter(function (x) { return x.type === "text"; });
    var quotes = p.sections.filter(function (x) { return x.type === "quote"; });
    var stats = p.sections.filter(function (x) { return x.type === "stats"; });
    var chapters = p.sections.filter(function (x) { return x.type === "chapter"; });
    var events = [];
    p.sections.forEach(function (x) { if (x.type === "timeline") x.events.forEach(function (e) { events.push((e.when ? e.when + " · " : "") + e.text); }); });
    var pool = [];
    texts.forEach(function (t) { sentences(t.body).forEach(function (x) { x = x.trim(); if (x.length > 20) pool.push(x); }); });
    pool = pool.concat(events);
    var caps = [];
    p.ideas.forEach(function (d) { caps = caps.concat(d.captions); });
    var pi = 0, ci = 0, statN = 0;
    function nextSentence() { if (!pool.length) return "[Add a line from your story]"; return clip(pool[pi++ % pool.length], 160); }
    function nextCaption() { return ci < caps.length ? caps[ci++] : nextSentence(); }
    var ti = 0, qi = 0, chi = 0;
    var out = slots.map(function (sl, i) {
      var o = { i: i, type: sl.type };
      if (sl.type === "title") { o.title = p.title; o.kicker = p.kicker; o.dek = p.dek; }
      else if (sl.type === "text") {
        var t = texts[ti++];
        if (t) { o.heading = t.heading; o.body = t.body; }
        else { o.heading = ""; o.body = [nextSentence(), nextSentence()].join(" "); }
      } else if (sl.type === "heading") {
        var c = chapters[chi] || texts[ti];
        o.text = c ? (c.title || c.heading) : clip(nextSentence(), 60);
      } else if (sl.type === "quote") {
        var q = quotes[qi++] || quotes[0];
        if (q) { o.quote = q.text; o.name = q.name; o.role = q.role; }
        else { o.quote = "[A quote from someone in your story]"; o.name = "[Name]"; o.role = "[Role]"; }
      } else if (sl.type === "stats") {
        var st = stats[statN++] || stats[0];
        o.heading = "By the numbers";
        o.items = st ? st.items : [{ value: 0, label: "[Add a number from your story]" }];
      } else if (sl.type === "numbers") {
        // only plain numbers (list/callout styles): a "change" or "versus" number without its matching
        // comparison would mislead, so those keep the template's numbers for the reporter to replace
        var sn = sl.fields.length ? null : stats[statN++];
        o.items = sn ? sn.items.slice(0, sl.count) : [];
      } else if (sl.type === "chapter") {
        var ch = chapters[chi++];
        if (ch) { o.title = ch.title; o.subtitle = ch.label; }
        else { var tx = texts[Math.min(ti, texts.length - 1)]; o.title = tx ? tx.heading : "[Chapter title]"; o.subtitle = ""; }
      } else if (sl.type === "captions3d") {
        o.items = sl.items.map(function () { return nextCaption(); });
      } else if (sl.type === "steps" || sl.type === "captions" || sl.type === "notes") {
        o.heading = "";
        o.items = sl.items.map(function () { return nextSentence(); });
      }
      return o;
    });
    return { slots: out };
  }
  // a direct slot fill is usable only if it is a list of slot objects that mostly match the template
  function validFill(list, slots) {
    if (!Array.isArray(list) || !list.length) return false;
    var ok = 0;
    list.forEach(function (x, n) {
      if (!x || typeof x !== "object") return;
      var i = x.i != null ? x.i : n;
      if (slots[i] && (!x.type || x.type === slots[i].type)) ok++;
    });
    return ok >= Math.ceil(slots.length * 0.6);
  }

  // opts.mode "2d": the template's 2D version (pictures + flat charts, no 3D; templates/article2d.js)
  async function buildFromTemplate(def, fill, opts) {
    var filled = (fill && Array.isArray(fill.slots) ? fill.slots : []);
    var byIndex = {};
    filled.forEach(function (f, n) { if (f && typeof f === "object") byIndex[f.i != null ? f.i : n] = f; });
    var tslot = filled.filter(function (f) { return f && f.type === "title" && f.title; })[0];
    var title = (tslot && tslot.title) || def.title;
    // 3D section titles the fill renamed: the 2D version (build2d) finds its sections by the template's own names
    var renamed3d = [];
    var slideFills = []; // [{orig: slides, now: slides}] per filled addSlides call
    function refill2d(before) {
      var live = null;
      try { live = typeof articleStructure !== "undefined" && articleStructure && articleStructure.sections; } catch (e) {} // eslint-disable-line no-undef
      if (!Array.isArray(live)) return;
      function norm(h) { return plain(h).replace(/["“”'‘’]/g, "").toLowerCase(); }
      function body(h) { return String(h || "").replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/i, "").trim(); }
      var map = {}, titles = {}, n = 0;
      slideFills.forEach(function (sf) {
        (sf.orig || []).forEach(function (x, j) {
          var y = (sf.now || [])[j];
          if (!x || !y) return;
          var oh = x.html != null ? x.html : x.text, nh = y.html != null ? y.html : y.text;
          if (!oh || !nh || oh === nh) return;
          map[norm(oh)] = nh;
          var ob = body(oh);
          if (ob && ob !== oh && norm(ob)) map[norm(ob)] = body(nh) || nh;
        });
      });
      renamed3d.forEach(function (r) { if (r.orig && r.now && r.now !== r.orig) titles[r.orig] = r.now; });
      function swap(v, d) {
        if (d > 8 || v == null) return v;
        if (typeof v === "string") { if (v.length > 2000) return v; var k = norm(v); if (k && Object.prototype.hasOwnProperty.call(map, k)) { n++; return map[k]; } return v; }
        if (Array.isArray(v)) return v.map(function (x) { return swap(x, d + 1); });
        if (typeof v === "object") { Object.keys(v).forEach(function (key) { if (key !== "svg" && key !== "src" && key !== "alt") v[key] = swap(v[key], d + 1); }); return v; }
        return v;
      }
      live.forEach(function (sec) {
        if (!sec || before.indexOf(sec) >= 0) return; // only what build2d made
        if (typeof sec.title === "string" && titles[sec.title]) { sec.title = titles[sec.title]; n++; }
        if (typeof sec.content === "string") sec.content = swap(sec.content, 0);
        if (sec.data && typeof sec.data === "object") swap(sec.data, 0);
      });
      return n;
    }
    function urlOf(f) { return "templates/" + def.id + "/" + f; }
    IAS.templates.register({
      id: (opts && opts.id) || "ai-draft-tpl", // story sheets build as "storysheet-tpl" (not marked as AI)
      title: title,
      category: def.category,
      description: (opts && opts.description) || "Drafted from your text with the “" + def.title + "” template.",
      hidden: true,
      landing: def.landing,
      design: def.design,
      versions: def.versions,
      // the template's interactive 2D blocks (templates/2D-BLOCKS.md): they read the filled captions from ctx.sections
      build2d: typeof def.build2d === "function" ? async function (api, ctx) {
        var secs = (ctx && ctx.sections) || [], touched = [];
        var from = secs.filter(function (s) { return s && s.iasFrom3D; });
        renamed3d.forEach(function (r) {
          if (!r.orig || r.now === r.orig) return;
          var s = from.filter(function (x) { return x.iasFrom3D.name === r.now && !touched.some(function (y) { return y[0] === x; }); })[0];
          if (s) { s.iasFrom3D.name = r.orig; touched.push([s, r.now]); }
        });
        var p2 = new Proxy(api, { get: function (t, k) { if (k === "url") return urlOf; var v = t[k]; return typeof v === "function" ? v.bind(t) : v; } });
        var before = secs.slice();
        if (ctx) ctx.filled = true; // IAS.simple2d (templates/simple2d.js): keep the drafted words
        try { await def.build2d(p2, ctx); }
        finally { touched.forEach(function (x) { if (x[0].iasFrom3D) x[0].iasFrom3D.name = x[1]; }); }
        // blocks that repeat the template's own 3D captions or 3D titles (instead of reading ctx.sections)
        // get the filled words: the same caption → step text, the same title → the filled title
        try { refill2d(before); } catch (e) { console.warn("[IAS.draft] 2D words", e); }
      } : undefined,
      build: async function (api) {
        var n = 0;
        renamed3d = [];
        slideFills = [];
        // a slot-carrying call: swap the filled words in (k = SLOTTERS key, v = the real function, t = its object)
        function slotted(k, v, t) {
          return function () {
            var args = Array.prototype.slice.call(arguments);
            var orig3d = k === "addSection" && args[0] === "3d" ? ((args[1] && args[1].title) || "") : null;
            var probe = SLOTTERS[k].rec(args);
            if (probe) {
              var f = byIndex[n++];
              if (f) try { args = SLOTTERS[k].sub(args, f); } catch (e) { console.warn("[IAS.draft] slot", n - 1, e); }
              if (f && k === "addSlides") slideFills.push({ orig: arguments[1], now: args[1] });
              // opts.argsHook(fn, args, slotIndex) → args: extra per-slot edits (story sheets: pictures, alt text, byline)
              if (opts && typeof opts.argsHook === "function") try { args = opts.argsHook(k, args, n - 1, f) || args; } catch (e) { console.warn("[IAS.draft] argsHook", n - 1, e); }
              // layout helpers' optional intro text belongs to the template's own story: drop it
              if (f && HELPER_INTRO[k] && args[0] && args[0].html) args[0] = Object.assign({}, args[0], { html: "" });
            }
            if (orig3d != null) renamed3d.push({ orig: orig3d, now: (args[1] && args[1].title) || "" });
            return v.apply(t, args);
          };
        }
        var proxy = new Proxy(api, {
          get: function (t, k) {
            // the template's files live in its own folder, not under the temporary "ai-draft-tpl" id
            if (k === "url") return urlOf;
            var v = t[k];
            // counter blocks (api.blocks2d.add("counter", …)) carry styled numbers
            if (k === "blocks2d" && v && typeof v.add === "function") {
              return new Proxy(v, { get: function (b, k2) { var w = b[k2]; if (k2 === "add") return slotted("counter", w, b); return typeof w === "function" ? w.bind(b) : w; } });
            }
            if (!SLOTTERS[k] || k === "counter" || typeof v !== "function") return typeof v === "function" ? v.bind(t) : v;
            return slotted(k, v, t);
          },
        });
        await def.build(proxy);
        if (api.setProjectName) api.setProjectName(title);
      },
    });
    return IAS.templates.apply((opts && opts.id) || "ai-draft-tpl", opts && opts.mode === "2d" ? { mode: "2d" } : undefined);
  }

  /* ── dialog ── */
  var CSS =
    ".ias-dr-back{position:fixed;inset:0;background:rgba(27,26,23,.55);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px}" +
    ".ias-dr{background:var(--paper,#F4EFE6);color:var(--ink,#1B1A17);border-radius:12px;box-shadow:0 18px 60px rgba(0,0,0,.35);width:min(760px,100%);max-height:calc(100dvh - 32px);display:flex;flex-direction:column;font:15px/1.5 'Inter Tight',Helvetica,Arial,sans-serif}" +
    ".ias-dr-head{padding:18px 22px 6px}.ias-dr-head h2{margin:0;font:600 22px/1.2 Georgia,serif}.ias-dr-head p{margin:4px 0 0;color:#5b564d;font-size:13.5px}" +
    ".ias-dr-body{padding:10px 22px;overflow:auto;flex:1}" +
    ".ias-dr label{display:block;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;margin:10px 0 6px}" +
    ".ias-dr textarea{width:100%;min-height:220px;resize:vertical;border:1px solid var(--rule,#D9D1C3);border-radius:8px;padding:12px;font:15px/1.5 Georgia,serif;background:#fffdf8;color:inherit;box-sizing:border-box}" +
    ".ias-dr select{width:100%;height:40px;border:1px solid var(--rule,#D9D1C3);border-radius:8px;padding:0 10px;background:#fffdf8;color:inherit;font:inherit}" +
    ".ias-dr-row{display:flex;gap:12px;align-items:end;flex-wrap:wrap}.ias-dr-row>div{flex:1;min-width:220px}" +
    ".ias-dr label.ias-dr-check{display:flex;gap:8px;align-items:center;text-transform:none;letter-spacing:0;font-weight:500;font-size:14px;margin:12px 0 0;cursor:pointer}.ias-dr-check input{width:18px;height:18px;margin:0}" +
    ".ias-dr-picrow{display:flex;gap:10px 14px;align-items:center;flex-wrap:wrap;margin-top:12px}.ias-dr-picrow label.ias-dr-check{margin:0}.ias-dr label.ias-dr-qlabel{margin:0 0 0 auto;font-size:11px}" +
    ".ias-dr-count{font-size:12px;color:#5b564d;text-align:right;margin-top:4px}" +
    ".ias-dr-status{margin:12px 0 0;padding:10px 12px;border-radius:8px;background:#fffdf8;border:1px solid var(--rule,#D9D1C3);font-size:14px}" +
    ".ias-dr-status[hidden]{display:none}.ias-dr-status.err{border-color:#D6452F;color:#8c2a1b}" +
    ".ias-dr-bar{height:6px;border-radius:3px;background:#e7dfd1;margin-top:8px;overflow:hidden}.ias-dr-bar>i{display:block;height:100%;width:0;background:#D6452F;transition:width .2s}" +
    ".ias-dr-outline{margin:12px 0 0;padding:0;list-style:none;border:1px solid var(--rule,#D9D1C3);border-radius:8px;background:#fffdf8}" +
    ".ias-dr-outline li{padding:8px 12px;border-top:1px solid #eee5d6;display:flex;gap:10px;align-items:baseline}.ias-dr-outline li:first-child{border-top:0}" +
    ".ias-dr-tag{flex:none;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;padding:2px 7px;border-radius:999px;background:#e9f3f4;color:#1f6a74}" +
    ".ias-dr-foot{display:flex;gap:10px;justify-content:flex-end;align-items:center;padding:14px 22px;border-top:1px solid var(--rule,#D9D1C3);flex-wrap:wrap}" +
    ".ias-dr-foot .ias-dr-note{margin-right:auto;font-size:12.5px;color:#5b564d}" +
    ".ias-dr button{min-height:40px;padding:0 18px;border-radius:8px;font:600 14px/1 inherit;cursor:pointer;border:1px solid var(--ink,#1B1A17);background:transparent;color:inherit;width:auto;margin:0}" +
    ".ias-dr button.pri{background:#D6452F;border-color:#D6452F;color:#fff}.ias-dr button[disabled]{opacity:.45;cursor:default}" +
    ".ias-dr button[hidden]{display:none}" +
    ".ias-dr pre{white-space:pre-wrap;max-height:160px;overflow:auto;font:12px/1.4 ui-monospace,Menlo,monospace;background:#fffdf8;border:1px solid var(--rule,#D9D1C3);border-radius:8px;padding:8px;margin:10px 0 0}";

  var ui = null;
  function ensureCss() {
    if (document.getElementById("ias-draft-css")) return;
    var st = document.createElement("style");
    st.id = "ias-draft-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  function setStatus(msg, opts) {
    opts = opts || {};
    ui.status.hidden = !msg;
    ui.status.className = "ias-dr-status" + (opts.error ? " err" : "");
    ui.statusText.textContent = msg || "";
    ui.bar.hidden = opts.pct == null;
    if (opts.pct != null) ui.bar.firstChild.style.width = Math.max(2, opts.pct) + "%";
    if (opts.error && msg) try { ui.status.scrollIntoView({ block: "nearest" }); } catch (e) {} // errors must be seen
  }
  function setBusy(b) {
    state.busy = b;
    ui.go.disabled = b || ui.text.value.trim().length < 40;
    ui.stop.hidden = !b;
    ui.text.disabled = b;
    ui.from.disabled = b;
    ui.model.disabled = b;
  }
  function showOutline(plan) {
    var p = clean(plan);
    ui.outline.innerHTML = "";
    var label = { text: "Text", chapter: "Chapter", quote: "Quote", stats: "Numbers", timeline: "Timeline" };
    function row(tag, txt) {
      ui.outline.appendChild(h("li", null, [h("span", { class: "ias-dr-tag", text: tag }), h("span", { text: txt })]));
    }
    row("Title", p.title + (p.dek ? " — " + p.dek : ""));
    p.sections.forEach(function (s) {
      var t = s.type === "text" ? s.heading || s.body.slice(0, 80)
        : s.type === "chapter" ? s.title
        : s.type === "quote" ? "“" + s.text.slice(0, 90) + "”" + (s.name ? " — " + s.name : "")
        : s.type === "stats" ? s.items.map(function (i) { return i.prefix + i.value.toLocaleString() + i.suffix + " " + i.label; }).join(" · ")
        : s.type === "timeline" ? s.events.length + " dated events"
        : "";
      row(label[s.type] || s.type, t);
    });
    if (p.ideas.length) row("3D idea", p.ideas[0].scene.slice(0, 100));
    ui.outline.hidden = false;
  }
  function close() {
    if (state.busy && state.stopper) try { state.stopper.interrupt(); } catch (e) {}
    if (ui && ui.back.parentNode) ui.back.parentNode.removeChild(ui.back);
    document.removeEventListener("keydown", onKey, true);
    if (ui && ui.prevFocus && ui.prevFocus.focus) try { ui.prevFocus.focus(); } catch (e) {}
  }
  function onKey(e) {
    if (e.key === "Escape" && ui && ui.back.parentNode) { e.stopPropagation(); close(); }
  }

  function showSlotOutline(def, slots, fill) {
    ui.outline.innerHTML = "";
    var filled = fill && Array.isArray(fill.slots) ? fill.slots : [];
    var names = { title: "Title", text: "Text", heading: "Heading", quote: "Quote", stats: "Numbers", numbers: "Counter", chapter: "Chapter", steps: "Steps", captions: "Gallery", notes: "Hotspots", captions3d: "3D captions" };
    function row(tag, txt) { ui.outline.appendChild(h("li", null, [h("span", { class: "ias-dr-tag", text: tag }), h("span", { text: txt })])); }
    row("Template", def.title + " — 3D scene, camera, layouts and pictures are kept");
    slots.forEach(function (sl, i) {
      var f = filled.filter(function (x) { return x && x.i === i; })[0] || filled[i] || {};
      var t = sl.type === "title" ? f.title
        : sl.type === "text" ? f.heading || clip(f.body, 80)
        : sl.type === "heading" ? f.text
        : sl.type === "quote" ? (f.quote ? "“" + clip(f.quote, 80) + "”" + (f.name ? " — " + f.name : "") : "")
        : sl.type === "stats" || sl.type === "numbers" ? (Array.isArray(f.items) ? f.items.map(function (x) { return (x.prefix || "") + x.value + (x.suffix || "") + " " + (x.label || ""); }).join(" · ") : "")
        : sl.type === "chapter" ? f.title
        : Array.isArray(f.items) ? f.items.length + " × " + clip(typeof f.items[0] === "object" ? f.items[0] && f.items[0].text : f.items[0], 70)
        : "";
      row(names[sl.type] || sl.type, t || "(kept from the template)");
    });
    ui.outline.hidden = false;
  }

  async function run(allowDownload) {
    var text = ui.text.value.trim();
    if (text.length < 40) return;
    if (!navigator.gpu) {
      setStatus("This browser can't run the AI model (WebGPU is missing). Use a recent Chrome or Edge, or the desktop app.", { error: true });
      return;
    }
    var key = ui.model.value, M = MODELS[key];
    lsSet("ias.draft.model", key);
    ui.outline.hidden = true;
    ui.create.hidden = true;
    ui.raw.hidden = true;
    state.plan = null;
    state.fill = null;
    setBusy(true);
    try {
      if (!state.model || state.modelKey !== key) {
        setStatus("Loading the AI model…", { pct: 0 });
        await loadModel(key, allowDownload, function (pc, local) {
          setStatus((local ? "Loading the AI model… " : "Downloading the AI model (" + M.size + ", one time)… ") + pc + "%", { pct: pc });
        });
      }
      var t0 = performance.now();
      var from = ui.from.value;
      var progress = function (label, expect) {
        return function (s) {
          setStatus(label + " " + Math.round((performance.now() - t0) / 1000) + " s", { pct: Math.min(96, 3 + (s.length / expect) * 93) });
        };
      };

      if (from === "text") {
        setStatus("Writing the article plan…", { pct: 3 });
        var reply = await generate(planMessages(text, "auto"), progress("Writing the article plan…", 1800));
        var res = parse(reply);
        var p = res.json ? clean(res.json) : null;
        if (!p || !p.sections.length) {
          setStatus("The AI reply could not be read as an article plan. Try again, or shorten the text.", { error: true });
          ui.raw.textContent = reply;
          ui.raw.hidden = false;
          return;
        }
        var sr = styleDraft(res.json, text);
        state.plan = res.json;
        showOutline(res.json);
        styleReport(sr);
        webReport();
        setStatus("Plan ready in " + ((performance.now() - t0) / 1000).toFixed(1) + " s: " + p.sections.length + " sections. Check it, then create the article.");
      } else {
        var def = null;
        if (from === "auto") {
          setStatus("Choosing a template…", { pct: 3 });
          var defs = templateDefs();
          var pick = (await generate(chooseMessages(text, defs), null, 24)).trim().toLowerCase();
          def = defs.filter(function (d) { return pick.indexOf(d.id) >= 0; }).sort(function (a, b) { return b.id.length - a.id.length; })[0] || getDef("article-longform") || defs[0];
          ui.from.value = def.id; // show the choice; the user can change it and run again
        } else def = getDef(from);
        if (!def) throw new Error("That template is not available.");
        var slots;
        try {
          slots = await recordSlots(def);
        } catch (e) {
          console.warn("[IAS.draft] could not read template", def.id, e);
          slots = null;
        }
        if (!slots || !slots.length) {
          setStatus("“" + def.title + "” can't be filled automatically yet. Pick another template or “Text article”.", { error: true });
          return;
        }
        var slotsOut = null, how = "";
        if (key !== "e2b") {
          // the larger model rewrites every slot directly (best fit to the template)
          var skeleton = slotSkeleton(slots);
          var expect = 400 + skeleton.length * 160;
          setStatus("Writing “" + def.title + "” with your text…", { pct: 3 });
          var reply2 = await generate(fillMessages(text, def, skeleton), progress("Writing “" + def.title + "” with your text…", expect), Math.min(3500, 600 + skeleton.length * 220));
          var res2 = parse(reply2);
          var cand = res2.json && (Array.isArray(res2.json.slots) ? res2.json.slots : Array.isArray(res2.json) ? res2.json : null);
          if (validFill(cand, slots)) slotsOut = cand;
        }
        if (!slotsOut) {
          // small model (or a direct fill that didn't parse): plan the story, then map it onto the template
          t0 = performance.now();
          setStatus("Planning the story…", { pct: 3 });
          var reply3 = await generate(planMessages(text, "auto"), progress("Planning the story…", 1800));
          var res3 = parse(reply3);
          if (!res3.json || !clean(res3.json).sections.length) {
            setStatus("The AI reply could not be read. Try again, or try the other model.", { error: true });
            ui.raw.textContent = reply3;
            ui.raw.hidden = false;
            return;
          }
          slotsOut = mapPlanToSlots(res3.json, slots).slots;
          how = " (planned, then fitted to the template)";
        }
        state.fill = { def: def, slots: slots, json: { slots: slotsOut } };
        var sr2 = styleDraft(state.fill.json, text);
        showSlotOutline(def, slots, state.fill.json);
        styleReport(sr2);
        webReport();
        var got = slotsOut.filter(Boolean).length;
        setStatus("Ready in " + ((performance.now() - t0) / 1000).toFixed(1) + " s: " + got + " of " + slots.length + " parts of “" + def.title + "” rewritten" + how + ". Check them, then create the article.");
      }
      ui.create.hidden = false;
      ui.create.focus();
    } catch (e) {
      if (e && e.code === "missing") {
        setStatus("The “" + M.label + "” model isn't on this computer yet. Download it once (" + M.size + " from Hugging Face)? It stays in this browser for next time.", {});
        ui.download.textContent = "Download model (" + M.size + ")";
        ui.download.hidden = false;
        ui.download.focus();
      } else {
        console.error("[IAS.draft]", e);
        setStatus("Something went wrong: " + (e && e.message ? e.message : e), { error: true });
      }
    } finally {
      setBusy(false);
    }
  }

  function fromSelect() {
    var sel = h("select", { id: "ias-dr-from" });
    sel.appendChild(h("option", { value: "auto", text: "Let the AI pick a template" }));
    sel.appendChild(h("option", { value: "text", text: "Text article (AI writes every section)" }));
    var groups = {};
    templateDefs().forEach(function (d) {
      var g = groups[d.category];
      if (!g) { g = groups[d.category] = h("optgroup", { label: d.category || "Other" }); sel.appendChild(g); }
      g.appendChild(h("option", { value: d.id, text: d.title }));
    });
    return sel;
  }
  function modelSelect() {
    var sel = h("select", { id: "ias-dr-model" });
    // short text so it fits a 3-column row; the full name is in the tooltip
    Object.keys(MODELS).forEach(function (k) { sel.appendChild(h("option", { value: k, text: MODELS[k].label.split(" — ")[0] + " (" + MODELS[k].size + ")", title: MODELS[k].label + " (" + MODELS[k].size + ")" })); });
    sel.title = "The AI runs on this computer. Details: Gemma 4 E2B (2.9 GB) or Gemma 4 E4B (4.9 GB)";
    var saved = lsGet("ias.draft.model");
    if (saved && MODELS[saved]) sel.value = saved;
    return sel;
  }

  function open(prefill) {
    ensureCss();
    if (ui && ui.back.parentNode) { ui.text.focus(); return; }
    var prevFocus = document.activeElement;
    var text = h("textarea", { id: "ias-dr-text", placeholder: "Paste your notes, a press release or a draft story here…" });
    var count = h("div", { class: "ias-dr-count", "aria-live": "polite" });
    var from = fromSelect();
    var model = modelSelect();
    // Version of the template (same choice as the template gallery, ias.tpl.version)
    // same control, words and remembered choice as the template gallery's "Kind of article" (ias-start.js
    // versionPicker: radio pair .ias-tpl-ver, IAS.articleKinds, ias.tpl.version); first time: 2D
    var KIND = IAS.articleKinds || { "2d": "Words & pictures (2D)", "3d": "With a 3D scene (3D)" };
    var verMode = lsGet("ias.tpl.version") === "3d" ? "3d" : "2d";
    var verNote = h("p", { class: "ias-tpl-ver-note", id: "ias-dr-ver-note", "aria-live": "polite" });
    var VNOTE = { "2d": "Text, pictures, charts and maps. Light, works on any phone.", "3d": "Readers scroll through a live 3D scene. Needs a 3D file, heavier." };
    verNote.textContent = VNOTE[verMode];
    var verOpts = ["2d", "3d"].map(function (m) {
      var inp = h("input", { type: "radio", name: "ias-dr-ver", value: m, "aria-describedby": "ias-dr-ver-note" });
      inp.checked = m === verMode;
      inp.addEventListener("change", function () { if (!inp.checked) return; verMode = m; verNote.textContent = VNOTE[m]; lsSet("ias.tpl.version", m); });
      return h("label", { class: "ias-tpl-ver-opt" }, [inp, h("span", { text: KIND[m] })]);
    });
    var version = h("fieldset", { class: "ias-tpl-ver", id: "ias-dr-version" }, [h("legend", { text: "Kind of article" }), h("div", { class: "ias-tpl-ver-opts" }, verOpts), verNote]);
    Object.defineProperty(version, "value", { get: function () { return verMode; } });
    var statusText = h("span");
    var bar = h("div", { class: "ias-dr-bar", hidden: true }, [h("i")]);
    var status = h("div", { class: "ias-dr-status", role: "status", "aria-live": "polite", hidden: true }, [statusText, bar]);
    var outline = h("ol", { class: "ias-dr-outline", hidden: true, "aria-label": "Article plan" });
    var raw = h("pre", { hidden: true });
    var go = h("button", { type: "button", class: "pri", text: "Write the draft", disabled: true });
    var stop = h("button", { type: "button", text: "Stop", hidden: true });
    var download = h("button", { type: "button", class: "pri", text: "Download model", hidden: true });
    var create = h("button", { type: "button", class: "pri", text: "Create article", hidden: true });
    var cancel = h("button", { type: "button", text: "Close" });
    var dlg = h("div", { class: "ias-dr", role: "dialog", "aria-modal": "true", "aria-labelledby": "ias-dr-title" }, [
      h("div", { class: "ias-dr-head" }, [
        h("h2", { id: "ias-dr-title", text: "Draft an article from your text" }),
        h("p", { text: "An AI model on this computer writes your story into any template: 3D, article, data or infographic. The template's scene, camera and layout stay; its words are replaced with yours. Nothing is uploaded." }),
      ]),
      h("div", { class: "ias-dr-body" }, [
        h("label", { for: "ias-dr-text", text: "Your text" }), text, count,
        h("div", { class: "ias-dr-row" }, [
          h("div", null, [h("label", { for: "ias-dr-from", text: "Start from" }), from]),
          h("div", null, [h("label", { for: "ias-dr-model", text: "AI model" }), model]),
        ]),
        version,
        status, outline, raw,
      ]),
      h("div", { class: "ias-dr-foot" }, [
        h("span", { class: "ias-dr-note", text: "AI drafts can be wrong. Check every fact before publishing." }),
        cancel, stop, download, go, create,
      ]),
    ]);
    var back = h("div", { class: "ias-dr-back" }, [dlg]);
    ui = { back: back, text: text, from: from, model: model, status: status, statusText: statusText, bar: bar, outline: outline, raw: raw, go: go, stop: stop, download: download, create: create, prevFocus: prevFocus };

    function upd() {
      var n = text.value.trim().split(/\s+/).filter(Boolean).length;
      count.textContent = n ? n + " words" + (n > 1500 ? " — long texts are slower; about 300–1,000 words works best" : "") : "";
      if (!state.busy) go.disabled = text.value.trim().length < 40;
    }
    function reset() { ui.create.hidden = true; ui.outline.hidden = true; state.plan = state.fill = null; }
    text.addEventListener("input", upd);
    from.addEventListener("change", reset);
    model.addEventListener("change", reset);
    go.addEventListener("click", function () { ui.download.hidden = true; run(false); });
    download.addEventListener("click", function () {
      download.hidden = true;
      run(true);
    });
    stop.addEventListener("click", function () {
      if (state.stopper) try { state.stopper.interrupt(); } catch (e) {}
    });
    async function createArticle() {
      var plan = state.plan, fill = state.fill;
      if (!plan && !fill) return;
      close();
      var mode = version.value === "2d" ? { mode: "2d" } : undefined;
      var ok = fill ? await buildFromTemplate(fill.def, fill.json, mode) : await build(plan, mode);
      if (ok) toast("Draft created. Replace “[Your name]” and any [brackets], check the facts, and put in your own pictures.", "success");
    }
    create.addEventListener("click", function () { createArticle(); });
    cancel.addEventListener("click", close);
    back.addEventListener("mousedown", function (e) { if (e.target === back && !state.busy) close(); });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(back);
    if (prefill) text.value = prefill;
    upd();
    text.focus();
  }

  IAS.draft = { open: open, close: close, build: build, buildFromTemplate: buildFromTemplate, recordSlots: recordSlots, mapPlanToSlots: mapPlanToSlots, planMessages: planMessages, parse: parse, clean: clean, models: MODELS, _state: state, _ui: function () { return ui; }, _numbersSub: numbersSub };

  /* ── shared local-AI api (used by ias-assistant.js "Ask the studio"); same model state as the draft ──
   *   IAS.ai.loadText(key, onProgress)      load Gemma 4 "e2b" | "e4b" (local files only)
   *   IAS.ai.generate(messages, onText, maxTokens, opts)  → reply text
   *        opts: {tools: [...] (native chat-template tools), raw: true (keep special tokens),
   *               stop: function (textSoFar) → true to stop early}
   *   IAS.ai.interrupt() / free() / parse(text) / jsonDone(text) */
  async function aiGenerate(messages, onText, maxTokens, opts) {
    opts = opts || {};
    if (!state.model) throw new Error("No text model loaded");
    var tf = state.tf;
    var tpl = { add_generation_prompt: true, enable_thinking: false, return_dict: true };
    if (opts.tools) tpl.tools = opts.tools;
    var inputs = state.tok.apply_chat_template(messages, tpl);
    var out = "";
    var stopper = (state.stopper = new tf.InterruptableStoppingCriteria());
    var streamer = new tf.TextStreamer(state.tok, {
      skip_prompt: true,
      skip_special_tokens: !opts.raw,
      callback_function: function (s) {
        out += s;
        onText && onText(out);
        if (opts.stop && opts.stop(out)) try { stopper.interrupt(); } catch (e) {}
      },
    });
    try {
      await state.model.generate(Object.assign({}, inputs, { max_new_tokens: maxTokens || 400, do_sample: false, streamer: streamer, stopping_criteria: stopper }));
    } finally {
      if (state.stopper === stopper) state.stopper = null;
    }
    return out;
  }
  IAS.ai = {
    models: MODELS,
    hasModel: hasLocalModel,
    loaded: function () { return state.model ? state.modelKey : null; },
    isBusy: function () { return !!state.busy; }, // the draft dialog is using the model
    loadText: function (key, onProgress) { return loadModel(key, false, onProgress); },
    generate: aiGenerate,
    interrupt: function () {
      if (state.stopper) try { state.stopper.interrupt(); } catch (e) {}
    },
    free: freeTextModel,
    parse: parse,
    jsonDone: jsonDone,
  };

  /* ── entry points: the start screen, the article menu ("New from my text (AI draft)…" in
   * ias-start.js), the "Start your article" card and Ask. The old button in Story › Article
   * builder was removed (2026-11-26): drafting makes a new article, so it lives with "New". ── */
  function mountPanelButton() {
    var old = document.querySelector("#article-structure-panel .ias-dr-entry");
    if (old) old.remove();
    return true;
  }
  function mountPanelButtonOld() {
    var panel = document.getElementById("article-structure-panel");
    if (!panel || panel.querySelector(".ias-dr-entry")) return !!panel;
    var b = h("button", { type: "button", class: "ias-dr-entry", title: "Paste text and let a local AI model draft the article" }, ["✨ Draft article from text…"]);
    b.style.cssText = "width:100%;margin:0 0 12px;min-height:40px;border-radius:8px;border:1px dashed #D6452F;background:#fff8f5;color:#8c2a1b;font-weight:600;cursor:pointer";
    b.addEventListener("click", function () { open(); });
    var list = panel.querySelector("#sections-list");
    var anchor = panel.querySelector("h3, h2");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor.nextSibling);
    else if (list && list.parentNode) list.parentNode.insertBefore(b, list);
    else panel.insertBefore(b, panel.firstChild);
    return true;
  }
  function boot() {
    if (!mountPanelButton()) {
      var tries = 0;
      var t = setInterval(function () { if (mountPanelButton() || ++tries > 40) clearInterval(t); }, 500);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-draft-samples.js ===== */
try {
/* ias-draft-samples.js — "Try a sample" buttons for the AI draft dialog.
 * Real, sourced public facts about Columbia, Missouri (home of the Reynolds Journalism
 * Institute), written as reporter notes, so anyone can try Gemma drafting in one click.
 * Facts only, no quotes. Every sample ends with its sources; re-check before publishing.
 * Kept in its own file so it doesn't collide with edits to ias-draft.js; it only adds buttons
 * to the dialog when it appears (".ias-dr") and writes into its text box (#ias-dr-text).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.draftSamples) return;

  var SAMPLES = [
    {
      id: "prop1",
      label: "Story: Prop 1 public-safety tax",
      hint: "Longform, data brief or a text article",
      text:
        "Columbia voters narrowly approved Proposition 1, a one-percent general sales and use tax dedicated to public safety, in the Aug. 4, 2026 election.\n\n" +
        "The Boone County Clerk's final official results show 15,071 votes for the measure and 14,987 against, out of 30,058 votes cast. The margin was 84 votes. Election Day voters narrowly opposed it, 11,288 to 11,243, but absentee ballots favored it, 2,866 to 2,502. Election-night unofficial totals had shown 15,042 to 14,957.\n\n" +
        "The City Council called the special election. City staff project the tax will raise about $38 million a year, which can be spent only on the Columbia Police and Fire departments: equipment, salaries and benefits, and facilities. For shoppers, the City says a $100 purchase adds $1 in tax.\n\n" +
        "The City plans to use the money for 50 more police officers and 42 more firefighters, a new police headquarters, two new fire stations, renovations of three existing stations, and new equipment and technology. The City's schedule lists a new police headquarters at $35 million from 2027 to 2029, and renovations of Fire Station 4 ($6 million, 2027), Fire Station 6 ($6 million, 2028) and Fire Station 2 ($7 million, 2029).\n\n" +
        "For comparison, the City's adopted budget for fiscal year 2027 gives the Police Department $35.43 million and the Fire Department $31.55 million in operating spending. The Police Department serves about 133,000 residents.\n\n" +
        "Voters approved a separate measure two years earlier: in August 2024 they extended the quarter-cent Capital Improvement Sales Tax for 10 years, funding about 40 projects totaling $125.8 million.\n\n" +
        "Sources: Boone County Clerk, Summary Results Report, Aug. 4, 2026 Primary Election, Final Official (boonemo.gov); City of Columbia, Prop 1 pages (como.gov); City of Columbia FY 2027 Adopted Budget (OpenGov budget book). Note: re-check the Prop 1 project figures on como.gov before publishing.",
    },
    {
      id: "budget",
      label: "Data: city budget by fund (FY26 vs FY27)",
      hint: "Data brief or infographics template",
      isData: true,
      text:
        "Fund\tFY2026 adopted ($ millions)\tFY2027 adopted ($ millions)\n" +
        "Electric Utility\t172.90\t180.93\n" +
        "General Fund\t135.36\t133.93\n" +
        "Water Utility\t38.40\t41.29\n" +
        "Sanitary Sewer Utility\t33.57\t38.76\n" +
        "Solid Waste Utility\t36.30\t37.54\n" +
        "Parks and Recreation Fund\t22.83\t21.34\n" +
        "Stormwater Utility\t4.72\t6.06\n" +
        "\nSource: City of Columbia, Mo., FY 2027 Adopted Budget (OpenGov online budget book), Overall Appropriations; FY2026 = original adopted FY26 budget. Total, all funds: $608.09 million (FY2026) and $606.70 million (FY2027). Fiscal year runs Oct. 1 to Sept. 30.",
    },
    {
      id: "growth",
      label: "Story: Columbia by the numbers",
      hint: "Listicle, data brief or infographics",
      text:
        "Columbia, Missouri, had an estimated 130,851 residents on July 1, 2025, up 3.8% from 126,048 in April 2020, according to U.S. Census Bureau estimates. The 2010 Census counted 108,500 residents. Boone County, which includes Columbia, had an estimated 191,746 residents in 2025, up 4.4% since 2020.\n\n" +
        "The city is shaped by the University of Missouri, which reported 32,105 students in fall 2025: 25,141 undergraduates and 6,964 graduate students. About 56.7% of Columbia adults 25 and older hold a bachelor's degree or higher, compared with 51.5% across Boone County.\n\n" +
        "Median household income in Columbia was $66,498 in the 2020–2024 American Community Survey, below Boone County's $72,758. About 19.3% of Columbia residents live in poverty, compared with 14.3% in the county.\n\n" +
        "Fewer than half of Columbia homes are owner-occupied, 48.7%. The median home value is $284,600 and the median gross rent is $1,097 a month, across 52,564 households. About 18.7% of residents are under 18 and 11.6% are 65 or older.\n\n" +
        "The City of Columbia's adopted budget for fiscal year 2027 is $606.7 million across all funds, slightly below $608.1 million in fiscal year 2026.\n\n" +
        "Sources: U.S. Census Bureau QuickFacts (Vintage 2025 estimates; 2020–2024 ACS); University of Missouri System, fall 2025 enrollment (IPEDS); City of Columbia FY 2027 Adopted Budget.",
    },
  ];

  function fill(sample) {
    var box = document.getElementById("ias-dr-text");
    if (!box) return;
    box.value = sample.text;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    try { box.setSelectionRange(0, 0); } catch (e) {}
    box.scrollTop = 0;
  }

  function mount(dlg) {
    if (!dlg || dlg.querySelector(".ias-dr-samples")) return;
    var box = dlg.querySelector("#ias-dr-text");
    if (!box || !box.parentNode) return;
    var bar = document.createElement("div");
    bar.className = "ias-dr-samples";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Try a sample text");
    var lab = document.createElement("span");
    lab.className = "ias-dr-samples-label";
    lab.textContent = "Try a sample (real public data, Columbia, Mo.):";
    bar.appendChild(lab);
    SAMPLES.forEach(function (s) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ias-dr-sample";
      b.textContent = s.label;
      b.title = "Fills the box with sourced public facts. Suggested: " + s.hint;
      b.addEventListener("click", function () { fill(s); });
      bar.appendChild(b);
    });
    box.parentNode.insertBefore(bar, box);
  }

  var css = document.createElement("style");
  css.textContent =
    ".ias-dr-samples{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:2px 0 8px}" +
    ".ias-dr-samples-label{font-size:12.5px;color:#5b564d;margin-right:2px}" +
    ".ias-dr .ias-dr-sample{min-height:30px;padding:0 10px;border-radius:999px;border:1px solid #2E8C99;background:transparent;color:#1f6a74;font:500 12.5px/1 inherit;cursor:pointer;width:auto;margin:0}" +
    ".ias-dr .ias-dr-sample:hover{background:#e9f3f4}" +
    ".ias-dr .ias-dr-sample:focus-visible{outline:2px solid #2E8C99;outline-offset:2px}";
  (document.head || document.documentElement).appendChild(css);

  new MutationObserver(function () {
    var dlg = document.querySelector(".ias-dr");
    if (dlg) mount(dlg);
  }).observe(document.documentElement, { childList: true, subtree: true });

  IAS.draftSamples = { list: SAMPLES, fill: fill };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== New Design 2026-11: plain model names in the Ask panel ===== */
try {
/* The Ask panel (ias-studio-tools.js, Package B) builds its own model menus with technical names
   ("E4B · best"). Until that file says the same, relabel them here when the panel appears
   (text only: option values, ids and handlers stay). */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  var TEXT = { e4b: "Best quality, slower", e2b: "Faster, good quality" };
  function tidy(root) {
    var m = root.querySelector('select[aria-label="AI model"]');
    if (m && !m.dataset.iasPlain) {
      m.dataset.iasPlain = "1";
      Array.prototype.forEach.call(m.options, function (o) {
        if (TEXT[o.value]) { o.title = "Details: Gemma 4 " + o.value.toUpperCase(); o.textContent = TEXT[o.value]; }
      });
      m.title = "AI for your requests, running on this computer. Best quality is slower; Faster is good for small changes.";
    }
  }
  function scan() {
    var r = document.querySelector("section.ias-as");
    if (r) tidy(r);
    return !!r;
  }
  if (typeof MutationObserver !== "function") return;
  // the panel is added to <body> once, on the first Ask: watch body's own children only
  var mo = new MutationObserver(function () { if (scan()) mo.disconnect(); });
  function start() { if (!scan()) mo.observe(document.body, { childList: true }); }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
