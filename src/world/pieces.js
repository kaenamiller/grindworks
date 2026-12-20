// Registry shared by the world and build palette. Local paths use [u, v, y].
import { addOutlines } from '../render/toon.js';
import { material } from '../render/textures.js';
import { SKATE_PIECES, railMaterial } from './pieces/skate.js';
import { PROP_PIECES } from './pieces/props.js';
import { FACTORY_PIECES } from './pieces/factory.js';
import { DRYDOCK_PROPS } from './pieces/drydock-props.js';
import { DRYDOCK_SCRAP } from './pieces/drydock-scrap.js';
import { DRYDOCK_HULL } from './pieces/drydock-heroes/hull.js';
import { GANTRY_CRANE } from './pieces/drydock-heroes/crane.js';
import { CAISSON_GATE } from './pieces/drydock-heroes/caisson.js';
import { CONDUIT_GANTRY } from './pieces/drydock-heroes/conduit.js';
import { HOLO_BILLBOARD } from './pieces/drydock-heroes/billboard.js';
import { FREIGHT_CAR } from './pieces/drydock-heroes/freightCar.js';
import { RIGGERS_HARP } from './pieces/council/harp.js';
import { TAILSHAFT_HELIX } from './pieces/council/helix.js';
import { IMPELLER_HUB } from './pieces/council/impeller.js';
import { HULL_STITCHER } from './pieces/council/stitcher.js';
import { SLIPWAY_WAYS } from './pieces/council/slipway.js';
import { INVERSION_DOCK } from './pieces/council/inversionDock.js';
import { PRESSURE_IRIS } from './pieces/council/pressureIris.js';
import { MOORING_HAWSER } from './pieces/council/mooringHawser.js';
import { SPIN_CAST_DRUM } from './pieces/council/spinCastDrum.js';
import { WALKING_BEAM } from './pieces/council/walkingBeam.js';
import { grindMesh } from './pieces/geometry.js';
import { mergeStaticMeshes } from './batching.js';

export const PIECES = {
  ...SKATE_PIECES,
  ...PROP_PIECES,
  ...FACTORY_PIECES,
  ...DRYDOCK_PROPS,
  ...DRYDOCK_SCRAP,
  ...DRYDOCK_HULL,
  ...GANTRY_CRANE,
  ...CAISSON_GATE,
  ...CONDUIT_GANTRY,
  ...HOLO_BILLBOARD,
  ...FREIGHT_CAR,
  ...RIGGERS_HARP,
  ...TAILSHAFT_HELIX,
  ...IMPELLER_HUB,
  ...HULL_STITCHER,
  ...SLIPWAY_WAYS,
  ...INVERSION_DOCK,
  ...PRESSURE_IRIS,
  ...MOORING_HAWSER,
  ...SPIN_CAST_DRUM,
  ...WALKING_BEAM,
};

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

// 'ledge' (Dispatch Terminal) is world-owned now: two fixed terminals stand on the map (MAP.statics), so it is
// not in the build crate. `def.fixed` keeps it out of every palette / unlock list.
export const PIECE_ORDER = ['rail', 'kicker', 'quarter', 'smelter', 'press', 'mill', 'railCurve', 'railDown', 'bank', 'funbox', 'wallride', 'foundry', 'drawer', 'lathe', 'winder', 'assembler', 'spine', 'hubba', 'kinkRail', 'rainbowRail', 'railBooster', 'manualPad',
  // Drydock kit + Tier 1 Council pieces (open from the start: see progression.js DRYDOCK_PIECES)
  'magLift', 'quarterCornerIn', 'quarterCornerOut', 'catwalkRail', 'pyramidHip', 'rollIn', 'curvedWall', 'euroGap',
  'riggersHarp', 'tailshaftHelix', 'impellerHub', 'hullStitcher', 'slipwayWays', 'mooringHawser', 'stash'];
