#!/bin/bash
# Regenerates every icon from branding/source/logo-1024.png (a transparent
# render of branding/source/logo.svg). macOS only: uses sips + iconutil.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/branding/source/logo-1024.png"
OUT="$ROOT/branding/chromium"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

resize() { sips -s format png -z "$1" "$1" "$SRC" --out "$2" >/dev/null; }

for s in 16 24 32 48 64 128 256; do resize "$s" "$OUT/product_logo_$s.png"; done
for s in 24 48 64 128 256; do cp "$OUT/product_logo_$s.png" "$OUT/linux/product_logo_$s.png"; done
for s in 16 32 48 128; do resize "$s" "$ROOT/extension/public/icons/icon-$s.png"; done
cp "$ROOT/branding/source/logo.svg" "$ROOT/extension/public/icons/logo.svg"

mkdir -p "$TMP/app.iconset"
for s in 16 32 128 256 512; do
  resize "$s" "$TMP/app.iconset/icon_${s}x${s}.png"
  resize $((s * 2)) "$TMP/app.iconset/icon_${s}x${s}@2x.png"
done
iconutil -c icns "$TMP/app.iconset" -o "$OUT/mac/app.icns"

for s in 16 24 32 48 64 256; do resize "$s" "$TMP/ico_$s.png"; done
python3 "$ROOT/scripts/make_ico.py" "$OUT/win/chromium.ico" "$TMP"/ico_16.png "$TMP"/ico_24.png "$TMP"/ico_32.png "$TMP"/ico_48.png "$TMP"/ico_64.png "$TMP"/ico_256.png
echo "Icons regenerated."
