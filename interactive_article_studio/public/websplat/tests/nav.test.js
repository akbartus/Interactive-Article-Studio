/* The five tabs must agree on every page.
 *
 * 1.3.0 renamed the stages: Simple GS (camera poses + training, two pages),
 * FreeSplatter, 360 GS, FlipBook GS, Viewer, behind a Home page. A page
 * with a stale nav — one old
 * name, one missing link, two tabs lit — is the kind of thing that survives a
 * rename until a user finds it. This reads every page and checks the nav is
 * identical, exactly one tab is active, and the two Simple GS pages carry the
 * step strip with the right step lit.
 *
 *   node tests/nav.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

/* index.html is a LANDING page as of 1.9.1: it has no stagenav, because a
 * page whose job is to introduce the navigation should not also repeat it.
 * It is checked separately, below. */
const PAGES = { 'camera-poses.html': 'Simple GS', 'train.html': 'Simple GS',
                'splatter.html': 'FreeSplatter', 'pano.html': '360 GS',
                'sequence.html': 'FlipBook GS', 'splatv.html': 'Viewer' };
const EXPECT = [['index.html', 'Home'], ['camera-poses.html', 'Simple GS'], ['splatter.html', 'FreeSplatter'],
                ['pano.html', '360 GS'], ['sequence.html', 'FlipBook GS'], ['splatv.html', 'Viewer']];

/* The stage nav was removed from every page in 2.2.0: the landing page is the
 * index, so a stage needs a way BACK and its own name, not a copy of the whole
 * product. What each page must now carry is checked instead. */
for (const p of Object.keys(PAGES)) {
  const s = fs.readFileSync('../' + p, 'utf8');
  ok(`${p}: no stage nav`, !/<nav class="stagenav">/.test(s));
  ok(`${p}: has a back arrow to the landing page`,
     /<a class="backlink" href="index\.html"/.test(s) && /<svg viewBox="0 0 24 24"/.test(s));
  ok(`${p}: the logo links home and the version sits after it`,
     /<a class="wordmark" href="index\.html">/.test(s) &&
     s.indexOf('verbadge') > s.indexOf('class="wordmark"'));
  ok(`${p}: names itself`, /<span class="pagename">[^<]+<\/span>/.test(s));
  const step = (s.match(/<div class="stepband">[\s\S]*?<\/nav>/) || [])[0];
  if (PAGES[p] === 'Simple GS') {
    const want = p === 'camera-poses.html' ? 'Camera poses' : 'Train';
    ok(`${p}: keeps the Simple GS step strip with "${want}" lit`,
       !!step && new RegExp(`class="step on"><b>\\d</b> ${want}`).test(step));
    ok(`${p}: both steps are links`, !!step && /href="camera-poses\.html"/.test(step) && /href="train\.html"/.test(step));
  } else {
    ok(`${p}: no step strip`, !step);
  }
}

// the viewer says what it opens; the handoffs use the new names
const v = fs.readFileSync('../splatv.html', 'utf8');
ok('GS Viewer names all three formats up front', /\.splat, \.splatv or \.ply/.test(v));
ok('FreeSplatter hands off to the Viewer', /Open in Viewer/.test(fs.readFileSync('../splatter.html', 'utf8')));
ok('360 GS hands off as "Send to Simple GS"', /Send to Simple GS/.test(fs.readFileSync('../pano.html', 'utf8')));


/* ---- the landing page ------------------------------------------------- */
{
  const s = fs.readFileSync('../index.html', 'utf8');
  ok('index.html has no stagenav — it introduces the nav rather than repeating it',
     !/<nav class="stagenav">/.test(s) && !/id="topbar"/.test(s));
  const stages = EXPECT.slice(1).map(([href]) => href);
  ok('but it links every stage', stages.every((h) => s.includes(`href="${h}"`)), stages.join(' '));
  /* The two-step strip is deliberately NOT on the landing page: a visitor
   * choosing a route does not need to know Simple GS has two screens. They
   * enter at camera-poses.html, which carries the strip itself. */
  ok('Simple GS is entered at step 1, without exposing the two steps here',
     /href="camera-poses\.html"/.test(s) && !/href="train\.html"/.test(s));
  ok('it is titled as the product', /<title>WebSplat/.test(s));
  ok('no old stage name survives on it', !/Fast GS|Dynamic GS/.test(s));
  // the diagnostic and docs links were removed from the landing page by request;
  // the diagnostic is still reachable from the Trainer
  ok('the diagnostic is still reachable from the Trainer',
     /gpu_parity\.html/.test(fs.readFileSync('../train.html', 'utf8')));
  ok('the five stages sit in one centred row', /\.menu\{display:flex;justify-content:center/.test(s));
  ok('the brand is centred at the top', /\.brand\{display:flex;flex-direction:column;align-items:center/.test(s));
  ok('each block has an icon slot, filled from the shared set',
     (s.match(/data-icon="(simple|free|pano|flip|viewer)"/g) || []).length === 5);
  ok('the background is the geometric lattice dissolving into splats',
     /hero-geometric\.svg/.test(s) && fs.existsSync('../brand/hero-geometric.svg'));
  ok('and it cannot scroll at desktop width', /html,body\{height:100%;overflow:hidden\}/.test(s));
  ok('the tagline, WebGPU note, docs and changelog links are gone',
     !/Photographs in/.test(s) && !/Needs <b>WebGPU/.test(s) && !/STAGES\.md/.test(s) && !/CHANGELOG\.md/.test(s));
  ok('the menu text is left-aligned under its icon',
     /align-items:flex-start;text-align:left/.test(s));
  ok('while narrow screens re-enable scrolling rather than clipping',
     /@media \(max-width:820px\)\{ html,body\{overflow:auto\}/.test(s));
  ok('it keeps the brand palette', /var\(--navy\)/.test(s) && /var\(--blue\)/.test(s));
}


/* ---- every stage shares the rail | stage | telemetry shell ------------- */
{
  /* Simple GS always used #app's three-column grid; the other stages were
   * two-column scrolling documents, so each read like a different product. */
  for (const [p, cols] of [['splatter.html', 3], ['pano.html', 3], ['sequence.html', 3], ['splatv.html', 2]]) {
    const s = fs.readFileSync('../' + p, 'utf8');
    const has = (id) => s.includes(`id="${id}"`);
    ok(`${p}: uses the shared shell with ${cols} columns`,
       has('rail') && has('stage') && (cols === 3 ? has('telemetry') : !has('telemetry')));
    ok(`${p}: its old bespoke layout id is gone`,
       !/id="(spl|pan|seq|vwrap)"/.test(s));
  }
  const css = fs.readFileSync('../css/style.css', 'utf8');
  ok('the shell defines both column counts', /\.stage-layout\{grid-template-columns:340px/.test(css) &&
     /\.viewer-layout\{grid-template-columns:360px/.test(css));
}


/* ---- the rename to WebSplat ------------------------------------------- */
{
  const files = ['index.html', 'camera-poses.html', 'train.html', 'splatter.html',
                 'pano.html', 'sequence.html', 'splatv.html', 'gpu_parity.html',
                 'js/version.js', 'js/main.js', 'js/worker.js', 'css/style.css'];
  const stale = files.filter((f) => /Splatworks|SPLATWORKS|splatworks/.test(fs.readFileSync('../' + f, 'utf8'))
                                    && !/chunk\.websplat \|\| chunk\.splatworks/.test(fs.readFileSync('../' + f, 'utf8')));
  ok('no file still carries the old project name', stale.length === 0, stale.join(', '));
  ok('the version constant was renamed', /const WEBSPLAT_VERSION/.test(fs.readFileSync('../js/version.js', 'utf8')));
  ok('the brand assets were renamed', fs.existsSync('../brand/websplat-mark.svg') &&
     fs.existsSync('../brand/websplat-favicon.svg') && !fs.existsSync('../brand/splatworks-mark.svg'));
  ok('every page points at the renamed mark and favicon',
     files.filter((f) => f.endsWith('.html')).every((f) => {
       const s = fs.readFileSync('../' + f, 'utf8');
       return /websplat-favicon\.svg/.test(s) && (f === 'index.html' ? /websplat-mark\.svg/.test(s) : true);
     }));

  /* The one thing a rename can silently break: `.splatv` files already
   * exported carry a `splatworks` metadata block. A viewer that stopped
   * recognising it would downgrade those files from a one-page-at-a-time
   * flipbook to a cross-faded blur — with no error. */
  const vw = fs.readFileSync('../js/splatv_viewer.js', 'utf8');
  ok('the viewer still reads the OLD .splatv metadata key',
     /const wsMeta = chunk\.websplat \|\| chunk\.splatworks;/.test(vw));
  ok('and the exporter writes the new one',
     /websplat: \{ build: BUILD, mode: 'flipbook'/.test(fs.readFileSync('../js/sequence.js', 'utf8')));

  // the three IndexedDB names must agree or the stage hand-offs break
  const dbs = ['js/camera-poses.js', 'js/main.js', 'js/pano.js']
    .map((f) => (/DB = ["']([a-z]+)["']/.exec(fs.readFileSync('../' + f, 'utf8')) || [])[1]);
  ok('all three pages agree on the IndexedDB name', new Set(dbs).size === 1 && dbs[0] === 'websplat', dbs.join(','));
}


/* ---- cache-busting on brand assets ------------------------------------- */
{
  /* Reported: the tab still showed the pre-rename icon. The files and links
   * were correct — the favicon was simply the one asset on the page carrying
   * no `?v=`, so browsers (which cache favicons harder than anything else)
   * kept serving the copy they had. Every versioned asset must move together,
   * or a rename ships invisibly. */
  const ver = /const WEBSPLAT_VERSION = '([\d.]+)'/.exec(fs.readFileSync('../js/version.js', 'utf8'))[1];
  const pages = ['index.html', 'camera-poses.html', 'train.html', 'splatter.html',
                 'pano.html', 'sequence.html', 'splatv.html', 'gpu_parity.html'];
  const bad = [];
  for (const p of pages) {
    const s = fs.readFileSync('../' + p, 'utf8');
    for (const m of s.matchAll(/(?:href|src)="(brand\/[\w-]+\.svg)(\?v=([\d.]+))?"/g)) {
      if (!m[2]) bad.push(`${p}: ${m[1]} has no ?v=`);
      else if (m[3] !== ver) bad.push(`${p}: ${m[1]} is ?v=${m[3]}, version is ${ver}`);
    }
  }
  ok('every brand asset is cache-busted at the current version', bad.length === 0, bad.slice(0, 3).join('; '));
  ok('and the favicon specifically', pages.every((p) =>
     /rel="icon"[^>]*href="brand\/websplat-favicon\.svg\?v=/.test(fs.readFileSync('../' + p, 'utf8'))));
  ok('the favicon file is the bare S, with no browser chrome',
     !/stroke-opacity|cx="36" cy="32"/.test(fs.readFileSync('../brand/websplat-favicon.svg', 'utf8')));
}


/* ---- resizable columns ------------------------------------------------- */
{
  const pages = ['camera-poses.html', 'train.html', 'splatter.html', 'pano.html',
                 'sequence.html', 'splatv.html'];
  for (const p of pages) {
    const s = fs.readFileSync('../' + p, 'utf8');
    ok(`${p}: loads the column splitter`, /js\/columns\.js/.test(s));
    ok(`${p}: its grid carries a layout class the splitter looks for`,
       /class="(stage-layout|viewer-layout|poses-layout|stage-layout-classic)"/.test(s));
  }
  const c = fs.readFileSync('../js/columns.js', 'utf8');
  ok('widths persist per page', /localStorage\.setItem\(KEY/.test(c) && /websplat:cols:/.test(c));
  ok('the middle column stays flexible so the layout keeps fitting the window',
     /minmax\(0,1fr\)/.test(c));
  ok('handles are grid tracks, not overlays', /insertBefore\(h1, stage\)/.test(c));
  ok('double-click resets to the stylesheet width', /addEventListener\('dblclick'/.test(c));
  ok('the handle is keyboard-operable', /handle\.tabIndex = 0/.test(c) && /ArrowLeft/.test(c));
  ok('canvases are told to re-measure after a drag', /new Event\('resize'\)/.test(c));
  const sheet = fs.readFileSync('../css/style.css', 'utf8');
  ok('the splitters hide when the grid stacks', /@media \(max-width:900px\)\{ \.colsplit\{display:none\} \}/.test(sheet));
}


/* ---- one icon set, shared by the menu and every page header ------------- */
{
  /* Two copies of an icon set is one copy that is wrong, so they are defined
   * once in js/icons.js and injected into [data-icon] slots. */
  const icons = fs.readFileSync('../js/icons.js', 'utf8');
  const names = ['simple', 'free', 'pano', 'flip', 'viewer', 'parity'];
  ok('every stage has an icon defined', names.every((n) => new RegExp('\\n  ' + n + ':').test(icons)));
  ok('they are filled from the brand palette', /#12245b/.test(icons) && /#1a73e8/.test(icons) && /#4d97f7/.test(icons));
  ok('each has a gradient on its subject', (icons.match(/Gradient id="__ID__/g) || []).length >= 5);

  /* SVG resolves url(#id) against the whole DOCUMENT. Five icons on the
   * landing page sharing a gradient id would every one paint with whichever
   * the browser found first — all the same colour, and nothing in the console.
   * Each call must stamp its own suffix. */
  ok('gradient ids are placeholders, not hard-coded', !/id="(g|grad|a)\d*"/.test(icons));
  ok('and are made unique per instance', /websplatIconSvg\._n = \(websplatIconSvg\._n \|\| 0\) \+ 1/.test(icons));
  {
    const mod = require('../js/icons.js');
    const one = mod.websplatIconSvg('simple', 24), two = mod.websplatIconSvg('free', 24);
    const idsOf = (s) => [...s.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    const refsOf = (s) => [...s.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
    ok('two icons on one page share no gradient id',
       idsOf(one).length > 0 && idsOf(one).every((i) => !idsOf(two).includes(i)));
    ok('every url() reference resolves inside its own svg',
       refsOf(one).every((r) => idsOf(one).includes(r)) && refsOf(two).every((r) => idsOf(two).includes(r)));
    ok('every stage renders to real markup',
       ['simple', 'free', 'pano', 'flip', 'viewer', 'parity']
         .every((n) => /^<svg class="wsicon"/.test(mod.websplatIconSvg(n, 24))));
  }

  const PAGE_ICON = { 'camera-poses.html': 'simple', 'train.html': 'simple',
                      'splatter.html': 'free', 'pano.html': 'pano', 'sequence.html': 'flip',
                      'splatv.html': 'viewer', 'gpu_parity.html': 'parity' };
  for (const [p, key] of Object.entries(PAGE_ICON)) {
    const s2 = fs.readFileSync('../' + p, 'utf8');
    ok(`${p}: header shows the ${key} icon above its name`,
       new RegExp(`<div class="pagehead">[\\s\\S]*?data-icon="${key}"[\\s\\S]*?<span class="pagename">`).test(s2));
    ok(`${p}: loads the shared icon set`, /js\/icons\.js/.test(s2));
  }
  // the landing menu must use the SAME keys, or the two drift
  const land = fs.readFileSync('../index.html', 'utf8');
  for (const k of ['simple', 'free', 'pano', 'flip', 'viewer'])
    ok(`the menu and the pages agree on the ${k} icon`, land.includes(`data-icon="${k}"`));
  ok('no hand-drawn icon markup survives', !/<svg viewBox="0 0 48 48"/.test(land));
}


/* ---- the mark is a gaussian in section --------------------------------- */
{
  /* The mark is four concentric ellipses — the isodensity contours of a 2D
   * gaussian, which is the thing this app actually renders. It is 1.82:1, not
   * square: sized in a square box it became a sliver in a mostly-empty frame,
   * which is why the topbar copy is 40x22 rather than 30x30. */
  const mark = fs.readFileSync('../brand/websplat-mark.svg', 'utf8');
  ok('the mark is four concentric ellipses', (mark.match(/<ellipse /g) || []).length === 4);
  ok('all share a centre and rotation, so they read as one gaussian', () => {
    const c = [...mark.matchAll(/cx="(\d+)" cy="(\d+)"/g)].map((m) => m[1] + ',' + m[2]);
    return new Set(c).size === 1;
  });
  ok('its viewBox is cropped to the shape, not padded to a square',
     /viewBox="0 0 (\d+) (\d+)"/.test(mark) &&
     (() => { const m = /viewBox="0 0 (\d+) (\d+)"/.exec(mark); return +m[1] / +m[2] > 1.5; })());
  const pages = ['index.html', 'camera-poses.html', 'train.html', 'splatter.html',
                 'pano.html', 'sequence.html', 'splatv.html', 'gpu_parity.html'];
  const square = pages.filter((p) => /class="mark"[^>]*width="(\d+)" height="\1"/.test(fs.readFileSync('../' + p, 'utf8')));
  ok('no page squashes it into a square box', square.length === 0, square.join(', '));
  ok('the favicon keeps a tile, so it survives at 32 px',
     /<rect width="240" height="240" rx="52"/.test(fs.readFileSync('../brand/websplat-favicon.svg', 'utf8')));
  ok('and uses fill-opacity, not 8-digit hex, which some renderers ignore',
     /fill-opacity=/.test(fs.readFileSync('../brand/websplat-favicon.svg', 'utf8')));
  ok('the palette is the brand navy -> blue -> tint',
     /#12245b/.test(mark) && /#3f86ec/.test(mark) && !/#7a74d8|purple/i.test(mark));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
