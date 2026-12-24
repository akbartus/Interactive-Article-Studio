#!/bin/sh
# Regenerate build/icon.icns (macOS), build/icon.ico (Windows) and
# build/icon.png (1024 px) from public/favicon.svg.
# Uses only tools that ship with macOS + Xcode Command Line Tools
# (swiftc, iconutil, python3). Nothing is downloaded.
set -eu
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

swiftc -O scripts/render-svg-icon.swift -o "$TMP/render"

# macOS icon grid: 824 px artwork centred on a 1024 px transparent canvas.
python3 -I - "$TMP/icon-mac.svg" <<'PY'
import sys
svg = open("public/favicon.svg").read()
pad = (64 * 1024 / 824 - 64) / 2
box = f'viewBox="{-pad:.4f} {-pad:.4f} {64 + 2 * pad:.4f} {64 + 2 * pad:.4f}"'
out = svg.replace('viewBox="0 0 64 64"', box, 1)
assert out != svg, "favicon.svg viewBox changed; update make-icons.sh"
open(sys.argv[1], "w").write(out)
PY

mkdir -p build "$TMP/AppIcon.iconset" "$TMP/win"
for s in 16 32 128 256 512; do
  "$TMP/render" "$TMP/icon-mac.svg" "$TMP/AppIcon.iconset/icon_${s}x${s}.png" "$s"
  "$TMP/render" "$TMP/icon-mac.svg" "$TMP/AppIcon.iconset/icon_${s}x${s}@2x.png" "$((s * 2))"
done
iconutil -c icns -o build/icon.icns "$TMP/AppIcon.iconset"

"$TMP/render" public/favicon.svg build/icon.png 1024
for s in 16 24 32 48 64 128 256; do
  "$TMP/render" public/favicon.svg "$TMP/win/$s.png" "$s"
done
# Write a PNG-compressed .ico (Windows Vista+) containing all sizes.
python3 -I - "$TMP/win" build/icon.ico <<'PY'
import os, struct, sys
src, out = sys.argv[1], sys.argv[2]
sizes = [16, 24, 32, 48, 64, 128, 256]
blobs = [open(os.path.join(src, f"{s}.png"), "rb").read() for s in sizes]
offset = 6 + 16 * len(sizes)
entries = b""
for s, b in zip(sizes, blobs):
    entries += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(b), offset)
    offset += len(b)
with open(out, "wb") as f:
    f.write(struct.pack("<HHH", 0, 1, len(sizes)) + entries + b"".join(blobs))
PY
echo "Wrote build/icon.icns build/icon.ico build/icon.png"
