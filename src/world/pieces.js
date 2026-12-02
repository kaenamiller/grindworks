// Registry shared by the world and build palette. Local paths use [u, v, y].
import { addOutlines } from '../render/toon.js';
import { material } from '../render/textures.js';
import { SKATE_PIECES, railMaterial } from './pieces/skate.js';
import { PROP_PIECES } from './pieces/props.js';
import { FACTORY_PIECES } from './pieces/factory.js';
import { grindMesh } from './pieces/geometry.js';
import { mergeStaticMeshes } from './batching.js';

export const PIECES = { ...SKATE_PIECES, ...PROP_PIECES, ...FACTORY_PIECES };

export function buildPieceMesh(type) {
  const def = PIECES[type];
  const g = def.build();
  // Skate/prop artwork already includes its coping and painted rails.
  const grinds = def.category === 'factory' || type === 'rail' ? grindMesh(def, type === 'rail' ? .1 : .075) : null;
  if (grinds) {
    if (def.category === 'factory') grinds.material = material('metal', { color: 0xc0afa0, roughness: .32, metalness: .65, wear: .08, grime: .15 });
    if (type === 'rail') grinds.material = railMaterial();
    g.add(grinds);
  }
  // Batch wheels around their own pivot, then leave every moving subtree separate.
  g.traverse(o => { if (o.isGroup && o.userData.machineMotion) mergeStaticMeshes(o); });
  mergeStaticMeshes(g);
  g.userData.mergeOutlines = true;
  if (!def.static && def.category === 'skate') addOutlines(g, .05);
  return g;
}

// 'ledge' (Dispatch Terminal) is world-owned now: three fixed terminals stand on the map (MAP.statics), so it is
// not in the build crate. `def.fixed` keeps it out of every palette / unlock list.
export const PIECE_ORDER = ['rail', 'kicker', 'quarter', 'smelter', 'press', 'mill', 'railCurve', 'railDown', 'bank', 'funbox', 'wallride', 'foundry', 'drawer', 'lathe', 'winder', 'assembler', 'spine', 'hubba', 'kinkRail', 'rainbowRail', 'railBooster', 'manualPad', 'stash'];
