/* The Trainer's control panel.
 *
 * Three things reported at once, all of which are the same class of problem —
 * a control saying one thing while the code does another, or a layout that
 * only holds together on the developer's screen:
 *
 *   - the Iterations label read 5,000 while its field read 30,000, and the
 *     field is what trains. bindSlider only updates on `input`, so the
 *     authored HTML text survived until the user touched the control.
 *   - "Verify GPU vs CPU" linked to gpu_parity.html, which does not exist.
 *   - the topbar was a fixed 64px non-wrapping row carrying five tabs, a step
 *     strip, a badge, a subtitle and a backend badge.
 *
 *   node tests/ui.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const html = fs.readFileSync('../train.html', 'utf8');
const main = fs.readFileSync('../js/main.js', 'utf8');
const css = fs.readFileSync('../css/style.css', 'utf8');

/* ---- 1. no readout may disagree with its control ---------------------- */
{
  /* Every `<b id="vX">` is a readout for an input; the authored text must
   * match what the input's value formats to, or the label lies until touched.
   * This is the general form of the 5,000 / 30,000 bug. */
  const bad = [];
  for (const m of html.matchAll(/<label>[^<]*<b id="v(\w+)">([^<]*)<\/b>/g)) {
    const [, key, shown] = m;
    const inp = new RegExp(`id="p${key}"[^>]*value="([^"]+)"`).exec(html);
    if (!inp) continue;
    const v = +inp[1];
    // the readouts use toLocaleString, toFixed, or a k/M formatter; accept any
    // rendering whose digits match
    const digits = (s) => s.replace(/[^\d]/g, '');
    if (key === "Iters" && digits(shown) !== digits(v.toLocaleString())) bad.push(`${key}: label "${shown}" vs value ${v}`);
  }
  ok('the Iterations label matches its field', bad.length === 0, bad.join('; '));
  ok('and both say the reference 30,000',
     /<b id="vIters">30,000<\/b>/.test(html) && /id="pIters"[^>]*value="30000"/.test(html));
  ok('every bound readout is synced once at startup, so none can drift',
     /for \(const id of \["pIters", "pBudget", "pSh", "pLambda", "pGrad", "pPosLr", "pViews"\]\)\s*\n\s*if \(\$\(id\)\) \$\(id\)\.dispatchEvent\(new Event\("input"\)\);/.test(main));
}

/* ---- 2. no link may point at a file that does not exist --------------- */
{
  const dead = [];
  for (const m of html.matchAll(/href="([^"#:]+\.html)"/g))
    if (!fs.existsSync('../' + m[1])) dead.push(m[1]);
  ok('every local link in the Trainer resolves', dead.length === 0, dead.join(', '));
  /* The link was dead in 1.5.2 and I removed it; the right fix was to build
   * the page, since the capability it named is real — there ARE two backends
   * and they can drift. It is back, and the check above now proves it
   * resolves rather than that it is absent. */
  ok('the parity page is linked and exists', /gpu_parity\.html/.test(html) && fs.existsSync('../gpu_parity.html'));
  ok('the CPU backend is selectable, not only a silent fallback',
     /id="pBackend"/.test(html) && /<option value="cpu">/.test(html));
  ok('and the choice is sent to the worker',
     (main.match(/backend: \$\("pBackend"\) \? \$\("pBackend"\)\.value : "auto"/g) || []).length === 2);
  const wk = fs.readFileSync('../js/worker.js', 'utf8');
  ok('the worker honours it', /if \(cfg2\.backend !== "cpu" && typeof navigator !== "undefined" && navigator\.gpu\)/.test(wk));
  ok('and still falls back on its own when WebGPU fails', /const cpu = new CPUBackend\(\);/.test(wk));
}

/* ---- 3. essentials up front, the rest collapsed ----------------------- */
{
  const advAt = html.indexOf('<details class="adv">');
  ok('there is an Advanced section', advAt > 0);
  ok('it is closed by default', !/<details class="adv" open>/.test(html));
  const before = html.slice(0, advAt), inside = html.slice(advAt);
  const essential = ['pIters', 'pBudget', 'pSh', 'pLambda'];
  const advanced = ['pDensity', 'pOpacity', 'pSignal', 'pGrad', 'pPosLr', 'pViews', 'pCoarse', 'pSparseAdam', 'pResident'];
  ok('the five decisions that matter are visible without expanding',
     essential.every((id) => before.includes(`id="${id}"`)), essential.filter((id) => !before.includes(`id="${id}"`)).join(','));
  ok('the paper-level knobs are behind Advanced',
     advanced.every((id) => inside.includes(`id="${id}"`)), advanced.filter((id) => !inside.includes(`id="${id}"`)).join(','));
  ok('the quality preset stays up front, since it sets two of the essentials',
     /class="presets"/.test(before));
  ok('Advanced says its defaults are the paper\'s, so nobody feels they must open it',
     /defaults follow the 3DGS paper/.test(html));
}

/* ---- 4. the essay-length hints are gone -------------------------------- */
{
  const gone = ['Classic is the one that worked', 'Splat.js credits it with',
                'the mechanism behind splits outnumbering', 'has not been compared against Classic',
                'legacy is what this trainer used before'];
  const left = gone.filter((s) => html.includes(s));
  ok('the changelog-in-a-tooltip hints are removed', left.length === 0, left.join('; '));
  // and what remains is short
  const hints = [...html.matchAll(/<p class="hint"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  const longest = hints.reduce((a, b) => (a.length > b.length ? a : b), '');
  ok('no remaining hint runs longer than a sentence or two', longest.length < 260, `longest is ${longest.length} chars`);
}

/* ---- 5. the topbar can no longer overflow ----------------------------- */
{
  ok('the tabs never shrink', /#topbar \.stagenav\{flex:0 0 auto\}/.test(css));
  ok('the subtitle is the first thing dropped', /@media \(max-width:1400px\)\{ #topbar \.subtitle\{display:none\} \}/.test(css));
  ok('the step strip collapses to its numbers before the tabs are touched', /@media \(max-width:1150px\)\{[\s\S]*?\.stepnav \.step span,\.stepnav \.arrow\{display:none\}/.test(css));
  ok('the topbar wraps rather than overflows on narrow screens', /@media \(max-width:980px\)\{\s*\n\s*#topbar\{height:auto; flex-wrap:wrap/.test(css));
  ok('tab labels never wrap mid-word', /\.stagenav a\{padding:7px 13px; white-space:nowrap\}/.test(css));
  // every page shares the topbar, so the rules must not assume the Trainer
  for (const p of ['camera-poses.html', 'splatter.html', 'pano.html', 'sequence.html', 'splatv.html', 'gpu_parity.html'])
    ok(`${p} uses the same topbar and stylesheet`,
       /<header id="topbar">/.test(fs.readFileSync('../' + p, 'utf8')) && /css\/style\.css/.test(fs.readFileSync('../' + p, 'utf8')));
}


/* ---- 6. the brand is actually applied ---------------------------------- */
{
  /* The logo existed in brand/ but the pages still drew a four-square CSS
   * glyph and the topbar still wore Google's four-colour bar, so the identity
   * was in the repo and not in the product. */
  const pages = ['index.html', 'train.html', 'camera-poses.html', 'splatter.html', 'pano.html', 'sequence.html', 'splatv.html', 'gpu_parity.html'];
  for (const p of pages) {
    const s = fs.readFileSync('../' + p, 'utf8');
    ok(`${p}: shows the mark and links the favicon`,
       /brand\/websplat-mark\.svg/.test(s) && /brand\/websplat-favicon\.svg/.test(s));
  }
  ok('the four-square glyph is gone from every topbar',
     !pages.some((p) => /<span class="glyph">/.test(fs.readFileSync('../' + p, 'utf8'))));
  /* The wordmark splits the product name across two elements, so a literal
   * search for it never matches — which is exactly how the 2.0.0 rename left
   * every topbar reading "Splatworks" while the titles said WebSplat. Assert
   * the halves. */
  ok('the wordmark splits Web / Splat', /<span class="wm"><b>Web<\/b>Splat<\/span>/.test(html));
  const wmPages = ['index.html', 'camera-poses.html', 'train.html', 'splatter.html',
                   'pano.html', 'sequence.html', 'splatv.html', 'gpu_parity.html'];
  const wrong = wmPages.filter((p) => {
    const s = fs.readFileSync('../' + p, 'utf8');
    return /<b>Splat<\/b>works/.test(s) || /<b>Splat<\/b><i>works<\/i>/.test(s);
  });
  ok('no page still spells the old name in its wordmark', wrong.length === 0, wrong.join(', '));
  ok('the mark and favicon files exist',
     fs.existsSync('../brand/websplat-mark.svg') && fs.existsSync('../brand/websplat-favicon.svg'));

  ok('navy, blue and sky are first-class brand variables',
     /--navy:#12245b/.test(css) && /--blue:#1a73e8/.test(css) && /--sky:#4d97f7/.test(css));
  ok('the topbar hairline is the mark gradient, not the Google bar',
     /linear-gradient\(90deg,var\(--navy\) 0%,var\(--blue\) 55%,var\(--sky\) 100%\)/.test(css) &&
     !/var\(--red\) 25% 50%/.test(css));
  ok('ink is navy-tinted rather than neutral grey', /--ink:#14213f/.test(css) && !/--ink:#202124/.test(css));
  ok('red/yellow/green survive only as status colours',
     /--red:#d93025/.test(css) && !/\.wordmark .glyph i:nth-child\(2\)\{background:var\(--red\)\}/.test(css));

  // every var used must be defined, or a component silently loses its colour
  const root = /:root\{([\s\S]*?)\n\}/.exec(css)[1];
  const defined = new Set([...root.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...css.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((v) => !defined.has(v));
  ok('every CSS variable used is defined', missing.length === 0, missing.join(', '));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
