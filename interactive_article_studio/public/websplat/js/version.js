/* =====================================================================
 *  WebSplat — one version number, shared by every stage.
 *
 *  From 1.1.0 onward every release gets a new version, and CHANGELOG.md
 *  records what changed. Semantics:
 *
 *    MAJOR  a stored artefact stops loading in the new build, or a stage's
 *           output means something different than it used to
 *    MINOR  a new stage, or a change to what training or export produces
 *    PATCH  fixes and UI work that leave outputs byte-identical
 *
 *  This is deliberately separate from the per-file cache-busting stamps
 *  (`?v=` and `data-seq-build`). Those answer "is this browser holding a
 *  stale file"; this answers "which release am I looking at", and they move
 *  on different schedules.
 * ===================================================================== */
'use strict';

const WEBSPLAT_VERSION = '2.6.0';
const WEBSPLAT_RELEASED = '2026-09-03';

/* Stamp any element carrying data-version. Every page's topbar has one, so
 * the version is visible from wherever the user happens to be rather than
 * only on a page they have to go looking for. */
if (typeof document !== 'undefined') {
  const stamp = () => {
    for (const el of document.querySelectorAll('[data-version]')) {
      el.textContent = 'v' + WEBSPLAT_VERSION;
      el.title = `WebSplat ${WEBSPLAT_VERSION} · released ${WEBSPLAT_RELEASED}`;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', stamp);
  else stamp();
}

if (typeof window !== 'undefined') {
  window.WEBSPLAT_VERSION = WEBSPLAT_VERSION;
  window.WEBSPLAT_RELEASED = WEBSPLAT_RELEASED;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { WEBSPLAT_VERSION, WEBSPLAT_RELEASED };
}
