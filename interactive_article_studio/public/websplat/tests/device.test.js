/* The phone ceiling and the secure-context guard.
 *
 * On a phone the limit that bites is memory, not any GPU binding: iOS Safari
 * kills a tab around 1–1.5 GB with no error, and at ~2.5 KB per gaussian the
 * 1M "Showcase" preset is 2.5 GB. So the budget is clamped by an estimated
 * memory budget on top of the device-binding clamp, and a phone starts at
 * Draft. Separately, WebGPU does not exist on http:// over the network, which
 * is how everyone first reaches a laptop from a phone; the page now says so.
 *
 *   node tests/device.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const D = require('../js/device.js');

/* ---- 1. the memory arithmetic ---------------------------------------- */
{
  ok('a phone budget of 320 MB holds ~130k gaussians', D.gaussianCeiling(320) > 120000 && D.gaussianCeiling(320) < 140000,
     `${D.gaussianCeiling(320).toLocaleString()}`);
  ok('the 1M Showcase preset would need ~2.5 GB', 1e6 * D.BYTES_PER_GAUSSIAN / 1048576 > 2400,
     `${(1e6 * D.BYTES_PER_GAUSSIAN / 1048576 / 1024).toFixed(2)} GB`);
  ok('a 200k default is half a gigabyte', Math.abs(200000 * D.BYTES_PER_GAUSSIAN / 1048576 - 488) < 5,
     `${(200000 * D.BYTES_PER_GAUSSIAN / 1048576).toFixed(0)} MB`);
  ok('an unknown desktop still gets a ceiling below the slider maximum',
     D.gaussianCeiling(2048) < 2000000 && D.gaussianCeiling(2048) > 500000, `${D.gaussianCeiling(2048).toLocaleString()}`);
}

/* ---- 2. classification with fake navigators -------------------------- */
{
  const src = fs.readFileSync('../js/device.js', 'utf8');
  const run = (nav, scr, mm) => {
    const g = { navigator: nav, screen: scr, matchMedia: mm, module: { exports: {} } };
    const fn = new Function('navigator', 'screen', 'matchMedia', 'module', 'window', 'document', 'location', src + '\nreturn { isMobileClass, memoryBudgetMB };');
    return fn(nav, scr, mm, g.module, undefined, undefined, undefined);
  };
  const noMM = () => ({ matches: false });
  const iphone = run({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Safari/605.1', platform: 'iPhone', maxTouchPoints: 5 }, { width: 393, height: 852 }, noMM);
  ok('an iPhone UA is phone-class', iphone.isMobileClass());
  ok('and gets the 320 MB budget', iphone.memoryBudgetMB() === 320);
  const ipad = run({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1', platform: 'MacIntel', maxTouchPoints: 5 }, { width: 1024, height: 1366 }, noMM);
  ok('iPadOS, which claims to be a Mac, is caught by its touch points', ipad.isMobileClass());
  const android = run({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/128 Mobile Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 5, deviceMemory: 8 }, { width: 412, height: 915 }, noMM);
  ok('Android phone is phone-class even with deviceMemory reported', android.isMobileClass() && android.memoryBudgetMB() === 320);
  const laptop = run({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128', platform: 'Win32', maxTouchPoints: 10, deviceMemory: 8 }, { width: 1920, height: 1080 }, (q) => ({ matches: q.includes('coarse') }));
  ok('a touchscreen laptop is NOT phone-class (coarse pointer but big screen)', !laptop.isMobileClass());
  ok('and gets 35% of its reported 8 GB', laptop.memoryBudgetMB() === Math.round(8 * 1024 * 0.35), `${laptop.memoryBudgetMB()} MB`);
  const desk = run({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1', platform: 'MacIntel', maxTouchPoints: 0 }, { width: 2560, height: 1440 }, noMM);
  ok('a desktop with nothing reported gets the 2 GB fallback', !desk.isMobileClass() && desk.memoryBudgetMB() === 2048);
}

/* ---- 3. the secure-context message ----------------------------------- */
{
  const src = fs.readFileSync('../js/device.js', 'utf8');
  const fn = new Function('window', 'location', 'navigator', 'document', 'module', src + '\nreturn secureContextProblem;');
  const insecure = fn({ isSecureContext: false }, { protocol: 'http:', hostname: '192.168.1.20' }, {}, undefined, { exports: {} });
  const msg = insecure();
  ok('an http:// LAN address gets an explanation', typeof msg === 'string' && msg.includes('192.168.1.20'));
  ok('the explanation names both fixes: https and localhost', /https:\/\//.test(msg) && /localhost/.test(msg));
  const secure = fn({ isSecureContext: true }, { protocol: 'https:', hostname: 'x' }, {}, undefined, { exports: {} });
  ok('a secure page gets nothing', secure() === null);
}

/* ---- 4. wiring --------------------------------------------------------- */
{
  const main = fs.readFileSync('../js/main.js', 'utf8');
  ok('the trainer clamps its ceiling by device memory', /Math\.min\(Math\.max\(50000, Math\.round\(target \* ceilMult\(\)\)\), deviceCeiling\(\)\)/.test(main));
  ok('a phone starts from the Draft preset at 5k iterations',
     /isMobileClass\(\)\) \{[^]*?\$\("pIters"\)\.value = "5000";[^]*?\$\("pBudget"\)\.value = String\(sliderFromBudget\(30000\)\)/.test(main));
  ok('the memory ceiling is explained in the schedule log', /memory ceiling: \$\{fmtBudget\(d\.gaussianCeiling\)\}/.test(main));
  /* index.html is a landing page since 1.10.0: it has no controls, so it has
   * nothing to size to the device and does not load device.js. */
  for (const p of ['train.html', 'camera-poses.html', 'splatter.html', 'pano.html', 'sequence.html', 'splatv.html'])
    ok(`${p} loads device.js`, /js\/device\.js/.test(fs.readFileSync('../' + p, 'utf8')));
  ok('the orbit canvas will not scroll the page under a finger', /#orbitCanvas\{touch-action:none\}/.test(fs.readFileSync('../css/style.css', 'utf8')));
  const pano = fs.readFileSync('../js/pano.js', 'utf8'), poses = fs.readFileSync('../js/camera-poses.js', 'utf8');
  ok('the 360 handoff stores bytes, not Blobs', /jpeg: await blob\.arrayBuffer\(\)/.test(pano) && !/faces\.push\(\{[^}]*\bblob\b[^}]*pano: i/.test(pano));
  ok('Poses reads the bytes back', /new File\(\[f\.jpeg \|\| f\.blob\]/.test(poses));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
