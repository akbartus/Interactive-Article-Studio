// IAS.toast — small stacked, accessible toasts (bottom-right).
// IAS.toast(message, { action: { label, onClick }, timeout, kind })
// kind: "info" | "success" | "warning" | "error". timeout 0 = stays until dismissed.
(function () {
  "use strict";
  window.IAS = window.IAS || {};
  var IAS = window.IAS;
  if (IAS.toast) return;

  var region = null;

  function ensureRegion() {
    if (region && document.body.contains(region)) return region;
    region = document.createElement("div");
    region.className = "ias-toast-region";
    region.setAttribute("role", "region");
    region.setAttribute("aria-label", "Notifications");
    // Polite live region: screen readers announce new toasts without stealing focus.
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-relevant", "additions");
    document.body.appendChild(region);
    return region;
  }

  // Keep toasts off the "Ask the studio" panel (its text box and Send sit bottom-right too):
  // when the open panel overlaps the toast corner, stack the toasts to its left, or above it
  // when there is no room beside it.
  function placeRegion() {
    if (!region) return;
    var s = region.style;
    s.right = s.bottom = s.maxWidth = "";
    if (!region.children.length) return;
    // final fix round: above the open 3D timeline, not over its "+ Add stop" and camera stops
    var tl = document.querySelector(".ias-tl:not(.is-collapsed)"), tr = tl && tl.getBoundingClientRect();
    if (tr && tr.height > 60 && tr.top < window.innerHeight - 16) s.bottom = Math.round(window.innerHeight - tr.top + 12) + "px";
    // J2-11: never over an open edit window (section dialog, block editor, Publish): beside it, or above it
    var dlg = document.querySelector(".modal-overlay.active .modal-dialog, .ias2de:not([hidden]) .ias2de-dlg, .iap-ov .iap-dlg");
    var dr = dlg && dlg.getBoundingClientRect();
    if (dr && dr.width) {
      var W0 = window.innerWidth, H0 = window.innerHeight, rr0 = region.getBoundingClientRect();
      var over = dr.right > rr0.left && dr.bottom > rr0.top && dr.left < rr0.right && dr.top < rr0.bottom;
      if (over || dr.right > W0 - 16 - Math.min(420, W0 - 32)) {
        if (W0 - dr.right - 28 >= 240) s.maxWidth = Math.round(Math.min(420, W0 - dr.right - 28)) + "px";
        else if (dr.top > 140) s.bottom = Math.round(H0 - dr.top + 12) + "px";
        // A9 / J5-9: the window fills the screen (a phone): sit just above its row of buttons
        // (Next / Cancel / Save), never on top of them
        else { var ft = footTop(dlg, dr); if (ft) s.bottom = Math.round(H0 - ft + 8) + "px"; }
      }
    }
    var p = document.querySelector(".ias-as:not([hidden])");
    var pr = p && p.getBoundingClientRect();
    if (!pr || !pr.width) return;
    var W = window.innerWidth, H = window.innerHeight, rr = region.getBoundingClientRect();
    var tw = Math.min(420, W - 32), bot = H - rr.bottom;
    if (pr.right <= W - 16 - tw || pr.bottom <= H - bot - Math.max(rr.height, 60)) return; // no overlap
    if (pr.left - 28 >= 260) {
      s.right = Math.round(W - pr.left + 12) + "px";
      s.maxWidth = Math.round(Math.min(420, pr.left - 28)) + "px";
    } else {
      s.bottom = Math.round(H - pr.top + 12) + "px";
    }
  }
  // the top of the dialog's bottom row of buttons (its footer), or 0
  function footTop(dlg, dr) {
    var top = 0;
    Array.prototype.forEach.call(dlg.querySelectorAll("button, [role=button], a.btn, input[type=submit]"), function (b) {
      var r = b.getBoundingClientRect();
      if (!r.width || !r.height || r.top < Math.max(dr.top + dr.height * 0.5, dr.bottom - 170) || r.bottom > dr.bottom + 1 || r.top > window.innerHeight) return;
      if (!top || r.top < top) top = r.top;
    });
    return top && top > 120 ? top : 0;
  }
  function placeSoon() { if (region && region.children.length) setTimeout(placeRegion, 30); }
  window.addEventListener("resize", placeSoon);
  ["pointerup", "click", "keyup"].forEach(function (t) { document.addEventListener(t, placeSoon, true); });

  function toast(message, opts) {
    if (typeof opts === "string") opts = { kind: opts }; // IAS.toast(msg, "success")
    opts = opts || {};
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", function () {
        toast(message, opts);
      });
      return { dismiss: function () {} };
    }
    var root = ensureRegion();
    var kind = opts.kind || "info";
    var timeout =
      typeof opts.timeout === "number" ? opts.timeout : opts.action ? 8000 : 4000;

    var el = document.createElement("div");
    el.className = "ias-toast ias-toast--" + kind;
    el.setAttribute("role", kind === "error" ? "alert" : "status");

    var msg = document.createElement("span");
    msg.className = "ias-toast__msg";
    msg.textContent = String(message);
    el.appendChild(msg);

    var timer = null;
    var closed = false;
    function dismiss() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      el.classList.add("ias-toast--leaving");
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 180);
    }

    if (opts.action && opts.action.label) {
      var act = document.createElement("button");
      act.type = "button";
      act.className = "ias-toast__action";
      act.textContent = opts.action.label;
      act.setAttribute("aria-label", opts.action.ariaLabel || opts.action.label);
      act.addEventListener("click", function () {
        try {
          if (typeof opts.action.onClick === "function") opts.action.onClick();
        } finally {
          dismiss();
        }
      });
      el.appendChild(act);
    }

    var close = document.createElement("button");
    close.type = "button";
    close.className = "ias-toast__close";
    close.setAttribute("aria-label", "Dismiss notification");
    close.textContent = "×";
    close.addEventListener("click", dismiss);
    el.appendChild(close);

    // Pause auto-dismiss while hovered or focused so the Undo button stays reachable.
    function arm() {
      clearTimeout(timer);
      if (timeout > 0) timer = setTimeout(dismiss, timeout);
    }
    el.addEventListener("mouseenter", function () { clearTimeout(timer); });
    el.addEventListener("mouseleave", arm);
    el.addEventListener("focusin", function () { clearTimeout(timer); });
    el.addEventListener("focusout", arm);

    root.appendChild(el);
    // Keep the stack short (final fix round: 3 at most, was 4; the oldest goes first).
    while (root.children.length > 3) root.removeChild(root.firstChild);
    placeRegion();
    // The start dialog ("Start your article") is open: hold toasts until it closes, so "Restore
    // unsaved work?" and the saving note never sit on top of it; their time starts once shown.
    if (startOpen()) { held.push(arm); holdUntilStartCloses(); }
    else arm();
    return { el: el, dismiss: dismiss };
  }
  var held = [];
  var holdTimer = 0;
  function startOpen() {
    var d = document.querySelector(".ias-onb-start");
    return !!(d && d.isConnected && d.offsetParent !== null);
  }
  function holdUntilStartCloses() {
    if (region) region.classList.add("ias-toast-region--held");
    if (holdTimer) return;
    holdTimer = setInterval(function () {
      if (startOpen()) return;
      clearInterval(holdTimer);
      holdTimer = 0;
      if (region) region.classList.remove("ias-toast-region--held");
      var q = held;
      held = [];
      q.forEach(function (f) { try { f(); } catch (e) {} });
      placeRegion();
    }, 300);
  }

  // IAS.toast.clear(/^Picture replaced/): close the toasts whose text matches (they no longer apply)
  toast.clear = function (re) {
    if (!region) return 0;
    var n = 0;
    Array.prototype.slice.call(region.children).forEach(function (el) {
      var m = el.querySelector(".ias-toast__msg"), c = el.querySelector(".ias-toast__close");
      if (m && c && !el.classList.contains("ias-toast--leaving") && re.test(m.textContent || "")) { c.click(); n++; }
    });
    return n;
  };
  // Undo or Cancel takes a new or replaced picture back: its "Picture added / replaced" toast goes too
  var PIC_DONE = /^(Title )?picture (added|replaced)/i;
  toast.clearPictureNews = function () { return toast.clear(PIC_DONE); };
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("button");
    if (b && /^\s*Cancel\s*$/.test(b.textContent || "") && b.closest(".modal-overlay, .ias-pt, .ias-dialog, [role=dialog]")) toast.clearPictureNews();
  }, true);

  IAS.toast = toast;
})();
