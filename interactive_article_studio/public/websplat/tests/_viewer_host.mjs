/* Stubbed page for tests/viewer.test.mjs: a fake DOM and WebGL2 context just
 * complete enough for js/splatv_viewer.js to evaluate and run main() through
 * its first frames. Errors main() writes into the #message element are
 * collected and reported. Not a test on its own — the .test file spawns it. */
// Evaluate splatv_viewer.js on a stubbed page and drive main() through its
// first frame. A missing declaration surfaces here as a ReferenceError.
const noop = () => {};
const gl = new Proxy({}, { get: (t, k) => k === 'getShaderParameter' || k === 'getProgramParameter' ? () => true
  : k === 'getUniformLocation' || k === 'getAttribLocation' ? () => 0 : k === 'getError' ? () => 0
  : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 1 : noop });
const writes = [];
const el = (extra = {}) => new Proxy({ style: {}, classList: { add: noop, remove: noop, toggle: noop }, clientWidth: 800, clientHeight: 450, width: 800, height: 450, ...extra },
  { get: (t, k) => k in t ? t[k] : (k === 'getContext' ? () => gl : (k === 'addEventListener' || k === 'removeEventListener' || k === 'observe') ? noop : k === 'innerText' || k === 'textContent' ? '' : undefined), set: (t, k, v) => { if (k === 'innerText' || k === 'textContent') writes.push(String(v)); t[k] = v; return true; } });
globalThis.document = { getElementById: () => el(), querySelector: () => el(), querySelectorAll: () => [], addEventListener: noop, createElement: () => el(), body: el(), activeElement: null, readyState: 'complete' };
globalThis.window = globalThis; globalThis.addEventListener = noop; globalThis.location = { search: '', hash: '', href: 'http://localhost/' };
Object.defineProperty(globalThis, 'navigator', { value: { gpu: { getPreferredCanvasFormat: () => 'rgba8unorm' }, getGamepads: () => [] }, configurable: true });
globalThis.ResizeObserver = class { observe() {} };
globalThis.Worker = class { constructor() {} postMessage() {} };
globalThis.URL = class { constructor(u) { this.href = String(u); } static createObjectURL() { return 'blob:x'; } };
globalThis.Blob = class { constructor() {} };
globalThis.fetch = async () => ({ status: 404 });
globalThis.sessionStorage = { getItem: () => null, removeItem: noop };
globalThis.devicePixelRatio = 1;
let frames = 0, err = null;
process.on('unhandledRejection', (e) => { err = err || e; });
globalThis.requestAnimationFrame = (fn) => { if (frames++ < 2) { try { fn(performance.now()); } catch (e) { err = err || e; } } };
try {
  await import(process.argv[2]);
  await new Promise((r) => setTimeout(r, 50));       // let main() reach its first frame
  if (err) throw err;
  const bad = writes.find((w) => /Error|error/.test(w));
  if (bad) throw new Error('page reported: ' + bad);
  console.log(`LOADED: main() ran ${frames} frame(s) without a ReferenceError`);
  process.exit(0);
} catch (e) {
  console.log('FAILED ' + (e.message || e));
  console.log((e.stack || '').split('\n').slice(0, 3).join('\n'));
  process.exit(1);
}
