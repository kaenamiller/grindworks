#!/usr/bin/env bash
# Rebuild public/models/skater.glb from scripts/build_skater.py (original, code-authored asset).
#   1. Blender (headless) models, weights and exports the skinned rider + 6-bone board.
#   2. glTF-Transform quantizes + meshopt-compresses it (decoded in-browser by three's MeshoptDecoder).
# Needs: blender (4.2+), node/npx (downloads @gltf-transform/cli on first run).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
blender --background --factory-startup --python "$ROOT/scripts/build_skater.py" -- "$TMP/skater_raw.glb" 2>&1 | grep -E '^SKATER|Error|Traceback' || true
test -s "$TMP/skater_raw.glb"
(cd "$TMP" && npx -y @gltf-transform/cli@4.5.1 meshopt "$TMP/skater_raw.glb" "$TMP/skater.glb" --level high)
mkdir -p "$ROOT/public/models"
cp "$TMP/skater.glb" "$ROOT/public/models/skater.glb"
ls -l "$ROOT/public/models/skater.glb"
