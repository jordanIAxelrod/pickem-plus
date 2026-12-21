#!/bin/sh
# Builds the zip to upload to the Chrome Web Store / Opera add-ons / GitHub Releases.
set -e
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./manifest.json').version")
OUT="release/pickem-plus-v$VERSION.zip"
mkdir -p release
rm -f "$OUT"
zip -rq "$OUT" manifest.json dist content popup icons -x "*.DS_Store"
echo "$OUT"
