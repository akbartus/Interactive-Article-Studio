/* Splat editor UI — own line icons (24×24, currentColor). Owner: agent B (UI).
   Fills every element with data-icon="name". */
(function () {
  "use strict";
  var P = {
    look: '<circle cx="12" cy="12" r="2.6"/><ellipse cx="12" cy="12" rx="9.5" ry="4.2"/><path d="M18.6 5.6l2.2 2.6-3.3.6"/>',
    rect: '<rect x="3.5" y="5" width="17" height="14" rx="1.5" stroke-dasharray="3 2.4"/><path d="M15 15l5 5"/>',
    brush: '<circle cx="12" cy="12" r="8" stroke-dasharray="2.6 2.2"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>',
    sphere: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.2"/><circle cx="20.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    box: '<path d="M12 2.8l8 4.4v9.6l-8 4.4-8-4.4V7.2z"/><path d="M4 7.2l8 4.4 8-4.4M12 11.6v9.6"/>',
    set: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
    add: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M12 8v8M8 12h8"/>',
    subtract: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 12h8"/>',
    floaters: '<circle cx="10" cy="10" r="5.5"/><path d="M14.2 14.2L20 20"/><circle cx="4" cy="19" r="1.2" fill="currentColor" stroke="none"/><circle cx="19.5" cy="4.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="20" cy="11" r="0.9" fill="currentColor" stroke="none"/>',
    crop: '<path d="M7 2.5V17h14.5"/><path d="M2.5 7H17v14.5"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>',
    hide: '<path d="M3 12s3.3-6 9-6c1.8 0 3.3.6 4.6 1.4M21 12s-3.3 6-9 6c-1.8 0-3.3-.6-4.6-1.4"/><path d="M4 20L20 4"/>',
    eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    invert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    all: '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M8 12.5l3 3 5.5-6.5"/>',
    none: '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5" stroke-dasharray="3 2.4"/>',
    undo: '<path d="M8.5 5L4 9.5 8.5 14"/><path d="M4.5 9.5H14a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M15.5 5L20 9.5 15.5 14"/><path d="M19.5 9.5H10a6 6 0 0 0 0 12h3"/>',
    open: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.2h8.5A1.5 1.5 0 0 1 21 8.7V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z"/>',
    download: '<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5M4.5 19.5h15"/>',
    save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 4"/><circle cx="12" cy="17.2" r=".9" fill="currentColor" stroke="none"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    frame: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2.5"/>',
    level: '<path d="M3 16h18"/><path d="M6 12.5l12-3"/><circle cx="12" cy="11" r="1.4" fill="currentColor" stroke="none"/>',
    flip: '<path d="M12 3v18"/><path d="M8 7L4 12l4 5M16 7l4 5-4 5"/>',
    turn: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    chevron: '<path d="M7 10l5 5 5-5"/>',
    drop: '<path d="M12 3.5v10M8 9.5l4 4 4-4"/><path d="M4 14.5v4a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5v-4"/>',
    target: '<circle cx="12" cy="12" r="7.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  };
  function svg(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (P[name] || "") + "</svg>";
  }
  function fill(root) {
    (root || document).querySelectorAll("[data-icon]").forEach(function (el) {
      if (el.dataset.iconDone === el.dataset.icon) return;
      el.innerHTML = svg(el.dataset.icon); el.dataset.iconDone = el.dataset.icon;
    });
  }
  window.SEIcons = { svg: svg, fill: fill };
})();
