#!/bin/zsh

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
ARCHIVE_PATH="$DIST_DIR/text-replace-all-extension.zip"

mkdir -p "$DIST_DIR"
rm -f "$ARCHIVE_PATH"

cd "$ROOT_DIR"
zip -r "$ARCHIVE_PATH" \
  manifest.json \
  background.js \
  content.js \
  popup.html \
  popup.css \
  popup.js \
  README.md \
  >/dev/null

echo "Created $ARCHIVE_PATH"
