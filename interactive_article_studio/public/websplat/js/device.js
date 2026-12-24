/* =====================================================================
 *  WebSplat — what kind of machine is this, and how much can it hold?
 *
 *  Loaded as a plain script by every page, alongside version.js. Three
 *  questions, answered once:
 *
 *  1. Can WebGPU exist here at all?  It only exists in a SECURE CONTEXT —
 *     https://, or http://localhost. The first thing anyone does to try this
 *     on a phone is open http://192.168.x.x:5500 from their laptop's server,
 *     and on that URL navigator.gpu is simply undefined, with no message.
 *     That is the single most likely reason "it doesn't work on my phone",
 *     and it is not a bug in the app.
 *
 *  2. Is this a phone-class device?  Not for cosmetics — for the ceiling.
 *
 *  3. How many gaussians can it hold?  The Trainer keeps ~720 B/gaussian on
 *     the CPU (the model plus Adam's two moments) and ~1.7 KB more on the GPU
 *     at its 1.5x growth capacity: about 2.5 KB all-in. iOS Safari kills a
 *     tab somewhere around 1–1.5 GB with no warning and no error; a 200k
 *     model is 500 MB, and the 1M "Showcase" preset is 2.5 GB. The device
 *     limits the 1.2.1 clamp reads are about what a single BINDING may be,
 *     which a phone reaches long after it has run out of memory. So the
 *     budget below is a memory ceiling, applied on top of the binding one.
 * ===================================================================== */
'use strict';

const BYTES_PER_GAUSSIAN = 2560;   // CPU model + Adam + GPU buffers at 1.5x cap, rounded up

function isSecureForWebGPU() {
  if (typeof window === 'undefined') return true;
  return !!window.isSecureContext;
}

/* Why WebGPU is unavailable, in words the person can act on. null = fine. */
function secureContextProblem() {
  if (typeof window === 'undefined' || window.isSecureContext) return null;
  const host = location.hostname || 'this address';
  return `WebGPU only exists on a secure page, and ${location.protocol}//${host} is not one. ` +
    `Open the app over https:// (any static server with a certificate — e.g. "npx serve --ssl-cert cert.pem --ssl-key key.pem", ` +
    `or Caddy, which makes one for you), or over http://localhost on the same machine. ` +
    `Plain http:// over the network — the usual way to reach a laptop from a phone — will never have navigator.gpu.`;
}

/* Phone-class: coarse pointer AND a small screen, or an Apple mobile UA.
 * Deliberately conservative — a touchscreen laptop is not a phone. */
function isMobileClass() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const appleMobile = /iPhone|iPad|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);   // iPadOS reports as Mac
  const android = /Android/.test(ua) && /Mobile/.test(ua);
  const coarseSmall = typeof matchMedia === 'function' &&
    matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 900;
  return appleMobile || android || coarseSmall;
}

/* Memory the trainer may spend on gaussians, in MB. Chrome exposes
 * navigator.deviceMemory (in GB, capped at 8); Safari exposes nothing, so a
 * phone gets a fixed, conservative figure. */
function memoryBudgetMB() {
  if (isMobileClass()) return 320;                       // ~130k gaussians; leaves room for images + the page
  const gb = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 0;
  if (gb) return Math.round(gb * 1024 * 0.35);           // 8 GB -> 2.8 GB -> ~1.1M gaussians
  return 2048;                                           // unknown desktop: ~800k
}

function gaussianCeiling(budgetMB = memoryBudgetMB()) {
  return Math.floor(budgetMB * 1048576 / BYTES_PER_GAUSSIAN);
}

function describeDevice() {
  const mobile = isMobileClass();
  const mb = memoryBudgetMB();
  return {
    mobile,
    memoryBudgetMB: mb,
    gaussianCeiling: gaussianCeiling(mb),
    secure: isSecureForWebGPU(),
    label: mobile ? 'phone/tablet' : 'desktop',
  };
}

/* Every page gets the secure-context banner for free: if there is an
 * element with data-secure-banner, fill it; otherwise create one at the top
 * of <main>. Nothing happens on a secure page. */
if (typeof document !== 'undefined') {
  const show = () => {
    const msg = secureContextProblem();
    if (!msg) return;
    let el = document.querySelector('[data-secure-banner]');
    if (!el) {
      el = document.createElement('div');
      el.setAttribute('data-secure-banner', '');
      el.style.cssText = 'margin:12px 16px 0;padding:10px 14px;border-radius:8px;font-size:13px;' +
        'background:#fce8e6;color:#a50e0e;border:1px solid #f5c2c0;max-width:1320px;line-height:1.5';
      const main = document.querySelector('main') || document.body;
      main.parentNode.insertBefore(el, main);
    }
    el.textContent = msg;
    el.hidden = false;
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
}

if (typeof window !== 'undefined')
  window.SplatDevice = { BYTES_PER_GAUSSIAN, isSecureForWebGPU, secureContextProblem, isMobileClass, memoryBudgetMB, gaussianCeiling, describeDevice };
if (typeof module !== 'undefined' && module.exports)
  module.exports = { BYTES_PER_GAUSSIAN, isSecureForWebGPU, secureContextProblem, isMobileClass, memoryBudgetMB, gaussianCeiling, describeDevice };
