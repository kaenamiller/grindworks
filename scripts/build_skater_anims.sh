#!/usr/bin/env bash
# Rebuild public/models/skater_anims.glb from scripts/build_skater_anims.py (original, code-authored clips).
#   Blender (headless) solves the keyposes, keys 7 NLA actions on a mesh-less 23-bone armature and
#   exports them sampled at 30 Hz. No meshes, materials or textures: animation data only.
# Needs: blender (4.4+ / 5.x).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
blender --background --factory-startup --python "$ROOT/scripts/build_skater_anims.py" -- "$TMP/skater_anims.glb" 2>&1 \
  | grep -E '^SKATER_ANIMS|Error|Traceback|line [0-9]+' || true
test -s "$TMP/skater_anims.glb"
mkdir -p "$ROOT/public/models"
cp "$TMP/skater_anims.glb" "$ROOT/public/models/skater_anims.glb"
ls -l "$ROOT/public/models/skater_anims.glb"
