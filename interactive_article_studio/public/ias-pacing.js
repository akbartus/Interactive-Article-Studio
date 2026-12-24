/* Interactive Article Studio - pacing meter (editor only, plain JS).
 *
 * Does a reader have time to read each text slide while scrolling?
 *
 * MODEL (also shown in the badge tooltips)
 *   Reading time   = words / 250 wpm, at least 2.5 s.
 *   Scroll speed   = a reader who is reading a caption scrolls about one screen
 *                    height per 2.2 s; a reader skimming between captions
 *                    about one screen per 1.2 s (used for time estimates only).
 *   3D section     = a section of H vh plays its F recorded frames while the
 *                    page scrolls (100 + H) vh (it enters at the bottom and
 *                    leaves at the top: progress = (vh - top) / (vh + height)),
 *                    so one frame lasts  s/frame = (100 + H) / 100 * 2.2 s / (F - 1).
 *   On screen      = (durationFrames + 10) * s/frame: the fully visible span
 *                    plus half of the 10-frame fade-in and 10-frame fade-out.
 *   Status         = on screen / reading time: >= 3.5 lingers (the caption
 *                    stays far longer than needed: fine, but the section may
 *                    feel long), >= 1 comfortable (green), >= 0.7 tight
 *                    (ochre), below that too fast (red).
 *
 * CALIBRATION (2026-11): the first model used 230 wpm and 1.2 s per screen for
 * caption time too. 1.2 s/screen is a skim (flick) speed, not the speed of
 * someone reading: scroll-driven captions stay put while the reader stops or
 * slows, so readers slow down whenever text is on screen. Templates had to
 * use 4000-7700 vh sections (55-93 s of skim scrolling) to turn green, which
 * readers experience as sluggish. Now:
 *   - 250 wpm: adult silent reading of non-fiction averages ~238 wpm
 *     (Brysbaert 2019 meta-analysis, 190 studies); short, plain caption
 *     sentences read a little faster, so 250 is the middle of 230-260.
 *   - min 2.5 s: even a 3-word caption needs time to notice, move the eyes to
 *     and read (subtitle guidelines use ~1.5-2 s minimums for one line with no
 *     other task; scrolling adds the noticing time).
 *   - 2.2 s/screen while a caption is up: a deliberate reading scroll is
 *     roughly half the skim speed. "Tight" (0.7) then means the reader must
 *     slow to ~3.1 s/screen, still natural; "too fast" means they would have
 *     to nearly stop scrolling mid-caption.
 *   Net effect: a caption needs about half the scroll length the old model
 *   asked for (e.g. 7 captions of ~24 words over 560 frames: ~2300 vh instead
 *   of ~4600 vh). The default 300 vh section is still red for most captions.
 *   Fix            = durationFrames := ceil(read / (s/frame)) - 10, capped by
 *                    the path end and the next slide (its fade-in must not
 *                    overlap this slide's fade-out); one undo step.
 *   Article length = text + captions at 250 wpm; "3D scenes" = skim scroll time of
 *                    every 3D section at the typical speed plus the extra time
 *                    readers pause on captions that scroll by too fast.
 *
 * IAS.pacing.model, .slidePace(), .fix(rowIndex), .estimate(), .refresh()
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.pacing) return;

  // See CALIBRATION above. SEC_PER_VP = reading scroll (caption pacing),
  // SKIM_SEC_PER_VP = skim scroll (time estimates of whole sections).
  var WPM = 250, MIN_READ = 2.5, SEC_PER_VP = 2.2, SKIM_SEC_PER_VP = 1.2, FADE = 10, DEFAULT_VH = 300;
  var OK = 1, TIGHT = 0.7, SLOW = 3.5;
  // A7: plain words; the numbers stay in one "Details" line
  var MODEL_TEXT =
    "Details: assumes readers read 250 words a minute (at least 2.5 s per caption) and scroll about one screen every 2.2 s while a caption is up; " +
    "a 3D section plays its camera move while it scrolls past (its own height plus one screen).";

  /* ── data access ── */
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }
  function recordings() {
    var e = document.querySelector("[camera-movement-recorder]");
    var r = e && e.components && e.components["camera-movement-recorder"];
    return (r && r.allRecordings) || [];
  }
  function framesOf(recIdx) {
    var rec = recordings()[recIdx];
    if (!rec) return 0;
    var k = Object.keys(rec).filter(function (x) {
      return x.indexOf("step_") === 0;
    })[0];
    var st = k && rec[k];
    return (st && ((st.position && st.position.length) || st.frameCount)) || 0;
  }
  function sections() {
    try {
      // eslint-disable-next-line no-undef
      return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : [];
    } catch (e) {
      return [];
    }
  }
  function sectionVh(recIdx) {
    var s = sections();
    for (var i = 0; i < s.length; i++) if (s[i] && s[i].type === "3d" && Number(s[i].recordingIndex) === Number(recIdx)) return { vh: +s[i].scrollDuration || DEFAULT_VH, assumed: false };
    return { vh: DEFAULT_VH, assumed: true };
  }
  function rows() {
    return Array.prototype.slice.call(document.querySelectorAll(".text-inputs-container .text-input-row"));
  }
  function rowData(row) {
    var c = row.querySelector(".quill-editor-container");
    var q = c && c.quillInstance;
    return {
      text: q ? (typeof q.getText === "function" ? q.getText() : q.root.textContent) : "",
      frameNumber: parseInt((row.querySelector(".frameNumber") || {}).value, 10) || 0,
      durationFrames: parseInt((row.querySelector(".durationFrames") || {}).value, 10) || 0,
    };
  }

  /* ── model ── */
  function plain(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
    d.innerHTML = String(html || "");
    return d.textContent || "";
  }
  // Text-section extras from ias-animate.js: words in layout fields (quote, stats,
  // steps…) and reveal time of typewriter / word-by-word animations (seconds).
  function animExtra(s) {
    try {
      var A = window.IAS_ANIMATE;
      var r = A && typeof A.pacingExtra === "function" ? A.pacingExtra(s) : null;
      if (r) return { words: +r.words || 0, sec: +r.sec || 0 };
    } catch (e) {}
    return { words: 0, sec: 0 };
  }
  function countWords(text) {
    var m = String(text || "").match(/\S+/g);
    return m ? m.length : 0;
  }
  function readSec(words) {
    return Math.max(MIN_READ, (words / WPM) * 60);
  }
  function secPerFrame(vh, frames, secPerVp) {
    return (((100 + vh) / 100) * (secPerVp || SEC_PER_VP)) / Math.max(1, frames - 1);
  }
  // slide: { text (plain), frameNumber, durationFrames }; ctx: { frames, vh, next }
  function slidePace(slide, ctx) {
    var words = countWords(slide.text);
    var read = readSec(words);
    var spf = secPerFrame(ctx.vh, ctx.frames, ctx.secPerVp);
    var dur = Math.max(0, slide.durationFrames || 0);
    var on = (dur + FADE) * spf;
    var ratio = on / read;
    var need = Math.max(1, Math.ceil(read / spf - FADE));
    var max = Infinity;
    if (ctx.frames > 0 && slide.frameNumber > 0) max = Math.max(0, ctx.frames - slide.frameNumber);
    if (ctx.next && ctx.next.frameNumber > slide.frameNumber) max = Math.min(max, ctx.next.frameNumber - slide.frameNumber - 2 * FADE);
    return {
      words: words,
      read: read,
      onScreen: on,
      ratio: ratio,
      status: !(slide.frameNumber > 0 && dur > 0) ? "invalid" : ratio >= SLOW ? "slow" : ratio >= OK ? "ok" : ratio >= TIGHT ? "tight" : "fast",
      needFrames: need,
      maxFrames: max,
      spf: spf,
    };
  }
  function fmtS(s) {
    return (Math.round(s * 10) / 10).toFixed(1) + " s";
  }
  function fmtDur(s) {
    s = Math.round(s);
    if (s < 60) return s + " s";
    var m = Math.floor(s / 60), r = s % 60;
    return m + " min" + (r ? " " + r + " s" : "");
  }
  function tip(p, ctx) {
    if (p.status === "invalid") return "Set a frame number and a duration to check the pacing.";
    var head =
      p.status === "slow"
        ? "Lingers: needs ~" + fmtS(p.read) + " to read, on screen ~" + fmtS(p.onScreen) + ". Fine; a shorter 3D section or a longer caption would keep the story moving."
        : p.status === "ok"
        ? "Comfortable: needs ~" + fmtS(p.read) + " to read, on screen ~" + fmtS(p.onScreen) + "."
        : "Needs ~" + fmtS(p.read) + " to read, on screen ~" + fmtS(p.onScreen) + " — lengthen to ≥ " + p.needFrames + " frames.";
    if (p.status !== "ok" && p.status !== "slow" && p.maxFrames < p.needFrames) {
      head += " Only " + Math.max(0, p.maxFrames) + " fit before the " + (isFinite(p.maxFrames) ? "next camera stop / path end" : "path end") + "; make the 3D section taller for the rest.";
    }
    return head + "\n" + p.words + " words · 1 frame ≈ " + (p.spf * 1000).toFixed(0) + " ms in a 3D section " + (Math.round(ctx.vh / 10) / 10) + " screens tall" + (ctx.assumed ? " (assumed: the camera path is not in the article yet)" : "") + ".\n" + MODEL_TEXT;
  }
  var LABEL = { slow: "Lingers", ok: "Comfortable", tight: "Tight", fast: "Too fast", invalid: "Not set" };

  // pacing for the current path's slide rows (Text Slides list / timeline)
  function currentPacing() {
    var sc = scroller();
    var rec = sc ? sc.currentRecordingIndex : -1;
    if (!(rec >= 0)) return null;
    var frames = framesOf(rec);
    if (!frames) return null;
    var v = sectionVh(rec);
    var rs = rows();
    var data = rs.map(rowData);
    var ctx0 = { frames: frames, vh: v.vh, assumed: v.assumed };
    var out = data.map(function (d, i) {
      var next = null;
      data.forEach(function (o, j) {
        if (j !== i && o.frameNumber > d.frameNumber && o.durationFrames > 0 && (!next || o.frameNumber < next.frameNumber)) next = o;
      });
      var ctx = { frames: frames, vh: v.vh, assumed: v.assumed, next: next };
      var p = slidePace(d, ctx);
      p.tip = tip(p, ctx);
      p.row = rs[i];
      p.index = i;
      p.slide = d;
      return p;
    });
    return { rec: rec, ctx: ctx0, list: out };
  }

  /* ── Fix: lengthen one slide ── */
  function fix(index) {
    var cur = currentPacing();
    if (!cur || !cur.list[index]) return false;
    var p = cur.list[index];
    if (p.status === "ok" || p.status === "slow" || p.status === "invalid") return false;
    var dur = p.slide.durationFrames;
    var target = Math.max(dur, Math.min(p.needFrames, p.maxFrames));
    if (target <= dur) {
      toast("Stop " + (index + 1) + " can't get longer here: the next camera stop or the end of the path is in the way. Move the next camera stop or make the 3D section taller.", "warning");
      return false;
    }
    var row = p.row;
    var du = row.querySelector(".durationFrames");
    du.value = String(target);
    du.dispatchEvent(new Event("input", { bubbles: true }));
    var sc = scroller();
    if (sc) {
      try {
        if (typeof sc.autoSaveCurrentSlides === "function") sc.autoSaveCurrentSlides();
        var model = sc.recordingTextSlides && sc.recordingTextSlides[sc.currentRecordingIndex];
        if (model && model[index]) model[index].durationFrames = target;
        // keep the copies saved with 3D sections in step (the export reads the live slides anyway)
        sections().forEach(function (s) {
          if (s && s.type === "3d" && Number(s.recordingIndex) === sc.currentRecordingIndex && s.hasTextSlides && model) {
            s.textSlides = model
              .filter(function (x) {
                return x.frameNumber > 0 && x.durationFrames > 0;
              })
              .map(function (x) {
                var o = { text: x.text, frameNumber: x.frameNumber, durationFrames: x.durationFrames };
                if (x.dock) o.dock = x.dock; // caption dock override
                return o;
              });
          }
        });
        if (typeof sc.updateTextOverlay === "function" && sc.animationData) sc.updateTextOverlay();
      } catch (e) {}
    }
    try {
      document.dispatchEvent(new CustomEvent("ias:slides-changed", { detail: { source: "pacing" } }));
    } catch (e) {}
    try {
      if (IAS.history && IAS.history.capture) IAS.history.capture("Lengthen camera stop " + (index + 1) + " for reading");
    } catch (e) {}
    var short = target < p.needFrames;
    toast(
      "Stop " + (index + 1) + ": " + dur + " → " + target + " frames" + (short ? " (all that fits; make the 3D section taller for the rest)" : "") + ".",
      short ? "warning" : "success",
    );
    render(true);
    return true;
  }
  function toast(msg, kind) {
    if (IAS.toast) return IAS.toast(msg, { kind: kind || "info", timeout: 5000 });
    try {
      // eslint-disable-next-line no-undef
      if (typeof showNotification === "function") showNotification(msg, kind || "info");
    } catch (e) {}
  }

  /* ── badges ── */
  function badge(p, withFix) {
    var wrap = document.createElement("span");
    wrap.className = "ias-pace is-" + p.status;
    var dot = document.createElement("span");
    dot.className = "ias-pace-chip";
    dot.tabIndex = 0;
    dot.setAttribute("role", "img");
    dot.title = p.tip;
    dot.setAttribute("aria-label", "Pacing: " + LABEL[p.status] + ". " + p.tip.split("\n")[0]);
    dot.textContent = p.status === "invalid" ? "–" : LABEL[p.status] + " · " + fmtS(p.read).replace(" ", "") + " / " + fmtS(p.onScreen).replace(" ", "");
    wrap.appendChild(dot);
    if (withFix && (p.status === "tight" || p.status === "fast")) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ias-pace-fix";
      b.textContent = "Fix";
      b.title = "Lengthen to " + Math.min(p.needFrames, p.maxFrames) + " frames (undoable)";
      b.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        fix(p.index);
      });
      wrap.appendChild(b);
    }
    return wrap;
  }

  function decorateRows(cur) {
    cur.list.forEach(function (p) {
      var row = p.row;
      var key = p.status + "|" + p.read.toFixed(1) + "|" + p.onScreen.toFixed(1) + "|" + p.needFrames + "|" + p.maxFrames;
      var old = row.querySelector(":scope > .ias-pace");
      if (old && old.getAttribute("data-key") === key) return;
      var b = badge(p, true);
      b.setAttribute("data-key", key);
      if (old) old.replaceWith(b);
      else {
        var title = row.querySelector(".slideTitle");
        if (title && title.nextSibling) row.insertBefore(b, title.nextSibling);
        else row.insertBefore(b, row.firstChild);
      }
    });
  }

  function decorateClips(cur) {
    var clips = document.querySelectorAll(".ias-tl-clip[data-index]");
    Array.prototype.forEach.call(clips, function (c) {
      var p = cur.list[+c.dataset.index];
      var old = c.querySelector(".ias-pace-dot");
      if (!p) {
        if (old) old.remove();
        return;
      }
      var key = p.status + "|" + p.tip.length + "|" + p.needFrames;
      if (old && old.getAttribute("data-key") === key) return;
      var d = document.createElement("i");
      d.className = "ias-pace-dot is-" + p.status;
      d.setAttribute("data-key", key);
      var fixable = p.status === "tight" || p.status === "fast";
      d.title = p.tip + (fixable ? "\nClick to fix (lengthens the camera stop)." : "");
      d.setAttribute("aria-hidden", "true");
      // keep the clip's drag from starting on the dot
      d.addEventListener("pointerdown", function (e) {
        e.stopPropagation();
      });
      if (fixable) {
        d.addEventListener("click", function (e) {
          e.stopPropagation();
          fix(p.index);
        });
      }
      if (old) old.replaceWith(d);
      else c.appendChild(d);
      // screen readers: add the status to the clip label
      var lbl = c.getAttribute("aria-label") || "";
      lbl = lbl.replace(/\. Pacing: .*$/, "");
      c.setAttribute("aria-label", lbl + ". Pacing: " + LABEL[p.status]);
    });
  }

  /* ── per-section summary in the Article Builder list ── */
  function sectionSlides(s) {
    var sc = scroller();
    var live = sc && sc.recordingTextSlides && sc.recordingTextSlides[s.recordingIndex];
    var list = s.hasTextSlides && Array.isArray(live) ? live : s.textSlides || [];
    return list
      .filter(function (x) {
        return x && x.frameNumber > 0 && x.durationFrames > 0;
      })
      .sort(function (a, b) {
        return a.frameNumber - b.frameNumber;
      });
  }
  function sectionPacing(s) {
    var frames = framesOf(s.recordingIndex);
    var vh = +s.scrollDuration || DEFAULT_VH;
    var slides = s.hasTextSlides ? sectionSlides(s) : [];
    // time estimate: skim speed through the section, plus the pauses readers
    // make on captions that pass faster than they can be read at that speed
    var scroll = ((100 + vh) / 100) * SKIM_SEC_PER_VP;
    var extra = 0, words = 0, worst = "ok", counts = { slow: 0, ok: 0, tight: 0, fast: 0 };
    slides.forEach(function (sl, i) {
      var sd = { text: plain(sl.text), frameNumber: sl.frameNumber, durationFrames: sl.durationFrames };
      var p = slidePace(sd, { frames: frames || 2, vh: vh, next: slides[i + 1] });
      var skim = slidePace(sd, { frames: frames || 2, vh: vh, next: slides[i + 1], secPerVp: SKIM_SEC_PER_VP });
      words += p.words;
      extra += Math.max(0, skim.read - skim.onScreen);
      if (counts[p.status] != null) counts[p.status]++;
      if (p.status === "fast" || (p.status === "tight" && worst === "ok")) worst = p.status;
    });
    // every caption lingers -> "long" (still fine, never red)
    if (worst === "ok" && slides.length && counts.slow === slides.length) worst = "slow";
    var narr = 0;
    if (s.narration && s.narration.audioUrl) {
      narr = s.narration.duration > 0 ? +s.narration.duration : Math.max(2, (countWords(s.narration.text || "") || words) / 160 * 60);
    }
    return { slides: slides.length, words: words, time: Math.max(scroll + extra, narr), status: slides.length ? worst : "none", counts: counts, frames: frames };
  }
  function decorateSections() {
    var list = document.getElementById("sections-list");
    if (!list) return;
    var items = list.querySelectorAll(".project-list-item");
    var secs = sections();
    Array.prototype.forEach.call(items, function (item, i) {
      var s = secs[i];
      var old = item.querySelector(".ias-pace-sec");
      if (!s || (s.type !== "3d" && s.type !== "article")) {
        if (old) old.remove();
        return;
      }
      var txt, cls, t;
      if (s.type === "article") {
        var ax = animExtra(s);
        var w = countWords(plain(s.content)) + countWords(s.title) + ax.words;
        var sec = (w / WPM) * 60 + ax.sec;
        txt = "~" + fmtDur(sec) + " read";
        cls = "is-info";
        t = w + " words at " + WPM + " words/min. Readers stop scrolling to read plain text, so it is never “too fast”." +
          (ax.sec ? " Includes ~" + fmtDur(ax.sec) + " for typewriter / word-by-word reveals." : "");
      } else {
        var sp = sectionPacing(s);
        if (!sp.slides) {
          txt = "~" + fmtDur(sp.time) + " scroll";
          cls = "is-info";
          t = "No camera stops. " + MODEL_TEXT;
        } else {
          cls = "is-" + sp.status;
          txt = sp.status === "ok" ? "Pacing OK" : sp.status === "slow" ? "Pacing OK · long" : sp.counts.fast ? sp.counts.fast + " too fast" : sp.counts.tight + " tight";
          t =
            sp.slides + " camera stop" + (sp.slides === 1 ? "" : "s") + ": " + (sp.counts.slow ? sp.counts.slow + " lingering, " : "") + sp.counts.ok + " comfortable, " + sp.counts.tight + " tight, " + sp.counts.fast + " too fast. ~" + fmtDur(sp.time) +
            " for a reader. Open it in the Camera step › Camera stops to fix.\n" + MODEL_TEXT;
          if (s.narration && s.narration.audioUrl) txt += " · narrated";
        }
        // A very long 3D section is not "OK" just because each caption has time:
        // readers give up after about 20 screens of scrolling through one scene.
        var scr = Math.round((+s.scrollDuration || 0) / 100);
        if (scr > LONG_SCREENS && cls !== "is-fast" && cls !== "is-tight") {
          cls = "is-tight";
          txt = "Long"; // the row already says "about N screens of scrolling"
          t = scr + " screens of scrolling in one 3D section: readers may give up. About 8–12 screens is comfortable; " +
            "shorten it with Edit › scroll length, or split the camera move.\n" + (t || "");
        }
      }
      var key = cls + "|" + txt;
      if (old && old.getAttribute("data-key") === key) return;
      var b = document.createElement("span");
      b.className = "ias-pace-sec " + cls;
      b.setAttribute("data-key", key);
      b.textContent = txt;
      b.title = t;
      var sub = item.querySelector(".project-date");
      if (old) old.replaceWith(b);
      else if (sub) sub.appendChild(b);
      else item.appendChild(b);
    });
  }

  var LONG_SCREENS = 20; // 3D sections longer than this get a "Long" badge

  /* ── whole-article estimate (Publish stage) ── */
  function estimate() {
    var read = 0, scenes = 0, words = 0, listen = 0;
    sections().forEach(function (s) {
      if (!s) return;
      if (s.type === "article") {
        var ax = animExtra(s);
        var w = countWords(plain(s.content)) + countWords(s.title) + ax.words;
        words += w;
        read += (w / WPM) * 60 + ax.sec;
      } else if (s.type === "3d") {
        var sp = sectionPacing(s);
        words += sp.words;
        read += (sp.words / WPM) * 60;
        scenes += sp.time;
      } else if (s.type === "video") {
        scenes += ((100 + (+s.scrollDuration || 300)) / 100) * SKIM_SEC_PER_VP;
      } else if (s.type === "audio") {
        listen += (countWords(s.text) / 160) * 60;
      } else if (s.type === "hotspot") {
        read += 10;
      }
    });
    return { readSec: read, scenesSec: scenes, listenSec: listen, words: words };
  }
  function estimateText(e) {
    var mins = Math.max(1, Math.round((e.readSec + e.scenesSec + e.listenSec) / 60));
    var s = "~" + mins + " min read";
    if (e.scenesSec > 0) s += " · 3D scenes " + fmtDur(e.scenesSec);
    if (e.listenSec > 0) s += " · audio ~" + fmtDur(e.listenSec);
    return s;
  }
  function renderEstimate() {
    if (!sections().length) {
      Array.prototype.forEach.call(document.querySelectorAll(".ias-read-estimate"), function (n) {
        n.hidden = true;
      });
      return;
    }
    var e = estimate();
    var txt = estimateText(e);
    var tipTxt =
      e.words + " words of text and captions at " + WPM + " words/min (" + fmtDur(e.readSec) + "); 3D/video sections at ~1 screen per " + SKIM_SEC_PER_VP + " s plus pauses on fast captions (" +
      fmtDur(e.scenesSec) + ")" + (e.listenSec ? "; audio sections ~" + fmtDur(e.listenSec) : "") + ".";
    [["save-load-panel", "h3"], ["export-article-modal", "h3"]].forEach(function (spec) {
      var host = document.getElementById(spec[0]);
      if (!host) return;
      var n = host.querySelector(".ias-read-estimate");
      if (!n) {
        n = document.createElement("p");
        n.className = "ias-read-estimate";
        var h = host.querySelector(spec[1]);
        if (h && h.parentNode) h.parentNode.insertBefore(n, h.nextSibling);
        else host.insertBefore(n, host.firstChild);
      }
      n.hidden = false;
      if (n.textContent !== txt) n.textContent = txt;
      n.title = tipTxt;
    });
  }

  /* ── render loop (cheap, dirty-checked) ── */
  var lastSig = "";
  function signature(cur) {
    var p = [];
    if (cur) {
      p.push(cur.rec, cur.ctx.frames, cur.ctx.vh);
      cur.list.forEach(function (x) {
        p.push(x.slide.frameNumber, x.slide.durationFrames, x.words);
      });
    }
    p.push(document.querySelectorAll(".ias-tl-clip[data-index]").length, document.querySelectorAll(".ias-tl-clip .ias-pace-dot").length);
    p.push(document.querySelectorAll("#sections-list .project-list-item").length, document.querySelectorAll("#sections-list .ias-pace-sec").length);
    sections().forEach(function (s) {
      if (s) p.push(s.type, s.scrollDuration, s.recordingIndex, !!s.narration);
    });
    return p.join("|");
  }
  function render(force) {
    var cur;
    try {
      cur = currentPacing();
    } catch (e) {
      cur = null;
    }
    var sig = signature(cur);
    if (!force && sig === lastSig) return;
    lastSig = sig;
    try {
      if (cur) {
        decorateRows(cur);
        decorateClips(cur);
      } else {
        Array.prototype.forEach.call(document.querySelectorAll(".ias-pace-dot, .text-input-row > .ias-pace"), function (n) {
          n.remove();
        });
      }
      decorateSections();
      renderEstimate();
    } catch (e) {
      console.warn("[IAS.pacing] render failed", e);
    }
  }

  var CSS = [
    ".ias-pace{display:flex;align-items:center;gap:6px;margin:2px 0 6px;font-family:var(--font-ui,system-ui,sans-serif)}",
    ".ias-pace-chip{display:inline-block;font-size:11px;font-weight:600;line-height:1;padding:4px 8px;border-radius:999px;border:1px solid currentColor;cursor:help;white-space:nowrap}",
    ".ias-pace.is-slow .ias-pace-chip,.ias-pace-sec.is-slow{color:#24476b;background:#dbe6f1}",
    ".ias-pace.is-ok .ias-pace-chip,.ias-pace-sec.is-ok{color:var(--ok-ink,#23472d);background:var(--ok-soft,#dcebdd)}",
    ".ias-pace.is-tight .ias-pace-chip,.ias-pace-sec.is-tight{color:#6b4e0e;background:#f4e6c4}",
    ".ias-pace.is-fast .ias-pace-chip,.ias-pace-sec.is-fast{color:#8a2414;background:#f6d6cf}",
    ".ias-pace.is-invalid .ias-pace-chip,.ias-pace-sec.is-info{color:var(--text-muted,#6b665c);background:transparent}",
    ".ias-pace-fix{width:auto!important;margin:0!important;padding:3px 10px!important;font-size:11px!important;line-height:1.2!important;border-radius:999px!important;background:var(--ink,#1b1a17)!important;color:var(--paper,#f4efe6)!important;border:0!important;cursor:pointer}",
    ".ias-pace-chip:focus-visible,.ias-pace-fix:focus-visible{outline:2px solid var(--accent-2,#2e8c99);outline-offset:2px}",
    ".ias-pace-dot{position:absolute;right:3px;top:50%;width:9px;height:9px;margin-top:-4.5px;border-radius:50%;border:1px solid rgba(0,0,0,.25);pointer-events:auto;cursor:help;z-index:2}",
    ".ias-pace-dot.is-ok{background:var(--ok,#3e7d4f)}",
    ".ias-pace-dot.is-slow{background:#5b86b0}",
    ".ias-pace-dot.is-tight{background:var(--ochre,#c99a2e);cursor:pointer}",
    ".ias-pace-dot.is-fast{background:var(--accent,#d6452f);cursor:pointer}",
    ".ias-pace-dot.is-invalid{display:none}",
    ".ias-tl-clip span{right:16px!important}",
    ".ias-pace-sec{display:inline-block;margin-left:8px;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;cursor:help;vertical-align:1px}",
    ".ias-read-estimate{font-family:var(--font-mono,ui-monospace,monospace);font-size:12px;color:var(--text-muted,#6b665c);margin:2px 0 10px;cursor:help}",
    ".ias-read-estimate[hidden]{display:none}",
  ].join("\n");

  function init() {
    if (!document.getElementById("ias-pacing-css")) {
      var st = document.createElement("style");
      st.id = "ias-pacing-css";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    render(true);
    setInterval(function () {
      if (!document.hidden) render(false);
    }, 700);
    ["ias:slides-changed", "ias:paths-changed", "ias:project-loaded", "ias:navchange"].forEach(function (ev) {
      document.addEventListener(ev, function () {
        setTimeout(function () {
          render(true);
        }, 0);
      });
    });
    // J1-2: the "~N s read" chips are added in the same frame the section list is rebuilt (a microtask,
    // before paint), not up to 700 ms later, so the rows below never jump under the mouse
    var sl = document.getElementById("sections-list");
    if (sl && typeof MutationObserver === "function") {
      new MutationObserver(function () { try { decorateSections(); } catch (e) {} }).observe(sl, { childList: true });
    }
    // estimate in the export dialog is refreshed when it opens
    var m = document.getElementById("export-article-modal");
    if (m && typeof MutationObserver === "function") {
      new MutationObserver(function () {
        if (m.classList.contains("active")) renderEstimate();
      }).observe(m, { attributes: true, attributeFilter: ["class"] });
    }
  }

  IAS.pacing = {
    model: { wpm: WPM, minRead: MIN_READ, secPerViewport: SEC_PER_VP, skimSecPerViewport: SKIM_SEC_PER_VP, fadeFrames: FADE, ok: OK, tight: TIGHT, slow: SLOW, text: MODEL_TEXT },
    slidePace: slidePace,
    secPerFrame: secPerFrame,
    current: currentPacing,
    sectionPacing: sectionPacing,
    fix: fix,
    estimate: estimate,
    estimateText: function () {
      return estimateText(estimate());
    },
    refresh: function () {
      render(true);
    },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
