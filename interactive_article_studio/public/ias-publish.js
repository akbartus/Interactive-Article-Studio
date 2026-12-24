/* ============================================================
   IAS.publish: publishing that newsrooms want.

   One "Publish…" dialog (Publish stage) with:
     Download      single HTML file (old behaviour) or a ZIP package with every
                   file the article needs (optionally the CDN libraries too)
     Hosted link   copy to the studio server (/p/<slug>/), QR code, opt-in
                   privacy-friendly analytics + a small dashboard
     Embed         responsive <iframe> code, WordPress shortcode + plugin ZIP,
                   Joomla 4/5 content plugin ZIP + {articlestudio …} tag
                   Drupal 10/11 module ZIP + [articlestudio …] tag
                   + "Where are you publishing?" guides (PLATFORMS) and a 1200×630 share
                   card (share-card.png + Open Graph/Twitter tags in ZIP and hosted exports)
     Video         records the 3D camera path to WebM; used as a fallback for
                   weak devices / no WebGL in exported articles
     Story file    open .story.json format (docs/STORY-FORMAT.md): export/import

   Pure helpers work without a DOM (used by the node tests):
     IAS.publish.zip.build(entries) / crc32(bytes)
     IAS.publish.qr.encode(text) -> {size, modules, version, mask} / toSVG(text)
     IAS.publish.wordpress.pluginFiles() / pluginPHP
     IAS.publish.joomla.pluginFiles() / manifest / pluginPHP, joomlaTag(o)
     IAS.publish.drupal.moduleFiles() / file(rel), drupalTag(o)
     IAS.publish.collectRefs(html) / relativizeAudio / injectFallback /
     injectAnalytics / makeStory / validateStory
   Hook: IAS.uploads.finalize(html) calls IAS.publish.transform(html) on both
   exports (relative /audio/ paths + video fallback when the author chose it).
   ============================================================ */
(function (root) {
  "use strict";
  var IAS = (root.IAS = root.IAS || {});
  if (IAS.publish && IAS.publish.__v) return;

  var STORY_FORMAT = "article-studio-story";
  var STORY_VERSION = 1;
  var FALLBACK_NAME = "article-fallback"; // + .webm / .mp4
  var RUNTIME = ["ias-perf.js", "post-processing.js", "postfx-kernel.js", "gaussian-splat-viewer.js"];

  /* ───────────────────────── bytes ───────────────────────── */
  function utf8(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(String(s));
    var out = [], str = unescape(encodeURIComponent(String(s)));
    for (var i = 0; i < str.length; i++) out.push(str.charCodeAt(i));
    return new Uint8Array(out);
  }
  function toBytes(d) {
    if (d instanceof Uint8Array) return d;
    if (d instanceof ArrayBuffer) return new Uint8Array(d);
    if (d && d.buffer instanceof ArrayBuffer) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    return utf8(d == null ? "" : d);
  }

  /* ───────────────────────── CRC32 + ZIP (STORE) ───────────────────────── */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function dosTime(d) {
    d = d || new Date();
    var y = Math.max(1980, d.getFullYear());
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    };
  }
  // entries: [{name: "dir/file.ext", data: Uint8Array|ArrayBuffer|string, date?: Date}]
  // Returns an array of Uint8Array parts (concatenate, or new Blob(parts)).
  function zipParts(entries) {
    var parts = [], central = [], offset = 0, seen = {};
    if (entries.length > 65535) throw new Error("Too many files for a ZIP (max 65535)");
    entries.forEach(function (e) {
      var name = String(e.name).replace(/^\/+/, "");
      if (!name || seen[name]) return;
      seen[name] = 1;
      var data = toBytes(e.data);
      var nameB = utf8(name);
      var crc = crc32(data);
      var t = dosTime(e.date);
      if (offset + data.length + 30 + nameB.length > 0xffffffff) throw new Error("ZIP larger than 4 GB is not supported");
      var lh = new Uint8Array(30 + nameB.length);
      var v = new DataView(lh.buffer);
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 10, true); // version needed: 1.0 (stored)
      v.setUint16(6, 0x0800, true); // UTF-8 names
      v.setUint16(8, 0, true); // method: STORE
      v.setUint16(10, t.time, true);
      v.setUint16(12, t.date, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, data.length, true);
      v.setUint32(22, data.length, true);
      v.setUint16(26, nameB.length, true);
      v.setUint16(28, 0, true);
      lh.set(nameB, 30);
      var ch = new Uint8Array(46 + nameB.length);
      var w = new DataView(ch.buffer);
      w.setUint32(0, 0x02014b50, true);
      w.setUint16(4, 0x031e, true); // made by: UNIX, 3.0 (so the permission bits below apply)
      w.setUint16(6, 10, true);
      w.setUint16(8, 0x0800, true);
      w.setUint16(10, 0, true);
      w.setUint16(12, t.time, true);
      w.setUint16(14, t.date, true);
      w.setUint32(16, crc, true);
      w.setUint32(20, data.length, true);
      w.setUint32(24, data.length, true);
      w.setUint16(28, nameB.length, true);
      w.setUint16(30, 0, true); // extra
      w.setUint16(32, 0, true); // comment
      w.setUint16(34, 0, true); // disk
      w.setUint16(36, 0, true); // internal attrs
      w.setUint32(38, (0x81a4 << 16) >>> 0, true); // -rw-r--r--
      w.setUint32(42, offset, true);
      ch.set(nameB, 46);
      parts.push(lh, data);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = 0;
    central.forEach(function (c) { parts.push(c); cdSize += c.length; });
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, central.length, true);
    ev.setUint16(10, central.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    parts.push(end);
    return parts;
  }
  function concat(parts) {
    var n = 0;
    parts.forEach(function (p) { n += p.length; });
    var out = new Uint8Array(n), o = 0;
    parts.forEach(function (p) { out.set(p, o); o += p.length; });
    return out;
  }
  var zip = {
    crc32: crc32,
    parts: zipParts,
    build: function (entries) {
      var parts = zipParts(entries);
      return typeof Blob !== "undefined" ? new Blob(parts, { type: "application/zip" }) : concat(parts);
    },
    bytes: function (entries) { return concat(zipParts(entries)); },
  };

  /* ───────────────────────── QR code (byte mode, ECC M, v1–10) ─────────────────────────
     Structure follows ISO/IEC 18004: data + Reed-Solomon over GF(256)/0x11D,
     block interleaving, function patterns, 8 masks scored by the 4 penalty rules. */
  var QR_ECC_M = [null, [10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5]];
  var QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  function qrRawModules(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var na = Math.floor(ver / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function qrDataCodewords(ver) {
    return Math.floor(qrRawModules(ver) / 8) - QR_ECC_M[ver][0] * QR_ECC_M[ver][1];
  }
  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }
  function rsDivisor(degree) {
    var res = [];
    for (var i = 0; i < degree - 1; i++) res.push(0);
    res.push(1);
    var r = 1;
    for (var k = 0; k < degree; k++) {
      for (var j = 0; j < res.length; j++) {
        res[j] = gfMul(res[j], r);
        if (j + 1 < res.length) res[j] ^= res[j + 1];
      }
      r = gfMul(r, 0x02);
    }
    return res;
  }
  function rsRemainder(data, div) {
    var res = div.map(function () { return 0; });
    data.forEach(function (b) {
      var f = b ^ res.shift();
      res.push(0);
      div.forEach(function (c, i) { res[i] ^= gfMul(c, f); });
    });
    return res;
  }
  function qrEncode(text) {
    var bytes = Array.prototype.slice.call(utf8(text));
    var ver = 0;
    for (var v = 1; v <= 10; v++) {
      var cc = v < 10 ? 8 : 16;
      if (4 + cc + bytes.length * 8 <= qrDataCodewords(v) * 8) { ver = v; break; }
    }
    if (!ver) throw new Error("Text too long for a QR code up to version 10 (" + bytes.length + " bytes)");
    var ccBits = ver < 10 ? 8 : 16;
    var bits = [];
    function put(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4);
    put(bytes.length, ccBits);
    bytes.forEach(function (b) { put(b, 8); });
    var cap = qrDataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    for (var pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) {
      var by = 0;
      for (var j = 0; j < 8; j++) by = (by << 1) | bits[i + j];
      data.push(by);
    }
    // blocks + ECC + interleave
    var ecLen = QR_ECC_M[ver][0], nBlocks = QR_ECC_M[ver][1];
    var raw = Math.floor(qrRawModules(ver) / 8);
    var nShort = nBlocks - (raw % nBlocks);
    var shortLen = Math.floor(raw / nBlocks);
    var div = rsDivisor(ecLen);
    var blocks = [], k = 0;
    for (var b = 0; b < nBlocks; b++) {
      var dat = data.slice(k, k + shortLen - ecLen + (b < nShort ? 0 : 1));
      k += dat.length;
      var ecc = rsRemainder(dat, div);
      if (b < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    var cw = [];
    for (var x = 0; x < blocks[0].length; x++) {
      for (var y = 0; y < blocks.length; y++) {
        if (x !== shortLen - ecLen || y >= nShort) cw.push(blocks[y][x]);
      }
    }
    // matrix
    var size = ver * 4 + 17;
    var m = [], fn = [];
    for (var r = 0; r < size; r++) {
      m.push(new Array(size).fill(false));
      fn.push(new Array(size).fill(false));
    }
    function setF(cx, cy, dark) { m[cy][cx] = dark; fn[cy][cx] = true; }
    for (var t = 0; t < size; t++) { setF(6, t, t % 2 === 0); setF(t, 6, t % 2 === 0); }
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = cx + dx, yy = cy + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) setF(xx, yy, d !== 2 && d !== 4);
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    var al = QR_ALIGN[ver];
    for (var ai = 0; ai < al.length; ai++) for (var aj = 0; aj < al.length; aj++) {
      if ((ai === 0 && aj === 0) || (ai === 0 && aj === al.length - 1) || (ai === al.length - 1 && aj === 0)) continue;
      for (var ay = -2; ay <= 2; ay++) for (var ax = -2; ax <= 2; ax++) setF(al[ai] + ax, al[aj] + ay, Math.max(Math.abs(ax), Math.abs(ay)) !== 1);
    }
    function drawFormat(mask) {
      var dataF = (0 << 3) | mask; // ECC level M = 00
      var rem = dataF;
      for (var q = 0; q < 10; q++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var fb = ((dataF << 10) | rem) ^ 0x5412;
      var bit = function (i) { return ((fb >>> i) & 1) !== 0; };
      for (var i = 0; i <= 5; i++) setF(8, i, bit(i));
      setF(8, 7, bit(6)); setF(8, 8, bit(7)); setF(7, 8, bit(8));
      for (i = 9; i < 15; i++) setF(14 - i, 8, bit(i));
      for (i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(i));
      for (i = 8; i < 15; i++) setF(8, size - 15 + i, bit(i));
      setF(8, size - 8, true);
    }
    drawFormat(0);
    if (ver >= 7) {
      var rv = ver;
      for (var q = 0; q < 12; q++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1f25);
      var vb = (ver << 12) | rv;
      for (var vi = 0; vi < 18; vi++) {
        var vbit = ((vb >>> vi) & 1) !== 0, va = size - 11 + (vi % 3), vbb = Math.floor(vi / 3);
        setF(va, vbb, vbit); setF(vbb, va, vbit);
      }
    }
    // data in the zigzag
    var bi = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) for (var jj = 0; jj < 2; jj++) {
        var px = right - jj, up = ((right + 1) & 2) === 0, py = up ? size - 1 - vert : vert;
        if (!fn[py][px] && bi < cw.length * 8) {
          m[py][px] = ((cw[bi >>> 3] >>> (7 - (bi & 7))) & 1) !== 0;
          bi++;
        }
      }
    }
    function applyMask(mask) {
      for (var yy = 0; yy < size; yy++) for (var xx = 0; xx < size; xx++) {
        if (fn[yy][xx]) continue;
        var inv;
        switch (mask) {
          case 0: inv = (xx + yy) % 2 === 0; break;
          case 1: inv = yy % 2 === 0; break;
          case 2: inv = xx % 3 === 0; break;
          case 3: inv = (xx + yy) % 3 === 0; break;
          case 4: inv = (Math.floor(xx / 3) + Math.floor(yy / 2)) % 2 === 0; break;
          case 5: inv = ((xx * yy) % 2) + ((xx * yy) % 3) === 0; break;
          case 6: inv = (((xx * yy) % 2) + ((xx * yy) % 3)) % 2 === 0; break;
          default: inv = (((xx + yy) % 2) + ((xx * yy) % 3)) % 2 === 0;
        }
        if (inv) m[yy][xx] = !m[yy][xx];
      }
    }
    function penalty() {
      var p = 0, dark = 0, line, run, prev, a, c;
      for (var dir = 0; dir < 2; dir++) {
        for (a = 0; a < size; a++) {
          run = 0; prev = null; line = "";
          for (c = 0; c < size; c++) {
            var val = dir ? m[c][a] : m[a][c];
            line += val ? "1" : "0";
            if (val === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
            else { prev = val; run = 1; }
          }
          var re = /(?=(10111010000|00001011101))/g;
          while (re.exec(line)) { p += 40; re.lastIndex++; }
        }
      }
      for (a = 0; a < size - 1; a++) for (c = 0; c < size - 1; c++) {
        var v0 = m[a][c];
        if (v0 === m[a][c + 1] && v0 === m[a + 1][c] && v0 === m[a + 1][c + 1]) p += 3;
      }
      for (a = 0; a < size; a++) for (c = 0; c < size; c++) if (m[a][c]) dark++;
      p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
      return p;
    }
    var best = 0, bestP = Infinity;
    for (var mk = 0; mk < 8; mk++) {
      applyMask(mk); drawFormat(mk);
      var pp = penalty();
      if (pp < bestP) { bestP = pp; best = mk; }
      applyMask(mk); // undo (XOR)
    }
    applyMask(best); drawFormat(best);
    return { version: ver, size: size, mask: best, modules: m };
  }
  function qrSVG(text, opts) {
    opts = opts || {};
    var q = qrEncode(text), border = opts.border == null ? 4 : opts.border, n = q.size + border * 2, d = "";
    for (var y = 0; y < q.size; y++) for (var x = 0; x < q.size; x++) {
      if (q.modules[y][x]) d += "M" + (x + border) + " " + (y + border) + "h1v1h-1z";
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + " " + n + '" shape-rendering="crispEdges"' +
      (opts.size ? ' width="' + opts.size + '" height="' + opts.size + '"' : "") +
      ' role="img" aria-label="' + escAttr(opts.label || "QR code for " + text) + '"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>';
  }

  /* ───────────────────────── text helpers ───────────────────────── */
  function escAttr(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function slugify(s) {
    return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64).replace(/-+$/, "") || "my-article";
  }
  function validSlug(s) {
    return /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(s) && s.indexOf("--") < 0 && ["api", "p", "uploads", "audio", "published"].indexOf(s) < 0;
  }
  function fmtBytes(n) {
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(0) + " KB";
    return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
  }

  /* ───────────────────────── WordPress plugin ───────────────────────── */
  var WP_PHP = [
    "<?php",
    "/**",
    " * Plugin Name:       Article Studio Embed",
    " * Description:       Embed interactive articles made with Interactive Article Studio: [article_studio src=\"https://example.com/p/my-article/\" height=\"100vh\"].",
    " * Version:           1.0.0",
    " * Requires at least: 5.0",
    " * Requires PHP:      7.0",
    " * License:           GPL-2.0-or-later",
    " * License URI:       https://www.gnu.org/licenses/gpl-2.0.html",
    " * Text Domain:       article-studio-embed",
    " */",
    "",
    "if ( ! defined( 'ABSPATH' ) ) {",
    "\texit;",
    "}",
    "",
    "/**",
    " * [article_studio src=\"…\" height=\"100vh\" ratio=\"16:9\" title=\"…\"]",
    " * height: e.g. 100vh, 80vh, 640px (wins over ratio). ratio: W:H, e.g. 16:9.",
    " */",
    "function article_studio_embed_shortcode( $atts ) {",
    "\t$atts = shortcode_atts(",
    "\t\tarray(",
    "\t\t\t'src'    => '',",
    "\t\t\t'height' => '',",
    "\t\t\t'ratio'  => '',",
    "\t\t\t'title'  => 'Interactive article',",
    "\t\t),",
    "\t\t$atts,",
    "\t\t'article_studio'",
    "\t);",
    "",
    "\t$src = esc_url( $atts['src'], array( 'http', 'https' ) );",
    "\tif ( '' === $src ) {",
    "\t\treturn '';",
    "\t}",
    "",
    "\t$wrap = 'position:relative;width:100%;';",
    "\tif ( preg_match( '/^([0-9]{2,4})(px|vh)$/', trim( $atts['height'] ), $m ) ) {",
    "\t\t$wrap .= 'height:' . $m[1] . $m[2] . ';';",
    "\t} elseif ( preg_match( '/^([0-9]{1,3}):([0-9]{1,3})$/', trim( $atts['ratio'] ), $m ) && (int) $m[1] > 0 ) {",
    "\t\t$wrap .= 'height:0;padding-top:' . round( 100 * (int) $m[2] / (int) $m[1], 4 ) . '%;';",
    "\t} else {",
    "\t\t$wrap .= 'height:100vh;';",
    "\t}",
    "",
    "\treturn sprintf(",
    "\t\t'<div class=\"article-studio-embed\" style=\"%1$s\"><iframe src=\"%2$s\" title=\"%3$s\" loading=\"lazy\" allow=\"fullscreen; xr-spatial-tracking\" allowfullscreen style=\"position:absolute;top:0;left:0;width:100%%;height:100%%;border:0;\"></iframe></div>',",
    "\t\tesc_attr( $wrap ),",
    "\t\t$src,",
    "\t\tesc_attr( $atts['title'] )",
    "\t);",
    "}",
    "add_shortcode( 'article_studio', 'article_studio_embed_shortcode' );",
    "",
  ].join("\n");
  var WP_README = [
    "=== Article Studio Embed ===",
    "Requires at least: 5.0",
    "Tested up to: 6.6",
    "Requires PHP: 7.0",
    "Stable tag: 1.0.0",
    "License: GPLv2 or later",
    "License URI: https://www.gnu.org/licenses/gpl-2.0.html",
    "",
    "Embed interactive scroll-driven 3D articles made with Interactive Article Studio.",
    "",
    "== Usage ==",
    "",
    "[article_studio src=\"https://example.com/p/my-article/\" height=\"100vh\" title=\"My story\"]",
    "",
    "* src    the published article URL (http or https)",
    "* height optional, e.g. 100vh, 80vh or 640px",
    "* ratio  optional, e.g. 16:9 (used when no height is given)",
    "* title  describes the frame for screen readers",
    "",
  ].join("\n");
  var wordpress = {
    pluginPHP: WP_PHP,
    pluginFiles: function () {
      return [
        { name: "article-studio-embed/article-studio-embed.php", data: WP_PHP },
        { name: "article-studio-embed/readme.txt", data: WP_README },
      ];
    },
  };

  /* ───────────────────────── Joomla 4/5 plugin ───────────────────────── */
  // plg_content_articlestudio: {articlestudio src="…" height="…" ratio="16:9" title="…"}
  // Files live at the ZIP root so Joomla's Extension Manager finds the manifest.
  var J_XML = [
    "<?xml version=\"1.0\" encoding=\"utf-8\"?>",
    "<extension type=\"plugin\" group=\"content\" method=\"upgrade\">",
    "\t<name>plg_content_articlestudio</name>",
    "\t<author>Your Name</author>",
    "\t<creationDate>2026-11</creationDate>",
    "\t<copyright>(C) Your Name</copyright>",
    "\t<license>GPL-2.0-or-later</license>",
    "\t<authorEmail>you@example.com</authorEmail>",
    "\t<authorUrl>https://example.com</authorUrl>",
    "\t<version>1.0.0</version>",
    "\t<description>PLG_CONTENT_ARTICLESTUDIO_XML_DESCRIPTION</description>",
    "\t<namespace path=\"src\">Joomla\\Plugin\\Content\\ArticleStudio</namespace>",
    "\t<files>",
    "\t\t<folder plugin=\"articlestudio\">services</folder>",
    "\t\t<folder>src</folder>",
    "\t</files>",
    "\t<languages folder=\"language\">",
    "\t\t<language tag=\"en-GB\">en-GB/plg_content_articlestudio.ini</language>",
    "\t\t<language tag=\"en-GB\">en-GB/plg_content_articlestudio.sys.ini</language>",
    "\t</languages>",
    "\t<config>",
    "\t\t<fields name=\"params\">",
    "\t\t\t<fieldset name=\"basic\">",
    "\t\t\t\t<field",
    "\t\t\t\t\tname=\"default_height\"",
    "\t\t\t\t\ttype=\"text\"",
    "\t\t\t\t\tlabel=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_HEIGHT_LABEL\"",
    "\t\t\t\t\tdescription=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_HEIGHT_DESC\"",
    "\t\t\t\t\tdefault=\"100vh\"",
    "\t\t\t\t\tfilter=\"string\"",
    "\t\t\t\t\tpattern=\"^[0-9]{2,4}(px|vh)$\"",
    "\t\t\t\t/>",
    "\t\t\t\t<field",
    "\t\t\t\t\tname=\"default_ratio\"",
    "\t\t\t\t\ttype=\"list\"",
    "\t\t\t\t\tlabel=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_RATIO_LABEL\"",
    "\t\t\t\t\tdescription=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_RATIO_DESC\"",
    "\t\t\t\t\tdefault=\"\"",
    "\t\t\t\t\t>",
    "\t\t\t\t\t<option value=\"\">PLG_CONTENT_ARTICLESTUDIO_RATIO_NONE</option>",
    "\t\t\t\t\t<option value=\"16:9\">16:9</option>",
    "\t\t\t\t\t<option value=\"4:3\">4:3</option>",
    "\t\t\t\t\t<option value=\"1:1\">1:1</option>",
    "\t\t\t\t\t<option value=\"9:16\">9:16</option>",
    "\t\t\t\t</field>",
    "\t\t\t\t<field",
    "\t\t\t\t\tname=\"lazy\"",
    "\t\t\t\t\ttype=\"radio\"",
    "\t\t\t\t\tlayout=\"joomla.form.field.radio.switcher\"",
    "\t\t\t\t\tlabel=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_LAZY_LABEL\"",
    "\t\t\t\t\tdescription=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_LAZY_DESC\"",
    "\t\t\t\t\tdefault=\"1\"",
    "\t\t\t\t\tfilter=\"integer\"",
    "\t\t\t\t\t>",
    "\t\t\t\t\t<option value=\"0\">JNO</option>",
    "\t\t\t\t\t<option value=\"1\">JYES</option>",
    "\t\t\t\t</field>",
    "\t\t\t\t<field",
    "\t\t\t\t\tname=\"allowed_domains\"",
    "\t\t\t\t\ttype=\"textarea\"",
    "\t\t\t\t\tlabel=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_DOMAINS_LABEL\"",
    "\t\t\t\t\tdescription=\"PLG_CONTENT_ARTICLESTUDIO_FIELD_DOMAINS_DESC\"",
    "\t\t\t\t\tdefault=\"\"",
    "\t\t\t\t\trows=\"4\"",
    "\t\t\t\t\tfilter=\"string\"",
    "\t\t\t\t/>",
    "\t\t\t</fieldset>",
    "\t\t</fields>",
    "\t</config>",
    "</extension>",
    "",
  ].join("\n");
  var J_PROVIDER = [
    "<?php",
    "",
    "/**",
    " * @package     Article Studio Embed (plg_content_articlestudio)",
    " * @license     GPL-2.0-or-later",
    " */",
    "",
    "\\defined('_JEXEC') or die;",
    "",
    "use Joomla\\CMS\\Extension\\PluginInterface;",
    "use Joomla\\CMS\\Factory;",
    "use Joomla\\CMS\\Plugin\\PluginHelper;",
    "use Joomla\\DI\\Container;",
    "use Joomla\\DI\\ServiceProviderInterface;",
    "use Joomla\\Event\\DispatcherInterface;",
    "use Joomla\\Plugin\\Content\\ArticleStudio\\Extension\\ArticleStudio;",
    "",
    "return new class () implements ServiceProviderInterface {",
    "    public function register(Container $container): void",
    "    {",
    "        $container->set(",
    "            PluginInterface::class,",
    "            function (Container $container) {",
    "                $plugin = new ArticleStudio(",
    "                    $container->get(DispatcherInterface::class),",
    "                    (array) PluginHelper::getPlugin('content', 'articlestudio')",
    "                );",
    "                $plugin->setApplication(Factory::getApplication());",
    "",
    "                return $plugin;",
    "            }",
    "        );",
    "    }",
    "};",
    "",
  ].join("\n");
  var J_EXT = [
    "<?php",
    "",
    "/**",
    " * @package     Article Studio Embed (plg_content_articlestudio)",
    " * @license     GPL-2.0-or-later",
    " *",
    " * Replaces {articlestudio src=\"https://…\" height=\"100vh\" ratio=\"16:9\" title=\"…\"}",
    " * in article text with a responsive, lazy-loaded iframe.",
    " */",
    "",
    "namespace Joomla\\Plugin\\Content\\ArticleStudio\\Extension;",
    "",
    "\\defined('_JEXEC') or die;",
    "",
    "use Joomla\\CMS\\Plugin\\CMSPlugin;",
    "use Joomla\\Event\\Event;",
    "use Joomla\\Event\\SubscriberInterface;",
    "",
    "final class ArticleStudio extends CMSPlugin implements SubscriberInterface",
    "{",
    "    /** @var boolean */",
    "    protected $autoloadLanguage = true;",
    "",
    "    public static function getSubscribedEvents(): array",
    "    {",
    "        return ['onContentPrepare' => 'onContentPrepare'];",
    "    }",
    "",
    "    public function onContentPrepare(Event $event): void",
    "    {",
    "        // Joomla 5: ContentPrepareEvent; Joomla 4: positional arguments",
    "        if (method_exists($event, 'getItem')) {",
    "            $context = $event->getContext();",
    "            $article = $event->getItem();",
    "        } else {",
    "            $args    = array_values($event->getArguments());",
    "            $context = isset($args[0]) ? $args[0] : '';",
    "            $article = isset($args[1]) ? $args[1] : null;",
    "        }",
    "",
    "        if (!\\is_object($article) || !isset($article->text) || !\\is_string($article->text)) {",
    "            return;",
    "        }",
    "",
    "        if (stripos($article->text, '{articlestudio') === false) {",
    "            return;",
    "        }",
    "",
    "        // Search indexing: drop the tags, index no iframes.",
    "        if ($context === 'com_finder.indexer') {",
    "            $article->text = preg_replace('/\\{articlestudio\\b[^}]*\\}/i', '', $article->text);",
    "",
    "            return;",
    "        }",
    "",
    "        $article->text = $this->replaceTags($article->text);",
    "    }",
    "",
    "    /**",
    "     * Replace every {articlestudio …} tag in $text.",
    "     */",
    "    public function replaceTags(string $text): string",
    "    {",
    "        // A tag alone in a paragraph: replace the paragraph (no <div> inside <p>).",
    "        $unwrapped = preg_replace('/<p\\b[^>]*>\\s*(\\{articlestudio\\b[^}]*\\})\\s*<\\/p>/i', '$1', $text);",
    "        $text      = $unwrapped === null ? $text : $unwrapped;",
    "",
    "        $out = preg_replace_callback(",
    "            '/\\{articlestudio\\b([^}]*)\\}/i',",
    "            function (array $m): string {",
    "                return $this->render($this->parseAttributes($m[1]));",
    "            },",
    "            $text",
    "        );",
    "",
    "        return $out === null ? $text : $out;",
    "    }",
    "",
    "    /**",
    "     * @return array<string,string> only src, height, ratio, title",
    "     */",
    "    private function parseAttributes(string $raw): array",
    "    {",
    "        // Editors store quotes as &quot; and spaces as &nbsp;",
    "        $raw   = html_entity_decode(str_replace('&nbsp;', ' ', $raw), ENT_QUOTES | ENT_HTML5, 'UTF-8');",
    "        $attrs = [];",
    "",
    "        if (preg_match_all('/([a-z]+)\\s*=\\s*(?:\"([^\"]*)\"|\\'([^\\']*)\\'|([^\\s\"\\']+))/i', $raw, $sets, PREG_SET_ORDER)) {",
    "            foreach ($sets as $s) {",
    "                $key = strtolower($s[1]);",
    "",
    "                if (!\\in_array($key, ['src', 'height', 'ratio', 'title'], true) || isset($attrs[$key])) {",
    "                    continue;",
    "                }",
    "",
    "                $value        = isset($s[4]) && $s[4] !== '' ? $s[4] : (isset($s[3]) && $s[3] !== '' ? $s[3] : $s[2]);",
    "                $attrs[$key]  = trim($value);",
    "            }",
    "        }",
    "",
    "        return $attrs;",
    "    }",
    "",
    "    private function allowedDomains(): array",
    "    {",
    "        $list = preg_split('/[\\s,;]+/', strtolower((string) $this->params->get('allowed_domains', '')));",
    "        $out  = [];",
    "",
    "        foreach ($list as $d) {",
    "            $d = trim($d, \" \\t\\n\\r\\0\\x0B.*\");",
    "",
    "            if ($d !== '' && preg_match('/^[a-z0-9.-]+(:[0-9]{1,5})?$/', $d)) {",
    "                $out[] = $d;",
    "            }",
    "        }",
    "",
    "        return $out;",
    "    }",
    "",
    "    /**",
    "     * http(s) URL without credentials whose host is on the allowed list",
    "     * (exact host or a subdomain of it). An empty list allows any host.",
    "     */",
    "    private function validSrc(string $src): ?string",
    "    {",
    "        if ($src === '' || \\strlen($src) > 2048 || preg_match('/[\\x00-\\x20\"\\'<>\\\\\\\\`]/', $src)) {",
    "            return null;",
    "        }",
    "",
    "        if (filter_var($src, FILTER_VALIDATE_URL) === false) {",
    "            return null;",
    "        }",
    "",
    "        $parts  = parse_url($src);",
    "        $scheme = isset($parts['scheme']) ? strtolower($parts['scheme']) : '';",
    "        $host   = isset($parts['host']) ? strtolower($parts['host']) : '';",
    "",
    "        if (!\\in_array($scheme, ['http', 'https'], true) || $host === '' || isset($parts['user']) || isset($parts['pass'])) {",
    "            return null;",
    "        }",
    "",
    "        $allowed = $this->allowedDomains();",
    "",
    "        if ($allowed) {",
    "            $hostPort = $host . (isset($parts['port']) ? ':' . $parts['port'] : '');",
    "            $ok       = false;",
    "",
    "            foreach ($allowed as $d) {",
    "                $cmp = strpos($d, ':') !== false ? $hostPort : $host;",
    "",
    "                if ($cmp === $d || substr($cmp, -\\strlen($d) - 1) === '.' . $d) {",
    "                    $ok = true;",
    "                    break;",
    "                }",
    "            }",
    "",
    "            if (!$ok) {",
    "                return null;",
    "            }",
    "        }",
    "",
    "        return $src;",
    "    }",
    "",
    "    /**",
    "     * @param array<string,string> $a",
    "     */",
    "    private function render(array $a): string",
    "    {",
    "        $src = $this->validSrc(isset($a['src']) ? $a['src'] : '');",
    "",
    "        if ($src === null) {",
    "            return '';",
    "        }",
    "",
    "        $height = isset($a['height']) ? $a['height'] : '';",
    "        $ratio  = isset($a['ratio']) ? $a['ratio'] : '';",
    "",
    "        if ($height === '' && $ratio === '') {",
    "            $height = (string) $this->params->get('default_height', '100vh');",
    "            $ratio  = (string) $this->params->get('default_ratio', '');",
    "        }",
    "",
    "        $wrap = 'position:relative;width:100%;';",
    "",
    "        if (preg_match('/^([0-9]{2,4})(px|vh)$/', $height, $m)) {",
    "            $wrap .= 'height:' . $m[1] . $m[2] . ';';",
    "        } elseif (preg_match('/^([0-9]{1,3}):([0-9]{1,3})$/', $ratio, $m) && (int) $m[1] > 0 && (int) $m[2] > 0) {",
    "            $wrap .= 'height:0;padding-top:' . round(100 * (int) $m[2] / (int) $m[1], 4) . '%;';",
    "        } else {",
    "            $wrap .= 'height:100vh;';",
    "        }",
    "",
    "        $title = isset($a['title']) && $a['title'] !== '' ? mb_substr($a['title'], 0, 200) : 'Interactive article';",
    "        $lazy  = (int) $this->params->get('lazy', 1) === 1;",
    "        $e     = static function (string $s): string {",
    "            return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');",
    "        };",
    "",
    "        return '<div class=\"article-studio-embed\" style=\"' . $e($wrap) . '\">'",
    "            . '<iframe src=\"' . $e($src) . '\" title=\"' . $e($title) . '\"'",
    "            . ($lazy ? ' loading=\"lazy\"' : '')",
    "            . ' allow=\"fullscreen; xr-spatial-tracking\" allowfullscreen'",
    "            . ' sandbox=\"allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation\"'",
    "            . ' referrerpolicy=\"strict-origin-when-cross-origin\"'",
    "            . ' style=\"position:absolute;top:0;left:0;width:100%;height:100%;border:0;\"></iframe>'",
    "            . '</div>';",
    "    }",
    "}",
    "",
  ].join("\n");
  var J_INI = [
    "; Article Studio Embed - plg_content_articlestudio",
    "; License GPL-2.0-or-later",
    "PLG_CONTENT_ARTICLESTUDIO=\"Content - Article Studio Embed\"",
    "PLG_CONTENT_ARTICLESTUDIO_XML_DESCRIPTION=\"Embeds interactive articles made with Interactive Article Studio. Write {articlestudio src=&quot;https://example.com/p/my-article/&quot; height=&quot;100vh&quot; title=&quot;My story&quot;} in an article.\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_HEIGHT_LABEL=\"Default height\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_HEIGHT_DESC=\"Used when a tag has neither height nor ratio, e.g. 100vh, 80vh or 720px.\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_RATIO_LABEL=\"Default aspect ratio\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_RATIO_DESC=\"Used instead of the default height when set.\"",
    "PLG_CONTENT_ARTICLESTUDIO_RATIO_NONE=\"None (use the default height)\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_LAZY_LABEL=\"Lazy loading\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_LAZY_DESC=\"Load the article only when the reader scrolls near it.\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_DOMAINS_LABEL=\"Allowed domains\"",
    "PLG_CONTENT_ARTICLESTUDIO_FIELD_DOMAINS_DESC=\"One domain per line, e.g. stories.example.com. Subdomains are allowed too. Leave empty to allow any http(s) address.\"",
    "",
  ].join("\n");
  var J_SYSINI = [
    "; Article Studio Embed - plg_content_articlestudio",
    "; License GPL-2.0-or-later",
    "PLG_CONTENT_ARTICLESTUDIO=\"Content - Article Studio Embed\"",
    "PLG_CONTENT_ARTICLESTUDIO_XML_DESCRIPTION=\"Embeds interactive articles made with Interactive Article Studio. Write {articlestudio src=&quot;https://example.com/p/my-article/&quot; height=&quot;100vh&quot; title=&quot;My story&quot;} in an article.\"",
    "",
  ].join("\n");
  var joomla = {
    manifest: J_XML,
    pluginPHP: J_EXT,
    pluginFiles: function () {
      return [
        { name: "articlestudio.xml", data: J_XML },
        { name: "services/provider.php", data: J_PROVIDER },
        { name: "src/Extension/ArticleStudio.php", data: J_EXT },
        { name: "language/en-GB/plg_content_articlestudio.ini", data: J_INI },
        { name: "language/en-GB/plg_content_articlestudio.sys.ini", data: J_SYSINI },
      ];
    },
  };


  /* ───────────────────────── Drupal 10/11 module ───────────────────────── */
  // article_studio ("Article Studio Embed"): text format filter for
  // [articlestudio src="…" height="…" ratio="16:9" title="…"] + "Article Studio story" block.
  // Same embed as the Joomla plugin (sandbox, lazy, allowed hosts, default height/ratio).
  // The ZIP holds one article_studio/ folder (Extend › Add new module, or modules/custom/).
  var D_FILES = [
    ["article_studio.info.yml", [
      "name: 'Article Studio Embed'",
      "type: module",
      "description: 'Embeds interactive articles made with Interactive Article Studio: a text format filter for [articlestudio src=\"…\"] tags and an \"Article Studio story\" block.'",
      "package: 'Media/Embed'",
      "core_version_requirement: ^10 || ^11",
      "version: '1.0.0'",
      "configure: article_studio.settings",
      "dependencies:",
      "  - drupal:filter",
    ]],
    ["article_studio.libraries.yml", [
      "embed:",
      "  version: 1.0.0",
      "  css:",
      "    theme:",
      "      css/article-studio.css: {}",
      "",
      "autoheight:",
      "  version: 1.0.0",
      "  js:",
      "    js/article-studio.js: {}",
    ]],
    ["article_studio.routing.yml", [
      "article_studio.settings:",
      "  path: '/admin/config/content/article-studio'",
      "  defaults:",
      "    _form: '\\Drupal\\article_studio\\Form\\SettingsForm'",
      "    _title: 'Article Studio Embed'",
      "  requirements:",
      "    _permission: 'administer article studio'",
    ]],
    ["article_studio.links.menu.yml", [
      "article_studio.settings:",
      "  title: 'Article Studio Embed'",
      "  description: 'Allowed hosts, default height and lazy loading for embedded interactive articles.'",
      "  parent: system.admin_config_content",
      "  route_name: article_studio.settings",
    ]],
    ["article_studio.permissions.yml", [
      "administer article studio:",
      "  title: 'Administer Article Studio Embed'",
      "  description: 'Change the allowed hosts and default size of embedded interactive articles.'",
      "  restrict access: true",
    ]],
    ["config/install/article_studio.settings.yml", [
      "allowed_hosts: {  }",
      "default_height: 100vh",
      "default_ratio: ''",
      "lazy: true",
      "auto_height: false",
    ]],
    ["config/schema/article_studio.schema.yml", [
      "article_studio.settings:",
      "  type: config_object",
      "  label: 'Article Studio Embed settings'",
      "  mapping:",
      "    allowed_hosts:",
      "      type: sequence",
      "      label: 'Allowed hosts'",
      "      sequence:",
      "        type: string",
      "        label: 'Host'",
      "    default_height:",
      "      type: string",
      "      label: 'Default height'",
      "    default_ratio:",
      "      type: string",
      "      label: 'Default aspect ratio'",
      "    lazy:",
      "      type: boolean",
      "      label: 'Lazy loading'",
      "    auto_height:",
      "      type: boolean",
      "      label: 'Accept auto-height messages'",
      "",
      "filter_settings.article_studio:",
      "  type: mapping",
      "  label: 'Article Studio embeds filter'",
      "  mapping:",
      "    convert_urls:",
      "      type: boolean",
      "      label: 'Embed a story address alone on its own line'",
      "",
      "block.settings.article_studio_block:",
      "  type: block_settings",
      "  label: 'Article Studio story block'",
      "  mapping:",
      "    url:",
      "      type: string",
      "      label: 'Story address'",
      "    height:",
      "      type: string",
      "      label: 'Height'",
      "    ratio:",
      "      type: string",
      "      label: 'Aspect ratio'",
      "    title:",
      "      type: label",
      "      label: 'Frame title'",
    ]],
    ["src/ArticleStudioEmbed.php", [
      "<?php",
      "",
      "declare(strict_types=1);",
      "",
      "namespace Drupal\\article_studio;",
      "",
      "/**",
      " * Parses and renders Article Studio embed tags.",
      " *",
      " * Plain PHP without Drupal APIs, so it can be tested on its own. The filter",
      " * and the block pass in Drupal's Html::escape() and UrlHelper::isValid().",
      " *",
      " * Tag: [articlestudio src=\"https://…\" height=\"100vh\" ratio=\"16:9\" title=\"…\"]",
      " * (the WordPress spelling [article_studio …] is accepted too).",
      " */",
      "final class ArticleStudioEmbed {",
      "",
      "  /**",
      "   * Frame title when the tag has none.",
      "   */",
      "  public const DEFAULT_TITLE = 'Interactive article';",
      "",
      "  /**",
      "   * Aspect ratios offered in forms.",
      "   */",
      "  public const RATIOS = ['16:9', '4:3', '1:1', '9:16'];",
      "",
      "  /**",
      "   * Tag pattern; quoted values may contain \"]\".",
      "   */",
      "  private const TAG = '/\\[(?:articlestudio|article_studio)\\b((?:[^\\]\"\\']|\"[^\"]*\"|\\'[^\\']*\\')*)\\]/i';",
      "",
      "  /**",
      "   * Normalized options.",
      "   *",
      "   * @var array",
      "   */",
      "  private array $options;",
      "",
      "  /**",
      "   * Allowed hosts (empty: any host).",
      "   *",
      "   * @var string[]",
      "   */",
      "  private array $hosts;",
      "",
      "  /**",
      "   * Escapes text for HTML.",
      "   *",
      "   * @var callable",
      "   */",
      "  private $escape;",
      "",
      "  /**",
      "   * Extra URL check (e.g. UrlHelper::isValid), or NULL.",
      "   *",
      "   * @var callable|null",
      "   */",
      "  private $isValidUrl;",
      "",
      "  /**",
      "   * Constructs the helper.",
      "   *",
      "   * @param array $options",
      "   *   Keys: allowed_hosts (string[] or string), default_height, default_ratio,",
      "   *   lazy (bool), auto_height (bool), convert_urls (bool), default_title.",
      "   * @param callable|null $escape",
      "   *   HTML escaper; defaults to htmlspecialchars() like Html::escape().",
      "   * @param callable|null $is_valid_url",
      "   *   Additional absolute URL validator.",
      "   */",
      "  public function __construct(array $options = [], ?callable $escape = NULL, ?callable $is_valid_url = NULL) {",
      "    $this->options = $options + [",
      "      'allowed_hosts' => [],",
      "      'default_height' => '100vh',",
      "      'default_ratio' => '',",
      "      'lazy' => TRUE,",
      "      'auto_height' => FALSE,",
      "      'convert_urls' => FALSE,",
      "      'default_title' => self::DEFAULT_TITLE,",
      "    ];",
      "    $this->hosts = self::normalizeHosts($this->options['allowed_hosts'])['valid'];",
      "    $this->escape = $escape ?? static function (string $s): string {",
      "      return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');",
      "    };",
      "    $this->isValidUrl = $is_valid_url;",
      "  }",
      "",
      "  /**",
      "   * Splits a host list into valid and invalid entries.",
      "   *",
      "   * @param string[]|string $list",
      "   *   Hosts, one per line / comma separated, e.g. stories.example.com or",
      "   *   localhost:3000. Subdomains of a listed host are allowed too.",
      "   *",
      "   * @return array",
      "   *   ['valid' => string[], 'invalid' => string[]].",
      "   */",
      "  public static function normalizeHosts($list): array {",
      "    if (!is_array($list)) {",
      "      $list = preg_split('/[\\s,;]+/', (string) $list) ?: [];",
      "    }",
      "    $out = ['valid' => [], 'invalid' => []];",
      "    foreach ($list as $host) {",
      "      $host = trim(strtolower((string) $host), \" \\t\\n\\r\\0\\x0B.*\");",
      "      if ($host === '') {",
      "        continue;",
      "      }",
      "      // Accept a pasted URL: keep only host[:port].",
      "      if (preg_match('#^https?://([^/?\\#]+)#', $host, $m)) {",
      "        $host = $m[1];",
      "      }",
      "      $key = preg_match('/^[a-z0-9.-]+(:[0-9]{1,5})?$/', $host) ? 'valid' : 'invalid';",
      "      if (!in_array($host, $out[$key], TRUE)) {",
      "        $out[$key][] = $host;",
      "      }",
      "    }",
      "    return $out;",
      "  }",
      "",
      "  /**",
      "   * Whether a height value is accepted (empty, 720, 720px or 80vh).",
      "   */",
      "  public static function isValidHeight(string $height): bool {",
      "    return $height === '' || (bool) preg_match('/^[0-9]{1,5}(px|vh)?$/', trim($height));",
      "  }",
      "",
      "  /**",
      "   * Replaces all tags (and, if enabled, bare story URLs) in HTML.",
      "   */",
      "  public function process(string $text): string {",
      "    if (preg_match('/\\[(?:articlestudio|article_studio)\\b/i', $text)) {",
      "      // A tag alone in a paragraph replaces the paragraph (no <div> in <p>).",
      "      $unwrapped = preg_replace('/<p\\b[^>]*>(?:\\s|&nbsp;)*(\\[(?:articlestudio|article_studio)\\b(?:[^\\]\"\\']|\"[^\"]*\"|\\'[^\\']*\\')*\\])(?:\\s|&nbsp;)*<\\/p>/i', '$1', $text);",
      "      $text = $unwrapped ?? $text;",
      "      $out = preg_replace_callback(self::TAG, function (array $m): string {",
      "        return $this->render($this->parseAttributes($m[1]));",
      "      }, $text);",
      "      $text = $out ?? $text;",
      "    }",
      "    if ($this->options['convert_urls'] && $this->hosts) {",
      "      $text = $this->convertUrls($text);",
      "    }",
      "    return $text;",
      "  }",
      "",
      "  /**",
      "   * Reads src, height, ratio and title from the inside of a tag.",
      "   *",
      "   * @return array<string,string>",
      "   *   Only the four known keys; the first occurrence wins.",
      "   */",
      "  public function parseAttributes(string $raw): array {",
      "    // A URL filter may have turned the src into a link: keep the href.",
      "    $raw = preg_replace('/<a\\b[^>]*?\\bhref\\s*=\\s*([\"\\'])(.*?)\\1[^>]*>.*?<\\/a>/is', '$2', $raw) ?? $raw;",
      "    $raw = strip_tags($raw);",
      "    // Editors store quotes as &quot; and spaces as &nbsp;.",
      "    $raw = html_entity_decode(str_replace('&nbsp;', ' ', $raw), ENT_QUOTES | ENT_HTML5, 'UTF-8');",
      "    $raw = str_replace([\"\\u{00A0}\", '“', '”', '„', '″'], [' ', '\"', '\"', '\"', '\"'], $raw);",
      "    $attrs = [];",
      "    if (preg_match_all('/([a-z]+)\\s*=\\s*(?:\"([^\"]*)\"|\\'([^\\']*)\\'|([^\\s\"\\']+))/i', $raw, $sets, PREG_SET_ORDER)) {",
      "      foreach ($sets as $s) {",
      "        $key = strtolower($s[1]);",
      "        if (!in_array($key, ['src', 'height', 'ratio', 'title'], TRUE) || isset($attrs[$key])) {",
      "          continue;",
      "        }",
      "        $value = isset($s[4]) && $s[4] !== '' ? $s[4] : (isset($s[3]) && $s[3] !== '' ? $s[3] : $s[2]);",
      "        $attrs[$key] = trim($value);",
      "      }",
      "    }",
      "    return $attrs;",
      "  }",
      "",
      "  /**",
      "   * Returns the URL if it may be embedded, otherwise NULL.",
      "   *",
      "   * Only http(s), no credentials, no quotes / spaces / angle brackets, and",
      "   * the host must be on the allowed list (exact or a subdomain) if one is set.",
      "   */",
      "  public function validSrc(string $src): ?string {",
      "    $src = trim($src);",
      "    if ($src === '' || strlen($src) > 2048 || preg_match('/[\\x00-\\x20\"\\'<>\\\\\\\\`]/', $src)) {",
      "      return NULL;",
      "    }",
      "    if (filter_var($src, FILTER_VALIDATE_URL) === FALSE) {",
      "      return NULL;",
      "    }",
      "    if ($this->isValidUrl && !call_user_func($this->isValidUrl, $src)) {",
      "      return NULL;",
      "    }",
      "    $parts = parse_url($src);",
      "    $scheme = strtolower($parts['scheme'] ?? '');",
      "    $host = strtolower($parts['host'] ?? '');",
      "    if (!in_array($scheme, ['http', 'https'], TRUE) || $host === '' || isset($parts['user']) || isset($parts['pass'])) {",
      "      return NULL;",
      "    }",
      "    if ($this->hosts) {",
      "      $host_port = $host . (isset($parts['port']) ? ':' . $parts['port'] : '');",
      "      foreach ($this->hosts as $allowed) {",
      "        $cmp = strpos($allowed, ':') !== FALSE ? $host_port : $host;",
      "        if ($cmp === $allowed || substr($cmp, -strlen($allowed) - 1) === '.' . $allowed) {",
      "          return $src;",
      "        }",
      "      }",
      "      return NULL;",
      "    }",
      "    return $src;",
      "  }",
      "",
      "  /**",
      "   * Wrapper style: height wins over ratio; falls back to the defaults.",
      "   *",
      "   * Heights are clamped to 200–4000px or 20–100vh.",
      "   */",
      "  public function wrapperStyle(string $height, string $ratio): string {",
      "    $height = strtolower(trim($height));",
      "    $ratio = trim($ratio);",
      "    if ($height === '' && $ratio === '') {",
      "      $height = strtolower(trim((string) $this->options['default_height']));",
      "      $ratio = trim((string) $this->options['default_ratio']);",
      "    }",
      "    $wrap = 'position:relative;width:100%;';",
      "    if (preg_match('/^([0-9]{1,5})(px|vh)?$/', $height, $m)) {",
      "      $unit = $m[2] ?? '';",
      "      $unit = $unit === '' ? 'px' : $unit;",
      "      $n = (int) $m[1];",
      "      $n = $unit === 'px' ? max(200, min(4000, $n)) : max(20, min(100, $n));",
      "      return $wrap . 'height:' . $n . $unit . ';';",
      "    }",
      "    if (preg_match('/^([0-9]{1,3}):([0-9]{1,3})$/', $ratio, $m) && (int) $m[1] > 0 && (int) $m[2] > 0) {",
      "      $pct = max(10, min(300, round(100 * (int) $m[2] / (int) $m[1], 4)));",
      "      return $wrap . 'height:0;padding-top:' . $pct . '%;';",
      "    }",
      "    return $wrap . 'height:100vh;';",
      "  }",
      "",
      "  /**",
      "   * Attributes for the wrapper <div> and the <iframe>, or NULL if invalid.",
      "   *",
      "   * Values are raw (not escaped); render() escapes them, a render array's",
      "   * Attribute object escapes them in the block.",
      "   */",
      "  public function buildParts(array $a): ?array {",
      "    $src = $this->validSrc((string) ($a['src'] ?? ''));",
      "    if ($src === NULL) {",
      "      return NULL;",
      "    }",
      "    $title = trim((string) ($a['title'] ?? ''));",
      "    $title = $title !== '' ? mb_substr($title, 0, 200) : (string) $this->options['default_title'];",
      "    $wrapper = [",
      "      'class' => 'article-studio-embed',",
      "      'style' => $this->wrapperStyle((string) ($a['height'] ?? ''), (string) ($a['ratio'] ?? '')),",
      "    ];",
      "    if ($this->options['auto_height']) {",
      "      $wrapper['data-article-studio-autoheight'] = '1';",
      "    }",
      "    $iframe = ['src' => $src, 'title' => $title];",
      "    if ($this->options['lazy']) {",
      "      $iframe['loading'] = 'lazy';",
      "    }",
      "    $iframe += [",
      "      'allow' => 'fullscreen; xr-spatial-tracking',",
      "      'allowfullscreen' => 'allowfullscreen',",
      "      'sandbox' => 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation',",
      "      'referrerpolicy' => 'strict-origin-when-cross-origin',",
      "      'style' => 'position:absolute;top:0;left:0;width:100%;height:100%;border:0;',",
      "    ];",
      "    return ['wrapper' => $wrapper, 'iframe' => $iframe];",
      "  }",
      "",
      "  /**",
      "   * Renders one embed as HTML ('' when the src is not allowed).",
      "   */",
      "  public function render(array $a): string {",
      "    $parts = $this->buildParts($a);",
      "    if ($parts === NULL) {",
      "      return '';",
      "    }",
      "    return '<div' . $this->attributes($parts['wrapper']) . '><iframe' . $this->attributes($parts['iframe']) . '></iframe></div>';",
      "  }",
      "",
      "  /**",
      "   * Converts a story URL alone in a paragraph or on its own line.",
      "   */",
      "  private function convertUrls(string $text): string {",
      "    $replace = function (string $url, string $original): string {",
      "      $url = html_entity_decode($url, ENT_QUOTES | ENT_HTML5, 'UTF-8');",
      "      $html = $this->validSrc($url) === NULL ? '' : $this->render(['src' => $url]);",
      "      return $html === '' ? $original : $html;",
      "    };",
      "    // <p>URL</p> or <p><a href=\"URL\">…</a></p>.",
      "    $text = preg_replace_callback(",
      "      '/<p\\b[^>]*>\\s*(?:<a\\b[^>]*?\\bhref\\s*=\\s*([\"\\'])(https?:\\/\\/[^\"\\'<>\\s]+)\\1[^>]*>[^<]*<\\/a>|(https?:\\/\\/[^\\s<>\"\\']+))\\s*<\\/p>/i',",
      "      static function (array $m) use ($replace): string {",
      "        return $replace($m[2] !== '' ? $m[2] : $m[3], $m[0]);",
      "      },",
      "      $text",
      "    ) ?? $text;",
      "    // A plain-text line holding only the URL.",
      "    return preg_replace_callback(",
      "      '/^[ \\t]*(https?:\\/\\/[^\\s<>\"\\']+)[ \\t]*$/im',",
      "      static function (array $m) use ($replace): string {",
      "        return $replace($m[1], $m[0]);",
      "      },",
      "      $text",
      "    ) ?? $text;",
      "  }",
      "",
      "  /**",
      "   * Builds an escaped attribute string.",
      "   */",
      "  private function attributes(array $attributes): string {",
      "    $out = '';",
      "    foreach ($attributes as $name => $value) {",
      "      $out .= ' ' . $name . '=\"' . call_user_func($this->escape, (string) $value) . '\"';",
      "    }",
      "    return $out;",
      "  }",
      "",
      "}",
    ]],
    ["src/Plugin/Filter/ArticleStudioFilter.php", [
      "<?php",
      "",
      "declare(strict_types=1);",
      "",
      "namespace Drupal\\article_studio\\Plugin\\Filter;",
      "",
      "use Drupal\\article_studio\\ArticleStudioEmbed;",
      "use Drupal\\Component\\Utility\\Html;",
      "use Drupal\\Component\\Utility\\UrlHelper;",
      "use Drupal\\Core\\Config\\ConfigFactoryInterface;",
      "use Drupal\\Core\\Form\\FormStateInterface;",
      "use Drupal\\Core\\Plugin\\ContainerFactoryPluginInterface;",
      "use Drupal\\Core\\StringTranslation\\TranslatableMarkup;",
      "use Drupal\\filter\\Attribute\\Filter;",
      "use Drupal\\filter\\FilterProcessResult;",
      "use Drupal\\filter\\Plugin\\FilterBase;",
      "use Drupal\\filter\\Plugin\\FilterInterface;",
      "use Symfony\\Component\\DependencyInjection\\ContainerInterface;",
      "",
      "/**",
      " * Turns [articlestudio src=\"…\"] tags into responsive, lazy-loaded iframes.",
      " *",
      " * The annotation is read by Drupal 10.0–10.2; 10.3+ and 11 use the attribute.",
      " *",
      " * @Filter(",
      " *   id = \"article_studio\",",
      " *   title = @Translation(\"Article Studio embeds\"),",
      " *   description = @Translation(\"Replaces [articlestudio src=…] tags with interactive articles made with Interactive Article Studio.\"),",
      " *   type = Drupal\\filter\\Plugin\\FilterInterface::TYPE_TRANSFORM_IRREVERSIBLE,",
      " *   weight = 10,",
      " *   settings = {",
      " *     \"convert_urls\" = FALSE",
      " *   }",
      " * )",
      " */",
      "#[Filter(",
      "  id: 'article_studio',",
      "  title: new TranslatableMarkup('Article Studio embeds'),",
      "  type: FilterInterface::TYPE_TRANSFORM_IRREVERSIBLE,",
      "  description: new TranslatableMarkup('Replaces [articlestudio src=\"…\"] tags with interactive articles made with Interactive Article Studio.'),",
      "  weight: 10,",
      "  settings: [",
      "    'convert_urls' => FALSE,",
      "  ],",
      ")]",
      "class ArticleStudioFilter extends FilterBase implements ContainerFactoryPluginInterface {",
      "",
      "  /**",
      "   * The config factory.",
      "   *",
      "   * @var \\Drupal\\Core\\Config\\ConfigFactoryInterface",
      "   */",
      "  protected ConfigFactoryInterface $configFactory;",
      "",
      "  /**",
      "   * Constructs an ArticleStudioFilter object.",
      "   *",
      "   * @param array $configuration",
      "   *   The plugin configuration.",
      "   * @param string $plugin_id",
      "   *   The plugin ID.",
      "   * @param mixed $plugin_definition",
      "   *   The plugin definition.",
      "   * @param \\Drupal\\Core\\Config\\ConfigFactoryInterface $config_factory",
      "   *   The config factory.",
      "   */",
      "  public function __construct(array $configuration, $plugin_id, $plugin_definition, ConfigFactoryInterface $config_factory) {",
      "    parent::__construct($configuration, $plugin_id, $plugin_definition);",
      "    $this->configFactory = $config_factory;",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition) {",
      "    return new static(",
      "      $configuration,",
      "      $plugin_id,",
      "      $plugin_definition,",
      "      $container->get('config.factory')",
      "    );",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function process($text, $langcode) {",
      "    $config = $this->configFactory->get('article_studio.settings');",
      "    $result = new FilterProcessResult($text);",
      "    // Settings (allowed hosts, defaults) change the output.",
      "    $result->addCacheableDependency($config);",
      "",
      "    $embed = new ArticleStudioEmbed(",
      "      [",
      "        'allowed_hosts' => $config->get('allowed_hosts') ?? [],",
      "        'default_height' => $config->get('default_height') ?? '100vh',",
      "        'default_ratio' => $config->get('default_ratio') ?? '',",
      "        'lazy' => (bool) ($config->get('lazy') ?? TRUE),",
      "        'auto_height' => (bool) $config->get('auto_height'),",
      "        'convert_urls' => !empty($this->settings['convert_urls']),",
      "        'default_title' => (string) $this->t('Interactive article'),",
      "      ],",
      "      [Html::class, 'escape'],",
      "      static function (string $url): bool {",
      "        return UrlHelper::isValid($url, TRUE);",
      "      }",
      "    );",
      "",
      "    $processed = $embed->process((string) $text);",
      "    if ($processed !== $text) {",
      "      $result->setProcessedText($processed);",
      "      $libraries = ['article_studio/embed'];",
      "      if ($config->get('auto_height')) {",
      "        $libraries[] = 'article_studio/autoheight';",
      "      }",
      "      $result->addAttachments(['library' => $libraries]);",
      "    }",
      "    return $result;",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function settingsForm(array $form, FormStateInterface $form_state) {",
      "    $form['convert_urls'] = [",
      "      '#type' => 'checkbox',",
      "      '#title' => $this->t('Also embed a story address pasted alone on its own line'),",
      "      '#default_value' => !empty($this->settings['convert_urls']),",
      "      '#description' => $this->t('Only addresses on the allowed hosts list (Configuration › Content authoring › Article Studio Embed) are converted. Has no effect while that list is empty.'),",
      "    ];",
      "    return $form;",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function tips($long = FALSE) {",
      "    if ($long) {",
      "      return $this->t('Embed an interactive article: <code>[articlestudio src=\"https://example.com/p/my-article/\" height=\"100vh\" title=\"My story\"]</code>. Optional: <code>height</code> (e.g. 100vh, 80vh, 720px) or <code>ratio</code> (16:9, 4:3, 1:1, 9:16), and <code>title</code>, which screen readers announce.');",
      "    }",
      "    return $this->t('Embed interactive articles with <code>[articlestudio src=\"…\"]</code>.');",
      "  }",
      "",
      "}",
    ]],
    ["src/Plugin/Block/ArticleStudioBlock.php", [
      "<?php",
      "",
      "declare(strict_types=1);",
      "",
      "namespace Drupal\\article_studio\\Plugin\\Block;",
      "",
      "use Drupal\\article_studio\\ArticleStudioEmbed;",
      "use Drupal\\Component\\Utility\\Html;",
      "use Drupal\\Component\\Utility\\UrlHelper;",
      "use Drupal\\Core\\Block\\Attribute\\Block;",
      "use Drupal\\Core\\Block\\BlockBase;",
      "use Drupal\\Core\\Cache\\CacheableMetadata;",
      "use Drupal\\Core\\Config\\ConfigFactoryInterface;",
      "use Drupal\\Core\\Form\\FormStateInterface;",
      "use Drupal\\Core\\Plugin\\ContainerFactoryPluginInterface;",
      "use Drupal\\Core\\StringTranslation\\TranslatableMarkup;",
      "use Symfony\\Component\\DependencyInjection\\ContainerInterface;",
      "",
      "/**",
      " * Shows one Article Studio story (handy in Layout Builder).",
      " *",
      " * @Block(",
      " *   id = \"article_studio_block\",",
      " *   admin_label = @Translation(\"Article Studio story\"),",
      " *   category = @Translation(\"Embed\")",
      " * )",
      " */",
      "#[Block(",
      "  id: 'article_studio_block',",
      "  admin_label: new TranslatableMarkup('Article Studio story'),",
      "  category: new TranslatableMarkup('Embed'),",
      ")]",
      "class ArticleStudioBlock extends BlockBase implements ContainerFactoryPluginInterface {",
      "",
      "  /**",
      "   * The config factory.",
      "   *",
      "   * @var \\Drupal\\Core\\Config\\ConfigFactoryInterface",
      "   */",
      "  protected ConfigFactoryInterface $configFactory;",
      "",
      "  /**",
      "   * Constructs an ArticleStudioBlock object.",
      "   *",
      "   * @param array $configuration",
      "   *   The plugin configuration.",
      "   * @param string $plugin_id",
      "   *   The plugin ID.",
      "   * @param mixed $plugin_definition",
      "   *   The plugin definition.",
      "   * @param \\Drupal\\Core\\Config\\ConfigFactoryInterface $config_factory",
      "   *   The config factory.",
      "   */",
      "  public function __construct(array $configuration, $plugin_id, $plugin_definition, ConfigFactoryInterface $config_factory) {",
      "    parent::__construct($configuration, $plugin_id, $plugin_definition);",
      "    $this->configFactory = $config_factory;",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition) {",
      "    return new static(",
      "      $configuration,",
      "      $plugin_id,",
      "      $plugin_definition,",
      "      $container->get('config.factory')",
      "    );",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function defaultConfiguration() {",
      "    return [",
      "      'url' => '',",
      "      'height' => '',",
      "      'ratio' => '',",
      "      'title' => '',",
      "    ] + parent::defaultConfiguration();",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function blockForm($form, FormStateInterface $form_state) {",
      "    $form['url'] = [",
      "      '#type' => 'url',",
      "      '#title' => $this->t('Story address (URL)'),",
      "      '#default_value' => $this->configuration['url'],",
      "      '#required' => TRUE,",
      "      '#maxlength' => 2048,",
      "      '#placeholder' => 'https://example.com/p/my-article/',",
      "    ];",
      "    $form['height'] = [",
      "      '#type' => 'textfield',",
      "      '#title' => $this->t('Height'),",
      "      '#default_value' => $this->configuration['height'],",
      "      '#size' => 10,",
      "      '#description' => $this->t('For example 100vh, 80vh or 720px. Leave empty to use the aspect ratio or the site default.'),",
      "    ];",
      "    $form['ratio'] = [",
      "      '#type' => 'select',",
      "      '#title' => $this->t('Aspect ratio'),",
      "      '#options' => ['' => $this->t('None')] + array_combine(ArticleStudioEmbed::RATIOS, ArticleStudioEmbed::RATIOS),",
      "      '#default_value' => $this->configuration['ratio'],",
      "      '#description' => $this->t('Used when no height is given.'),",
      "    ];",
      "    $form['title'] = [",
      "      '#type' => 'textfield',",
      "      '#title' => $this->t('Frame title'),",
      "      '#default_value' => $this->configuration['title'],",
      "      '#maxlength' => 200,",
      "      '#description' => $this->t('Read out by screen readers.'),",
      "    ];",
      "    return $form;",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function blockValidate($form, FormStateInterface $form_state) {",
      "    if ($this->embed()->validSrc((string) $form_state->getValue('url')) === NULL) {",
      "      $form_state->setErrorByName('url', $this->t('Use an http(s) address on an allowed host.'));",
      "    }",
      "    if (!ArticleStudioEmbed::isValidHeight((string) $form_state->getValue('height'))) {",
      "      $form_state->setErrorByName('height', $this->t('Use a height like 100vh, 80vh or 720px.'));",
      "    }",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function blockSubmit($form, FormStateInterface $form_state) {",
      "    foreach (['url', 'height', 'ratio', 'title'] as $key) {",
      "      $this->configuration[$key] = trim((string) $form_state->getValue($key));",
      "    }",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function build() {",
      "    $build = [];",
      "    $parts = $this->embed()->buildParts([",
      "      'src' => $this->configuration['url'],",
      "      'height' => $this->configuration['height'],",
      "      'ratio' => $this->configuration['ratio'],",
      "      'title' => $this->configuration['title'],",
      "    ]);",
      "    if ($parts !== NULL) {",
      "      $config = $this->configFactory->get('article_studio.settings');",
      "      $build = [",
      "        '#type' => 'html_tag',",
      "        '#tag' => 'div',",
      "        '#attributes' => $parts['wrapper'],",
      "        'iframe' => [",
      "          '#type' => 'html_tag',",
      "          '#tag' => 'iframe',",
      "          '#value' => '',",
      "          '#attributes' => $parts['iframe'],",
      "        ],",
      "        '#attached' => [",
      "          'library' => $config->get('auto_height')",
      "            ? ['article_studio/embed', 'article_studio/autoheight']",
      "            : ['article_studio/embed'],",
      "        ],",
      "      ];",
      "    }",
      "    CacheableMetadata::createFromObject($this->configFactory->get('article_studio.settings'))->applyTo($build);",
      "    return $build;",
      "  }",
      "",
      "  /**",
      "   * Builds the embed helper from the site settings.",
      "   */",
      "  protected function embed(): ArticleStudioEmbed {",
      "    $config = $this->configFactory->get('article_studio.settings');",
      "    return new ArticleStudioEmbed(",
      "      [",
      "        'allowed_hosts' => $config->get('allowed_hosts') ?? [],",
      "        'default_height' => $config->get('default_height') ?? '100vh',",
      "        'default_ratio' => $config->get('default_ratio') ?? '',",
      "        'lazy' => (bool) ($config->get('lazy') ?? TRUE),",
      "        'auto_height' => (bool) $config->get('auto_height'),",
      "        'default_title' => (string) $this->t('Interactive article'),",
      "      ],",
      "      [Html::class, 'escape'],",
      "      static function (string $url): bool {",
      "        return UrlHelper::isValid($url, TRUE);",
      "      }",
      "    );",
      "  }",
      "",
      "}",
    ]],
    ["src/Form/SettingsForm.php", [
      "<?php",
      "",
      "declare(strict_types=1);",
      "",
      "namespace Drupal\\article_studio\\Form;",
      "",
      "use Drupal\\article_studio\\ArticleStudioEmbed;",
      "use Drupal\\Core\\Form\\ConfigFormBase;",
      "use Drupal\\Core\\Form\\FormStateInterface;",
      "",
      "/**",
      " * Site-wide settings for Article Studio embeds.",
      " */",
      "class SettingsForm extends ConfigFormBase {",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function getFormId() {",
      "    return 'article_studio_settings';",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  protected function getEditableConfigNames() {",
      "    return ['article_studio.settings'];",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function buildForm(array $form, FormStateInterface $form_state) {",
      "    $config = $this->config('article_studio.settings');",
      "    $form['allowed_hosts'] = [",
      "      '#type' => 'textarea',",
      "      '#title' => $this->t('Allowed hosts'),",
      "      '#default_value' => implode(\"\\n\", $config->get('allowed_hosts') ?? []),",
      "      '#rows' => 4,",
      "      '#description' => $this->t('One host per line, e.g. stories.example.com. Subdomains are allowed too. Leave empty to allow any http(s) address.'),",
      "    ];",
      "    $form['default_height'] = [",
      "      '#type' => 'textfield',",
      "      '#title' => $this->t('Default height'),",
      "      '#default_value' => $config->get('default_height') ?? '100vh',",
      "      '#size' => 10,",
      "      '#description' => $this->t('Used when a tag has neither height nor ratio, e.g. 100vh, 80vh or 720px.'),",
      "    ];",
      "    $form['default_ratio'] = [",
      "      '#type' => 'select',",
      "      '#title' => $this->t('Default aspect ratio'),",
      "      '#options' => ['' => $this->t('None (use the default height)')] + array_combine(ArticleStudioEmbed::RATIOS, ArticleStudioEmbed::RATIOS),",
      "      '#default_value' => $config->get('default_ratio') ?? '',",
      "      '#description' => $this->t('Used instead of the default height when set.'),",
      "    ];",
      "    $form['lazy'] = [",
      "      '#type' => 'checkbox',",
      "      '#title' => $this->t('Lazy loading'),",
      "      '#default_value' => (bool) ($config->get('lazy') ?? TRUE),",
      "      '#description' => $this->t('Load the article only when the reader scrolls near it.'),",
      "    ];",
      "    $form['auto_height'] = [",
      "      '#type' => 'checkbox',",
      "      '#title' => $this->t('Let embedded stories set their own height'),",
      "      '#default_value' => (bool) $config->get('auto_height'),",
      "      '#description' => $this->t('Listens for {type: \"article-studio:height\", height: N} messages from the embedded page (checked against the frame and its origin).'),",
      "    ];",
      "    return parent::buildForm($form, $form_state);",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function validateForm(array &$form, FormStateInterface $form_state) {",
      "    $hosts = ArticleStudioEmbed::normalizeHosts((string) $form_state->getValue('allowed_hosts'));",
      "    if ($hosts['invalid']) {",
      "      $form_state->setErrorByName('allowed_hosts', $this->t('Not a valid host: %hosts', ['%hosts' => implode(', ', $hosts['invalid'])]));",
      "    }",
      "    $height = trim((string) $form_state->getValue('default_height'));",
      "    if ($height === '' || !ArticleStudioEmbed::isValidHeight($height)) {",
      "      $form_state->setErrorByName('default_height', $this->t('Use a height like 100vh, 80vh or 720px.'));",
      "    }",
      "    parent::validateForm($form, $form_state);",
      "  }",
      "",
      "  /**",
      "   * {@inheritdoc}",
      "   */",
      "  public function submitForm(array &$form, FormStateInterface $form_state) {",
      "    $hosts = ArticleStudioEmbed::normalizeHosts((string) $form_state->getValue('allowed_hosts'));",
      "    $this->config('article_studio.settings')",
      "      ->set('allowed_hosts', $hosts['valid'])",
      "      ->set('default_height', strtolower(trim((string) $form_state->getValue('default_height'))))",
      "      ->set('default_ratio', (string) $form_state->getValue('default_ratio'))",
      "      ->set('lazy', (bool) $form_state->getValue('lazy'))",
      "      ->set('auto_height', (bool) $form_state->getValue('auto_height'))",
      "      ->save();",
      "    parent::submitForm($form, $form_state);",
      "  }",
      "",
      "}",
    ]],
    ["js/article-studio.js", [
      "/**",
      " * @file",
      " * Article Studio Embed: optional auto-height.",
      " *",
      " * An embedded story may tell its parent page how tall it wants to be:",
      " *   window.parent.postMessage({type: 'article-studio:height', height: 1234}, '*');",
      " * The message is used only when it comes from the frame's own window and",
      " * from the origin of the frame's src. Heights are clamped to 200–20000 px.",
      " */",
      "(function () {",
      "  'use strict';",
      "",
      "  var MIN = 200;",
      "  var MAX = 20000;",
      "",
      "  window.addEventListener('message', function (event) {",
      "    var data = event.data;",
      "    if (typeof data === 'string') {",
      "      if (data.indexOf('article-studio:height') < 0) {",
      "        return;",
      "      }",
      "      try {",
      "        data = JSON.parse(data);",
      "      }",
      "      catch (e) {",
      "        return;",
      "      }",
      "    }",
      "    if (!data || data.type !== 'article-studio:height') {",
      "      return;",
      "    }",
      "    var height = Number(data.height);",
      "    if (!isFinite(height) || height <= 0) {",
      "      return;",
      "    }",
      "    height = Math.round(Math.max(MIN, Math.min(MAX, height)));",
      "",
      "    var frames = document.querySelectorAll('.article-studio-embed[data-article-studio-autoheight] iframe');",
      "    for (var i = 0; i < frames.length; i++) {",
      "      var frame = frames[i];",
      "      if (frame.contentWindow !== event.source) {",
      "        continue;",
      "      }",
      "      var origin;",
      "      try {",
      "        origin = new URL(frame.getAttribute('src'), window.location.href).origin;",
      "      }",
      "      catch (e) {",
      "        return;",
      "      }",
      "      if (origin !== event.origin) {",
      "        return;",
      "      }",
      "      frame.parentNode.style.paddingTop = '0';",
      "      frame.parentNode.style.height = height + 'px';",
      "      return;",
      "    }",
      "  });",
      "})();",
    ]],
    ["css/article-studio.css", [
      "/**",
      " * @file",
      " * Article Studio Embed: responsive frame (inline styles carry the height).",
      " */",
      ".article-studio-embed {",
      "  position: relative;",
      "  width: 100%;",
      "  max-width: 100%;",
      "  margin: 1.5em 0;",
      "}",
      ".article-studio-embed iframe {",
      "  position: absolute;",
      "  top: 0;",
      "  left: 0;",
      "  display: block;",
      "  width: 100%;",
      "  height: 100%;",
      "  border: 0;",
      "}",
    ]],
    ["composer.json", [
      "{",
      "    \"name\": \"interactive-article-studio/article_studio\",",
      "    \"description\": \"Embeds interactive articles made with Interactive Article Studio in Drupal 10 and 11.\",",
      "    \"type\": \"drupal-module\",",
      "    \"license\": \"MIT\",",
      "    \"keywords\": [\"Drupal\", \"embed\", \"iframe\", \"interactive\", \"journalism\"],",
      "    \"require\": {",
      "        \"php\": \">=8.1\",",
      "        \"drupal/core\": \"^10 || ^11\"",
      "    }",
      "}",
    ]],
    ["README.md", [
      "# Article Studio Embed (Drupal 10 / 11)",
      "",
      "Embeds interactive scroll-driven 3D articles made with Interactive Article",
      "Studio in Drupal content, with a responsive, lazy-loaded iframe.",
      "",
      "```",
      "[articlestudio src=\"https://example.com/p/my-article/\" height=\"100vh\" title=\"My story\"]",
      "```",
      "",
      "| Parameter | Meaning |",
      "|-----------|---------|",
      "| `src`     | Published article address (http or https). Required. |",
      "| `height`  | Optional, e.g. `100vh`, `80vh` or `720px` (clamped to 20–100vh / 200–4000px). Wins over `ratio`. |",
      "| `ratio`   | Optional, e.g. `16:9`, `4:3`, `1:1`, `9:16` (used when no height is given). |",
      "| `title`   | Describes the frame for screen readers. Default \"Interactive article\". |",
      "",
      "The WordPress spelling `[article_studio …]` works too.",
      "",
      "## Install",
      "",
      "Pick one:",
      "",
      "* **Upload in the admin UI** (Drupal 10 with the core *Update Manager*",
      "  module enabled and a writable modules folder): *Extend › Add new module*,",
      "  upload `article_studio.zip`, then enable it. Newer Drupal versions may not",
      "  offer this page; then use the next option.",
      "* **Copy the folder**: unzip and put `article_studio/` into",
      "  `web/modules/custom/` (or `modules/custom/`), then *Extend*, tick",
      "  **Article Studio Embed** and click *Install*.",
      "* **Drush**: `drush en article_studio` after copying the folder.",
      "",
      "## Use it in a text format",
      "",
      "1. *Configuration › Content authoring › Text formats and editors*, edit the",
      "   format your editors use (e.g. *Basic HTML* or *Full HTML*).",
      "2. Tick **Article Studio embeds**. Under *Filter processing order*, put it",
      "   **below** \"Limit allowed HTML and correct faulty HTML\", so the iframe is",
      "   not removed afterwards. Save.",
      "3. In a node, type or paste the tag on its own line and save.",
      "",
      "Optional, in the filter's settings tab: **Also embed a story address pasted",
      "alone on its own line**. This only works for hosts on the allowed list.",
      "",
      "### CKEditor 5",
      "",
      "The tag is plain text, so CKEditor 5 keeps it as it is; type it in a normal",
      "paragraph or in *Source* mode. Straight quotes are best, but the filter also",
      "understands `&quot;`, `&nbsp;` and curly quotes that editors sometimes store.",
      "You do not need to add `<iframe>` to \"Limit allowed HTML\" when the Article",
      "Studio filter runs after it. With *Full HTML* nothing else is needed.",
      "",
      "## Settings",
      "",
      "*Configuration › Content authoring › Article Studio Embed*",
      "(`/admin/config/content/article-studio`, permission *Administer Article Studio",
      "Embed*):",
      "",
      "* **Allowed hosts**: one per line, e.g. `stories.example.com` (subdomains",
      "  allowed). Empty = any http(s) address. Recommended for newsrooms.",
      "* **Default height** / **Default aspect ratio**: for tags without either.",
      "* **Lazy loading**: load the story only when the reader scrolls near it.",
      "* **Let embedded stories set their own height**: listens for",
      "  `{type: \"article-studio:height\", height: 1234}` messages, accepted only from",
      "  the frame's own window and origin.",
      "",
      "## Block",
      "",
      "Block layout or Layout Builder: add the **Article Studio story** block",
      "(category *Embed*) and enter the address, height or ratio, and a title.",
      "",
      "## Security",
      "",
      "Only http(s) addresses without user names or passwords are embedded; quotes,",
      "spaces and angle brackets are rejected; every attribute is escaped. The frame",
      "uses `sandbox`, `referrerpolicy` and only allows fullscreen and XR.",
      "",
      "## License",
      "",
      "MIT, see LICENSE. (Projects hosted on drupal.org must be GPL-2.0-or-later;",
      "MIT code can be relicensed that way if you ever publish it there.)",
    ]],
    ["LICENSE", [
      "MIT License",
      "",
      "Copyright (c) 2025 Akbar S.",
      "",
      "Permission is hereby granted, free of charge, to any person obtaining a copy",
      "of this software and associated documentation files (the \"Software\"), to deal",
      "in the Software without restriction, including without limitation the rights",
      "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell",
      "copies of the Software, and to permit persons to whom the Software is",
      "furnished to do so, subject to the following conditions:",
      "",
      "The above copyright notice and this permission notice shall be included in all",
      "copies or substantial portions of the Software.",
      "",
      "THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR",
      "IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,",
      "FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE",
      "AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER",
      "LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,",
      "OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE",
      "SOFTWARE.",
    ]],
  ];
  var drupal = {
    files: D_FILES,
    moduleFiles: function () {
      return D_FILES.map(function (f) { return { name: "article_studio/" + f[0], data: f[1].join("\n") + "\n" }; });
    },
    file: function (rel) {
      for (var i = 0; i < D_FILES.length; i++) if (D_FILES[i][0] === rel) return D_FILES[i][1].join("\n") + "\n";
      return null;
    },
  };

  /* ───────────────────────── embed code ───────────────────────── */
  function embedCode(o) {
    o = o || {};
    var src = o.url || "https://example.com/your-article/";
    var title = o.title || "Interactive article";
    var wrap;
    if (o.mode === "ratio") {
      var r = String(o.ratio || "16:9").split(":"), w = +r[0] || 16, h = +r[1] || 9;
      wrap = "position:relative;width:100%;height:0;padding-top:" + Math.round((h / w) * 1e6) / 1e4 + "%;";
    } else if (o.mode === "px") {
      wrap = "position:relative;width:100%;height:" + Math.max(200, Math.min(4000, parseInt(o.px, 10) || 720)) + "px;";
    } else {
      wrap = "position:relative;width:100%;height:100vh;height:100dvh;";
    }
    return '<div class="article-studio-embed" style="' + wrap + '">\n' +
      '  <iframe src="' + escAttr(src) + '" title="' + escAttr(title) + '" loading="lazy"\n' +
      '    allow="fullscreen; xr-spatial-tracking" allowfullscreen\n' +
      '    style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;"></iframe>\n' +
      "</div>";
  }
  function shortcode(o) {
    o = o || {};
    var s = '[article_studio src="' + (o.url || "https://example.com/your-article/").replace(/"/g, "%22") + '"';
    if (o.mode === "ratio") s += ' ratio="' + (o.ratio || "16:9") + '"';
    else if (o.mode === "px") s += ' height="' + (parseInt(o.px, 10) || 720) + 'px"';
    else s += ' height="100vh"';
    if (o.title) s += ' title="' + String(o.title).replace(/["\]\[]/g, "") + '"';
    return s + "]";
  }
  function joomlaTag(o) {
    o = o || {};
    var u = (o.url || "https://example.com/your-article/").replace(/"/g, "%22").replace(/\{/g, "%7B").replace(/\}/g, "%7D");
    var s = '{articlestudio src="' + u + '"';
    if (o.mode === "ratio") s += ' ratio="' + (o.ratio || "16:9") + '"';
    else if (o.mode === "px") s += ' height="' + (parseInt(o.px, 10) || 720) + 'px"';
    else s += ' height="100vh"';
    if (o.title) s += ' title="' + String(o.title).replace(/["{}]/g, "") + '"';
    return s + "}";
  }

  function drupalTag(o) {
    o = o || {};
    var u = (o.url || "https://example.com/your-article/").replace(/"/g, "%22").replace(/\[/g, "%5B").replace(/\]/g, "%5D");
    var s = '[articlestudio src="' + u + '"';
    if (o.mode === "ratio") s += ' ratio="' + (o.ratio || "16:9") + '"';
    else if (o.mode === "px") s += ' height="' + (parseInt(o.px, 10) || 720) + 'px"';
    else s += ' height="100vh"';
    if (o.title) s += ' title="' + String(o.title).replace(/["\[\]]/g, "") + '"';
    return s + "]";
  }

  /* ───────────────────────── platform guides (Embed tab) ─────────────────────────
     kind: "plugin" (own tag + downloadable plugin/module), "html" (paste the HTML
     embed code into an HTML/embed block), "link" (no iframes: share card + link).
     Menu names are kept generic on purpose; they differ between versions/setups. */
  var PLATFORMS = [
    { id: "wordpress", name: "WordPress / Newspack", kind: "plugin", badge: "Recommended", codeLabel: "Shortcode",
      steps: [
        "Download the plugin once. In WordPress: Plugins › Add New › Upload Plugin, then activate it.",
        "Paste the shortcode into a Shortcode block (or its own paragraph) where the story should appear.",
        "Your site does not allow plugins (common on managed hosting)? Paste the HTML embed code into a Custom HTML block instead.",
      ] },
    { id: "drupal", name: "Drupal", kind: "plugin", codeLabel: "Drupal tag",
      steps: [
        "Download the module and add it to Drupal 10/11 (Extend › Add new module, or unzip it into modules/custom), then install “Article Studio Embed”.",
        "In the text format your editors use (Configuration › Content authoring › Text formats and editors), turn on “Article Studio embeds” and place it after “Limit allowed HTML”.",
        "Paste the tag into the body (CKEditor 5: a normal paragraph or Source mode) and save.",
      ] },
    { id: "joomla", name: "Joomla", kind: "plugin", codeLabel: "Joomla tag",
      steps: [
        "In Joomla administrator: System › Install › Extensions, upload plg_content_articlestudio.zip.",
        "System › Manage › Plugins: enable “Content - Article Studio Embed”. Optionally set allowed domains, default height and lazy loading.",
        "Paste the tag above into an article (any editor) and save.",
      ] },
    { id: "blox", name: "BLOX CMS (TownNews)", kind: "html",
      steps: [
        "In the BLOX admin, create an HTML / embed-code asset and paste the HTML embed code.",
        "Attach it to your article, or place it in a block on the page.",
        "Preview the article to check the height, then publish.",
      ] },
    { id: "arc", name: "Arc XP", kind: "html",
      steps: [
        "In the story editor, add an HTML block (or your organization's custom embed) and paste the HTML embed code.",
        "If raw HTML is not available for your role, ask your Arc administrator to allow iframes from your story's host.",
        "Preview, then publish.",
      ] },
    { id: "grove", name: "Grove (NPR)", kind: "html",
      steps: [
        "In the story, add an embed / HTML code block and paste the HTML embed code.",
        "Preview the story to check the size, then publish.",
      ] },
    { id: "ghost", name: "Ghost", kind: "html",
      steps: [
        "In the post editor, add an HTML card and paste the HTML embed code.",
        "Preview the post, then publish.",
      ] },
    { id: "builder", name: "Squarespace / Wix / Webflow", kind: "html",
      steps: [
        "Add a code / embed block (an “HTML embed” element) to the page and paste the HTML embed code.",
        "If the builder asks for a block height, give it plenty: the story scrolls inside the frame.",
        "Some plans allow custom code only on paid tiers.",
      ] },
    { id: "newsletter", name: "Substack / beehiiv", kind: "link",
      steps: [
        "Newsletter editors do not allow iframes, so readers open the story through a link.",
        "Paste the story link on its own line. Where the editor offers a link preview, it shows the share card from the page's share tags.",
        "Or insert the share image (Download share image) and link it to the story (Copy link).",
      ] },
    { id: "other", name: "Any other website", kind: "html",
      steps: [
        "Paste the HTML embed code into an HTML / embed block, or straight into the page's HTML.",
        "Choose “Full screen height” above: scroll-driven stories feel best in a tall frame.",
      ] },
  ];
  var PLATFORM_NOTE = "Menu names vary by version and by how your site is set up; look for an HTML, code or embed block.";

  /* ───────────────────────── share card + social tags ───────────────────────── */
  var SHARE_NAME = "share-card.png";
  var SHARE_W = 1200, SHARE_H = 630;
  function stripTags(s) {
    return String(s).replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
      .replace(/\s+/g, " ").trim();
  }
  function clip(s, n) {
    s = String(s || "").trim();
    if (s.length <= n) return s;
    var cut = s.slice(0, n - 1), sp = cut.lastIndexOf(" ");
    return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, "") + "…";
  }
  // Title + description for share tags: first <h1> (else <title>), first real paragraph.
  function articleMeta(html, fallbackTitle) {
    html = String(html || "");
    var body = html.replace(/^[\s\S]*?<body\b[^>]*>/i, "");
    var h1 = body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    var t = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    var title = (h1 && stripTags(h1[1])) || fallbackTitle || (t && stripTags(t[1])) || "Interactive article";
    var desc = "", re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi, m;
    while ((m = re.exec(body))) {
      var s = stripTags(m[1]);
      if (s.length >= 40) { desc = s; break; }
      if (!desc && s.length > 10) desc = s;
    }
    return { title: clip(title, 120), description: clip(desc || "An interactive, scroll-driven 3D story.", 200) };
  }
  // <meta> tags for Open Graph + Twitter cards. image/url may be relative (made
  // absolute by the studio server for hosted links) or absolute.
  function socialMetaTags(o) {
    o = o || {};
    var out = [
      '<meta property="og:type" content="article" />',
      '<meta property="og:title" content="' + escAttr(o.title || "Interactive article") + '" />',
      '<meta name="description" content="' + escAttr(o.description || "") + '" />',
      '<meta property="og:description" content="' + escAttr(o.description || "") + '" />',
    ];
    if (o.url) out.push('<meta property="og:url" content="' + escAttr(o.url) + '" />');
    if (o.image) {
      out.push('<meta property="og:image" content="' + escAttr(o.image) + '" />');
      out.push('<meta property="og:image:width" content="' + SHARE_W + '" />');
      out.push('<meta property="og:image:height" content="' + SHARE_H + '" />');
      out.push('<meta property="og:image:alt" content="' + escAttr(o.title || "Interactive article") + '" />');
    }
    out.push('<meta name="twitter:card" content="' + (o.image ? "summary_large_image" : "summary") + '" />');
    out.push('<meta name="twitter:title" content="' + escAttr(o.title || "Interactive article") + '" />');
    out.push('<meta name="twitter:description" content="' + escAttr(o.description || "") + '" />');
    if (o.image) out.push('<meta name="twitter:image" content="' + escAttr(o.image) + '" />');
    return "<!-- Article Studio: share tags -->\n" + out.join("\n") + "\n<!-- /Article Studio: share tags -->";
  }
  var SHARE_BLOCK_RE = /<!-- Article Studio: share tags -->[\s\S]*?<!-- \/Article Studio: share tags -->/;
  // Adds share tags (or refreshes the studio's own block); leaves pages that
  // already carry their own og:title alone.
  function injectSocialMeta(html, o) {
    html = String(html);
    o = o || {};
    var own = SHARE_BLOCK_RE.test(html);
    if (!own && (/<meta\s[^>]*property=["']og:title["']/i.test(html) || !/<\/head>/i.test(html))) return html;
    var meta = articleMeta(own ? html.replace(SHARE_BLOCK_RE, "") : html, o.fallbackTitle);
    var tags = socialMetaTags({ title: o.title || meta.title, description: o.description || meta.description, image: o.image, url: o.url });
    return own ? html.replace(SHARE_BLOCK_RE, function () { return tags; }) : insertBeforeClose(html, "head", tags);
  }

  /* ───────────────────────── exported HTML: references + transforms ───────────────────────── */
  function relativizeAudio(html) {
    return String(html).replace(/(["'(\s=]|url\()\/audio\//g, "$1audio/");
  }
  function cleanRef(u) {
    if (!u) return null;
    u = String(u).trim().replace(/&amp;/g, "&").split("#")[0].split("?")[0];
    if (!u || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u)) return null; // http:, data:, blob:, mailto:, //host
    u = u.replace(/^\.\//, "");
    if (u.charAt(0) === "/" || u.indexOf("..") >= 0 || u.indexOf("${") >= 0) return null;
    if (!/^[A-Za-z0-9._@+\/-]+\.[A-Za-z0-9]{1,8}$/.test(u)) return null;
    if (/^index\.html?$/i.test(u)) return null;
    return u;
  }
  // Relative files an exported page uses (runtime scripts, uploads/, audio/, models…).
  function collectRefs(html) {
    html = String(html);
    var out = [], seen = {};
    function add(u) {
      u = cleanRef(u);
      if (u && !seen[u]) { seen[u] = 1; out.push(u); }
    }
    var res = [
      /\b(?:src|href|poster|data-image|data-src|gltf-model|obj-model|mtl)\s*=\s*["']([^"'<>\s]+)["']/gi,
      /\b(?:src|url|normalMap|roughnessMap|metalnessMap|ambientOcclusionMap|displacementMap|bumpMap|emissiveMap|alphaMap)\s*:\s*([^;"'\s<>,)]+)/g,
      /url\(\s*["']?([^"')\s]+)["']?\s*\)/g,
      /["'(\s=](uploads\/[A-Za-z0-9._@+-]+)/g,
      /["'(\s=](audio\/[A-Za-z0-9._@+-]+)/g,
    ];
    res.forEach(function (re) {
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(html))) add(m[1]);
    });
    return out;
  }
  function blobRefs(html) {
    // Real object URLs only (blob:http://host/uuid, blob:null/uuid): inlined runtime code
    // such as /^blob:/.test(src) must not count as a missing file.
    var m = String(html).match(/blob:(?:https?:\/\/|null\/|file:\/\/)[^"'\s)<>]+/g);
    return m ? m.filter(function (x, i, a) { return a.indexOf(x) === i; }) : [];
  }
  function cdnScripts(html) {
    var out = [], re = /<script\b[^>]*\bsrc=["'](https?:\/\/[^"']+)["'][^>]*>/gi, m;
    while ((m = re.exec(String(html)))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
    return out;
  }
  function libName(url, used) {
    var base = url.split("?")[0].split("#")[0].replace(/\/+$/, "").split("/").pop() || "lib.js";
    base = base.replace(/[^A-Za-z0-9._-]/g, "_");
    if (!/\.m?js$/.test(base)) base += ".js";
    var name = base, i = 2;
    while (used[name]) name = base.replace(/(\.m?js)$/, "-" + i++ + "$1");
    used[name] = 1;
    return "lib/" + name;
  }
  function insertBeforeClose(html, tag, snippet) {
    var re = new RegExp("</" + tag + ">(?![\\s\\S]*</" + tag + ">)", "i");
    return re.test(html) ? html.replace(re, function (m0) { return snippet + "\n" + m0; }) : html + snippet;
  }

  // Video fallback: shown instead of the 3D view on low-tier devices or without WebGL.
  // segs: [{start, end}] per .scene-spacer, in seconds of the video.
  function fallbackSnippet(src, segs) {
    var cfg = JSON.stringify({ src: src, segs: segs || [] });
    return "<!-- Article Studio: video fallback for weak devices -->\n" +
      "<style>#main-3d-scene .ias-fallback-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .3s;z-index:2;background:#000}" +
      "html.ias-video-fallback #main-3d-scene .ias-fallback-video{opacity:1}html.ias-video-fallback #main-3d-scene a-scene{visibility:hidden}</style>\n" +
      "<script>(function(){var C=" + cfg.replace(/</g, "\\u003c") + ";var on=false;" +
      "function noGL(){try{var c=document.createElement('canvas');return !(window.WebGLRenderingContext&&(c.getContext('webgl2')||c.getContext('webgl')||c.getContext('experimental-webgl')));}catch(e){return true;}}" +
      "function low(){var p=window.IAS_PERF;return !!(p&&p.tier==='low');}" +
      "function use(){if(on)return;var host=document.getElementById('main-3d-scene');if(!host)return;on=true;" +
      "var v=document.createElement('video');v.className='ias-fallback-video';v.src=C.src;v.muted=true;v.defaultMuted=true;v.playsInline=true;v.setAttribute('playsinline','');v.setAttribute('muted','');v.preload='auto';v.setAttribute('aria-hidden','true');" +
      "var sp=[].slice.call(document.querySelectorAll('.scene-spacer'));" +
      "function sync(){var d=v.duration;if(!(d>0)||!isFinite(d))return;var mid=innerHeight/2,t=-1,inSp=false;" +
      "for(var i=0;i<sp.length;i++){var r=sp[i].getBoundingClientRect();if(r.bottom>0&&r.top<innerHeight)inSp=true;if(r.top<=mid&&r.bottom>mid){var g=C.segs[i]||{start:0,end:d};var f=(mid-r.top)/Math.max(1,r.height);t=g.start+f*(g.end-g.start);break;}}" +
      "if(inSp)host.classList.add('active');if(t<0)return;t=Math.max(0,Math.min(d-0.04,t));if(!v.seeking&&Math.abs(v.currentTime-t)>0.02)v.currentTime=t;}" +
      "v.addEventListener('loadedmetadata',function(){document.documentElement.classList.add('ias-video-fallback');var s=host.querySelector('a-scene');try{s&&s.pause&&s.pause();}catch(e){}sync();});" +
      "v.addEventListener('seeked',sync);v.addEventListener('error',function(){on=false;v.remove();document.documentElement.classList.remove('ias-video-fallback');});" +
      "host.appendChild(v);addEventListener('scroll',sync,{passive:true});addEventListener('resize',sync);}" +
      "function check(){if(noGL()||low())use();}" +
      "if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',check);else check();" +
      "try{window.IAS_PERF&&IAS_PERF.on&&IAS_PERF.on('tier',function(){if(low())check();});}catch(e){}" +
      "addEventListener('webglcontextlost',function(){var h=document.getElementById('main-3d-scene');if(h)use();},true);" +
      "})();<\/script>";
  }
  function injectFallback(html, src, segs) {
    html = String(html);
    if (html.indexOf("Article Studio: video fallback") >= 0 || html.indexOf('id="main-3d-scene"') < 0) return html;
    return insertBeforeClose(html, "head", fallbackSnippet(src, segs));
  }

  // Privacy-friendly analytics: no cookies, no storage, no personal data; DNT/GPC respected.
  var SECTION_SEL = ".article-section, .scene-spacer, .video-spacer";
  function analyticsSnippet(slug) {
    return "<!-- Article Studio: privacy-friendly reading statistics (no cookies, no personal data; honours Do Not Track / GPC) -->\n" +
      "<script>(function(){try{var n=navigator;" +
      "if(n.doNotTrack==='1'||window.doNotTrack==='1'||n.msDoNotTrack==='1'||n.globalPrivacyControl===true||!n.sendBeacon)return;" +
      "var U='/api/analytics/" + slug + "',SEL='" + SECTION_SEL + "';" +
      "var vid=(Math.random().toString(36).slice(2,10)+Math.random().toString(36).slice(2,8)).replace(/[^a-z0-9]/g,'')||'v'+Date.now();" +
      "function send(o){try{n.sendBeacon(U,JSON.stringify(o));}catch(e){}}" +
      "var last=Date.now(),active=0,maxD=0,secs=[];" +
      "function look(dt){var h=document.documentElement,mx=h.scrollHeight-innerHeight,d=mx>0?Math.round(scrollY/mx*100):100;if(d>maxD)maxD=Math.min(100,d);" +
      "var L=document.querySelectorAll(SEL),mid=innerHeight/2;for(var i=0;i<L.length;i++){var r=L[i].getBoundingClientRect();if(r.top<=mid){secs[i]=secs[i]||1;}if(dt&&r.top<=mid&&r.bottom>mid)secs[i]+=dt;}}" +
      "function tick(){var now=Date.now(),dt=Math.min(now-last,2000);last=now;if(document.visibilityState!=='visible')return;active+=dt;look(dt);}" +
      "setInterval(tick,1000);var q=0;addEventListener('scroll',function(){if(q)return;q=1;requestAnimationFrame(function(){q=0;look(0);});},{passive:true});" +
      "function sum(){tick();var c=document.querySelectorAll(SEL).length,s=[];for(var i=0;i<c;i++)s.push(Math.round(secs[i]||0));send({e:'sum',v:vid,d:maxD,ms:active,s:s,done:maxD>=90?1:0});}" +
      "document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')sum();else last=Date.now();});addEventListener('pagehide',sum);" +
      "send({e:'view'});}catch(e){}})();<\/script>";
  }
  function injectAnalytics(html, slug) {
    if (!validSlug(slug)) throw new Error("invalid slug");
    return insertBeforeClose(String(html), "body", analyticsSnippet(slug));
  }
  function sectionLabels(html) {
    if (typeof DOMParser === "undefined") return [];
    var doc = new DOMParser().parseFromString(String(html), "text/html");
    var n3 = 0, nv = 0;
    return Array.prototype.map.call(doc.querySelectorAll(SECTION_SEL), function (el, i) {
      if (el.classList.contains("scene-spacer")) return "3D scene " + ++n3;
      if (el.classList.contains("video-spacer")) return "Video " + ++nv;
      var h = el.querySelector("h1,h2,h3");
      var t = h && h.textContent.trim();
      return t ? t.slice(0, 80) : "Section " + (i + 1);
    });
  }

  // Video the author recorded in this session (Video tab).
  var video = { blob: null, ext: "webm", segs: [], use: false, url: null };
  // Share card (1200×630 PNG) made in this session; exports ship it as share-card.png.
  var share = { blob: null, url: null };

  // finalize() hook: runs on every export (single file, ZIP, hosted, preview).
  function transform(html) {
    var out = relativizeAudio(html);
    if (video.blob && video.use) out = injectFallback(out, FALLBACK_NAME + "." + video.ext, video.segs);
    out = injectSocialMeta(out, { fallbackTitle: projectName(), image: share.blob ? SHARE_NAME : null });
    out = injectHeightReporter(out);
    return out;
  }
  // Embedded pages tell their parent how tall they are ({type:"article-studio:height", height}),
  // which the Drupal module's opt-in auto-height listens for. Does nothing when not in a frame.
  // (Scroll-driven parts need the frame to scroll itself, so auto-height stays the host's choice.)
  var HEIGHT_REPORTER = "(function(){if(window.parent===window)return;var last=0,t=0;function send(){t=0;var h=Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0);" +
    "if(Math.abs(h-last)<2)return;last=h;try{window.parent.postMessage({type:'article-studio:height',height:h},'*');}catch(e){}}function soon(){if(!t)t=setTimeout(send,150);}" +
    "addEventListener('load',send);addEventListener('resize',soon);try{new ResizeObserver(soon).observe(document.documentElement);}catch(e){setInterval(send,2000);}send();})();";
  function injectHeightReporter(html) {
    html = String(html);
    if (html.indexOf('id="ias-embed-height"') >= 0) return html;
    var i = html.lastIndexOf("</body>");
    if (i < 0) return html;
    return html.slice(0, i) + '<script id="ias-embed-height">' + HEIGHT_REPORTER + "</script>\n" + html.slice(i);
  }

  /* ───────────────────────── story format ───────────────────────── */
  function makeStory(data, o) {
    o = o || {};
    return {
      format: STORY_FORMAT,
      version: STORY_VERSION,
      createdWith: o.createdWith || "Interactive Article Studio",
      createdAt: o.createdAt || new Date().toISOString(),
      project: { name: o.name || "Untitled story" },
      assets: o.assets || [],
      data: data,
    };
  }
  function validateStory(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return "This file is not a story (it is not a JSON object).";
    if (obj.format !== STORY_FORMAT) return "This file is not an Article Studio story (format is “" + String(obj.format).slice(0, 40) + "”).";
    if (typeof obj.version !== "number" || obj.version < 1 || Math.floor(obj.version) !== obj.version) return "The story has no valid version number.";
    if (obj.version > STORY_VERSION) return "This story was made with a newer Article Studio (format version " + obj.version + "). Please update the studio.";
    if (!obj.data || typeof obj.data !== "object" || Array.isArray(obj.data)) return "The story has no scene data.";
    return null;
  }
  function storyAssetPaths(data) {
    var s = JSON.stringify(data || {}), out = [], seen = {}, re = /"(\/?(?:uploads|audio)\/[A-Za-z0-9._@+-]+|(?:assets\/library\/[A-Za-z0-9_-]+\/)?[A-Za-z0-9._@+-]+\.(?:glb|gltf|splat|ply|ksplat|spz|mp4|webm|mp3|wav|ogg|png|jpe?g|webp|gif|hdr))"/g, m;
    while ((m = re.exec(s))) {
      var p = m[1].replace(/^\//, "");
      if (!seen[p]) { seen[p] = 1; out.push(p); }
    }
    collectRefs(relativizeAudio(s.replace(/\\"/g, '"'))).forEach(function (p2) { // files used inside article HTML / slide text
      if (!seen[p2]) { seen[p2] = 1; out.push(p2); }
    });
    return out;
  }

  /* ───────────────────────── WebM duration fix ─────────────────────────
     MediaRecorder writes WebM without a duration, so browsers can't seek it
     (duration = Infinity). Insert/overwrite Segment › Info › Duration. */
  function readVint(b, i, keepMarker) {
    var first = b[i], len = 1, mask = 0x80;
    while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
    if (len > 8) return null;
    var val = keepMarker ? first : first & (mask - 1);
    for (var k = 1; k < len; k++) val = val * 256 + b[i + k];
    return { len: len, val: val, unknown: !keepMarker && val === Math.pow(2, 7 * len) - 1 };
  }
  function fixWebmDuration(bytes, durationMs) {
    var b = toBytes(bytes);
    var limit = Math.min(b.length - 4, 1 << 16);
    for (var i = 0; i < limit; i++) {
      if (b[i] === 0x15 && b[i + 1] === 0x49 && b[i + 2] === 0xa9 && b[i + 3] === 0x66) {
        var sz = readVint(b, i + 4);
        if (!sz || sz.unknown) return b;
        var start = i + 4 + sz.len, end = start + sz.val, p = start, scale = 1e6, durAt = -1, durLen = 0;
        while (p < end) {
          var id = readVint(b, p, true), es = id && readVint(b, p + id.len);
          if (!id || !es) break;
          var dp = p + id.len + es.len;
          if (id.val === 0x2ad7b1) { scale = 0; for (var q = 0; q < es.val; q++) scale = scale * 256 + b[dp + q]; }
          if (id.val === 0x4489) { durAt = dp; durLen = es.val; }
          p = dp + es.val;
        }
        var dur = (durationMs * 1e6) / (scale || 1e6);
        if (durAt >= 0 && (durLen === 8 || durLen === 4)) {
          var out0 = b.slice();
          var dv0 = new DataView(out0.buffer);
          if (durLen === 8) dv0.setFloat64(durAt, dur); else dv0.setFloat32(durAt, dur);
          return out0;
        }
        var el = new Uint8Array(11);
        el[0] = 0x44; el[1] = 0x89; el[2] = 0x88;
        new DataView(el.buffer).setFloat64(3, dur);
        var newSize = sz.val + 11;
        var szB = new Uint8Array(8);
        szB[0] = 0x01;
        for (var k = 7, v = newSize; k >= 1; k--) { szB[k] = v & 0xff; v = Math.floor(v / 256); }
        var out = new Uint8Array(b.length - sz.len + 8 + 11);
        out.set(b.subarray(0, i + 4), 0);
        out.set(szB, i + 4);
        out.set(el, i + 12);
        out.set(b.subarray(start), i + 23);
        return out;
      }
    }
    return b;
  }

  /* ───────────────────────── exports (no DOM needed above) ───────────────────────── */
  var API = {
    __v: 1,
    zip: zip,
    qr: { encode: qrEncode, toSVG: qrSVG },
    wordpress: wordpress,
    joomla: joomla,
    embedCode: embedCode,
    shortcode: shortcode,
    joomlaTag: joomlaTag,
    drupal: drupal,
    drupalTag: drupalTag,
    platforms: PLATFORMS,
    articleMeta: articleMeta,
    socialMetaTags: socialMetaTags,
    injectSocialMeta: injectSocialMeta,
    collectRefs: collectRefs,
    withGltfDeps: withGltfDeps,
    cdnScripts: cdnScripts,
    relativizeAudio: relativizeAudio,
    injectFallback: injectFallback,
    injectAnalytics: injectAnalytics,
    makeStory: makeStory,
    validateStory: validateStory,
    storyAssetPaths: storyAssetPaths,
    fixWebmDuration: fixWebmDuration,
    slugify: slugify,
    validSlug: validSlug,
    transform: transform,
    STORY_FORMAT: STORY_FORMAT,
    STORY_VERSION: STORY_VERSION,
    open: function () {},
  };
  IAS.publish = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (typeof document === "undefined") return;

  /* ═════════════════════════ browser part ═════════════════════════ */

  function toast(msg, kind, timeout) {
    if (IAS.toast) return IAS.toast(msg, { kind: kind || "info", timeout: timeout == null ? 5000 : timeout });
    if (typeof root.showNotification === "function") root.showNotification(msg, kind || "info");
  }
  // J2-1: the dialog title, the ZIP / file names and the embed title follow the current headline
  // (the project keeps the template's name until it is saved under another one)
  function projectName() {
    try {
      var s0 = sections()[0];
      var h = s0 && s0.iasTitleCard ? String(s0.title || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
      if (h) return h;
    } catch (e) {}
    try { if (IAS.project && IAS.project.name) return IAS.project.name; } catch (e) {}
    return "my-article";
  }
  function sections() {
    try { return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : []; } catch (e) { return []; } // eslint-disable-line no-undef
  }
  function buildArticleHTML(name) {
    if (typeof root.exportCompleteArticleWithName !== "function") throw new Error("The export builder is not loaded.");
    if (!sections().length) throw new Error("Add at least one section to the article first (Write step).");
    // AI review gate (ias-trust.js): AI-made content must be reviewed (or an editor overrides) before publishing
    if (IAS.trust && IAS.trust.blocksPublish && IAS.trust.blocksPublish()) {
      try { IAS.trust.openGate(); } catch (e) {}
      throw new Error(IAS.trust.blockedMessage ? IAS.trust.blockedMessage() : "Review needed before publishing (Publish › AI & review).");
    }
    var html = root.exportCompleteArticleWithName(name, { returnHTML: true });
    if (typeof html !== "string") throw new Error("The export builder returned nothing.");
    // the page title is the headline (or project name), not the file/link name (a slug)
    var pageTitle = articleMeta(html, projectName()).title;
    html = html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, function () { return "<title>" + escAttr(pageTitle) + "</title>"; });
    return html;
  }
  function download(blob, filename) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function fetchBytes(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status + " " + url);
      return r.arrayBuffer();
    }).then(function (b) { return new Uint8Array(b); });
  }
  // Studio-relative URL of an exported-page reference ("uploads/x" -> "/uploads/x").
  function studioURL(rel) {
    return new URL(rel, location.origin + location.pathname.replace(/[^/]*$/, "")).href;
  }
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(",")[1] || ""); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsDataURL(blob);
    });
  }
  function sha256Hex(bytes) {
    if (!(root.crypto && crypto.subtle && root.isSecureContext)) return Promise.resolve(null);
    return crypto.subtle.digest("SHA-256", bytes).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    }).catch(function () { return null; });
  }

  // Server detection (hosted link + analytics need `npm start`).
  var server = { checked: false, ok: false, info: null };
  function checkServer() {
    if (location.protocol === "file:") { server.checked = true; server.ok = false; return Promise.resolve(false); }
    return fetch("/api/publish", { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(function (r) {
        var ct = r.headers.get("content-type") || "";
        if (!r.ok || ct.indexOf("json") < 0) throw new Error("no server");
        return r.json();
      })
      .then(function (j) { server.checked = true; server.ok = true; server.info = j; return true; })
      .catch(function () { server.checked = true; server.ok = false; server.info = null; return false; });
  }

  /* ───────── share card ───────── */
  function storyMeta() {
    var parts = sections().filter(function (x) { return x && x.type === "article"; }).map(function (x) {
      return (x.title ? "<h1>" + escHtml(x.title) + "</h1>" : "") + (x.content || "");
    });
    return articleMeta("<body>" + parts.join("\n") + "</body>", projectName());
  }
  function setShare(blob) {
    if (share.url) try { URL.revokeObjectURL(share.url); } catch (e) {}
    share.blob = blob;
    share.url = blob ? URL.createObjectURL(blob) : null;
    return blob;
  }
  // The 3D view as it is on screen, cropped to fill w×h (false without WebGL).
  function drawStage(c, w, h) {
    var s = document.querySelector("a-scene");
    if (!s || !s.renderer || !s.camera || !s.canvas || !s.canvas.width) return false;
    try {
      s.renderer.render(s.object3D, s.camera); // the drawing buffer is only valid right after a render
      var src = s.canvas, sw = src.width, sh = src.height, k = Math.max(w / sw, h / sh);
      var dw = sw * k, dh = sh * k;
      c.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
      return true;
    } catch (e) { return false; }
  }
  function wrapLines(c, text, maxW, maxLines) {
    var words = String(text).split(/\s+/), lines = [], line = "", i;
    for (i = 0; i < words.length; i++) {
      var t = line ? line + " " + words[i] : words[i];
      if (c.measureText(t).width <= maxW || !line) { line = t; continue; }
      lines.push(line);
      line = words[i];
      if (lines.length === maxLines) break;
    }
    if (lines.length < maxLines) { if (line) lines.push(line); return lines; }
    var last = lines[maxLines - 1];
    while (last.length > 1 && c.measureText(last + "…").width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = last.replace(/[\s,.;:]+$/, "") + "…";
    return lines;
  }
  // 1200×630 PNG: current 3D view + dark gradient + kicker, title and description.
  // 2D article: the title picture (else the first picture) instead of the 3D stage
  function titlePicture() {
    if (!twoD()) return Promise.resolve(null);
    var src = "";
    try {
      var s0 = sections()[0];
      var m = s0 && s0.tc && s0.tc.media;
      if (m && m.type === "image" && m.src) src = m.src;
      if (!src && IAS.pictures2d && IAS.pictures2d.slots) src = (IAS.pictures2d.slots().filter(function (x) { return x && x.src; })[0] || {}).src || "";
    } catch (e) {}
    if (!src) return Promise.resolve(null);
    return new Promise(function (res) {
      var im = new Image();
      im.onload = function () { res(im.naturalWidth ? im : null); };
      im.onerror = function () { res(null); };
      im.src = src;
      setTimeout(function () { res(null); }, 6000);
    });
  }
  function drawPicture(c, im, w, h) {
    try {
      var k = Math.max(w / im.naturalWidth, h / im.naturalHeight), dw = im.naturalWidth * k, dh = im.naturalHeight * k;
      c.drawImage(im, (w - dw) / 2, (h - dh) / 2, dw, dh);
      c.getImageData(0, 0, 1, 1); // a picture from another site would make the card unsaveable
      return true;
    } catch (e) { c.fillStyle = "#1B1A17"; c.fillRect(0, 0, w, h); return false; }
  }
  function makeShareCard(meta) {
    meta = meta || storyMeta();
    return titlePicture().then(function (pic) { return makeShareCardWith(meta, pic); });
  }
  function makeShareCardWith(meta, pic) {
    return new Promise(function (resolve, reject) {
      var W = SHARE_W, H = SHARE_H, pad = 64, serif = "Georgia, 'Times New Roman', serif", sans = "system-ui, -apple-system, 'Segoe UI', sans-serif";
      var cv = document.createElement("canvas");
      cv.width = W; cv.height = H;
      var c = cv.getContext("2d");
      c.fillStyle = "#1B1A17";
      c.fillRect(0, 0, W, H);
      var has3d = pic ? drawPicture(c, pic, W, H) : twoD() ? false : drawStage(c, W, H);
      var g = c.createLinearGradient(0, has3d ? H * 0.2 : 0, 0, H);
      g.addColorStop(0, has3d ? "rgba(20,19,17,0)" : "#2A2723");
      g.addColorStop(1, "rgba(20,19,17,0.94)");
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      c.font = "700 64px " + serif;
      var tl = wrapLines(c, meta.title || "Interactive article", W - pad * 2, 3);
      c.font = "400 28px " + sans;
      var dl = meta.description ? wrapLines(c, meta.description, W - pad * 2, 2) : [];
      // Lay out from the bottom up.
      var dTop = H - pad - (dl.length ? (dl.length - 1) * 38 : 0);
      var tLast = dl.length ? dTop - 38 - 22 : H - pad;
      var tFirst = tLast - (tl.length - 1) * 74;
      var kicker = tFirst - 64 - 22;
      c.fillStyle = "#D6452F";
      c.fillRect(pad, kicker - 22 - 18, 56, 6);
      c.font = "700 22px " + sans;
      c.fillStyle = "#F4EFE6";
      c.fillText("INTERACTIVE STORY", pad, kicker);
      c.font = "700 64px " + serif;
      c.fillStyle = "#FFFFFF";
      tl.forEach(function (l, k) { c.fillText(l, pad, tFirst + k * 74); });
      c.font = "400 28px " + sans;
      c.fillStyle = "rgba(244,239,230,0.88)";
      dl.forEach(function (l, k) { c.fillText(l, pad, dTop + k * 38); });
      try {
        cv.toBlob(function (b) { if (b) resolve(b); else reject(new Error("The browser could not make the image.")); }, "image/png");
      } catch (e) { reject(e); }
    });
  }

  /* ───────── packaging ───────── */
  // Returns {html, files:[{name, data}], missing:[], blobs:[], libsLocal:[]}
  function preparePackage(opts) {
    opts = opts || {};
    return Promise.resolve().then(function () { return preparePackageNow(opts); });
  }
  function preparePackageNow(opts) {
    var html = buildArticleHTML(opts.name || projectName());
    var refs = collectRefs(html);
    var job = { html: html, files: [], missing: [], blobs: blobRefs(html), libs: [] };
    var p = Promise.resolve();
    if (opts.offlineLibs) {
      var used = {};
      cdnScripts(html).forEach(function (u) {
        var local = libName(u, used);
        p = p.then(function () {
          return fetchBytes(u).catch(function (err) {
            if (/aframe\.io\/releases\/1\.8\.0\/aframe\.min\.js$/.test(u)) return fetchBytes(studioURL("aframe.min.js")); // same version ships with the studio
            throw err;
          }).then(function (bytes) {
            job.files.push({ name: local, data: bytes });
            job.libs.push(local);
            job.html = job.html.split('"' + u + '"').join('"' + local + '"');
          }).catch(function () { job.missing.push(u + " (kept as online link)"); });
        });
      });
    }
    // A .gltf (unlike a .glb) loads its .bin and textures from next to it: package those too.
    p = p.then(function () { return withGltfDeps(refs); }).then(function (all) {
      var q = Promise.resolve();
      all.forEach(function (rel, i) {
        q = q.then(function () {
          if (opts.onProgress) opts.onProgress(i, all.length, rel);
          if (!opts.fetchFiles) { job.files.push({ name: rel, data: null }); return; }
          return fetchBytes(studioURL(rel)).then(function (bytes) {
            job.files.push({ name: rel, data: bytes });
          }).catch(function () { job.missing.push(rel); });
        });
      });
      return q;
    });
    if (video.blob && video.use && opts.includeVideo !== false) {
      p = p.then(function () {
        return video.blob.arrayBuffer().then(function (b) {
          job.files.push({ name: FALLBACK_NAME + "." + video.ext, data: new Uint8Array(b), generated: true });
        });
      });
    }
    // Share card: made automatically the first time, so pasted links show a rich preview.
    if (opts.shareCard !== false) {
      p = p.then(function () {
        if (share.blob) return;
        return makeShareCard(articleMeta(job.html, projectName())).then(setShare, function () {});
      }).then(function () {
        if (!share.blob) return;
        job.html = injectSocialMeta(job.html, { fallbackTitle: projectName(), image: SHARE_NAME });
        return share.blob.arrayBuffer().then(function (b) {
          job.files.push({ name: SHARE_NAME, data: new Uint8Array(b), generated: true });
        });
      });
    }
    return p.then(function () { return job; });
  }
  // refs + every buffer / image file the .gltf refs point to (relative to the .gltf), in order.
  function withGltfDeps(refs) {
    var out = refs.slice(), seen = {};
    out.forEach(function (r) { seen[r] = 1; });
    var q = Promise.resolve();
    refs.forEach(function (rel) {
      if (!/\.gltf$/i.test(rel)) return;
      q = q.then(function () {
        return fetch(studioURL(rel), { cache: "no-cache" }).then(function (r) {
          if (!r.ok) throw new Error(r.status);
          return r.json();
        }).then(function (g) {
          var dir = rel.replace(/[^/]*$/, "");
          [].concat(g.buffers || [], g.images || []).forEach(function (b) {
            if (!b || typeof b.uri !== "string" || /^data:/i.test(b.uri)) return;
            var u;
            try { u = cleanRef(dir + decodeURIComponent(b.uri)); } catch (e) { u = null; }
            if (u && !seen[u]) { seen[u] = 1; out.push(u); }
          });
        }).catch(function () { /* reported as missing when the .gltf itself is fetched */ });
      });
    });
    return q.then(function () { return out; });
  }
  var README = function (name, libs) {
    return [
      name,
      "=".repeat(Math.min(60, name.length)),
      "",
      "Made with Interactive Article Studio.",
      "",
      "How to put it online",
      "  Upload everything in this folder (keep the sub-folders) to any web host:",
      "  your CMS's file storage, GitHub Pages, Netlify, an S3 bucket, a school server…",
      "  The article is index.html.",
      "",
      "How to open it on this computer",
      "  Browsers block 3D models and media on pages opened straight from disk",
      "  (file://). Start a tiny local web server inside this folder instead, e.g.",
      "    python3 -m http.server 8000      then open http://localhost:8000/",
      "    npx serve .                      (Node.js)",
      "",
      libs ? "Libraries: A-Frame and helpers are included in lib/, so it works without internet." :
        "Libraries: A-Frame and troika-text load from public CDNs (internet needed).",
      "",
    ].join("\n");
  };

  /* ───────── video recording ───────── */
  var rec = null; // {cancel()}
  function recordVideo(o, ui) {
    o = o || {};
    var fps = o.fps || 30, W = o.width || 1280, H = o.height || 720;
    var mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].filter(function (t) {
      return root.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t);
    })[0];
    if (!root.MediaRecorder || !mime || !HTMLCanvasElement.prototype.captureStream) {
      return Promise.reject(new Error("This browser can't record video (MediaRecorder / canvas capture missing). Try Chrome, Edge or Firefox."));
    }
    var html = buildArticleHTML(projectName());
    if (html.indexOf('id="main-3d-scene"') < 0) return Promise.reject(new Error("The article has no 3D section to record."));
    var base = location.origin + location.pathname.replace(/[^/]*$/, "");
    // Muted playback: block <audio>, mute <video>, keep WebAudio suspended.
    var guard = "<base href=\"" + escAttr(base) + "\"><script>(function(){var P=HTMLMediaElement.prototype,pl=P.play;" +
      "P.play=function(){this.muted=true;this.volume=0;if(this.tagName==='AUDIO')return Promise.resolve();return pl.apply(this,arguments);};" +
      "['AudioContext','webkitAudioContext'].forEach(function(k){var A=window[k];if(!A)return;A.prototype.resume=function(){return Promise.resolve();};" +
      "window[k]=function(){var c=new A();try{c.suspend();}catch(e){}return c;};window[k].prototype=A.prototype;});" +
      "try{Object.defineProperty(window,'devicePixelRatio',{get:function(){return 1;}});}catch(e){}})();<\/script>" +
      "<style>html{scrollbar-width:none}html::-webkit-scrollbar{display:none}</style>";
    html = html.replace(/<head[^>]*>/i, function (m0) { return m0 + guard; });
    html = html.replace(/<script>\(function\(\)\{var C=[\s\S]*?<\/script>/, ""); // never play our own fallback

    var cancelled = false, frame, stream, recorder;
    var holder = ui.stage;
    var cssW = W, cssH = H; // devicePixelRatio is forced to 1 inside, so the canvas is W x H
    frame = document.createElement("iframe");
    frame.title = "Recording preview (muted)";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "width:" + cssW + "px;height:" + cssH + "px;border:0;transform-origin:0 0;transform:scale(" + (holder.clientWidth || 320) / cssW + ");pointer-events:none;background:#000";
    holder.style.height = Math.round(((holder.clientWidth || 320) / cssW) * cssH) + "px";
    holder.textContent = "";
    holder.appendChild(frame);
    function cleanup() {
      try { recorder && recorder.state !== "inactive" && recorder.stop(); } catch (e) {}
      try { stream && stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      if (frame) { frame.remove(); frame = null; }
      holder.style.height = "";
      rec = null;
    }
    rec = { cancel: function () { cancelled = true; } };

    return new Promise(function (resolve, reject) {
      function fail(e) { cleanup(); reject(e); }
      frame.onload = function () {
        var win = frame.contentWindow, doc = frame.contentDocument;
        var t0 = Date.now();
        (function waitScene() {
          if (cancelled) return fail(new Error("cancelled"));
          var sc = doc && doc.querySelector("a-scene");
          if (sc && sc.hasLoaded && sc.canvas) return setTimeout(begin, o.settleMs == null ? 2500 : o.settleMs);
          if (Date.now() - t0 > 60000) return fail(new Error("The 3D scene did not load within a minute."));
          ui.status("Loading the 3D scene…");
          setTimeout(waitScene, 250);
        })();
        function begin() {
          var sc = doc.querySelector("a-scene");
          var spacers = Array.prototype.slice.call(doc.querySelectorAll(".scene-spacer"));
          if (!spacers.length) return fail(new Error("The article has no 3D section to record."));
          var vh = win.innerHeight;
          var heights = spacers.map(function (s) { return Math.max(1, s.offsetHeight); });
          var total = heights.reduce(function (a, b) { return a + b; }, 0);
          var seconds = o.seconds > 0 ? o.seconds : Math.max(8, Math.min(120, Math.round((total / vh) * 4)));
          var segs = [], acc = 0;
          heights.forEach(function (h) { var d = (seconds * h) / total; segs.push({ start: +acc.toFixed(3), end: +(acc + d).toFixed(3) }); acc += d; });
          var docTop = function (el) { var r = el.getBoundingClientRect(); return r.top + win.scrollY; };
          var tops = spacers.map(docTop);
          function scrollAt(t) { // seconds -> scroll position (viewport middle runs through each spacer)
            for (var i = 0; i < segs.length; i++) {
              if (t <= segs[i].end || i === segs.length - 1) {
                var f = Math.max(0, Math.min(1, (t - segs[i].start) / Math.max(0.001, segs[i].end - segs[i].start)));
                return tops[i] + f * heights[i] - vh / 2;
              }
            }
            return 0;
          }
          win.scrollTo(0, Math.max(0, scrollAt(0)));
          try { stream = sc.canvas.captureStream(fps); } catch (e) { return fail(e); }
          var chunks = [];
          try {
            recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: o.bitrate || 6e6, videoKeyFrameIntervalCount: 15 });
          } catch (e) {
            recorder = new MediaRecorder(stream, { mimeType: mime });
          }
          recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
          var startAt = 0;
          recorder.onstop = function () {
            if (cancelled) return fail(new Error("cancelled"));
            var blob = new Blob(chunks, { type: mime.split(";")[0] });
            var ms = Date.now() - startAt;
            var finish = function (b) { cleanup(); resolve({ blob: b, segs: segs, ext: mime.indexOf("mp4") >= 0 ? "mp4" : "webm", seconds: ms / 1000, mime: mime }); };
            if (mime.indexOf("webm") < 0) return finish(blob);
            blob.arrayBuffer().then(function (ab) {
              finish(new Blob([fixWebmDuration(new Uint8Array(ab), ms)], { type: "video/webm" }));
            }).catch(function () { finish(blob); });
          };
          setTimeout(function () {
            recorder.start(1000);
            startAt = Date.now();
            (function step() {
              if (cancelled) { try { recorder.stop(); } catch (e) {} return; }
              var t = (Date.now() - startAt) / 1000;
              win.scrollTo(0, Math.max(0, scrollAt(Math.min(t, seconds))));
              ui.progress(Math.min(1, t / seconds), Math.max(0, Math.ceil(seconds - t)));
              if (t >= seconds + 0.3) { recorder.stop(); return; }
              requestAnimationFrame(step);
            })();
          }, 600); // let the first position settle
        }
      };
      frame.srcdoc = html;
    });
  }

  /* ───────── dialog ───────── */
  var CSS = [
    ".iap-ov{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);padding:16px;box-sizing:border-box}",
    ".iap-dlg{background:var(--surface,#FBF8F2);color:var(--ink,#1B1A17);border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.3);width:min(860px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;font-family:var(--font-ui,system-ui,sans-serif);font-size:14px;line-height:1.45}",
    ".iap-head{display:flex;align-items:center;gap:12px;padding:20px 24px 12px;border-bottom:1px solid var(--rule,#D9D1C3)}",
    ".iap-head h2{margin:0;font-family:var(--font-serif,Georgia,serif);font-size:24px;font-weight:600;flex:1}",
    ".iap-x{width:36px;height:36px;border:0;border-radius:6px;background:transparent;color:inherit;font-size:22px;cursor:pointer}.iap-x:hover{background:var(--paper-2,#EAE3D6)}",
    ".iap-body{display:flex;min-height:0;flex:0 1 auto;height:min(560px,calc(100vh - 170px))}",
    ".iap-details{margin:6px 0 10px;font-size:12px;line-height:1.4;color:var(--text-muted,#6B6358)}",
    ".iap-body[hidden]{display:none}",
    ".iap-check{padding:16px 24px 0;overflow:auto;min-height:0;flex:0 1 auto}",
    ".iap-check:empty{display:none}",
    ".iap-check:has(.ias-chk:not(.ias-chk-compact)){padding-bottom:22px;flex:1 1 auto}",
    ".iap-check .ias-chk-compact{margin-bottom:4px}",
    ".iap-tabs{display:flex;flex-direction:column;gap:2px;padding:12px;border-right:1px solid var(--rule,#D9D1C3);min-width:180px;background:var(--paper,#F4EFE6);border-bottom-left-radius:12px}",
    ".iap-tab{text-align:left;border:0;background:transparent;color:var(--text-2,#3D3830);padding:10px 12px;border-radius:6px;font:inherit;font-weight:600;cursor:pointer;display:flex;flex-direction:column;gap:1px}",
    ".iap-tab small{font-weight:400;color:var(--text-muted,#6B6358);font-size:12px}",
    ".iap-tab:hover{background:var(--paper-2,#EAE3D6)}.iap-tab[aria-selected=true]{background:var(--ink,#1B1A17);color:var(--paper,#F4EFE6)}.iap-tab[aria-selected=true] small{color:var(--paper-3,#E1D8C8)}",
    ".iap-panel{padding:20px 24px 24px;overflow:auto;flex:1;min-width:0}",
    ".iap-panel h3{margin:0 0 6px;font-size:18px;font-family:var(--font-serif,Georgia,serif)}",
    ".iap-lead{margin:0 0 16px;color:var(--text-2,#3D3830)}",
    ".iap-opt{display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid var(--rule,#D9D1C3);border-radius:8px;margin-bottom:8px;cursor:pointer;background:#fff0}",
    ".iap-opt:has(input:checked){border-color:var(--accent,#D6452F);background:var(--accent-soft,#F7DDD5)}",
    ".iap-opt input{margin-top:3px;accent-color:var(--accent,#D6452F)}.iap-opt b{display:block}.iap-opt span{color:var(--text-2,#3D3830)}",
    ".iap-badge{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;background:var(--accent,#D6452F);color:#fff;font-size:11px;font-weight:700;vertical-align:1px}",
    ".iap-check{display:flex;gap:8px;align-items:flex-start;margin:10px 0}.iap-check input{margin-top:3px;accent-color:var(--accent,#D6452F)}.iap-check small{display:block;color:var(--text-muted,#6B6358)}",
    ".iap-field{display:flex;flex-direction:column;gap:4px;margin:10px 0}.iap-field label{font-size:13px;font-weight:600;color:var(--text-2,#3D3830)}",
    ".iap-field input,.iap-field select,.iap-code{font:inherit;padding:9px 10px;border:1px solid var(--rule,#D9D1C3);border-radius:6px;background:var(--surface,#FBF8F2);color:var(--ink,#1B1A17)}",
    ".iap-field input:focus,.iap-field select:focus,.iap-code:focus{outline:none;border-color:var(--accent-2,#2E8C99);box-shadow:0 0 0 3px var(--focus-ring,rgba(46,140,153,.28))}",
    ".iap-row{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}.iap-row>.iap-field{flex:1;min-width:140px}",
    ".iap-code{width:100%;box-sizing:border-box;font-family:var(--font-mono,ui-monospace,monospace);font-size:12px;min-height:110px;resize:vertical}",
    ".iap-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}",
    ".iap-btn{border:0;border-radius:6px;padding:10px 18px;font:inherit;font-weight:600;cursor:pointer;background:var(--rule,#D9D1C3);color:var(--text-2,#3D3830)}",
    ".iap-btn:hover{background:var(--rule-strong,#C3B9A7)}.iap-btn.primary{background:var(--accent,#D6452F);color:#fff}.iap-btn.primary:hover{background:var(--accent-hover,#B8371F)}",
    ".iap-btn.danger{background:transparent;color:var(--danger,#B3261E);border:1px solid var(--danger,#B3261E);padding:6px 12px}",
    ".iap-btn:disabled{opacity:.5;cursor:not-allowed}",
    ".iap-btn:focus-visible,.iap-tab:focus-visible,.iap-x:focus-visible,.iap-opt input:focus-visible,.iap-check input:focus-visible{outline:2px solid var(--focus,#2E8C99);outline-offset:2px}",
    ".iap-note{padding:10px 12px;border-radius:8px;background:var(--paper-2,#EAE3D6);color:var(--text-2,#3D3830);margin:12px 0;font-size:13px}",
    ".iap-note.warn{background:var(--accent-soft,#F7DDD5);color:var(--danger-ink,#7A1A14)}",
    ".iap-note.ok{background:var(--ok-soft,#DCEBDD);color:var(--ok-ink,#23472D)}",
    ".iap-result{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start;margin-top:14px}.iap-result .iap-qr{width:168px;height:168px;flex-shrink:0;border:1px solid var(--rule,#D9D1C3);border-radius:6px;overflow:hidden;background:#fff}",
    ".iap-url{font-family:var(--font-mono,ui-monospace,monospace);font-size:13px;word-break:break-all}",
    ".iap-list{list-style:none;padding:0;margin:8px 0 0}.iap-item{border-top:1px solid var(--rule,#D9D1C3);padding:12px 0}",
    ".iap-item-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.iap-item-top a{font-weight:600;color:var(--accent-2-ink,#1F6E79)}",
    ".iap-kpis{display:flex;gap:18px;flex-wrap:wrap;margin:8px 0}.iap-kpi b{display:block;font-size:20px;font-family:var(--font-serif,Georgia,serif)}.iap-kpi span{font-size:12px;color:var(--text-muted,#6B6358)}",
    ".iap-bars{display:grid;grid-template-columns:minmax(80px,180px) 1fr 44px;gap:4px 8px;align-items:center;font-size:12px}",
    ".iap-bar{height:10px;background:var(--paper-3,#E1D8C8);border-radius:5px;overflow:hidden}.iap-bar i{display:block;height:100%;background:var(--accent-2,#2E8C99)}",
    ".iap-bars .lbl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.iap-bars .pct{text-align:right;font-family:var(--font-mono,ui-monospace,monospace)}",
    ".iap-stage{width:100%;max-width:420px;background:#000;border-radius:6px;overflow:hidden;margin-top:10px}",
    ".iap-prog{height:6px;background:var(--rule,#D9D1C3);border-radius:3px;overflow:hidden;margin-top:10px}.iap-prog i{display:block;height:100%;width:0;background:var(--accent-2,#2E8C99)}",
    ".iap-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}",
    ".iap-field[hidden]{display:none}",
    ".iap-plats{border:0;padding:0;margin:20px 0 0}.iap-plats legend{font-family:var(--font-serif,Georgia,serif);font-size:17px;font-weight:700;padding:0;margin-bottom:8px}",
    ".iap-plat-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}",
    ".iap-plat{display:flex;flex-direction:column;gap:1px;padding:8px 10px 8px 30px;border:1px solid var(--rule,#D9D1C3);border-radius:8px;cursor:pointer;position:relative;font-weight:600;font-size:13px}",
    ".iap-plat input{position:absolute;left:9px;top:10px;margin:0;accent-color:var(--accent,#D6452F)}.iap-plat small{font-weight:400;color:var(--text-muted,#6B6358);font-size:12px}",
    ".iap-plat.main{grid-column:1/-1;border-color:var(--accent,#D6452F);background:var(--accent-soft,#F7DDD5)}",
    ".iap-plat:has(input:checked){border-color:var(--accent-2,#2E8C99);box-shadow:0 0 0 1px var(--accent-2,#2E8C99) inset}.iap-plat:has(input:focus-visible){outline:2px solid var(--accent-2,#2E8C99);outline-offset:2px}",
    ".iap-plat-panel{margin-top:12px;padding:12px 14px;border-radius:8px;background:var(--paper,#F4EFE6)}.iap-plat-panel h4{margin:0 0 4px;font-size:15px}",
    ".iap-steps{font-size:13px;color:var(--text-2,#3D3830);margin:12px 0 0;padding-left:20px}.iap-steps li{margin:3px 0}",
    ".iap-small{font-size:12px;color:var(--text-muted,#6B6358);margin:8px 0 0}.iap-small summary{cursor:pointer}",
    ".iap-share img{display:block;width:100%;max-width:480px;height:auto;border-radius:6px;border:1px solid var(--rule,#D9D1C3)}",
    "@media (max-width:700px){.iap-body{flex-direction:column}.iap-tabs{flex-direction:row;overflow:auto;border-right:0;border-bottom:1px solid var(--rule,#D9D1C3);border-radius:0;min-width:0}.iap-tab{white-space:nowrap;flex:none}.iap-tab small{display:none}}",
    ".iap-link{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--accent-2-ink,#1F6E79);text-decoration:underline;cursor:pointer}",
    ".iap-next{margin:4px 0 0;font-size:13px;color:var(--text-2,#3D3830)}",
    ".iap-note b{font-weight:700}",
    /* E3: phones get a full-screen sheet; the tabs wrap onto two rows instead of scrolling sideways (no "Ba…") */
    "@media (max-width:700px){.iap-ov{padding:0;align-items:stretch}.iap-dlg{width:100%;max-height:none;height:100%;border-radius:0}.iap-head{padding:12px 16px 10px}.iap-head h2{font-size:20px}" +
      ".iap-body{height:auto;flex:1 1 auto;min-height:0}.iap-tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));overflow:visible;padding:8px;gap:4px;border-radius:0}" +
      ".iap-tab{white-space:normal;text-align:center;justify-content:center;padding:8px 6px;font-size:13px;line-height:1.2}.iap-panel{padding:14px 16px 20px}.iap-dlg>.iap-check{padding:10px 16px 0;flex:none;max-height:45vh;margin:0}.iap-dlg>.iap-check:has(.ias-chk:not(.ias-chk-compact)){flex:1 1 auto;max-height:none}" +
      ".iap-plat-grid{grid-template-columns:1fr 1fr}.iap-result .iap-qr{width:140px;height:140px}.iap-bars{grid-template-columns:minmax(60px,110px) 1fr 40px}.iap-code{max-width:100%}}",
    ".iap-launch{display:flex;flex-direction:column;gap:6px;padding:14px;margin:0 0 14px;border-radius:8px;background:var(--accent-soft,#F7DDD5);border:1px solid var(--accent,#D6452F)}",
    ".iap-launch button.iap-btn{align-self:flex-start;background:var(--accent,#D6452F)!important;color:#fff!important}",
    ".iap-launch p{margin:0;font-size:13px;color:var(--text-2,#3D3830)}",
  ].join("\n");
  function injectStyle() {
    if (document.getElementById("ias-publish-style")) return;
    var st = document.createElement("style");
    st.id = "ias-publish-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  function el(tag, attrs, html) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else if (attrs[k] != null && attrs[k] !== false) n.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    });
    if (html != null) n.innerHTML = html;
    return n;
  }
  function copyText(text, what) {
    var done = function () { toast((what || "Text") + " copied.", "success", 2500); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(); });
    } else fallbackCopy();
    function fallbackCopy() {
      var ta = el("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("Copy failed: select the text and copy it by hand.", "warning"); }
      ta.remove();
    }
  }

  var state = { tab: "download", lastUrl: "", slug: "", platform: "wordpress" };
  var dlg = null;

  var TABS = [
    { id: "download", label: "Download", sub: "Files for your website" },
    { id: "hosted", label: "Preview link", sub: "Colleagues on your Wi-Fi" },
    { id: "embed", label: "Embed", sub: "Put it in your news site" },
    { id: "video", label: "Video version", sub: "For older phones" },
    { id: "story", label: "Backup file", sub: "Keep or move the project" },
  ];
  // A 2D article (or one without 3D sections) never hears about 3D models, A-Frame or a video version.
  function twoD() {
    try { if (IAS.check && IAS.check.is2D) return IAS.check.is2D(); } catch (e) {}
    return !sections().some(function (s) { return s && s.type === "3d"; });
  }
  // A7 / A6: options that can't work here are hidden, not explained (the preview link needs the studio's server)
  function tabOk(id) { return !(id === "video" && twoD()) && !(id === "hosted" && server.checked && !server.ok); }
  var NEEDS_SERVER = "This only works when the studio runs on your office computer. Here it does not, so use Download instead.";
  var NEEDS_SERVER_TECH = "the studio's own server is not running for this copy (it runs as plain web pages).";
  function onPhone() {
    try { return Math.min(innerWidth, screen.width || innerWidth) < 700 || (matchMedia("(pointer:coarse)").matches && !matchMedia("(pointer:fine)").matches); } catch (e) { return false; }
  }
  function helpLink(label, id) {
    var b = el("button", { type: "button", class: "iap-link", text: label });
    b.addEventListener("click", function () { try { if (IAS.help && IAS.help.open) IAS.help.open(id); } catch (e) {} });
    return b;
  }
  /* A6: after every download, one status box: what was saved, where it went, and one plain next step */
  var NEXT = {
    zip: ["Next: send this ZIP to your web person (by email or a file-sharing link), or unzip it and upload the folder to your website. ", "How to put it online", "share-download"],
    html: ["Next: give this page to your web team with the article’s pictures (uploads folder). For one package that works on its own, download the ZIP instead. ", "What is in each download", "share-download"],
    plugin: ["Next: in WordPress go to Plugins › Add New › Upload Plugin and choose this file. ", "WordPress steps", "embed-wordpress"],
    share: ["Next: attach it to your social post or newsletter. ", null, null],
    video: ["Next: post it on social media, or keep it with the ZIP. ", null, null],
    story: ["Keep it somewhere safe. To open it later: Publish › Backup file › Open a backup file. ", null, null],
  };
  function savedNote(out, file, size, kind, extra) {
    if (!out) return;
    out.textContent = "";
    var where = onPhone() ? "to your phone’s downloads (Files app › Downloads, or the browser’s download list)" : "to your Downloads folder (or wherever your browser saves downloads)";
    var box = note("", "ok");
    box.appendChild(el("b", { text: "Saved “" + file + "”" + (size ? " (" + size + ")" : "") }));
    box.appendChild(document.createTextNode(" " + where + "." + (extra ? " " + extra : "")));
    out.appendChild(box);
    var nx = NEXT[kind];
    if (nx) {
      var p = el("p", { class: "iap-next", text: nx[0] });
      if (nx[1]) p.appendChild(helpLink(nx[1], nx[2]));
      out.appendChild(p);
    }
  }
  // New design (B): plain words first, the technical detail in one small "Details" line under it
  function details(text) { return el("p", { class: "iap-details", text: "Details: " + text }); }

  function openDialog(tab) {
    injectStyle();
    if (dlg) { selectTab(tab || state.tab); return; }
    if (tab) state.tab = tab;
    if (!tabOk(state.tab)) state.tab = "download";
    var returnFocus = document.activeElement;
    var ov = el("div", { class: "iap-ov" });
    var box = el("div", { class: "iap-dlg", role: "dialog", "aria-modal": "true", "aria-labelledby": "iap-title" });
    var head = el("div", { class: "iap-head" });
    head.appendChild(el("h2", { id: "iap-title", text: "Publish “" + projectName() + "”" }));
    var x = el("button", { type: "button", class: "iap-x", "aria-label": "Close" }, "&times;");
    head.appendChild(x);
    var body = el("div", { class: "iap-body" });
    var tabs = el("div", { class: "iap-tabs", role: "tablist", "aria-orientation": "vertical", "aria-label": "Ways to publish" });
    var panel = el("div", { class: "iap-panel", role: "tabpanel", tabindex: "0" });
    TABS.filter(function (t) { return tabOk(t.id); }).forEach(function (t) {
      var b = el("button", { type: "button", class: "iap-tab", role: "tab", id: "iap-tab-" + t.id, "aria-controls": "iap-panel", "data-tab": t.id });
      b.appendChild(el("span", { text: t.label }));
      b.appendChild(el("small", { text: t.sub }));
      b.addEventListener("click", function () { selectTab(t.id); });
      tabs.appendChild(b);
    });
    panel.id = "iap-panel";
    tabs.addEventListener("keydown", function (e) {
      var list = Array.prototype.slice.call(tabs.querySelectorAll(".iap-tab"));
      var i = list.indexOf(document.activeElement);
      if (i < 0) return;
      var n = null;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") n = (i + 1) % list.length;
      else if (e.key === "ArrowUp" || e.key === "ArrowLeft") n = (i - 1 + list.length) % list.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = list.length - 1;
      if (n == null) return;
      e.preventDefault();
      list[n].focus();
      selectTab(list[n].dataset.tab, true);
    });
    body.appendChild(tabs);
    body.appendChild(panel);
    box.appendChild(head);
    box.appendChild(body);
    ov.appendChild(box);
    document.body.appendChild(ov);
    // "Before you publish" (ias-check.js) sits in front of the ways to publish until it is clean
    // or the author chooses "Publish anyway"; it never blocks.
    var chk = el("div", { class: "iap-check" });
    box.insertBefore(chk, body);
    dlg = { ov: ov, box: box, tabs: tabs, panel: panel, returnFocus: returnFocus, chk: chk, body: body, passed: false };

    function focusables() {
      return Array.prototype.filter.call(
        box.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"),
        function (n) { return !n.disabled && n.offsetParent !== null && n.tabIndex !== -1; }
      );
    }
    ov.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); closeDialog(); }
      else if (e.key === "Tab") {
        var f = focusables();
        if (!f.length) return;
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
      e.stopPropagation(); // keep editor shortcuts (W/E/R, Delete…) out of the dialog
    });
    ov.addEventListener("keyup", function (e) { e.stopPropagation(); });
    ov.addEventListener("keypress", function (e) { e.stopPropagation(); });
    ov.addEventListener("mousedown", function (e) { if (e.target === ov) closeDialog(); });
    x.addEventListener("click", closeDialog);
    selectTab(state.tab, true);
    showCheck(forceCheck);
    forceCheck = false;
    checkServer().then(function () {
      if (!dlg) return;
      if (!server.ok) { var ht = dlg.tabs.querySelector('[data-tab="hosted"]'); if (ht) ht.remove(); if (state.tab === "hosted") { selectTab("download", true); return; } }
      render();
    });
  }
  var forceCheck = false;
  function focusTab() {
    setTimeout(function () { var t = dlg && dlg.tabs.querySelector('[data-tab="' + state.tab + '"]'); if (t) t.focus(); }, 0);
  }
  // full: the whole check panel (tabs hidden); otherwise a one-line summary above the tabs
  function showCheck(full) {
    if (!dlg || !dlg.chk) return;
    var C = IAS.check;
    if (!C || typeof C.render !== "function") { dlg.body.hidden = false; focusTab(); return; }
    var sum;
    try { sum = C.summary(); } catch (e) { console.warn("[IAS.publish] check failed", e); dlg.body.hidden = false; focusTab(); return; }
    var review = function () { showCheck(true); };
    var again = function () { if (dlg && !dlg.body.hidden) C.compact(dlg.chk, null, review); };
    var ttl = dlg.box.querySelector("#iap-title");
    if (!full && (sum.ready || dlg.passed)) {
      if (ttl) ttl.textContent = "Publish “" + projectName() + "”";
      C.compact(dlg.chk, sum, review);
      dlg.body.hidden = false;
      if (C.runLayout) C.runLayout(again);
      focusTab();
      return;
    }
    dlg.body.hidden = true;
    if (ttl) ttl.textContent = "Check before you publish";
    C.render(dlg.chk, { context: "publish", onChange: again, onPublish: function () {
      if (!dlg) return;
      dlg.passed = true;
      showCheck(false);
    } });
    setTimeout(function () { var b = dlg && dlg.chk.querySelector("button.is-primary"); if (b) b.focus(); }, 0);
  }
  function openCheck() {
    if (dlg) { showCheck(true); return; }
    forceCheck = true;
    openDialog();
  }
  function closeDialog() {
    if (!dlg) return;
    if (rec) { toast("Recording cancelled.", "info", 2500); rec.cancel(); }
    var rf = dlg.returnFocus;
    dlg.ov.remove();
    dlg = null;
    try { rf && rf.focus && rf.focus(); } catch (e) {}
  }
  // Escape also works when focus fell back to <body> (e.g. after "Publish link" re-renders
  // the panel and removes the focused button); not when another dialog has the focus.
  if (typeof document !== "undefined") document.addEventListener("keydown", function (e) {
    if (!dlg || e.key !== "Escape") return;
    var a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement && !dlg.ov.contains(a)) return;
    e.preventDefault();
    closeDialog();
  });
  function selectTab(id, keepFocus) {
    if (!dlg) return;
    if (!tabOk(id)) id = "download";
    state.tab = id;
    Array.prototype.forEach.call(dlg.tabs.querySelectorAll(".iap-tab"), function (b) {
      var on = b.dataset.tab === id;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      if (on) dlg.panel.setAttribute("aria-labelledby", b.id);
    });
    render();
    if (!keepFocus) {
      var t = dlg.tabs.querySelector('[data-tab="' + id + '"]');
      setTimeout(function () { t && t.focus(); }, 0);
    }
  }
  function render() {
    if (!dlg) return;
    var p = dlg.panel;
    p.textContent = "";
    ({ download: renderDownload, hosted: renderHosted, embed: renderEmbed, video: renderVideo, story: renderStory })[state.tab](p);
  }
  function field(label, input, id) {
    var f = el("div", { class: "iap-field" });
    input.id = id;
    f.appendChild(el("label", { for: id, text: label }));
    f.appendChild(input);
    return f;
  }
  function check(id, label, help, checked, disabled) {
    var w = el("label", { class: "iap-check", for: id });
    var c = el("input", { type: "checkbox", id: id });
    c.checked = !!checked;
    c.disabled = !!disabled;
    w.appendChild(c);
    var t = el("span");
    t.appendChild(document.createTextNode(label));
    if (help) t.appendChild(el("small", { text: help }));
    w.appendChild(t);
    return w;
  }
  function note(text, kind) { return el("div", { class: "iap-note" + (kind ? " " + kind : ""), role: kind === "warn" ? "note" : null, text: text }); }
  function btn(label, kind, onClick) {
    var b = el("button", { type: "button", class: "iap-btn" + (kind ? " " + kind : ""), text: label });
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }
  function busy(b, on, label) {
    if (!b) return;
    if (on) { b.dataset.label = b.textContent; b.textContent = label || "Working…"; b.disabled = true; }
    else { b.textContent = b.dataset.label || b.textContent; b.disabled = false; }
  }
  function videoCheck(id) {
    var has = !!video.blob;
    if (twoD()) { var off = check(id, "Video version", "", false, true); off.hidden = true; off.style.display = "none"; return off; }
    return check(id, "Include the video version as a fallback",
      has ? "Readers on weak devices or without 3D graphics see the recorded video instead of the live 3D view." :
        "Record one first in “Video version”. Readers on weak devices then see a video instead of the live 3D view.",
      has && video.use, !has);
  }

  /* Download tab */
  function renderDownload(p) {
    p.appendChild(el("h3", { text: "Download the article" }));
    p.appendChild(el("p", { class: "iap-lead", text: "Files you can give your web team, or upload to your website yourself." }));
    if (onPhone()) p.appendChild(note("On a phone: download the ZIP and send it to your web person (for example by email). Putting it on a website needs a computer." + (server.ok ? " To show it to colleagues on the same Wi-Fi, use Preview link." : ""), ""));
    var g = el("div", { role: "radiogroup", "aria-label": "Package type" });
    function opt(val, title, desc, badge, checked) {
      var l = el("label", { class: "iap-opt" });
      var r = el("input", { type: "radio", name: "iap-kind", value: val });
      r.checked = checked;
      l.appendChild(r);
      var s = el("div");
      var b = el("b", { text: title });
      if (badge) b.appendChild(el("span", { class: "iap-badge", text: badge }));
      s.appendChild(b);
      s.appendChild(el("span", { text: desc }));
      l.appendChild(s);
      g.appendChild(l);
    }
    var flat = twoD();
    opt("zip", "Everything in one ZIP file", flat ? "The article with every picture, chart and sound it needs. Give it to your web team, or unzip it and upload the folder as it is." :
      "The article with everything it needs (3D models, pictures, sounds). Give it to your web team, or unzip it and upload the folder as it is.", "Recommended", true);
    opt("html", "Only the page", "For web teams: the pictures and other files are not included.", null, false);
    p.appendChild(g);
    p.appendChild(details(flat ? "The ZIP holds index.html plus its files in the right folders. “Only the page” is one HTML file; copy the pictures (uploads/) and script files next to it yourself (the file lists what it needs)." :
      "The ZIP holds index.html plus every file it needs (3D models, images, audio, effect scripts). “Only the page” is one HTML file; copy the models, uploads/ and script files next to it yourself (the file lists what it needs)."));
    var name = el("input", { type: "text", value: slugify(projectName()), autocomplete: "off", spellcheck: "false" });
    p.appendChild(field("File name", name, "iap-dl-name"));
    var libs = flat ? check("iap-dl-libs", "Works without internet",
      "Copies the scripts the page loads from other websites into the ZIP, so it also works offline.", false) :
      check("iap-dl-libs", "Works without internet (adds about 1.5 MB)",
      "Copies the 3D viewer (A-Frame and troika-text) into the ZIP, so the article works offline and without other websites.", false);
    p.appendChild(libs);
    var vc = videoCheck("iap-dl-video");
    p.appendChild(vc);
    function sync() {
      var zipOn = g.querySelector("input:checked").value === "zip";
      libs.querySelector("input").disabled = !zipOn;
    }
    g.addEventListener("change", sync);
    sync();
    var out = el("div", { "aria-live": "polite", class: "iap-out" });
    var go = btn("Download", "primary", function () {
      var kind = g.querySelector("input:checked").value;
      var fname = slugify(name.value);
      video.use = !!(video.blob && vc.querySelector("input").checked);
      if (kind === "html") {
        try {
          if (!sections().length) throw new Error("Add at least one section to the article first (Write step).");
          // J2-1: the page's <title> is the current headline (exportCompleteArticleWithName put the file name there)
          var pageBlob = new Blob([buildArticleHTML(fname)], { type: "text/html" });
          download(pageBlob, fname + ".html");
          savedNote(out, fname + ".html", fmtBytes(pageBlob.size), "html");
          toast("Page saved: " + fname + ".html", "success");
          try { IAS.nav && IAS.nav.markPublished && IAS.nav.markPublished(); } catch (e) {}
          if (video.use) toast("Put " + FALLBACK_NAME + "." + video.ext + " (Video version › Download) next to the HTML file.", "info", 8000);
        } catch (e) { toast(e.message, "error"); }
        return;
      }
      busy(go, true, "Packing…");
      var prog = IAS.progress && IAS.progress.start ? IAS.progress.start({ id: "iap-zip-" + Date.now(), label: "Packing " + fname + ".zip", total: 0, cancellable: false }) : null;
      Promise.resolve().then(function () {
        return preparePackage({
          name: fname, fetchFiles: true, offlineLibs: libs.querySelector("input").checked,
          onProgress: function (i, n) { if (prog) prog.update(i, n); },
        });
      }).then(function (job) {
        var entries = [{ name: "index.html", data: job.html }].concat(job.files.filter(function (f) { return f.data; }));
        entries.push({ name: "README.txt", data: README(projectName(), job.libs.length > 0) });
        var blob = zip.build(entries);
        download(blob, fname + ".zip");
        if (prog) prog.done();
        try { IAS.nav && IAS.nav.markPublished && IAS.nav.markPublished(); } catch (e) {}
        savedNote(out, fname + ".zip", fmtBytes(blob.size), "zip");
        out.appendChild(details(entries.length + " files: index.html plus its pictures and scripts. Double-clicking index.html on a computer may not show everything; on a website it does."));
        problems(out, job);
        toast("ZIP package ready: " + fname + ".zip", "success");
      }).catch(function (e) {
        if (prog) prog.fail(e.message);
        toast("Packing failed: " + e.message, "error", 8000);
      }).then(function () { busy(go, false); });
    });
    var bs = el("div", { class: "iap-btns" });
    bs.appendChild(go);
    p.appendChild(bs);
    p.appendChild(out);
  }
  function problems(out, job) {
    if (job.missing.length) {
      out.appendChild(note("Not included (not found in the studio folder): " + job.missing.slice(0, 8).join(", ") + (job.missing.length > 8 ? " …" : "") + ". The page may refer to them in code only; check the article after unzipping.", "warn"));
    }
    if (job.blobs.length) {
      out.appendChild(note(job.blobs.length + " file(s) were added while the studio was not running on your office computer, so they will be missing. Add them again when it runs.", "warn"));
      out.appendChild(details("the files were only kept in browser memory (added without the Article Studio server)."));
    }
  }

  /* Hosted tab */
  function renderHosted(p) {
    p.appendChild(el("h3", { text: "Preview link" }));
    p.appendChild(el("p", { class: "iap-lead", text: "A link and QR code to show the article to colleagues: it only works on your office Wi-Fi, not on the internet. To put the article online, use Download or Embed." }));
    p.appendChild(details("copies the article to this studio's server (hosted link, /p/<name>/); works for phones on the same network while this computer and the studio run."));
    if (!server.checked) { p.appendChild(note("Checking whether the studio runs on your office computer…")); return; }
    if (!server.ok) { p.appendChild(note(NEEDS_SERVER, "warn")); p.appendChild(details(NEEDS_SERVER_TECH)); return; }
    var slug = el("input", { type: "text", value: state.slug || slugify(projectName()), autocomplete: "off", spellcheck: "false", "aria-describedby": "iap-slug-help", pattern: "[a-z0-9-]+", maxlength: "64" });
    p.appendChild(field("Link name", slug, "iap-slug"));
    var help = el("small", { id: "iap-slug-help", style: "color:var(--text-muted,#6B6358)" });
    p.appendChild(help);
    function upd() { help.textContent = "Address: " + location.origin + "/p/" + (slug.value || "…") + "/  (lowercase letters, digits, hyphens)"; }
    slug.addEventListener("input", upd);
    upd();
    var ana = check("iap-analytics", "Count readers (privacy-friendly)",
      "Opt-in. Counts views, reading time, how far people scroll and where they stop. No cookies, nothing stored on the reader's device, no IP addresses or personal data; skipped for readers with Do Not Track / Global Privacy Control.", false);
    p.appendChild(ana);
    var vc = videoCheck("iap-host-video");
    p.appendChild(vc);
    var out = el("div", { "aria-live": "polite" });
    var go = btn("Make the link", "primary", function () {
      var s = slug.value.trim().toLowerCase();
      if (!validSlug(s)) { toast("Link name: use lowercase letters, digits and single hyphens (a-z, 0-9, -).", "warning"); slug.focus(); return; }
      state.slug = s;
      video.use = !!(video.blob && vc.querySelector("input").checked);
      busy(go, true, "Publishing…");
      preparePackage({ name: s, fetchFiles: false }).then(function (job) {
        var html = job.html;
        if (ana.querySelector("input").checked) html = injectAnalytics(html, s);
        var files = [], blobs = [];
        var chain = Promise.resolve();
        job.files.forEach(function (f) {
          if (f.generated) chain = chain.then(function () { return blobToBase64(new Blob([f.data])).then(function (b64) { blobs.push({ path: f.name, base64: b64 }); }); });
          else files.push(f.name);
        });
        return chain.then(function () {
          return fetch("/api/publish", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ slug: s, title: projectName(), html: html, files: files, blobs: blobs, analytics: ana.querySelector("input").checked, sections: sectionLabels(html) }),
          });
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (!r.ok) throw new Error(j.error || "server answered " + r.status);
            return j;
          });
        }).then(function (j) {
          state.lastUrl = j.url;
          out.textContent = "";
          showLink(out, j);
          if (j.missing && j.missing.length) job.missing = job.missing.concat(j.missing);
          problems(out, job);
          try { IAS.nav && IAS.nav.markPublished && IAS.nav.markPublished(); } catch (e) {}
          toast("Published: " + j.url, "success");
          loadList(list);
        });
      }).catch(function (e) {
        toast("Publishing failed: " + e.message, "error", 8000);
      }).then(function () { busy(go, false); });
    });
    var bs = el("div", { class: "iap-btns" });
    bs.appendChild(go);
    p.appendChild(bs);
    p.appendChild(out);
    p.appendChild(el("h3", { text: "Published articles", style: "margin-top:24px" }));
    var list = el("ul", { class: "iap-list", "aria-live": "polite" });
    p.appendChild(list);
    loadList(list);
  }
  function showLink(out, j) {
    var wrap = el("div", { class: "iap-result" });
    var qr = el("div", { class: "iap-qr" });
    try { qr.innerHTML = qrSVG(j.url, { label: "QR code for " + j.url }); } catch (e) { qr.textContent = "URL too long for a QR code"; }
    wrap.appendChild(qr);
    var info = el("div", { style: "flex:1;min-width:220px" });
    var a = el("a", { href: j.url, target: "_blank", rel: "noopener", class: "iap-url", text: j.url });
    info.appendChild(el("b", { text: "Your link" }));
    info.appendChild(el("div")).appendChild(a);
    var lan = (j.lanUrls || []).filter(function (u) { return u !== j.url; });
    if (/\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(j.url) && lan.length) {
      info.appendChild(el("p", { style: "margin:10px 0 4px;font-size:13px", text: "“localhost” only works on this computer. On the same network (Wi-Fi/LAN) use:" }));
      lan.forEach(function (u) { info.appendChild(el("div", { class: "iap-url", text: u })); });
      try { qr.innerHTML = qrSVG(lan[0], { label: "QR code for " + lan[0] }); } catch (e) {}
      info.appendChild(el("small", { style: "color:var(--text-muted,#6B6358)", text: "The QR code uses the network address. The studio server listens on all network interfaces; a firewall may still block it." }));
    } else {
      info.appendChild(el("small", { style: "color:var(--text-muted,#6B6358)", text: "Reachable by others while this computer and the studio server are running." }));
    }
    var bs = el("div", { class: "iap-btns" });
    bs.appendChild(btn("Copy link", "", function () { copyText(lan[0] && /localhost|127\.0\.0\.1/.test(j.url) ? lan[0] : j.url, "Link"); }));
    bs.appendChild(btn("Embed code…", "", function () { selectTab("embed"); }));
    info.appendChild(bs);
    wrap.appendChild(info);
    out.appendChild(wrap);
  }
  function loadList(list) {
    list.textContent = "";
    list.appendChild(el("li", { class: "iap-item", text: "Loading…" }));
    fetch("/api/publish", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      list.textContent = "";
      if (!j.items || !j.items.length) { list.appendChild(el("li", { class: "iap-item", text: "Nothing published yet." })); return; }
      j.items.forEach(function (it) {
        var li = el("li", { class: "iap-item" });
        var top = el("div", { class: "iap-item-top" });
        top.appendChild(el("a", { href: it.path, target: "_blank", rel: "noopener", text: it.title || it.slug }));
        top.appendChild(el("span", { class: "iap-url", text: "/p/" + it.slug + "/" }));
        top.appendChild(el("span", { style: "flex:1" }));
        top.appendChild(btn("Use in embed", "", function () { state.lastUrl = location.origin + it.path; selectTab("embed"); }));
        var un = btn("Unpublish", "danger", function () {
          var q = "Unpublish “" + (it.title || it.slug) + "”?";
          var ask = IAS.confirmDialog ? IAS.confirmDialog({ title: q, text: "The link stops working. Your project is not affected.", ok: "Unpublish", danger: true }) : Promise.resolve(root.confirm(q + " The link stops working. Your project is not affected."));
          ask.then(function (yes) { if (yes) doUnpublish(); });
          function doUnpublish() { fetch("/api/publish/" + encodeURIComponent(it.slug), { method: "DELETE" }).then(function (r) {
            if (!r.ok) throw new Error("server answered " + r.status);
            toast("Unpublished /p/" + it.slug + "/", "success");
            loadList(list);
          }).catch(function (e) { toast("Unpublish failed: " + e.message, "error"); }); }
        });
        un.setAttribute("aria-label", "Unpublish " + (it.title || it.slug));
        top.appendChild(un);
        li.appendChild(top);
        if (it.analytics) {
          var dash = el("div", { text: "Loading reading statistics…", style: "font-size:13px;color:var(--text-muted,#6B6358);margin-top:6px" });
          li.appendChild(dash);
          fetch("/api/analytics/" + encodeURIComponent(it.slug), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (a) { renderStats(dash, a); })
            .catch(function () { dash.textContent = "Statistics unavailable."; });
        } else {
          li.appendChild(el("div", { style: "font-size:12px;color:var(--text-muted,#6B6358);margin-top:4px", text: "Reader statistics off (publish again with “Count readers” to turn them on)." }));
        }
        list.appendChild(li);
      });
    }).catch(function (e) {
      list.textContent = "";
      list.appendChild(el("li", { class: "iap-item", text: "Could not load the list: " + e.message }));
    });
  }
  function renderStats(dash, a) {
    dash.textContent = "";
    dash.style.color = "";
    var k = el("div", { class: "iap-kpis" });
    function kpi(v, l) { var d = el("div", { class: "iap-kpi" }); d.appendChild(el("b", { text: v })); d.appendChild(el("span", { text: l })); k.appendChild(d); }
    kpi(String(a.views || 0), "views");
    kpi(a.measured ? fmtDur(a.medianReadSec) : "–", "median reading time");
    kpi(a.measured ? Math.round(a.completionRate * 100) + "%" : "–", "read to the end");
    kpi(a.measured ? a.medianDepth + "%" : "–", "median scroll depth");
    dash.appendChild(k);
    if (!a.measured) { dash.appendChild(el("small", { style: "color:var(--text-muted,#6B6358)", text: "No finished visits yet. Numbers appear after readers leave the page." })); return; }
    var title = el("div", { style: "font-size:12px;font-weight:600;margin:6px 0 4px", text: "Readers who reached each section" });
    dash.appendChild(title);
    var bars = el("div", { class: "iap-bars", role: "list" });
    (a.sections || []).forEach(function (s) {
      var pct = Math.round(s.reachedRate * 100);
      var row = [el("span", { class: "lbl", text: s.label, title: s.label }), el("span", { class: "iap-bar", "aria-hidden": "true" }), el("span", { class: "pct", text: pct + "%" })];
      row[1].appendChild(el("i", { style: "width:" + pct + "%" }));
      var sr = el("span", { class: "iap-sr", role: "listitem", text: s.label + ": " + pct + "% of readers, average " + s.avgSec + " seconds" });
      bars.appendChild(sr);
      row.forEach(function (n) { bars.appendChild(n); });
    });
    dash.appendChild(bars);
  }
  function fmtDur(sec) {
    sec = Math.round(sec || 0);
    return sec < 60 ? sec + " s" : Math.floor(sec / 60) + " min " + (sec % 60) + " s";
  }

  /* Embed tab */
  var PLUGIN_DL = {
    wordpress: { label: "Download WordPress plugin (.zip)", file: "article-studio-embed.zip", files: function () { return wordpress.pluginFiles(); }, done: "Plugin saved. In WordPress: Plugins › Add New › Upload Plugin." },
    drupal: { label: "Download Drupal module (.zip)", file: "article_studio.zip", files: function () { return drupal.moduleFiles(); }, done: "Module saved. In Drupal: Extend › Add new module, or unzip it into modules/custom." },
    joomla: { label: "Download Joomla plugin (.zip)", file: "plg_content_articlestudio.zip", files: function () { return joomla.pluginFiles(); }, done: "Plugin saved. In Joomla: System › Install › Extensions › Upload Package File." },
  };
  function platformCode(id, o) {
    if (id === "wordpress") return shortcode(o);
    if (id === "drupal") return drupalTag(o);
    if (id === "joomla") return joomlaTag(o);
    return embedCode(o);
  }
  function isHostedLink(u) {
    try { var x = new URL(u); return x.origin === location.origin && /^\/p\/[a-z0-9-]+\/?$/.test(x.pathname); } catch (e) { return false; }
  }
  function renderEmbed(p) {
    p.appendChild(el("h3", { text: "Embed in another page" }));
    p.appendChild(el("p", { class: "iap-lead", text: "Put the article inside a news site, blog or CMS page. The article must be online first: your web person uploads the unzipped ZIP (from Download) to your website" + (server.ok ? ", or use the Preview link for colleagues" : "") + ". Then paste its address below." }));
    var wpHow = el("p", { class: "iap-small" });
    wpHow.appendChild(document.createTextNode("WordPress can’t take a ZIP of pages by itself: the folder goes on your web server (or a hosting service), and the shortcode below shows it in a post. "));
    wpHow.appendChild(helpLink("How to put it online", "share-download"));
    p.appendChild(wpHow);
    var url = el("input", { type: "url", value: state.lastUrl || "", placeholder: "https://example.com/my-article/", autocomplete: "off", spellcheck: "false" });
    p.appendChild(field("Article address (URL)", url, "iap-emb-url"));
    var row = el("div", { class: "iap-row" });
    var mode = el("select");
    [["vh", "Full screen height (recommended)"], ["px", "Fixed height"], ["ratio", "Aspect ratio"]].forEach(function (o) { mode.appendChild(el("option", { value: o[0], text: o[1] })); });
    row.appendChild(field("Size", mode, "iap-emb-mode"));
    var px = el("input", { type: "number", min: "200", max: "4000", step: "10", value: "720" });
    var pxF = field("Height (px)", px, "iap-emb-px");
    row.appendChild(pxF);
    var ratio = el("select");
    ["16:9", "4:3", "1:1", "9:16"].forEach(function (r) { ratio.appendChild(el("option", { value: r, text: r })); });
    var raF = field("Ratio", ratio, "iap-emb-ratio");
    row.appendChild(raF);
    p.appendChild(row);
    var title = el("input", { type: "text", value: projectName(), autocomplete: "off" });
    p.appendChild(field("Title (read out by screen readers)", title, "iap-emb-title"));
    p.appendChild(el("p", { style: "font-size:13px;color:var(--text-muted,#6B6358);margin:4px 0 0", text: "Readers scroll the article inside the frame, so a full-screen-height frame feels most natural." }));

    // Where are you publishing?
    var fs = el("fieldset", { class: "iap-plats" });
    fs.appendChild(el("legend", { text: "Where are you publishing?" }));
    var grid = el("div", { class: "iap-plat-grid", role: "radiogroup", "aria-label": "Where are you publishing?" });
    var cur = state.platform || "wordpress";
    PLATFORMS.forEach(function (pl) {
      var l = el("label", { class: "iap-plat" + (pl.badge ? " main" : "") });
      var r = el("input", { type: "radio", name: "iap-plat", value: pl.id });
      r.checked = pl.id === cur;
      l.appendChild(r);
      var t = el("span", { text: pl.name });
      if (pl.badge) t.appendChild(el("span", { class: "iap-badge", text: pl.badge }));
      l.appendChild(t);
      l.appendChild(el("small", { text: pl.kind === "plugin" ? (pl.id === "drupal" ? "module" : "plugin") : pl.kind === "link" ? "link + share card" : "HTML embed" }));
      grid.appendChild(l);
    });
    fs.appendChild(grid);
    p.appendChild(fs);
    var panel = el("div", { class: "iap-plat-panel", "aria-live": "polite" });
    p.appendChild(panel);
    var oembedNote = el("div");
    p.appendChild(oembedNote);

    // Share card (all platforms; essential for newsletters and social media)
    p.appendChild(el("h3", { text: "Share card", style: "margin-top:22px" }));
    p.appendChild(el("p", { class: "iap-lead", text: "A 1200 × 630 picture with the title over " + (twoD() ? "the title picture" : "the 3D view as it is on screen now") + ". ZIP downloads" + (server.ok ? " and preview links" : "") + " include it, so a pasted link can show a picture and title. (Details: share tags, Open Graph and Twitter card.)" }));
    var prevBox = el("div", { class: "iap-share" });
    var img = el("img", { alt: "Share card preview", width: "1200", height: "630" });
    prevBox.appendChild(img);
    p.appendChild(prevBox);
    var sb = el("div", { class: "iap-btns" });
    var makeB = btn(share.blob ? "Update share image" : "Make share image", "", function () {
      busy(makeB, true, "Drawing…");
      makeShareCard(storyMeta()).then(function (b) { setShare(b); showShare(); toast("Share image ready.", "success", 2500); })
        .catch(function (e) { toast("Could not make the share image: " + e.message, "error"); })
        .then(function () { busy(makeB, false); makeB.textContent = "Update share image"; });
    });
    var dlB = btn("Download share image", "", function () {
      if (share.blob) { download(share.blob, slugify(projectName()) + "-share.png"); savedNote(shareOut, slugify(projectName()) + "-share.png", fmtBytes(share.blob.size), "share"); }
    });
    var linkB = btn("Copy link", "", function () {
      var u = url.value.trim();
      if (!/^https?:\/\//i.test(u)) { toast("Paste the article address above first.", "warning"); url.focus(); return; }
      copyText(u, "Link");
    });
    sb.appendChild(makeB); sb.appendChild(dlB); sb.appendChild(linkB);
    p.appendChild(sb);
    var shareOut = el("div", { "aria-live": "polite", class: "iap-out" });
    p.appendChild(shareOut);
    function showShare() {
      prevBox.hidden = !share.url;
      if (share.url) img.src = share.url;
      dlB.disabled = !share.blob;
    }
    showShare();

    function opts() {
      return { url: url.value.trim() || "https://example.com/your-article/", title: title.value.trim(), mode: mode.value, px: px.value, ratio: ratio.value };
    }
    function codeBox(label, value, id, multi) {
      var c = multi ? el("textarea", { class: "iap-code", readonly: true, rows: "6" }) : el("input", { type: "text", readonly: true, class: "iap-code", style: "min-height:0" });
      c.value = value;
      panel.appendChild(field(label, c, id));
      return c;
    }
    function drawPanel() {
      var pl = PLATFORMS.filter(function (x) { return x.id === state.platform; })[0] || PLATFORMS[0];
      var o = opts();
      panel.textContent = "";
      panel.appendChild(el("h4", { text: pl.name }));
      var bs = el("div", { class: "iap-btns" });
      if (pl.kind === "plugin") {
        var tag = codeBox(pl.codeLabel, platformCode(pl.id, o), "iap-emb-tag");
        bs.appendChild(btn("Copy " + pl.codeLabel.replace(/^Shortcode$/, "shortcode"), pl.id === "wordpress" ? "primary" : "", function () { copyText(tag.value, pl.codeLabel); }));
        var d = PLUGIN_DL[pl.id];
        var plOut = el("div", { "aria-live": "polite", class: "iap-out" });
        bs.appendChild(btn(d.label, "", function () { var zb = zip.build(d.files()); download(zb, d.file); toast(d.done, "success", 7000); savedNote(plOut, d.file, fmtBytes(zb.size), pl.id === "wordpress" ? "plugin" : null, d.done); }));
        panel.appendChild(bs);
        panel.appendChild(plOut);
      } else if (pl.kind === "html") {
        var code = codeBox("HTML embed code", embedCode(o), "iap-emb-code", true);
        bs.appendChild(btn("Copy embed code", "primary", function () { copyText(code.value, "Embed code"); }));
        panel.appendChild(bs);
      } else {
        panel.appendChild(note("No iframe here: use the link and the share card below."));
      }
      var ol = el("ol", { class: "iap-steps" });
      pl.steps.forEach(function (t) { ol.appendChild(el("li", { text: t })); });
      panel.appendChild(ol);
      panel.appendChild(el("p", { class: "iap-small", text: PLATFORM_NOTE }));
      if (pl.kind === "plugin") {
        var det = el("details", { class: "iap-small" });
        det.appendChild(el("summary", { text: "No plugin? HTML embed code" }));
        var ta = el("textarea", { class: "iap-code", readonly: true, rows: "5", "aria-label": "HTML embed code" });
        ta.value = embedCode(o);
        det.appendChild(ta);
        panel.appendChild(det);
      }
      oembedNote.textContent = "";
      if (isHostedLink(o.url)) {
        oembedNote.appendChild(note("This preview link also offers oEmbed (" + location.origin + "/oembed). Tools that accept any oEmbed provider can embed it from the link alone. WordPress and most CMSs only auto-embed providers on their own list, so use the plugin, module or embed code there. With the Drupal module, a link pasted on its own line also works once its host is on the allowed list."));
      }
    }
    function upd() {
      pxF.hidden = mode.value !== "px";
      raF.hidden = mode.value !== "ratio";
      state.platform = (grid.querySelector("input:checked") || {}).value || "wordpress";
      drawPanel();
    }
    [url, mode, px, ratio, title].forEach(function (n) { n.addEventListener("input", upd); n.addEventListener("change", upd); });
    grid.addEventListener("change", upd);
    upd();
    if (!url.value) p.insertBefore(note("No address yet: the code uses a placeholder (example.com). Replace it with your article's URL."), fs);
  }

  /* Video tab */
  function renderVideo(p) {
    p.appendChild(el("h3", { text: "Video version" }));
    p.appendChild(el("p", { class: "iap-lead", text: "Records the 3D camera path as a muted video. Use it as a lightweight fallback: readers whose device is too weak for live 3D (or has no 3D graphics) see the video instead, still driven by scrolling. You can also download it for social media." }));
    var has3d = sections().some(function (s) { return s.type === "3d"; });
    if (!has3d) { p.appendChild(note("The article has no 3D section yet (Write › + Add section › 3D scene).", "warn")); }
    var row = el("div", { class: "iap-row" });
    var len = el("select");
    [["0", "Automatic (from scroll length)"], ["15", "15 seconds"], ["30", "30 seconds"], ["60", "1 minute"], ["90", "1.5 minutes"]].forEach(function (o) { len.appendChild(el("option", { value: o[0], text: o[1] })); });
    row.appendChild(field("Length", len, "iap-vid-len"));
    var size = el("select");
    [["1280x720", "1280 × 720 (HD)"], ["960x540", "960 × 540 (smaller file)"], ["1920x1080", "1920 × 1080 (Full HD)"], ["720x1280", "720 × 1280 (vertical)"]].forEach(function (o) { size.appendChild(el("option", { value: o[0], text: o[1] })); });
    row.appendChild(field("Size", size, "iap-vid-size"));
    p.appendChild(row);
    var stage = el("div", { class: "iap-stage", "aria-hidden": "true" });
    var prog = el("div", { class: "iap-prog", role: "progressbar", "aria-label": "Recording progress", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0" });
    var bar = el("i");
    prog.appendChild(bar);
    var status = el("p", { "aria-live": "polite", style: "margin:8px 0 0;font-size:13px" });
    var bs = el("div", { class: "iap-btns" });
    var recB = btn(video.blob ? "Record again" : "Record video", "primary");
    var cancelB = btn("Cancel", "");
    cancelB.hidden = true;
    recB.disabled = !has3d;
    bs.appendChild(recB);
    bs.appendChild(cancelB);
    p.appendChild(bs);
    p.appendChild(stage);
    p.appendChild(prog);
    p.appendChild(status);
    stage.hidden = true; prog.hidden = true;
    var result = el("div");
    p.appendChild(result);
    function showResult() {
      result.textContent = "";
      if (!video.blob) return;
      result.appendChild(note("Video ready: " + fmtBytes(video.blob.size) + ", " + Math.round(video.seconds || 0) + " s, " + video.ext.toUpperCase() + ".", "ok"));
      var useC = check("iap-vid-use", "Use as fallback in exports", "Adds the video to ZIP downloads" + (server.ok ? " and preview links" : "") + ", and a tiny script that shows it on weak devices or when 3D is unavailable.", video.use);
      useC.querySelector("input").addEventListener("change", function (e) { video.use = e.target.checked; });
      result.appendChild(useC);
      var b2 = el("div", { class: "iap-btns" });
      var vOut = el("div", { "aria-live": "polite", class: "iap-out" });
      b2.appendChild(btn("Download video", "", function () { download(video.blob, slugify(projectName()) + "-video." + video.ext); savedNote(vOut, slugify(projectName()) + "-video." + video.ext, fmtBytes(video.blob.size), "video"); }));
      result.appendChild(b2);
      result.appendChild(vOut);
    }
    showResult();
    cancelB.addEventListener("click", function () { if (rec) rec.cancel(); });
    recB.addEventListener("click", function () {
      if (rec) return;
      var wh = size.value.split("x");
      recB.disabled = true; cancelB.hidden = false; stage.hidden = false; prog.hidden = false;
      bar.style.width = "0";
      status.textContent = "Preparing a muted playback of the article…";
      var gp = IAS.progress && IAS.progress.start ? IAS.progress.start({ id: "iap-rec-" + Date.now(), label: "Recording video", total: 100, cancellable: true, onCancel: function () { rec && rec.cancel(); } }) : null;
      recordVideo({ seconds: +len.value, width: +wh[0], height: +wh[1] }, {
        stage: stage,
        status: function (t) { status.textContent = t; },
        progress: function (f, left) {
          bar.style.width = Math.round(f * 100) + "%";
          prog.setAttribute("aria-valuenow", String(Math.round(f * 100)));
          status.textContent = "Recording… " + left + " s left";
          if (gp) gp.update(Math.round(f * 100), 100);
        },
      }).then(function (r) {
        if (video.url) URL.revokeObjectURL(video.url);
        video.blob = r.blob; video.ext = r.ext; video.segs = r.segs; video.seconds = r.seconds; video.use = true;
        if (gp) gp.done();
        status.textContent = "Done.";
        toast("Video version recorded.", "success");
      }).catch(function (e) {
        if (gp) gp.fail(e.message === "cancelled" ? "Cancelled" : e.message);
        status.textContent = e.message === "cancelled" ? "Recording cancelled." : "";
        if (e.message !== "cancelled") toast("Recording failed: " + e.message, "error", 8000);
      }).then(function () {
        if (!dlg) return;
        recB.disabled = false; recB.textContent = video.blob ? "Record again" : "Record video";
        cancelB.hidden = true; stage.hidden = true; prog.hidden = true;
        showResult();
      });
    });
  }

  /* Story tab */
  function renderStory(p) {
    p.appendChild(el("h3", { text: "Backup file" }));
    p.appendChild(el("p", { class: "iap-lead", text: "One file with the whole project: text, sections, scene and camera paths. Keep it as a backup, or open it in another copy of the studio." }));
    p.appendChild(note("Pictures and sounds are not inside this file. For a complete copy of the article, use Download (ZIP)."));
    p.appendChild(details("for web teams: an open .story.json file (format described in the studio's docs). Pictures and sounds are listed by name; keep the studio's uploads and audio folders with it."));
    var bs = el("div", { class: "iap-btns" });
    var stOut = el("div", { "aria-live": "polite", class: "iap-out" });
    var ex = btn("Save backup file", "primary", function () {
      busy(ex, true, "Exporting…");
      exportStory().then(function (r) { if (r) savedNote(stOut, r.file, r.size, "story"); }).catch(function (e) { toast("Story export failed: " + e.message, "error"); }).then(function () { busy(ex, false); });
    });
    bs.appendChild(ex);
    var file = el("input", { type: "file", accept: ".json,.story.json,application/json", class: "iap-sr", id: "iap-story-file", tabindex: "-1", "aria-hidden": "true", style: "display:none" }); // opened by the button; a styled file input showed as a stray red icon
    var im = btn("Open a backup file…", "", function () { file.click(); });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      file.value = "";
      if (f) importStoryFile(f);
    });
    bs.appendChild(im);
    p.appendChild(bs);
    p.appendChild(stOut);
    p.appendChild(file);
  }
  function exportStory() {
    var m = root.sceneManagerInstance;
    if (!m || !m.captureSceneData) return Promise.reject(new Error("The scene is not ready yet."));
    var data = m.captureSceneData();
    delete data.grid;
    var paths = storyAssetPaths(data);
    var assets = [];
    var chain = Promise.resolve();
    paths.forEach(function (pth) {
      chain = chain.then(function () {
        return fetchBytes(studioURL(pth)).then(function (b) {
          return sha256Hex(b).then(function (h) { var a = { path: pth, size: b.length }; if (h) a.sha256 = h; assets.push(a); });
        }).catch(function () { assets.push({ path: pth, missing: true }); });
      });
    });
    return chain.then(function () {
      var story = makeStory(data, { name: projectName(), assets: assets, createdWith: "Interactive Article Studio" + (root.AFRAME && AFRAME.version ? " (A-Frame " + AFRAME.version + ")" : "") });
      var blob = new Blob([JSON.stringify(story, null, 2)], { type: "application/json" });
      download(blob, slugify(projectName()) + ".story.json");
      toast("Backup file saved (" + fmtBytes(blob.size) + ").", "success");
      return { file: slugify(projectName()) + ".story.json", size: fmtBytes(blob.size) };
    });
  }
  function importStoryFile(f) {
    if (f.size > 200 * 1024 * 1024) { toast("That file is too large for a story (over 200 MB).", "error"); return; }
    f.text().then(function (txt) {
      var obj;
      try { obj = JSON.parse(txt); } catch (e) { throw new Error("The file is not valid JSON."); }
      var err = validateStory(obj);
      if (err) throw new Error(err);
      return importStory(obj);
    }).catch(function (e) { toast("Import failed: " + e.message, "error", 8000); });
  }
  function importStory(story) {
    var m = root.sceneManagerInstance;
    if (!m || !m.restoreScene) return Promise.reject(new Error("The scene is not ready yet."));
    var missingNote = (story.assets || []).filter(function (a) { return a && a.missing; }).length;
    // Same flow as Project › New scene: asks "Save changes?" first, then clears.
    var clear = IAS.project && IAS.project.newScene ? IAS.project.newScene() : (IAS.confirmDialog ? IAS.confirmDialog({ title: "Replace the current scene with the imported story?", text: "Unsaved changes will be lost.", ok: "Replace", danger: true }) : Promise.resolve(root.confirm("Replace the current scene with the imported story? Unsaved changes will be lost.")));
    return Promise.resolve(clear).then(function (ok) {
      if (!ok) return false;
      try { IAS.history && IAS.history.flush && IAS.history.flush(); } catch (e) {}
      var data = JSON.parse(JSON.stringify(story.data));
      if (IAS.history && typeof IAS.history._apply === "function") IAS.history._apply(data, { full: true });
      else m.restoreScene(data);
      try { IAS.project && IAS.project.setName && IAS.project.setName((story.project && story.project.name) || "Imported story"); } catch (e) {}
      setTimeout(function () {
        try { IAS.history && IAS.history.capture && IAS.history.capture("Import story"); } catch (e) {}
        try { IAS.project && IAS.project.refresh && IAS.project.refresh(); } catch (e) {}
        try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
        try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
        try { IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus(); } catch (e) {}
      }, 900);
      toast("Imported “" + ((story.project && story.project.name) || "story") + "”. Save it to keep it as a project." + (missingNote ? " " + missingNote + " media file(s) were missing when it was exported." : ""), "success", 7000);
      closeDialog();
      return true;
    });
  }

  /* ───────── entry points: Publish stage button + nav action ───────── */
  function injectLaunchers() {
    var panel = document.getElementById("save-load-panel");
    if (panel && !document.getElementById("iap-launch")) {
      var box = el("div", { class: "iap-launch", id: "iap-launch" });
      var b = el("button", { type: "button", class: "iap-btn primary", "aria-haspopup": "dialog", text: "Publish…" });
      b.addEventListener("click", function () { openDialog(); });
      box.appendChild(b);
      box.appendChild(el("p", { text: "Download as ZIP, embed code for news sites and WordPress, share picture, backup file." }));
      var h = panel.querySelector("h3");
      if (h && h.nextSibling) panel.insertBefore(box, h.nextSibling); else panel.insertBefore(box, panel.firstChild);
    }
    // No "Publish…" sub-tab in the Publish step: it was a button dressed as a tab.
    // The one Publish button is in the top bar (ias-guide-publish).
  }
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest && e.target.closest('.ias-seg-action[data-panel="ias-publish"]');
    if (!t) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openDialog();
  }, true);

  // An open dialog follows project switches / saves / renames (its title named the old project).
  function syncTitle() {
    setTimeout(function () {
      var t = dlg && document.getElementById("iap-title");
      var want = "Publish “" + projectName() + "”";
      var tx = t && t.firstChild; // keep the help "?" button ias-help.js appends
      if (tx && tx.nodeType === 3 && tx.nodeValue !== want) tx.nodeValue = want;
    }, 0);
  }
  ["ias:project-loaded", "ias:project-saved", "ias:change"].forEach(function (ev) { root.addEventListener(ev, syncTitle); });

  API.open = openDialog;
  API.openCheck = openCheck;
  // the ways to publish, without the check in front (the Check step already showed it: IAS.check.mount)
  API.openWays = function (tab) {
    if (dlg) { dlg.passed = true; showCheck(false); selectTab(tab || state.tab); return; }
    openDialog(tab);
    if (dlg) { dlg.passed = true; showCheck(false); }
  };
  API.close = closeDialog;
  API.exportStory = exportStory;
  API.importStory = importStory;
  API.preparePackage = preparePackage;
  API.recordVideo = recordVideo;
  API.checkServer = checkServer;
  API._video = video;

  function boot() {
    injectStyle();
    injectLaunchers();
    var n = 0;
    (function again() { // panels / nav may be built later
      if (!document.getElementById("iap-launch") && ++n < 40) { injectLaunchers(); setTimeout(again, 250); }
    })();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof window !== "undefined" ? window : globalThis);
