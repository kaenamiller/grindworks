#!/usr/bin/env bash
# Rebuild public/models/harbor_kit.glb from scripts/build_harbor_kit.py (original, code-authored asset).
#   1. Blender (headless) models, bevels and vertex-colours the Direction G harbor architecture kit
#      (split-shell induction-ring portals + pylons, the ribbed drydock mega-arch, kiosks, full-wall mural
#      bays, crane, monorail, five skyline archetypes, plaza canopies / canopy-tree planters / lamp masts,
#      the seawall podium strip, pipe racks, vent clusters and curb bumpers), bakes real Cycles raytraced
#      ambient occlusion into per-corner vertex colours (multiplied onto the palette) and exports a GLB.
#   2. glTF-Transform quantizes + meshopt-compresses it (decoded in-browser by three's MeshoptDecoder).
# Needs: blender (4.2+, Cycles; tested on 5.2 LTS), node/npx (downloads @gltf-transform/cli on first run).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
blender --background --factory-startup --python "$ROOT/scripts/build_harbor_kit.py" -- "$TMP/harbor_kit_raw.glb" 2>&1 | grep -E '^HARBOR|Error|Traceback' || true
test -s "$TMP/harbor_kit_raw.glb"
(cd "$TMP" && npx -y @gltf-transform/cli@4.5.1 meshopt "$TMP/harbor_kit_raw.glb" "$TMP/harbor_kit.glb" --level high)
mkdir -p "$ROOT/public/models"
cp "$TMP/harbor_kit.glb" "$ROOT/public/models/harbor_kit.glb"
SIZE=$(stat -c %s "$ROOT/public/models/harbor_kit.glb")
echo "harbor_kit.glb: $SIZE bytes"
echo "harbor_kit.glb: $(( (SIZE + 1023) / 1024 )) KB"
if [ "$SIZE" -gt 368640 ]; then echo "WARNING: harbor_kit.glb exceeds the 360 KB budget" >&2; exit 1; fi
