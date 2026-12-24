// electron-builder "beforePack" hook: stop a build early when node_modules
// does not contain the native binaries for the platform/arch being packaged.
//
// electron-builder copies node_modules from the build machine as-is
// (npmRebuild is off: onnxruntime-node and sharp are N-API prebuilds that
// work in Electron without recompiling). So a Windows or Intel-Mac package
// built on an Apple Silicon Mac would silently ship WITHOUT working TTS
// unless the matching prebuilt packages were installed first.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ARCH = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64", 4: "universal" };

module.exports = async function beforePack(context) {
  const platform = context.electronPlatformName; // darwin | win32 | linux
  const arch = ARCH[context.arch] || String(context.arch);
  const root = context.packager.projectDir;
  const nm = (...p) => path.join(root, "node_modules", ...p);

  const archs = arch === "universal" ? ["arm64", "x64"] : [arch];
  const missing = [];
  for (const a of archs) {
    const ort = nm("onnxruntime-node", "bin", "napi-v3", platform, a, "onnxruntime_binding.node");
    if (!fs.existsSync(ort)) missing.push(path.relative(root, ort));
    const sharpPkg = nm("@img", `sharp-${platform}-${a}`, "package.json");
    if (!fs.existsSync(sharpPkg)) missing.push(path.relative(root, path.dirname(sharpPkg)));
    if (platform !== "win32") {
      const vips = nm("@img", `sharp-libvips-${platform}-${a}`, "package.json");
      if (!fs.existsSync(vips)) missing.push(path.relative(root, path.dirname(vips)));
    }
  }
  for (const f of [path.join(root, "models", "kokoro", "onnx", "model_quantized.onnx"), path.join(root, "public", "index.html")]) {
    if (!fs.existsSync(f)) missing.push(path.relative(root, f));
  }

  // Every local module the app imports must be inside the packaged files
  // ("main.js", "server*.js" in package.json build.files).
  const packaged = (rel) => /^(main|server[^/]*)\.js$/.test(rel);
  const seen = new Set();
  const walk = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) return missing.push(`${rel} (imported but not found)`);
    if (!packaged(rel)) missing.push(`${rel} (imported but not matched by build.files)`);
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
      walk(path.relative(root, path.resolve(path.dirname(file), m[1])).split(path.sep).join("/"));
    }
  };
  walk("main.js");

  if (missing.length) {
    const npmFix = archs
      .map((a) => `npm install --no-save --os=${platform} --cpu=${a} sharp@$(node -p "require('sharp/package.json').version")`)
      .join("\n    ");
    throw new Error(
      `Cannot package ${platform}-${arch}: missing\n  - ${missing.join("\n  - ")}\n\n` +
        `Native packages must match the target. Build on a ${platform}-${arch} machine/CI runner (recommended), ` +
        `or add the prebuilt packages first (downloads ~8-20 MB):\n    ${npmFix}\n` +
        "See docs/DESKTOP.md > Cross-building.",
    );
  }
  console.log(`  • native prebuilds present for ${platform}-${arch} (onnxruntime-node, sharp)`);
};
