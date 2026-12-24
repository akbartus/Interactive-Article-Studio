/* =====================================================================
 *  WebSplat — stage icons, in one place
 *
 *  The landing menu and every page header show the same icon for a stage, so
 *  they are defined once here and injected into any element carrying
 *  `data-icon="<name>"`. Two copies of an icon set is one copy that is wrong.
 *
 *  Style: small scenes rather than single objects — a camera rig with its
 *  sightlines, a photo stack feeding one splat, a sphere and the faces cut
 *  from it, a filmstrip on a timeline. Filled in the brand palette (navy,
 *  blue, sky, tint, pale) with gradients on the subject. Checked at 96, 34
 *  and 22 px, the three sizes the app actually uses.
 *
 *  Gradient ids carry a `__ID__` placeholder which `websplatIconSvg` replaces
 *  with a per-instance suffix — see the note there for why that matters.
 * ===================================================================== */
'use strict';

const WEBSPLAT_ICONS = {
  // a camera rig with sightlines converging on the splat it resolves
  simple: {
    defs: '<linearGradient id="__ID__a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d97f7"/><stop offset="1" stop-color="#12245b"/></linearGradient><radialGradient id="__ID__b" cx="0.38" cy="0.32" r="0.78"><stop offset="0" stop-color="#9cc2f8"/><stop offset="1" stop-color="#1a73e8"/></radialGradient><linearGradient id="__ID__c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7fb"/><stop offset="1" stop-color="#9cc2f8"/></linearGradient>',
    body: '<path d="M2.4 17.6h19.2" stroke="#9cc2f8" stroke-width="1.3" stroke-linecap="round"/><rect x="2" y="3" width="4.6" height="3.4" rx="0.8" fill="#1a73e8"/><rect x="9.7" y="1.8" width="4.6" height="3.4" rx="0.8" fill="#12245b"/><rect x="17.4" y="3" width="4.6" height="3.4" rx="0.8" fill="#4d97f7"/><path d="M4.3 6.4 11 10M12 5.2v4.6M19.7 6.4 13 10" stroke="#9cc2f8" stroke-width="0.9"/><ellipse cx="12" cy="13.4" rx="6.6" ry="3.96" transform="rotate(-20 12 13.4)" fill="url(#__ID__c)"/><ellipse cx="12" cy="13.4" rx="3.8" ry="2.28" transform="rotate(-20 12 13.4)" fill="url(#__ID__b)"/>',
  },

  // a stack of photos, one arrow, one splat — no optimisation loop between
  free: {
    defs: '<linearGradient id="__ID__a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d97f7"/><stop offset="1" stop-color="#12245b"/></linearGradient><radialGradient id="__ID__b" cx="0.38" cy="0.32" r="0.78"><stop offset="0" stop-color="#9cc2f8"/><stop offset="1" stop-color="#1a73e8"/></radialGradient><linearGradient id="__ID__c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7fb"/><stop offset="1" stop-color="#9cc2f8"/></linearGradient>',
    body: '<rect x="1.6" y="3.6" width="6.4" height="4.8" rx="1" fill="#12245b"/><rect x="1.6" y="9.6" width="6.4" height="4.8" rx="1" fill="#1a73e8"/><rect x="1.6" y="15.6" width="6.4" height="4.8" rx="1" fill="#4d97f7"/><path d="M9.4 12h2.6" stroke="#9cc2f8" stroke-width="1.4" stroke-linecap="round"/><path d="M12.4 12l-1.6-1.6M12.4 12l-1.6 1.6" stroke="#9cc2f8" stroke-width="1.4" stroke-linecap="round"/><ellipse cx="18" cy="12" rx="5.2" ry="3.12" transform="rotate(-20 18 12)" fill="url(#__ID__c)"/><ellipse cx="18" cy="12" rx="3" ry="1.80" transform="rotate(-20 18 12)" fill="url(#__ID__b)"/>',
  },

  // a sphere resampled into the flat faces cut from it
  pano: {
    defs: '<linearGradient id="__ID__a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d97f7"/><stop offset="1" stop-color="#12245b"/></linearGradient><radialGradient id="__ID__b" cx="0.38" cy="0.32" r="0.78"><stop offset="0" stop-color="#9cc2f8"/><stop offset="1" stop-color="#1a73e8"/></radialGradient><linearGradient id="__ID__c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7fb"/><stop offset="1" stop-color="#9cc2f8"/></linearGradient>',
    body: '<circle cx="7.6" cy="12" r="6.2" fill="url(#__ID__a)"/><ellipse cx="7.6" cy="12" rx="2.5" ry="6.2" fill="none" stroke="#dbe7fb" stroke-width="0.9"/><path d="M1.4 12h12.4" stroke="#dbe7fb" stroke-width="0.9"/><path d="M14.6 12h2" stroke="#9cc2f8" stroke-width="1.3" stroke-linecap="round"/><rect x="17.4" y="4.4" width="5" height="4.2" rx="0.9" fill="#12245b"/><rect x="17.4" y="9.9" width="5" height="4.2" rx="0.9" fill="#1a73e8"/><rect x="17.4" y="15.4" width="5" height="4.2" rx="0.9" fill="#4d97f7"/>',
  },

  // frames in a sequence on a timeline, the front one playing
  flip: {
    defs: '<linearGradient id="__ID__a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d97f7"/><stop offset="1" stop-color="#12245b"/></linearGradient><radialGradient id="__ID__b" cx="0.38" cy="0.32" r="0.78"><stop offset="0" stop-color="#9cc2f8"/><stop offset="1" stop-color="#1a73e8"/></radialGradient><linearGradient id="__ID__c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7fb"/><stop offset="1" stop-color="#9cc2f8"/></linearGradient>',
    body: '<rect x="1.4" y="4.6" width="11" height="8" rx="1.3" fill="#dbe7fb"/><rect x="4.8" y="7.2" width="11" height="8" rx="1.3" fill="#9cc2f8"/><rect x="8.2" y="9.8" width="11" height="8" rx="1.3" fill="url(#__ID__a)"/><path d="M12.4 12.4l3.6 1.7-3.6 1.7z" fill="#fff"/><path d="M2.4 20.6h19.2" stroke="#9cc2f8" stroke-width="1.2" stroke-linecap="round"/><circle cx="6" cy="20.6" r="1.5" fill="#1a73e8"/>',
  },

  // a splat seen through a lens, with a few scattering free
  viewer: {
    defs: '<linearGradient id="__ID__a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d97f7"/><stop offset="1" stop-color="#12245b"/></linearGradient><radialGradient id="__ID__b" cx="0.38" cy="0.32" r="0.78"><stop offset="0" stop-color="#9cc2f8"/><stop offset="1" stop-color="#1a73e8"/></radialGradient><linearGradient id="__ID__c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7fb"/><stop offset="1" stop-color="#9cc2f8"/></linearGradient>',
    body: '<path d="M1.2 12S5.2 5.6 12 5.6 22.8 12 22.8 12 18.8 18.4 12 18.4 1.2 12 1.2 12Z" fill="#12245b"/><path d="M3.4 12S6.8 7.8 12 7.8s8.6 4.2 8.6 4.2-3.4 4.2-8.6 4.2S3.4 12 3.4 12Z" fill="url(#__ID__c)"/><ellipse cx="12" cy="12" rx="4.4" ry="2.64" transform="rotate(-20 12 12)" fill="url(#__ID__b)"/><circle cx="18.6" cy="6.6" r="1.5" fill="#4d97f7"/><circle cx="21.4" cy="4.4" r="0.9" fill="#9cc2f8"/>',
  },

  // the same splat rendered by two backends, compared
  parity: {
    defs: '<linearGradient id="__ID__a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4d97f7"/><stop offset="1" stop-color="#12245b"/></linearGradient><radialGradient id="__ID__b" cx="0.38" cy="0.32" r="0.78"><stop offset="0" stop-color="#9cc2f8"/><stop offset="1" stop-color="#1a73e8"/></radialGradient><linearGradient id="__ID__c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbe7fb"/><stop offset="1" stop-color="#9cc2f8"/></linearGradient>',
    body: '<rect x="1.4" y="4.6" width="8.6" height="14.8" rx="1.5" fill="url(#__ID__a)"/><rect x="14" y="4.6" width="8.6" height="14.8" rx="1.5" fill="url(#__ID__c)"/><ellipse cx="5.7" cy="12" rx="3" ry="1.80" transform="rotate(-20 5.7 12)" fill="#ffffff"/><ellipse cx="18.3" cy="12" rx="3" ry="1.80" transform="rotate(-20 18.3 12)" fill="#12245b"/><path d="M11.2 9.6h1.6M11.2 14.4h1.6" stroke="#4d97f7" stroke-width="1.5" stroke-linecap="round"/>',
  },
};

function websplatIconSvg(name, size) {
  const ic = WEBSPLAT_ICONS[name];
  if (!ic) return '';
  const s = size || 24;
  /* Gradient ids must be UNIQUE per instance. SVG resolves url(#id) against the
   * whole document, so five icons on the landing page sharing an id would all
   * paint with whichever gradient the browser found first — every icon coming
   * out the colour of the first one, with nothing in the console. Each call
   * stamps its own suffix. */
  const uid = 'ws' + (websplatIconSvg._n = (websplatIconSvg._n || 0) + 1) + '_';
  const defs = ic.defs.split('__ID__').join(uid);
  const body = ic.body.split('__ID__').join(uid);
  return `<svg class="wsicon" viewBox="0 0 24 24" width="${s}" height="${s}" ` +
         `aria-hidden="true"><defs>${defs}</defs>${body}</svg>`;
}

if (typeof document !== 'undefined') {
  const fill = () => {
    for (const el of document.querySelectorAll('[data-icon]')) {
      if (el.firstElementChild) continue;             // already filled
      el.innerHTML = websplatIconSvg(el.dataset.icon, +el.dataset.iconSize || 24);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
  else fill();
}

if (typeof window !== 'undefined') { window.WEBSPLAT_ICONS = WEBSPLAT_ICONS; window.websplatIconSvg = websplatIconSvg; }
if (typeof module !== 'undefined' && module.exports) module.exports = { WEBSPLAT_ICONS, websplatIconSvg };
