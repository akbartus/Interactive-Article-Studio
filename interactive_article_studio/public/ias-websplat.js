/* ═══════════════════════════════════════════════════════════════════════
   Interactive Article Studio — WebSplat capture (Scene › Capture)
   ias-websplat.js (plain JS, no build). Loaded just before ias-nav.js.

   WebSplat (photos → camera poses → WebGPU training → .splat/.ply, plus
   360, FreeSplatter, FlipBook and Viewer) ships inside the studio at
   public/websplat/ and is served from the same origin as the editor.
   Its files stay as upstream; all integration lives here.

   What this file does:
     • builds the "Capture" sub-panel (#capture-panel, registered in
       ias-nav.js under the Scene stage) with one card per WebSplat stage
     • opens a full-stage dialog with an <iframe> of websplat/<page>.html,
       a stage switcher, a close button and WebGPU / licence notes;
       remembers the last stage (localStorage "ias.websplat.page")
     • hand-off: on every iframe load it patches the iframe window
       (same origin): URL.createObjectURL / revokeObjectURL keep a map of
       blob URLs → Blob, HTMLAnchorElement.prototype.click and a capture
       click listener catch "download" clicks of .splat / .ply / .splatv.
       The user then picks "Add to scene" or "Download only".
     • "Add to scene": .ply → .splat conversion in the browser, IAS.upload
       (persists in /uploads), window.iasAddSplat(url) (index.html, the
       asset loader's splat path), select + frame, history, toast
     • pauses the studio's own 3D render while the dialog is open

   Public: IAS.websplat.open(page?), .close(), .plyToSplat(arrayBuffer)
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var IAS = (window.IAS = window.IAS || {});
  if (IAS.websplat) return;

  var BASE = "websplat/";
  var LS_KEY = "ias.websplat.page";
  var CATCH = /\.(splat|ply|splatv)$/i; // downloads we offer to bring into the scene
  var PAGES = [
    { page: "index.html", label: "Home" },
    { page: "camera-poses.html", label: "1 · Poses" },
    { page: "train.html", label: "2 · Train" },
    { page: "pano.html", label: "360" },
    { page: "splatter.html", label: "FreeSplatter" },
    { page: "sequence.html", label: "FlipBook" },
    { page: "splatv.html", label: "Viewer" },
  ];
  var LICENCE_NOTE =
    "Depth models: only small.onnx (Depth Anything V2 Small, Apache-2.0) may be used commercially. " +
    "medium.onnx / large.onnx (Base / Large) are CC-BY-NC-4.0, non-commercial only.";

  // Paper-cut style icons (studio tokens: paper, ink, red, cyan, ochre)
  var ICONS = {
    photos:
      '<svg viewBox="0 0 64 48" aria-hidden="true"><rect x="6" y="10" width="30" height="24" rx="3" fill="#C99A2E" transform="rotate(-8 21 22)"/><rect x="16" y="8" width="30" height="24" rx="3" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2"/><circle cx="31" cy="20" r="6" fill="#2E8C99"/><circle cx="52" cy="34" r="7" fill="#D6452F"/><circle cx="46" cy="38" r="4" fill="#D6452F" opacity=".6"/><circle cx="57" cy="40" r="3" fill="#D6452F" opacity=".4"/></svg>',
    pano:
      '<svg viewBox="0 0 64 48" aria-hidden="true"><rect x="4" y="12" width="56" height="22" rx="11" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2"/><path d="M8 30 L20 20 L28 26 L38 16 L56 30 Z" fill="#2E8C99"/><circle cx="46" cy="19" r="3" fill="#C99A2E"/><path d="M14 40 h36" stroke="#D6452F" stroke-width="3" stroke-linecap="round"/></svg>',
    freesplatter:
      '<svg viewBox="0 0 64 48" aria-hidden="true"><rect x="4" y="8" width="16" height="13" rx="2" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2"/><rect x="4" y="27" width="16" height="13" rx="2" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2"/><path d="M24 24 h10" stroke="#1B1A17" stroke-width="2.5" stroke-linecap="round"/><path d="M31 19 l5 5 -5 5" fill="none" stroke="#1B1A17" stroke-width="2.5" stroke-linecap="round"/><circle cx="49" cy="22" r="9" fill="#D6452F"/><circle cx="44" cy="31" r="5" fill="#C99A2E"/><circle cx="55" cy="32" r="4" fill="#2E8C99"/></svg>',
    flipbook:
      '<svg viewBox="0 0 64 48" aria-hidden="true"><rect x="16" y="6" width="34" height="34" rx="3" fill="#C99A2E" transform="rotate(6 33 23)"/><rect x="12" y="8" width="34" height="34" rx="3" fill="#2E8C99" transform="rotate(-4 29 25)"/><rect x="10" y="10" width="34" height="32" rx="3" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2"/><path d="M22 18 v16 l13 -8 z" fill="#D6452F"/></svg>',
    viewer:
      '<svg viewBox="0 0 64 48" aria-hidden="true"><path d="M4 24 C14 8 50 8 60 24 C50 40 14 40 4 24 Z" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2"/><circle cx="32" cy="24" r="10" fill="#2E8C99"/><circle cx="32" cy="24" r="4" fill="#1B1A17"/><circle cx="50" cy="10" r="4" fill="#D6452F"/><circle cx="56" cy="16" r="2.5" fill="#C99A2E"/></svg>',
  };

  var CARDS = [
    {
      page: "camera-poses.html",
      icon: "photos",
      title: "Photos → Splat",
      desc: "Many photos (or a video) of one subject: solve camera poses, then train gaussians on the GPU.",
      gpu: true,
    },
    {
      page: "pano.html",
      icon: "pano",
      title: "360 panoramas",
      desc: "Equirectangular panoramas are sliced into six pinhole views, then posed and trained.",
      gpu: true,
    },
    {
      page: "splatter.html",
      icon: "freesplatter",
      title: "2–4 photos (FreeSplatter)",
      desc: "One feed-forward pass, no training. Needs a FreeSplatter .gguf model file.",
      gpu: true,
    },
    {
      page: "sequence.html",
      icon: "flipbook",
      title: "Video → FlipBook (.splatv)",
      desc: "Per-frame depth into an animated splat. Single frames (.splat) can go into the scene.",
      gpu: true,
      licence: true,
    },
    {
      page: "splatv.html",
      icon: "viewer",
      title: "Open / inspect splat (Viewer)",
      desc: "Look at a .splat, .splatv or .ply before you use it. Works without WebGPU.",
      gpu: false,
    },
  ];

  var modal, frame, stagesEl, noteEl, offerEl, newTabEl, closeBtn;
  var lastFocus = null;
  var isOpen = false;
  var pending = null; // { blob, name }
  var busy = false;

  function $(id) {
    return document.getElementById(id);
  }
  function lsGet(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }
  function lsSet(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {}
  }
  function toast(msg, kind, extra) {
    if (IAS.toast) {
      var o = extra || {};
      o.kind = kind || "info";
      return IAS.toast(msg, o);
    }
    console.log("[websplat] " + msg);
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtMB(n) {
    return (n / 1048576).toFixed(n < 10485760 ? 2 : 1) + " MB";
  }
  function perfTier() {
    var p = window.IAS_PERF || IAS.perf;
    return p && p.tier ? p.tier : null;
  }
  function gpuState() {
    if (!window.isSecureContext) return "insecure";
    if (!navigator.gpu) return "none";
    return "ok";
  }
  function gpuMessage(st) {
    if (st === "insecure")
      return "WebGPU only works on a secure page (https:// or http://localhost). Open the studio via http://localhost:3000 to train splats.";
    if (st === "none")
      return "This browser has no WebGPU, so training and FreeSplatter will not run. Use a recent Chrome or Edge (or Safari 26+). The Viewer still works.";
    if (st === "noadapter")
      return "WebGPU is present but no GPU adapter was found (blocklisted driver or software rendering). Training will not run here; the Viewer still works.";
    return "";
  }
  var adapterChecked = false;
  function checkAdapter() {
    if (adapterChecked || gpuState() !== "ok") return;
    adapterChecked = true;
    try {
      navigator.gpu
        .requestAdapter()
        .then(function (a) {
          if (!a) {
            gpuOverride = "noadapter";
            renderNotes();
            renderPanelNotes();
          }
        })
        .catch(function () {});
    } catch (e) {}
  }
  var gpuOverride = null;
  function gpuNow() {
    return gpuOverride || gpuState();
  }

  /* ── Styles (tokens from ias-ui.css) ─────────────────────────────── */
  function injectCSS() {
    if ($("ias-websplat-css")) return;
    var css =
      "#capture-panel .ias-ws-cards{display:grid;gap:10px;margin:12px 0}" +
      "#capture-panel .ias-ws-card{display:grid;grid-template-columns:64px 1fr;gap:12px;align-items:center;text-align:left;width:100%;" +
      "padding:12px;border:1px solid var(--rule);border-radius:var(--radius);background:var(--paper);color:var(--text);cursor:pointer;" +
      "font:inherit;box-shadow:var(--shadow-1);transition:transform var(--motion),box-shadow var(--motion),border-color var(--motion)}" +
      "#capture-panel .ias-ws-card:hover{transform:translateY(-1px);box-shadow:var(--shadow-2);border-color:var(--rule-strong)}" +
      "#capture-panel .ias-ws-card:focus-visible{outline:2px solid var(--focus);outline-offset:2px}" +
      "#capture-panel .ias-ws-card svg{width:64px;height:48px;display:block;filter:drop-shadow(1px 2px 0 rgba(27,26,23,.18))}" +
      "#capture-panel .ias-ws-card b{display:block;font-family:var(--font-serif);font-weight:600;font-size:16px;color:var(--ink);line-height:1.2}" +
      "#capture-panel .ias-ws-card span{display:block;font-size:12.5px;line-height:1.4;color:var(--text-muted);margin-top:3px}" +
      "#capture-panel .ias-ws-card small{display:block;font-size:11.5px;line-height:1.35;color:var(--accent-hover);margin-top:5px}" +
      "#capture-panel .ias-ws-card[data-nogpu] b::after{content:' · needs WebGPU';font:500 10.5px var(--font-mono);color:var(--danger);letter-spacing:0}" +
      ".ias-ws-notice{font-size:12.5px;line-height:1.45;padding:9px 11px;border-radius:var(--radius-sm);background:var(--accent-soft);color:var(--danger-ink);border:1px solid #ecc3b8;margin:8px 0}" +
      ".ias-ws-notice.ias-ws-info{background:var(--paper-2);color:var(--text-2);border-color:var(--rule)}" +
      "#capture-panel .ias-ws-meta{font:12px/1.5 var(--font-ui);color:var(--text-muted)}" +
      "#capture-panel .ias-ws-meta code{font-family:var(--font-mono);font-size:11.5px}" +
      /* Dialog chrome = the studio's full-stage editors: paper header, Fraunces
         title with a mono kicker, segmented stage switcher (.ias-segmented, as in
         #ias-subnav), ghost secondary buttons, press-red primary. */
      "#ias-websplat-modal .ias-ws-dialog{position:relative;display:flex;flex-direction:column;width:min(1480px,100%);height:calc(100vh - 48px);height:calc(100dvh - 48px);" +
      "background:var(--paper);border:1px solid var(--rule);border-radius:var(--radius-lg);box-shadow:var(--shadow-3);overflow:hidden}" +
      "#ias-websplat-modal .ias-ws-head{display:flex;align-items:center;gap:16px;padding:12px 16px;border-bottom:1px solid var(--rule);background:var(--paper);flex-wrap:wrap}" +
      "#ias-websplat-modal .ias-ws-titles{display:flex;flex-direction:column;gap:2px;min-width:0}" +
      "#ias-websplat-modal .ias-ws-kicker{font:500 10.5px/1 var(--font-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--text-muted)}" +
      "#ias-websplat-modal .ias-ws-head h3{margin:0;font-family:var(--font-serif);font-weight:600;font-size:22px;line-height:1.15;letter-spacing:-.01em;color:var(--ink);white-space:nowrap}" +
      "#ias-websplat-modal .ias-ws-stages{flex:1 1 420px;min-width:0;max-width:760px}" +
      "#ias-websplat-modal .ias-ws-stages button{flex:1 1 auto;padding:0 10px}" +
      "#ias-websplat-modal .ias-ws-tools{display:flex;align-items:center;gap:8px;margin-left:auto}" +
      "#ias-websplat-modal .ias-ws-newtab,#ias-websplat-modal .ias-ws-close{display:inline-flex;align-items:center;justify-content:center;height:34px;border:1px solid var(--rule-strong);" +
      "border-radius:var(--radius-sm);background:transparent;color:var(--text-2);cursor:pointer;text-decoration:none;transition:background var(--motion),color var(--motion)}" +
      "#ias-websplat-modal .ias-ws-newtab{font:600 12.5px/1 var(--font-ui);padding:0 12px;white-space:nowrap}" +
      "#ias-websplat-modal .ias-ws-close{width:34px;padding:0;font-size:20px;line-height:1}" +
      "#ias-websplat-modal .ias-ws-newtab:hover,#ias-websplat-modal .ias-ws-close:hover{background:var(--paper-2);color:var(--ink)}" +
      "#ias-websplat-modal .ias-ws-newtab:focus-visible,#ias-websplat-modal .ias-ws-close:focus-visible,#ias-websplat-modal .ias-ws-offer button:focus-visible" +
      "{outline:2px solid var(--focus);outline-offset:2px}" +
      "#ias-websplat-modal .ias-ws-notes{padding:0 16px;background:var(--paper)}" +
      "#ias-websplat-modal .ias-ws-notes:empty{display:none}" +
      "#ias-websplat-modal .ias-ws-body{position:relative;flex:1;min-height:0;background:var(--paper)}" +
      "#ias-websplat-modal iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:var(--paper)}" +
      "#ias-websplat-modal .ias-ws-offer{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);width:min(560px,calc(100% - 32px));" +
      "background:var(--surface);color:var(--text);border:1px solid var(--rule-strong);border-radius:var(--radius-lg);box-shadow:var(--shadow-3);padding:16px 18px;z-index:2}" +
      "#ias-websplat-modal .ias-ws-offer h4{margin:0 0 4px;font-family:var(--font-serif);font-size:18px;font-weight:600;color:var(--ink)}" +
      "#ias-websplat-modal .ias-ws-offer p{margin:4px 0;font-size:13px;line-height:1.45;color:var(--text-2)}" +
      "#ias-websplat-modal .ias-ws-offer .ias-ws-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:12px;flex-wrap:wrap}" +
      "#ias-websplat-modal .ias-ws-offer button{font:600 13px var(--font-ui);height:34px;padding:0 14px;border-radius:var(--radius-sm);cursor:pointer;" +
      "border:1px solid var(--rule-strong);background:transparent;color:var(--text-2);transition:background var(--motion),color var(--motion)}" +
      "#ias-websplat-modal .ias-ws-offer button:hover{background:var(--paper-2);color:var(--ink)}" +
      /* #c73e29: press red a touch deeper so white text clears 4.5:1 (#d6452f is 4.4:1) */
      "#ias-websplat-modal .ias-ws-offer button.ias-ws-primary{background:#c73e29;border-color:#c73e29;color:#fff;box-shadow:var(--shadow-1)}" +
      "#ias-websplat-modal .ias-ws-offer button.ias-ws-primary:hover{background:var(--accent-hover);border-color:var(--accent-hover);color:#fff}" +
      "#ias-websplat-modal .ias-ws-offer button[disabled]{opacity:.5;cursor:not-allowed}" +
      "@media (max-width:900px){#ias-websplat-modal .ias-ws-stages{order:3;flex-basis:100%;max-width:none}}";
    var st = document.createElement("style");
    st.id = "ias-websplat-css";
    st.textContent = css;
    document.head.appendChild(st);
  }

  /* ── Capture sub-panel ───────────────────────────────────────────── */
  function buildPanel() {
    if ($("capture-panel")) return;
    var panel = document.createElement("div");
    panel.id = "capture-panel";
    panel.className = "panel";
    var cards = CARDS.map(function (c) {
      return (
        '<button type="button" class="ias-ws-card" data-page="' + c.page + '"' + (c.gpu ? ' data-gpu="1"' : "") + ">" +
        ICONS[c.icon] +
        "<div><b>" + esc(c.title) + "</b><span>" + esc(c.desc) + "</span>" +
        (c.licence ? "<small>Only the small depth model is OK for commercial use (medium/large are non-commercial).</small>" : "") +
        "</div></button>"
      );
    }).join("");
    panel.innerHTML =
      "<h3>Capture</h3>" +
      '<div class="content-block">' +
      "<h4>Make a Gaussian splat</h4>" +
      "<p>WebSplat runs right here in the browser. When you export a result, choose <b>Add to scene</b> and it lands in this project.</p>" +
      '<div id="ias-ws-panel-notes"></div>' +
      '<div class="ias-ws-cards">' + cards + "</div>" +
      '<p class="ias-ws-meta">Goes straight into the scene: <code>.splat</code>, and <code>.ply</code> (converted to .splat). ' +
      "<code>.splatv</code> (animated) is download-only for now.</p>" +
      '<p class="ias-ws-meta">Optional model files (<code>opencv.js</code>, <code>small.onnx</code>) go in ' +
      "<code>public/websplat/</code>, beside the HTML; a FreeSplatter <code>.gguf</code> is picked with its file button. " +
      '<a href="' + BASE + 'index.html" target="_blank" rel="noopener">Open WebSplat in a new tab</a>.</p>' +
      "</div>";
    panel.addEventListener("click", function (e) {
      var card = e.target.closest && e.target.closest(".ias-ws-card");
      if (card) open(card.getAttribute("data-page"));
    });
    var anchor = $("effects-panel");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(panel, anchor.nextSibling);
    else document.body.appendChild(panel);
    renderPanelNotes();
  }

  function renderPanelNotes() {
    var box = $("ias-ws-panel-notes");
    if (!box) return;
    var html = "";
    var g = gpuNow();
    if (g !== "ok") html += '<div class="ias-ws-notice">' + esc(gpuMessage(g)) + "</div>";
    if (perfTier() === "low")
      html +=
        '<div class="ias-ws-notice ias-ws-info">This computer runs the studio on the <b>Low</b> performance tier. ' +
        "Training needs a WebGPU-capable GPU; start with fewer photos and a smaller gaussian budget / fewer steps.</div>";
    box.innerHTML = html;
    var cards = document.querySelectorAll("#capture-panel .ias-ws-card[data-gpu]");
    for (var i = 0; i < cards.length; i++) {
      if (g !== "ok") cards[i].setAttribute("data-nogpu", "");
      else cards[i].removeAttribute("data-nogpu");
    }
  }

  /* ── Dialog ──────────────────────────────────────────────────────── */
  function buildModal() {
    if (modal) return;
    modal = document.createElement("div");
    modal.id = "ias-websplat-modal";
    modal.className = "modal-overlay";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "ias-ws-title");
    modal.innerHTML =
      '<div class="ias-ws-dialog">' +
      '<div class="ias-ws-head">' +
      '<div class="ias-ws-titles"><span class="ias-ws-kicker" aria-hidden="true">Scene · Capture</span>' +
      '<h3 id="ias-ws-title">Capture · WebSplat</h3></div>' +
      '<div class="ias-ws-stages ias-segmented" role="tablist" aria-label="WebSplat stages"></div>' +
      '<div class="ias-ws-tools">' +
      '<a class="ias-ws-newtab" target="_blank" rel="noopener" href="' + BASE + 'index.html">Open in new tab</a>' +
      '<button type="button" class="ias-ws-close" aria-label="Close WebSplat" title="Close (Esc)">×</button>' +
      "</div></div>" +
      '<div class="ias-ws-notes"></div>' +
      '<div class="ias-ws-body">' +
      '<iframe title="WebSplat" allow="camera; microphone; fullscreen; clipboard-write"></iframe>' +
      '<div class="ias-ws-offer" role="alertdialog" aria-labelledby="ias-ws-offer-title" hidden></div>' +
      "</div></div>";
    document.body.appendChild(modal);
    frame = modal.querySelector("iframe");
    stagesEl = modal.querySelector(".ias-ws-stages");
    noteEl = modal.querySelector(".ias-ws-notes");
    offerEl = modal.querySelector(".ias-ws-offer");
    newTabEl = modal.querySelector(".ias-ws-newtab");
    closeBtn = modal.querySelector(".ias-ws-close");

    PAGES.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.dataset.page = p.page;
      b.textContent = p.label;
      b.addEventListener("click", function () {
        navigate(p.page);
      });
      stagesEl.appendChild(b);
    });
    closeBtn.addEventListener("click", close);
    modal.addEventListener("mousedown", function (e) {
      // no click-outside-to-close: a stray click must not drop a training run
      if (e.target === modal) e.preventDefault();
    });
    frame.addEventListener("load", onFrameLoad);
    document.addEventListener(
      "keydown",
      function (e) {
        if (!isOpen || e.key !== "Escape") return;
        e.stopPropagation();
        if (pending && !busy) hideOffer();
        else if (!busy) close();
      },
      true,
    );
  }

  function currentPage() {
    try {
      var p = frame.contentWindow.location.pathname;
      var i = p.lastIndexOf("/websplat/");
      if (i >= 0) return p.slice(i + 10) || "index.html";
    } catch (e) {}
    return null;
  }

  function markStage(page) {
    var btns = stagesEl.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].dataset.page === page;
      btns[i].setAttribute("aria-selected", on ? "true" : "false");
      btns[i].tabIndex = on ? 0 : -1;
    }
    newTabEl.href = BASE + (page || "index.html");
  }

  function renderNotes() {
    if (!noteEl) return;
    var page = currentPage() || lsGet(LS_KEY) || "";
    var html = "";
    var g = gpuNow();
    if (g !== "ok" && page !== "splatv.html" && page !== "index.html")
      html += '<div class="ias-ws-notice">' + esc(gpuMessage(g)) + "</div>";
    if (page === "sequence.html") html += '<div class="ias-ws-notice ias-ws-info">' + esc(LICENCE_NOTE) + "</div>";
    if (perfTier() === "low" && (page === "train.html" || page === "camera-poses.html" || page === "pano.html"))
      html += '<div class="ias-ws-notice ias-ws-info">Low performance tier: pick a smaller budget / fewer steps in the trainer.</div>';
    noteEl.innerHTML = html;
  }

  function navigate(page) {
    if (!frame) return;
    hideOffer();
    lsSet(LS_KEY, page);
    markStage(page);
    frame.src = BASE + page;
    renderNotes();
  }

  // Theming only: websplat/ias-embed.js already marks the page as embedded
  // (same-origin parent); this is the fallback if that script is missing.
  function markEmbedded() {
    try {
      var r = frame.contentDocument && frame.contentDocument.documentElement;
      if (r && !r.classList.contains("ias-embedded")) {
        r.classList.remove("ias-standalone");
        r.classList.add("ias-embedded");
      }
    } catch (e) {}
  }

  function onFrameLoad() {
    markEmbedded();
    var page = currentPage();
    if (page) {
      lsSet(LS_KEY, page);
      markStage(page);
    }
    renderNotes();
    hookFrame();
  }

  /* ── Pause / resume the studio's own render ──────────────────────── */
  var pausedScene = null, origRender = null;
  function noopRender() {}
  function pauseStudio() {
    var sc = document.querySelector("a-scene");
    if (!sc || pausedScene || typeof sc.render !== "function") return;
    // ias-perf.js drives the frame loop and calls sc.render each frame;
    // swapping it for a no-op stops ticks and draws while WebSplat has the GPU.
    origRender = sc.render;
    sc.render = noopRender;
    pausedScene = sc;
  }
  function resumeStudio() {
    var sc = pausedScene;
    pausedScene = null;
    if (sc && sc.render === noopRender && origRender) sc.render = origRender;
    origRender = null;
    var p = window.IAS_PERF || IAS.perf;
    if (p && typeof p.poke === "function") {
      try {
        p.poke();
      } catch (e) {}
    }
  }

  function open(page) {
    injectCSS();
    buildModal();
    checkAdapter();
    var want = page || lsGet(LS_KEY) || "index.html";
    if (!PAGES.some(function (p) { return p.page === want; })) want = "index.html";
    lastFocus = document.activeElement;
    modal.classList.add("active");
    isOpen = true;
    pauseStudio();
    var cur = currentPage();
    if (!frame.getAttribute("src") || cur !== want) navigate(want);
    else {
      markStage(cur);
      renderNotes();
    }
    setTimeout(function () {
      try {
        frame.focus();
      } catch (e) {}
    }, 50);
  }

  function close() {
    if (!modal || !isOpen) return;
    if (busy) return;
    hideOffer();
    modal.classList.remove("active");
    isOpen = false;
    // The iframe stays loaded so a running training job is not lost.
    resumeStudio();
    if (lastFocus && typeof lastFocus.focus === "function") {
      try {
        lastFocus.focus();
      } catch (e) {}
    }
  }

  /* ── Hand-off: catch downloads inside the iframe ─────────────────── */
  function isBlob(o) {
    var t = Object.prototype.toString.call(o);
    return t === "[object Blob]" || t === "[object File]";
  }
  function hookFrame() {
    var w;
    try {
      w = frame.contentWindow;
      if (!w || !w.document) return; // cross-origin: nothing we can do
    } catch (e) {
      return;
    }
    if (w.__iasWebsplatHooked) return;
    w.__iasWebsplatHooked = true;

    var blobs = new Map();
    var U = w.URL;
    var origCreate = U.createObjectURL;
    var origRevoke = U.revokeObjectURL;
    U.createObjectURL = function (obj) {
      var u = origCreate.apply(U, arguments);
      try {
        if (isBlob(obj)) blobs.set(u, obj);
      } catch (e) {}
      return u;
    };
    U.revokeObjectURL = function (u) {
      blobs.delete(u);
      return origRevoke.apply(U, arguments);
    };

    function intercept(a) {
      var name = a.getAttribute("download") || "";
      var href = a.href || "";
      if (!name || !CATCH.test(name) || href.indexOf("blob:") !== 0) return false;
      var blob = blobs.get(href);
      if (blob) offer(blob, name);
      else {
        // Not created through our wrapper (should not happen): read it before it is revoked.
        w.fetch(href)
          .then(function (r) { return r.blob(); })
          .then(function (b) { offer(b, name); })
          .catch(function () { toast("Couldn't read “" + name + "” from WebSplat.", "error"); });
      }
      return true;
    }

    var AP = w.HTMLAnchorElement && w.HTMLAnchorElement.prototype;
    if (AP) {
      var origClick = AP.click;
      AP.click = function () {
        try {
          if (intercept(this)) return;
        } catch (e) {
          console.warn("[websplat] download hook failed", e);
        }
        return origClick.apply(this, arguments);
      };
    }
    // Real user clicks on an <a download> in the page
    w.document.addEventListener(
      "click",
      function (e) {
        var a = e.target && e.target.closest && e.target.closest("a[download]");
        if (!a) return;
        try {
          if (intercept(a)) e.preventDefault();
        } catch (err) {}
      },
      true,
    );
    // showSaveFilePicker is not used by WebSplat 2.6; if a later version does,
    // its result is not intercepted (the file is saved normally).
  }

  /* ── Offer: Add to scene / Download only ─────────────────────────── */
  function offer(blob, name) {
    if (!isOpen) {
      // page saved while hidden (should not happen): just save it
      saveBlob(blob, name);
      return;
    }
    pending = { blob: blob, name: name };
    var ext = (name.match(/\.([a-z0-9]+)$/i) || [, ""])[1].toLowerCase();
    var canAdd = ext === "splat" || ext === "ply";
    var why = "";
    if (ext === "ply")
      why =
        "The .ply is converted to .splat in your browser. WebSplat's “points” .ply holds positions and colours only, " +
        "so it shows as small round splats; for full quality export <b>.splat</b> instead.";
    if (ext === "splatv")
      why =
        "Animated .splatv files can't be placed in the scene yet (the studio renders static splats). " +
        "Download it, or export a single frame as .splat from FlipBook and add that.";
    offerEl.innerHTML =
      '<h4 id="ias-ws-offer-title">' + esc(name) + " · " + fmtMB(blob.size) + "</h4>" +
      "<p>" + (canAdd ? "Put this splat into your scene? It is saved with the project (in /uploads)." : "") + "</p>" +
      (why ? "<p>" + why + "</p>" : "") +
      '<div class="ias-ws-actions">' +
      '<button type="button" data-act="dismiss">Cancel</button>' +
      '<button type="button" data-act="download">Download only</button>' +
      (canAdd ? '<button type="button" class="ias-ws-primary" data-act="add">Add to scene</button>' : "") +
      "</div>";
    offerEl.hidden = false;
    offerEl.onclick = function (e) {
      var b = e.target.closest && e.target.closest("button[data-act]");
      if (!b || busy) return;
      var act = b.getAttribute("data-act");
      var p = pending;
      if (!p) return;
      if (act === "dismiss") hideOffer();
      else if (act === "download") {
        saveBlob(p.blob, p.name);
        hideOffer();
      } else if (act === "add") addToScene(p.blob, p.name, b);
    };
    var primary = offerEl.querySelector(".ias-ws-primary") || offerEl.querySelector('[data-act="download"]');
    if (primary) primary.focus();
  }
  function hideOffer() {
    pending = null;
    if (offerEl) {
      offerEl.hidden = true;
      offerEl.innerHTML = "";
    }
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 10000);
  }

  function addToScene(blob, name, btn) {
    if (typeof window.iasAddSplat !== "function") {
      toast("The editor's splat loader isn't ready yet. Try again in a moment.", "error");
      return;
    }
    busy = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Adding…";
    }
    var p = Promise.resolve({ blob: blob, name: name, note: "" });
    if (/\.ply$/i.test(name)) {
      p = blob.arrayBuffer().then(function (buf) {
        var r = plyToSplat(buf);
        return {
          blob: new Blob([r.buffer], { type: "application/octet-stream" }),
          name: name.replace(/\.ply$/i, ".splat"),
          note: " (converted from .ply: " + r.count.toLocaleString() + " splats" + (r.pointCloud ? ", point cloud" : "") + ")",
        };
      });
    }
    p.then(function (r) {
      var file = new File([r.blob], r.name, { type: "application/octet-stream" });
      var up = IAS.upload
        ? IAS.upload(file, { label: "Adding" })
        : Promise.resolve({ url: URL.createObjectURL(file), uploaded: false });
      return up.then(function (res) {
        busy = false;
        close();
        if (IAS.nav && typeof IAS.nav.go === "function") {
          try {
            IAS.nav.go("scene", "scene-elements-panel");
          } catch (e) {}
        }
        var ent = window.iasAddSplat(res.url);
        // index.html re-creates the Editor ~100 ms after a splat/panel change; select after that.
        setTimeout(function () {
          selectAndFrame(ent);
          if (IAS.history && typeof IAS.history.capture === "function") {
            try {
              IAS.history.capture("add splat");
            } catch (e) {}
          }
        }, 450);
        toast("Added “" + r.name + "” to the scene" + r.note + ".", "success");
      });
    }).catch(function (err) {
      busy = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Add to scene";
      }
      console.error("[websplat] add to scene failed", err);
      toast("Couldn't add “" + name + "”: " + (err && err.message ? err.message : err), "error", { timeout: 9000 });
    });
  }

  function selectAndFrame(ent) {
    if (!ent || !ent.object3D) return;
    var ed = window.__activeEditor;
    if (!ed) return;
    try {
      if (ed.entities && ed.entities.indexOf(ent.object3D) < 0) ed.entities.push(ent.object3D);
      if (typeof ed.select === "function") ed.select(ent.object3D);
    } catch (e) {}
    try {
      var ctl = ed.viewport && ed.viewport.editorControls;
      if (ctl && typeof ctl.focus === "function") ctl.focus(ent.object3D);
    } catch (e) {}
  }

  /* ── .ply → .splat (antimatter15 32-byte layout) ─────────────────────
     pos f32×3 · scale f32×3 · rgba u8×4 · rot u8×4 (w,x,y,z → q*128+128)
     3DGS ply: colour 0.5 + 0.28209479·f_dc, opacity sigmoid, scale exp,
     quaternion normalised; sorted by size·opacity (largest first).
     Plain point clouds (x,y,z + red/green/blue) become small round splats. */
  var PLY_TYPES = {
    char: ["Int8", 1], int8: ["Int8", 1], uchar: ["Uint8", 1], uint8: ["Uint8", 1],
    short: ["Int16", 2], int16: ["Int16", 2], ushort: ["Uint16", 2], uint16: ["Uint16", 2],
    int: ["Int32", 4], int32: ["Int32", 4], uint: ["Uint32", 4], uint32: ["Uint32", 4],
    float: ["Float32", 4], float32: ["Float32", 4], double: ["Float64", 8], float64: ["Float64", 8],
  };
  function plyToSplat(arrayBuffer) {
    var bytes = new Uint8Array(arrayBuffer);
    var headText = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
    if (headText.slice(0, 3) !== "ply") throw new Error("not a PLY file");
    var he = headText.indexOf("end_header");
    if (he < 0) throw new Error("PLY header has no end_header");
    var bodyStart = headText.indexOf("\n", he) + 1;
    var lines = headText.slice(0, he).split(/\r?\n/);
    var format = "", elements = [], cur = null;
    lines.forEach(function (ln) {
      var t = ln.trim().split(/\s+/);
      if (t[0] === "format") format = t[1];
      else if (t[0] === "element") {
        cur = { name: t[1], count: parseInt(t[2], 10) || 0, props: [], hasList: false, stride: 0 };
        elements.push(cur);
      } else if (t[0] === "property" && cur) {
        if (t[1] === "list") cur.hasList = true;
        else {
          var ty = PLY_TYPES[t[1]];
          if (!ty) throw new Error("PLY: unknown property type " + t[1]);
          cur.props.push({ name: t[2], get: ty[0], size: ty[1], off: cur.stride, isFloat: /Float/.test(ty[0]) });
          cur.stride += ty[1];
        }
      }
    });
    var vi = -1;
    for (var k = 0; k < elements.length; k++) if (elements[k].name === "vertex") { vi = k; break; }
    if (vi < 0) throw new Error("PLY has no vertex element");
    var V = elements[vi], N = V.count;
    if (!N) throw new Error("PLY has no vertices");
    if (V.hasList) throw new Error("PLY vertex element with list properties is not supported");
    var P = {};
    V.props.forEach(function (p, i) { P[p.name] = i; });
    if (!("x" in P && "y" in P && "z" in P)) throw new Error("PLY vertices have no x/y/z");
    var nP = V.props.length;

    // Read all vertex properties into one Float64Array (N × nP)
    var vals = new Float64Array(N * nP);
    if (format === "ascii") {
      var text = new TextDecoder().decode(bytes.subarray(bodyStart));
      var rows = text.split(/\r?\n/), r = 0;
      for (var e = 0; e < vi; e++) r += elements[e].count; // skip earlier elements' lines
      for (var i = 0; i < N; i++, r++) {
        var row = (rows[r] || "").trim().split(/\s+/);
        for (var j = 0; j < nP; j++) vals[i * nP + j] = parseFloat(row[j]);
      }
    } else if (format === "binary_little_endian" || format === "binary_big_endian") {
      var le = format === "binary_little_endian";
      var off = bodyStart;
      for (var e2 = 0; e2 < vi; e2++) {
        if (elements[e2].hasList) throw new Error("PLY: list element before vertices is not supported");
        off += elements[e2].count * elements[e2].stride;
      }
      if (off + N * V.stride > bytes.length) throw new Error("PLY file is truncated");
      var dv = new DataView(arrayBuffer);
      for (var i2 = 0; i2 < N; i2++) {
        var base = off + i2 * V.stride;
        for (var j2 = 0; j2 < nP; j2++) {
          var pr = V.props[j2];
          vals[i2 * nP + j2] = dv["get" + pr.get](base + pr.off, le);
        }
      }
    } else throw new Error("PLY format " + format + " is not supported");

    function col(name) { return name in P ? P[name] : -1; }
    var ix = P.x, iy = P.y, iz = P.z;
    var gauss = ["f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
      .every(function (n) { return n in P; });
    var SH_C0 = 0.28209479177387814;
    var clamp = function (v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); };

    var order = new Uint32Array(N), M = 0;
    for (var a = 0; a < N; a++) {
      var x = vals[a * nP + ix], y = vals[a * nP + iy], z = vals[a * nP + iz];
      if (isFinite(x) && isFinite(y) && isFinite(z)) order[M++] = a;
    }
    order = order.subarray(0, M);
    if (!M) throw new Error("PLY has no valid vertices");

    var out = new ArrayBuffer(M * 32), f32 = new Float32Array(out), u8 = new Uint8Array(out);
    if (gauss) {
      var is0 = P.scale_0, is1 = P.scale_1, is2 = P.scale_2, iop = P.opacity;
      var imp = new Float32Array(N);
      for (var b = 0; b < M; b++) {
        var q = order[b] * nP;
        imp[order[b]] = Math.exp(vals[q + is0] + vals[q + is1] + vals[q + is2]) / (1 + Math.exp(-vals[q + iop]));
      }
      order = Uint32Array.from(order).sort(function (p1, p2) { return imp[p2] - imp[p1]; });
      var d0 = P.f_dc_0, d1 = P.f_dc_1, d2 = P.f_dc_2, r0 = P.rot_0, r1 = P.rot_1, r2 = P.rot_2, r3 = P.rot_3;
      for (var n = 0; n < M; n++) {
        var s = order[n] * nP, o = n * 32, of = n * 8;
        f32[of] = vals[s + ix]; f32[of + 1] = vals[s + iy]; f32[of + 2] = vals[s + iz];
        f32[of + 3] = Math.exp(vals[s + is0]); f32[of + 4] = Math.exp(vals[s + is1]); f32[of + 5] = Math.exp(vals[s + is2]);
        u8[o + 24] = clamp((0.5 + SH_C0 * vals[s + d0]) * 255);
        u8[o + 25] = clamp((0.5 + SH_C0 * vals[s + d1]) * 255);
        u8[o + 26] = clamp((0.5 + SH_C0 * vals[s + d2]) * 255);
        u8[o + 27] = clamp(255 / (1 + Math.exp(-vals[s + iop])));
        var qw = vals[s + r0], qx = vals[s + r1], qy = vals[s + r2], qz = vals[s + r3];
        var len = Math.sqrt(qw * qw + qx * qx + qy * qy + qz * qz) || 1;
        u8[o + 28] = clamp((qw / len) * 128 + 128);
        u8[o + 29] = clamp((qx / len) * 128 + 128);
        u8[o + 30] = clamp((qy / len) * 128 + 128);
        u8[o + 31] = clamp((qz / len) * 128 + 128);
      }
      return { buffer: out, count: M, pointCloud: false };
    }

    // Point cloud: isotropic splats sized from the average surface spacing
    var minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (var c = 0; c < M; c++) {
      var t0 = order[c] * nP, px = vals[t0 + ix], py = vals[t0 + iy], pz = vals[t0 + iz];
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    var dx = maxX - minX, dy = maxY - minY, dz = maxZ - minZ;
    var area = 2 * (dx * dy + dy * dz + dx * dz);
    var rad = area > 0 ? 0.6 * Math.sqrt(area / M) : Math.max(dx, dy, dz, 1) / Math.cbrt(M);
    if (!(rad > 0) || !isFinite(rad)) rad = 0.01;
    var cr = col("red"), cg = col("green"), cb = col("blue");
    if (cr < 0) { cr = col("r"); cg = col("g"); cb = col("b"); }
    if (cr < 0) { cr = col("diffuse_red"); cg = col("diffuse_green"); cb = col("diffuse_blue"); }
    var dcr = col("f_dc_0"), dcg = col("f_dc_1"), dcb = col("f_dc_2");
    var colScale = cr >= 0 && V.props[cr].isFloat ? 255 : 1;
    var ca = col("alpha");
    for (var m = 0; m < M; m++) {
      var u = order[m] * nP, oo = m * 32, ff = m * 8;
      f32[ff] = vals[u + ix]; f32[ff + 1] = vals[u + iy]; f32[ff + 2] = vals[u + iz];
      f32[ff + 3] = rad; f32[ff + 4] = rad; f32[ff + 5] = rad;
      if (cr >= 0 && cg >= 0 && cb >= 0) {
        u8[oo + 24] = clamp(vals[u + cr] * colScale);
        u8[oo + 25] = clamp(vals[u + cg] * colScale);
        u8[oo + 26] = clamp(vals[u + cb] * colScale);
      } else if (dcr >= 0 && dcg >= 0 && dcb >= 0) {
        u8[oo + 24] = clamp((0.5 + SH_C0 * vals[u + dcr]) * 255);
        u8[oo + 25] = clamp((0.5 + SH_C0 * vals[u + dcg]) * 255);
        u8[oo + 26] = clamp((0.5 + SH_C0 * vals[u + dcb]) * 255);
      } else {
        u8[oo + 24] = u8[oo + 25] = u8[oo + 26] = 200;
      }
      u8[oo + 27] = ca >= 0 ? clamp(vals[u + ca] * (V.props[ca].isFloat ? 255 : 1)) : 255;
      u8[oo + 28] = 255; u8[oo + 29] = 128; u8[oo + 30] = 128; u8[oo + 31] = 128; // identity rotation
    }
    return { buffer: out, count: M, pointCloud: true };
  }

  /* ── Init ────────────────────────────────────────────────────────── */
  function init() {
    injectCSS();
    buildPanel();
    var p = window.IAS_PERF || IAS.perf;
    if (p && typeof p.on === "function") {
      try {
        p.on("tier", function () {
          renderPanelNotes();
          if (isOpen) renderNotes();
        });
      } catch (e) {}
    }
    document.addEventListener("ias:navchange", function (e) {
      if (e.detail && e.detail.panelId === "capture-panel") {
        checkAdapter();
        renderPanelNotes();
      }
    });
  }

  IAS.websplat = { open: open, close: close, plyToSplat: plyToSplat, isOpen: function () { return isOpen; } };

  // Loaded at the end of <body>: the panels already exist, so build now
  // (before ias-nav.js initialises) when we can.
  if (document.readyState !== "loading" || $("effects-panel")) init();
  else document.addEventListener("DOMContentLoaded", init);
})();
