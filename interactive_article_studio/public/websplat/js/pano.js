/* =====================================================================
 *  WebSplat — 360 GS controller
 *
 *  Takes equirectangular panoramas, slices each into six overlapping pinhole
 *  faces (pano360.js), and hands the faces to the camera-poses step through the
 *  same IndexedDB channel Poses already uses to reach Simple GS.
 *
 *  From the pipeline's point of view nothing downstream changes: after this
 *  stage there are no panoramas, only ordinary photographs with an exactly
 *  known field of view.
 * ===================================================================== */
'use strict';

const $ = id => document.getElementById(id);
const P360 = window.Pano360;

const state = {
  panos: [],     // [{ name, bitmap, w, h }]
  sliced: [],    // [{ name, faces: [canvas x6], size, f, fovDeg }]
  fovDeg: 100,
};

/* ---------------------------------------------------------------- log */
const T0 = performance.now();
function log(msg, level) {
  const el = $('log');
  const t = ((performance.now() - T0) / 1000).toFixed(2).padStart(7, ' ');
  const tag = level === 'warn' ? ' ! ' : level === 'ok' ? ' + ' : '   ';
  if (el) { el.textContent += t + 's' + tag + msg + '\n'; el.scrollTop = el.scrollHeight; }
  (level === 'warn' ? console.warn : console.log)('[360]', msg);
}
const setStatus = (m, frac) => {
  $('statusLine').textContent = m;
  if (frac !== undefined) $('bar').firstElementChild.style.width = (frac * 100).toFixed(1) + '%';
};
function showError(msg) { const b = $('errBanner'); if (b) { b.textContent = msg; b.hidden = false; } log(msg, 'warn'); }
function hideError() { const b = $('errBanner'); if (b) b.hidden = true; }
const tick = () => new Promise(r => setTimeout(r, 0));
const MB = b => (b / 1048576).toFixed(1) + ' MB';

/* ------------------------------------------------------- 1. ingestion */
async function ingest(fileList) {
  const picked = Array.from(fileList);
  if (!picked.length) return;
  hideError();
  setStatus('Checking which files are panoramas…');
  log(`=== ${picked.length} file(s) selected ===`);

  /* Header probe first. Decoding every candidate just to measure it costs
   * seconds and hundreds of MB per pano; a folder of ordinary photos should
   * pay nothing to be told it contains none. */
  const panoFiles = [], rejected = [];
  for (const f of picked) {
    const dims = await P360.probeImageSize(f);
    if (!dims) { rejected.push([f.name, 'could not read the header']); continue; }
    if (!P360.isEquirect(dims.w, dims.h)) { rejected.push([f.name, `${dims.w}x${dims.h}, not 2:1`]); continue; }
    panoFiles.push({ file: f, w: dims.w, h: dims.h });
  }
  for (const [n, why] of rejected.slice(0, 8)) log(`  skipped ${n} — ${why}`);
  if (rejected.length > 8) log(`  …and ${rejected.length - 8} more skipped`);

  if (!panoFiles.length) {
    setStatus('No equirectangular panoramas found.');
    showError('None of those files is a 2:1 equirectangular panorama. ' +
      'Ordinary photographs go to the camera-poses step directly — this stage is only for 360 images.');
    return;
  }

  state.panos = [];
  state.sliced = [];
  for (let i = 0; i < panoFiles.length; i++) {
    const { file, w, h } = panoFiles[i];
    setStatus(`Decoding panorama ${i + 1} / ${panoFiles.length}…`, i / panoFiles.length);
    const bitmap = await createImageBitmap(file);
    state.panos.push({ name: file.name.replace(/\.[^.]+$/, ''), bitmap, w, h });
    await tick();
  }
  log(`${state.panos.length} panorama(s) ready`, 'ok');
  renderPanoStrip();
  updateFacts();
  $('sliceBtn').disabled = false;
  $('toPosesBtn').disabled = true;
  $('downloadBtn').disabled = true;
  setStatus(`${state.panos.length} panorama(s) ready. Slice them into faces.`, 1);
}

function renderPanoStrip() {
  const el = $('panoStrip'); el.innerHTML = '';
  for (const p of state.panos) {
    const c = document.createElement('canvas');
    c.width = 88; c.height = 44;
    c.getContext('2d').drawImage(p.bitmap, 0, 0, 88, 44);
    c.title = `${p.name} · ${p.w}x${p.h}`;
    el.appendChild(c);
  }
}

/* Face size: auto follows the pano, since a 90-degree face covers a quarter
 * of the pano width and anything beyond that is invented detail. */
function chosenFaceSize() {
  const sel = $('sizeSel').value;
  if (sel !== 'auto') return parseInt(sel, 10);
  const maxW = Math.max(...state.panos.map(p => p.w), 0);
  return maxW ? P360.faceSizeFor(maxW) : 512;
}

function updateFacts() {
  if (!state.panos.length) { $('factTable').hidden = true; return; }
  const size = chosenFaceSize();
  const fov = parseFloat($('fovRange').value);
  const f = P360.faceFocal(size, fov);
  const maxW = Math.max(...state.panos.map(p => p.w));
  const maxH = Math.max(...state.panos.map(p => p.h));
  $('factTable').hidden = false;
  $('fPanos').textContent = state.panos.length;
  $('fSrc').textContent = `${maxW}x${maxH}`;
  $('fFace').textContent = `${size}x${size}`;
  $('fFocal').textContent = `${f.toFixed(1)} px @ ${fov}°`;
  $('fViews').textContent = `${state.panos.length * 6}`;
}

/* ------------------------------------------------- 1b. synthetic demo */
/* Renders the demo room from six positions and feeds the results through the
 * SAME ingest path a real 360 photo takes — PNG-encoded, header-probed for
 * 2:1, decoded to a bitmap — so the demo exercises exactly the code a real
 * panorama would, not a shortcut around it. */
async function synthPanos() {
  const SY = window.PanoSynth;
  if (!SY) { showError('js/pano_synth.js did not load'); return; }
  hideError();
  $('synthBtn').disabled = true;
  const t0 = performance.now();
  try {
    // 2048 wide -> faceSizeFor() picks 512 px faces, the fast preset
    const W = 2048, H = 1024;
    const files = [];
    for (let i = 0; i < SY.DEMO_POSITIONS.length; i++) {
      const { pos, yaw } = SY.DEMO_POSITIONS[i];
      setStatus(`Rendering synthetic panorama ${i + 1} / ${SY.DEMO_POSITIONS.length}…`, i / SY.DEMO_POSITIONS.length);
      await tick();
      const t1 = performance.now();
      const rgba = SY.renderEquirect(pos, yaw, W, H);
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      cv.getContext('2d').putImageData(new ImageData(rgba, W, H), 0, 0);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      files.push(new File([blob], `demo_pano_${i}.png`, { type: 'image/png' }));
      log(`  rendered demo_pano_${i} at (${pos.map((v) => v.toFixed(1)).join(', ')}) yaw ${(yaw * 180 / Math.PI).toFixed(0)}° in ${((performance.now() - t1) / 1000).toFixed(2)}s`);
    }
    log(`synthetic room: ${files.length} panoramas in ${((performance.now() - t0) / 1000).toFixed(1)}s — a 6x3x5 m room, four boxes, one pillar`, 'ok');
    await ingest(files);
  } catch (e) {
    showError('Could not render the demo: ' + (e.message || e));
  } finally {
    $('synthBtn').disabled = false;
  }
}

/* ---------------------------------------------------------- 2. slice */
async function sliceAll() {
  if (!state.panos.length) return;
  hideError();
  $('sliceBtn').disabled = true;
  const t0 = performance.now();
  try {
    const size = chosenFaceSize();
    const fov = parseFloat($('fovRange').value);
    const f = P360.faceFocal(size, fov);
    state.fovDeg = fov;
    log(`=== slicing ${state.panos.length} pano(s) into ${size}px faces at ${fov}° ===`);
    log(`  focal ${f.toFixed(2)} px — exact by construction, not estimated`);

    state.sliced = [];
    for (let i = 0; i < state.panos.length; i++) {
      const p = state.panos[i];
      setStatus(`Slicing ${p.name} (${i + 1} / ${state.panos.length})…`, i / state.panos.length);
      await tick();
      const t1 = performance.now();
      const r = P360.sliceEquirect(p.bitmap, size, fov);
      state.sliced.push({ name: p.name, faces: r.faces, size: r.size, f: r.f, fovDeg: fov });
      log(`  ${p.name}: 6 faces in ${((performance.now() - t1) / 1000).toFixed(2)}s`);
      await tick();
    }

    const views = state.sliced.length * 6;
    log(`sliced ${state.sliced.length} pano(s) -> ${views} pinhole views in ` +
        `${((performance.now() - t0) / 1000).toFixed(1)}s`, 'ok');
    if (views > 300)
      log(`${views} views is a large set for SfM — expect the camera-poses step to take a while`, 'warn');

    fillPanoSelect();
    showFaces(0);
    $('toPosesBtn').disabled = false;
    $('downloadBtn').disabled = false;
    setStatus(`${views} views ready. Send them to Poses.`, 1);
  } catch (e) {
    showError('Slicing failed: ' + (e.message || e));
    setStatus('Slicing failed.');
  } finally {
    $('sliceBtn').disabled = false;
  }
}

function fillPanoSelect() {
  const sel = $('panoSel');
  sel.innerHTML = '';
  state.sliced.forEach((s, i) => {
    const o = document.createElement('option');
    o.value = String(i); o.textContent = s.name;
    sel.appendChild(o);
  });
  sel.disabled = state.sliced.length < 2;
}

function showFaces(idx) {
  const s = state.sliced[idx];
  const grid = $('faceGrid');
  grid.innerHTML = '';
  if (!s) return;
  s.faces.forEach((face, k) => {
    const fig = document.createElement('figure');
    const c = document.createElement('canvas');
    c.width = s.size; c.height = s.size;
    c.getContext('2d').drawImage(face, 0, 0);
    const cap = document.createElement('figcaption');
    cap.textContent = `${k} · ${P360.FACE_NAMES[k]}`;
    fig.appendChild(c); fig.appendChild(cap);
    grid.appendChild(fig);
  });
  $('faceInfo').textContent = `${s.size}x${s.size} · f ${s.f.toFixed(1)}px · ${s.fovDeg}°`;
}

/* ------------------------------------------------------- 3. handoff */
const DB = 'websplat', STORE = 'handoff', PANO_KEY = 'panoFaces';
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      // Poses/Trainer create this store too; whichever page runs first wins
      if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function savePanoFaces(payload) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(payload, PANO_KEY);
    tx.oncomplete = () => { db.close(); res(true); };
    tx.onerror = () => { db.close(); rej(tx.error); };
  });
}

const canvasToBlob = (cv, type, q) => (cv.convertToBlob
  ? cv.convertToBlob({ type, quality: q })
  : new Promise(r => cv.toBlob(r, type, q)));

/* Faces are handed over as encoded JPEG blobs rather than raw pixels: six
 * 1024px faces per pano is 25 MB of RGBA each, and a 100-pano set would not
 * survive the trip. JPEG at 0.95 is visually lossless at this size and about
 * forty times smaller. */
async function sendToPoses() {
  if (!state.sliced.length) return;
  $('toPosesBtn').disabled = true;
  try {
    const faces = [];
    let bytes = 0;
    for (let i = 0; i < state.sliced.length; i++) {
      const s = state.sliced[i];
      setStatus(`Encoding faces for Poses (${i + 1} / ${state.sliced.length})…`, i / state.sliced.length);
      for (let k = 0; k < 6; k++) {
        const blob = await canvasToBlob(s.faces[k], 'image/jpeg', 0.95);
        bytes += blob.size;
        /* ArrayBuffer, not Blob: iOS Safari has shipped more than one version
         * that stores a Blob in IndexedDB and reads back nothing. Bytes are
         * bytes everywhere. */
        faces.push({ name: `${s.name}_${k}_${P360.FACE_NAMES[k]}`, jpeg: await blob.arrayBuffer(), pano: i, face: k });
      }
      await tick();
    }
    const s0 = state.sliced[0];
    // hFOV is the whole point: known exactly, so Poses does not estimate it
    const payload = {
      kind: 'panoFaces', build: '8b41f7d206',
      faces, size: s0.size, focalPx: s0.f, fovDeg: s0.fovDeg,
      panos: state.sliced.length,
      faceRots: P360.FACE_ROTS,
    };
    await savePanoFaces(payload);
    log(`handed ${faces.length} faces (${MB(bytes)}) to the camera-poses step · hFOV ${s0.fovDeg}° known exactly`, 'ok');
    setStatus('Opening Poses…', 1);
    location.href = 'camera-poses.html';
  } catch (e) {
    showError('Could not hand the faces over: ' + (e.message || e));
    $('toPosesBtn').disabled = false;
  }
}

/* ---- store-only zip, so the faces can be taken elsewhere -------------- */
function crc32(bytes) {
  let table = crc32.t;
  if (!table) {
    table = crc32.t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function makeZip(files) {
  const enc = new TextEncoder(), chunks = [], central = []; let offset = 0;
  const u16 = v => [v & 255, (v >> 8) & 255], u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data, crc = crc32(data);
    const lh = [].concat([0x50, 0x4b, 0x03, 0x04], u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
    const local = new Uint8Array(lh.length + name.length + data.length);
    local.set(lh, 0); local.set(name, lh.length); local.set(data, lh.length + name.length);
    chunks.push(local);
    const ch = [].concat([0x50, 0x4b, 0x01, 0x02], u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset));
    const cent = new Uint8Array(ch.length + name.length); cent.set(ch, 0); cent.set(name, ch.length);
    central.push(cent);
    offset += local.length;
  }
  let cenSize = 0; for (const c of central) cenSize += c.length;
  const cenStart = offset;
  const end = new Uint8Array([].concat([0x50, 0x4b, 0x05, 0x06], u16(0), u16(0), u16(files.length), u16(files.length), u32(cenSize), u32(cenStart), u16(0)));
  const out = new Uint8Array(offset + cenSize + end.length); let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  for (const c of central) { out.set(c, p); p += c.length; }
  out.set(end, p);
  return out;
}

async function downloadZip() {
  if (!state.sliced.length) return;
  $('downloadBtn').disabled = true;
  try {
    const files = [];
    for (let i = 0; i < state.sliced.length; i++) {
      const s = state.sliced[i];
      setStatus(`Encoding ${s.name} (${i + 1} / ${state.sliced.length})…`, i / state.sliced.length);
      for (let k = 0; k < 6; k++) {
        const blob = await canvasToBlob(s.faces[k], 'image/jpeg', 0.95);
        files.push({ name: `${s.name}_${k}_${P360.FACE_NAMES[k]}.jpg`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      await tick();
    }
    const s0 = state.sliced[0];
    /* The intrinsics travel with the images. Without them the exact focal is
     * lost the moment the zip leaves this page, and whoever opens it is back
     * to estimating the one number that matters most. */
    const manifest = {
      source: 'WebSplat 360 GS',
      panos: state.sliced.length, faces: files.length,
      faceSize: s0.size, fovDeg: s0.fovDeg, focalPx: s0.f,
      principalPoint: [s0.size / 2, s0.size / 2],
      note: 'Six pinhole faces per equirectangular panorama. Focal is exact: f = (size/2)/tan(fov/2). ' +
            'Faces 0..5 are front, right, back, left, down, up; faceRots gives each face\'s rotation ' +
            'relative to its panorama\'s shared centre (row-major 3x3, camera convention x right y down z forward).',
      faceNames: P360.FACE_NAMES,
      faceRots: P360.FACE_ROTS,
    };
    files.push({ name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
    const zip = makeZip(files);
    const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
    const a = document.createElement('a'); a.href = url; a.download = 'pano_faces.zip'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    log(`zip ready: ${files.length} entries, ${MB(zip.length)}`, 'ok');
    setStatus('Faces downloaded.', 1);
  } catch (e) {
    showError('Could not build the zip: ' + (e.message || e));
  } finally {
    $('downloadBtn').disabled = false;
  }
}

/* ---------------------------------------------------------- wiring */
window.addEventListener('DOMContentLoaded', () => {
  $('panoInput').addEventListener('change', function () {
    ingest(this.files).catch(e => showError('Could not read those files: ' + (e.message || e)));
  });
  $('fovRange').addEventListener('input', e => { $('fovVal').textContent = e.target.value + '°'; updateFacts(); });
  $('sizeSel').addEventListener('change', updateFacts);
  $('synthBtn').addEventListener('click', () => synthPanos());
  $('sliceBtn').addEventListener('click', () => sliceAll());
  $('panoSel').addEventListener('change', e => showFaces(parseInt(e.target.value, 10)));
  $('toPosesBtn').addEventListener('click', () => sendToPoses());
  $('downloadBtn').addEventListener('click', () => downloadZip());

  log('WebSplat 360 GS');
  log('  cubemap slicing ported from Splat.js (MIT, (c) Stratum1 GmbH)');
  if (typeof OffscreenCanvas === 'undefined')
    log('OffscreenCanvas unavailable — falling back to DOM canvases (slower but correct)', 'warn');
});
