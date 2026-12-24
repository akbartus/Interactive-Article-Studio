/* =====================================================================
 *  WebSplat — draggable column widths
 *
 *  Every stage page is a CSS grid: `rail | stage | telemetry` (three columns)
 *  or `rail | stage` (the Viewer). The widths were fixed in the stylesheet,
 *  which is a guess about what each person needs — someone reading a long log
 *  wants a wide third column, someone framing a render wants the middle one.
 *
 *  This inserts a drag handle between each pair of columns and rewrites the
 *  grid template as you drag. Notes on the approach:
 *
 *  - The handles are real elements in the grid flow, not absolutely positioned
 *    overlays, so they cannot drift out of alignment when the layout reflows.
 *    That means the grid template gains a track per handle.
 *  - Widths are stored per page in localStorage, because a width that resets
 *    on every visit is worse than no control at all.
 *  - The middle column is always the flexible one (`minmax(0,1fr)`); dragging
 *    changes the fixed side columns and lets the middle absorb the difference.
 *    Sizing the middle explicitly would make the layout stop fitting the
 *    window.
 *  - Below the responsive breakpoint the grid collapses to one column, so the
 *    handles hide themselves and the stored widths are ignored.
 * ===================================================================== */
'use strict';

(function () {
  const MIN = 200, MAX = 720;               // px, per side column
  const KEY = 'websplat:cols:' + location.pathname.split('/').pop();

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; }
  }
  function write(v) {
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode */ }
  }

  function setup() {
    const grid = document.querySelector('.stage-layout, .viewer-layout, .poses-layout, .stage-layout-classic');
    if (!grid) return;
    const three = !grid.classList.contains('viewer-layout');

    const rail = grid.querySelector('#rail');
    const stage = grid.querySelector('#stage');
    const tele = three ? grid.querySelector('#telemetry') : null;
    if (!rail || !stage) return;

    /* Start from whatever the stylesheet chose, so the control begins where
     * the design did rather than at some arbitrary number. */
    const computed = getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat);
    const saved = read();
    let w = {
      rail: (saved && saved.rail) || computed[0] || 340,
      tele: (saved && saved.tele) || (three ? (computed[2] || 330) : 0),
    };
    const clamp = (v) => Math.max(MIN, Math.min(MAX, v));
    w.rail = clamp(w.rail);
    if (three) w.tele = clamp(w.tele);

    const h1 = document.createElement('div');
    h1.className = 'colsplit';
    h1.setAttribute('role', 'separator');
    h1.setAttribute('aria-orientation', 'vertical');
    h1.title = 'Drag to resize · double-click to reset';
    stage.parentNode.insertBefore(h1, stage);

    let h2 = null;
    if (three && tele) {
      h2 = h1.cloneNode(true);
      tele.parentNode.insertBefore(h2, tele);
    }

    const apply = () => {
      grid.style.gridTemplateColumns = three
        ? `${w.rail}px 6px minmax(0,1fr) 6px ${w.tele}px`
        : `${w.rail}px 6px minmax(0,1fr)`;
    };
    apply();

    const drag = (handle, which) => {
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        handle.classList.add('dragging');
        const x0 = e.clientX, start = w[which];
        const move = (ev) => {
          // the telemetry column grows as the pointer moves LEFT
          const dx = which === 'rail' ? ev.clientX - x0 : x0 - ev.clientX;
          w[which] = clamp(start + dx);
          apply();
        };
        const up = () => {
          handle.classList.remove('dragging');
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          write(w);
          window.dispatchEvent(new Event('resize'));   // canvases re-measure
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      handle.addEventListener('dblclick', () => {
        grid.style.gridTemplateColumns = '';
        const c = getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat);
        w = { rail: c[0] || 340, tele: three ? (c[2] || 330) : 0 };
        apply(); write(w);
        window.dispatchEvent(new Event('resize'));
      });
      // keyboard: the handle is focusable, arrows nudge it
      handle.tabIndex = 0;
      handle.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 40 : 12;
        if (e.key === 'ArrowLeft') w[which] = clamp(w[which] + (which === 'rail' ? -step : step));
        else if (e.key === 'ArrowRight') w[which] = clamp(w[which] + (which === 'rail' ? step : -step));
        else return;
        e.preventDefault(); apply(); write(w);
        window.dispatchEvent(new Event('resize'));
      });
    };
    drag(h1, 'rail');
    if (h2) drag(h2, 'tele');

    /* Below the responsive breakpoint the grid stacks into one column, where a
     * vertical handle is meaningless — drop the inline template so the
     * stylesheet's own rule wins. */
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = () => { if (mq.matches) grid.style.gridTemplateColumns = ''; else apply(); };
    (mq.addEventListener ? mq.addEventListener('change', onChange) : mq.addListener(onChange));
    onChange();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();
})();
