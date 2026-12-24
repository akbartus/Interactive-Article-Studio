/* ═══════════════════════════════════════════════════════════════════════
   WebSplat × Interactive Article Studio — embedded / standalone switch
   websplat/ias-embed.js  (studio modification; plain JS, no build)

   Linked from every WebSplat page with ONE line, right after ias-theme.css:
       <script src="ias-embed.js"></script>
   Runs in <head> (synchronously, before first paint) and only touches
   presentation: it never reads or changes WebSplat state.

   • Embedded (inside the studio's Capture dialog): the page is in an iframe
     whose parent is same-origin, or the URL carries ?embed=1.
       → <html class="ias-embedded">; ias-theme.css hides WebSplat's brand
         bar items that the dialog header already provides.
   • Standalone (opened directly at /websplat/…):
       → <html class="ias-standalone">; adds the studio logo,
         "Article Studio · Capture" and a "Back to studio" link (../index.html)
         to WebSplat's #topbar, or a slim .ias-topbar on the landing page.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";
  var root = document.documentElement;

  function isEmbedded() {
    try {
      if (/(?:^|[?&])embed=1(?:&|$)/.test(location.search.slice(1))) return true;
    } catch (e) {}
    try {
      if (window.parent && window.parent !== window) {
        // Throws (→ false) when the parent is another origin.
        return window.parent.location.origin === window.location.origin;
      }
    } catch (e) {}
    return false;
  }

  var embedded = isEmbedded();
  root.classList.add(embedded ? "ias-embedded" : "ias-standalone");

  // Studio favicon instead of WebSplat's (the pages' own <link rel="icon">
  // stays untouched in the HTML; this script runs after it, so we repoint it).
  try {
    var icons = document.querySelectorAll('link[rel~="icon"]');
    for (var i = 0; i < icons.length; i++) icons[i].parentNode.removeChild(icons[i]);
    var ic = document.createElement("link");
    ic.rel = "icon"; ic.type = "image/svg+xml"; ic.href = "../favicon.svg";
    document.head.appendChild(ic);
    var ico = document.createElement("link");
    ico.rel = "alternate icon"; ico.href = "../icon.ico";
    document.head.appendChild(ico);
  } catch (e) {}
  if (embedded) return;

  var STUDIO = "../index.html";
  var BACK_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>';

  function brand() {
    var a = document.createElement("a");
    a.className = "ias-brand";
    a.href = STUDIO;
    a.title = "Interactive Article Studio";
    a.innerHTML =
      '<img src="../logo.svg" alt="" width="28" height="28">' +
      '<span class="ias-brand-name">Article Studio</span>' +
      '<span class="ias-brand-sub">Capture</span>';
    return a;
  }
  function back() {
    var a = document.createElement("a");
    a.className = "ias-back";
    a.href = STUDIO;
    a.innerHTML = BACK_ICON + "<span>Back to studio</span>";
    return a;
  }

  function mount() {
    if (document.querySelector(".ias-brand")) return;
    var bar = document.getElementById("topbar");
    if (bar) {
      // after WebSplat's own "back to WebSplat home" arrow, replacing its wordmark
      var wm = bar.querySelector(".wordmark");
      var b = brand();
      if (wm) bar.insertBefore(b, wm);
      else bar.insertBefore(b, bar.firstChild);
      bar.appendChild(back());
      return;
    }
    // Landing page (index.html): no #topbar of its own
    var top = document.createElement("header");
    top.className = "ias-topbar";
    var sp = document.createElement("span");
    sp.className = "ias-spacer";
    top.appendChild(brand());
    top.appendChild(sp);
    top.appendChild(back());
    document.body.insertBefore(top, document.body.firstChild);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
