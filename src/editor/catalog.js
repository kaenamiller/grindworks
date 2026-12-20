// Level Designer Console catalog: every editable permanent placement kind, how it maps onto level-layout.json, and how
// the palette groups them. Scenery kinds are free-placed kit art (world metres + ry radians); static kinds are grid
// pieces from the piece registry (cells i, j + rot quarter turns).
import { STARTER_TYPES } from './layoutSchema.js';

/** Scenery lists in LEVEL.scenery -> kit asset + editor metadata. */
export const SCENERY_KINDS = {
  canopies:    { label: 'Canopy / Awning', plural: 'Canopies / Awnings', kit: 'HarborCanopyBay', color: '#36e2ff', icon: '⌂',
    blurb: 'Cantilevered transit canopy: skateable louvre roof (steel coping all round) + a long skate bench across the span.',
    fallback: { x0: -6.3, x1: 6.3, y0: 0, y1: 5.6, z0: -1, z1: 6.4 }, template: { ry: 0 } },
  planters:    { label: 'Planter Box', plural: 'Planter Boxes', kit: 'PlanterBenchIsland', color: '#3ae8b0', icon: '▭',
    blurb: 'Planter island (6.4 × 2.4 m) on a baked plinth; grindable rim cap, optional wing ledges extend both coping lines.',
    fallback: { x0: -3.6, x1: 3.6, y0: 0, y1: 4.2, z0: -1.3, z1: 1.3 }, template: { ry: 0 } },
  kiosks:      { label: 'Kiosk', plural: 'Kiosks', kit: 'KioskBay', color: '#f59e2d', icon: '▤',
    blurb: 'Kiosk bay at an explicit height: rideable striped awning with a steel lip bar, cornice ledge and brick planter.',
    fallback: { x0: -3.6, x1: 3.6, y0: 0, y1: 4.6, z0: -0.1, z1: 2.8 }, template: { ry: 0 } },
  skateKiosks: { label: 'Kiosk (auto-ground)', plural: 'Kiosks (auto-ground)', kit: 'KioskBay', color: '#ffb84a', icon: '▥', autoY: true,
    blurb: 'Kiosk bay seated on sloped skate architecture: its height is resolved from the lowest ground under the bay front.',
    fallback: { x0: -3.6, x1: 3.6, y0: 0, y1: 4.6, z0: -0.1, z1: 2.8 }, template: { ry: 0, s: 0.8 } },
  ringPylons:  { label: 'Induction Ring Pylon', plural: 'Ring Pylons', kit: 'InductionRingPylon', color: '#a77bff', icon: '◎',
    blurb: 'Split-shell induction-ring monolith on a baked plinth (plinth coping is grindable).',
    fallback: { x0: -1.7, x1: 1.7, y0: 0, y1: 11, z0: -1.2, z1: 1.2 }, template: { ry: 0 } },
  lamps:       { label: 'Street Lamp', plural: 'Lamps / Streetlights', kit: 'StreetLampMast', color: '#ffd43b', icon: '┃',
    blurb: 'Double-arm dock light mast (arms along local X). Solid post.',
    fallback: { x0: -1.2, x1: 1.2, y0: 0, y1: 10, z0: -0.6, z1: 0.6 }, template: {} },
  curbStops:   { label: 'Curb Stop', plural: 'Curb Stops / Wheel Stops', kit: 'CurbBumper', color: '#ff8a3d', icon: '▬',
    blurb: 'Precast wheel stop (2.0 × 0.32 × 0.16 m, long axis along local X): a low solid curb with a grindable top edge.',
    fallback: { x0: -1, x1: 1, y0: 0, y1: 0.16, z0: -0.16, z1: 0.16 }, template: { ry: 0 } },
};

/** Static prop / landmark types (MAP.statics + MAP.scrapPiles). `list` = where newly placed ones go. */
export const STATIC_KINDS = {
  container:    { group: 'props', color: '#ff7a4d', list: 'statics' },
  dumpster:     { group: 'props', color: '#ff7a4d', list: 'statics' },
  loadingDock:  { group: 'props', color: '#ff7a4d', list: 'statics' },
  column:       { group: 'props', color: '#ff7a4d', list: 'statics' },
  stairs:       { group: 'props', color: '#ff7a4d', list: 'statics' },
  scrapPile:     { group: 'scrap', color: '#ff9b6b', list: 'scrapPiles' },
  boiler:        { group: 'scrap', color: '#ff9b6b', list: 'statics' },
  turbineHusk:   { group: 'scrap', color: '#ff9b6b', list: 'statics' },
  anchorCradle:  { group: 'scrap', color: '#ff9b6b', list: 'statics' },
  keelBlocks:    { group: 'props', color: '#7488ad', list: 'statics' },
  bollardLine:   { group: 'props', color: '#f2b430', list: 'statics' },
  capacitorBank: { group: 'props', color: '#24c8f0', list: 'statics' },
  gangway:       { group: 'props', color: '#f06438', list: 'statics' },
  conduitGantry: { group: 'props', color: '#24c8f0', list: 'statics' },
  holoBillboard: { group: 'props', color: '#24c8f0', list: 'statics' },
  freightCar:    { group: 'props', color: '#efe2c8', list: 'statics' },
  starterSpot:   { group: 'landmarks', color: '#ff4dc4', list: 'statics' },
  ladle:         { group: 'landmarks', color: '#ff4dc4', list: 'statics' },
  coolingPond:   { group: 'landmarks', color: '#ff4dc4', list: 'statics' },
  crusherRow:    { group: 'landmarks', color: '#ff4dc4', list: 'statics' },
  theSpur:       { group: 'landmarks', color: '#ff4dc4', list: 'statics' },
  skylineSpine:  { group: 'landmarks', color: '#ff4dc4', list: 'statics' },
  drydockHull:   { group: 'landmarks', color: '#34529a', list: 'statics' },
  gantryCrane:   { group: 'landmarks', color: '#f2b430', list: 'statics' },
  caissonGate:   { group: 'landmarks', color: '#4a5878', list: 'statics' },
  inversionDock: { group: 'landmarks', color: '#34529a', list: 'statics' },
  pressureIris:  { group: 'landmarks', color: '#24c8f0', list: 'statics' },
  spinCastDrum:  { group: 'landmarks', color: '#f06438', list: 'statics' },
  walkingBeam:   { group: 'landmarks', color: '#f2b430', list: 'statics' },
  ledge:         { group: 'dispatch', color: '#ff4d5e', list: 'statics' },
};

/** Starter skate kit (MAP.starter / level-layout.json `starter`): player-placeable skate pieces seeded on a new game. */
export const STARTER_COLOR = '#b6f04a';
/** Tier 1 council set pieces: starter-list placements shown under Static Props in the palette. */
export const COUNCIL_STARTERS = ['riggersHarp', 'tailshaftHelix', 'impellerHub', 'hullStitcher', 'slipwayWays', 'mooringHawser'];
const staticKinds = (group) => Object.keys(STATIC_KINDS).filter((t) => STATIC_KINDS[t].group === group).map((t) => ({ type: t }));

export const PALETTE_GROUPS = [
  { id: 'scenery', title: 'Scenery', kinds: Object.keys(SCENERY_KINDS).map((k) => ({ scenery: k })) },
  // Static Props also lists the Tier 1 council set pieces. They stay `starter` placements (MAP.starter / STARTER_TYPES,
  // so existing layouts keep validating and Build Mode can still offer them) — only their palette home moved.
  { id: 'props', title: 'Static Props', kinds: [...staticKinds('props'), ...COUNCIL_STARTERS.map((t) => ({ starter: t }))] },
  { id: 'scrap', title: 'Collectible Scrap', kinds: staticKinds('scrap') },
  { id: 'landmarks', title: 'Landmarks', kinds: staticKinds('landmarks') },
  { id: 'dispatch', title: 'Dispatch Terminals', kinds: [{ type: 'ledge' }] },
  { id: 'starter', title: 'Starter Skate', kinds: [...STARTER_TYPES.filter((t) => !COUNCIL_STARTERS.includes(t)).map((t) => ({ starter: t })), { feature: 'kickers' }] },
  { id: 'resources', title: 'Resource Nodes', kinds: [{ feature: 'ore' }, { feature: 'copper' }, { feature: 'carbon' }, { feature: 'resin' }] },
];

/** District camera jumps (zone ids from MAP.zones). */
export const DISTRICTS = [
  { id: 'dock', name: 'Harbor Plaza', key: '1' },
  { id: 'east_bay', name: 'Sunken Bowl Yard', key: '2' },
  { id: 'smelt_hall', name: 'Upper Foundry', key: '3' },
  { id: 'scrapyard', name: 'Scrap Terraces', key: '4' },
  { id: 'rail_spur', name: 'Overpass Deck', key: '5' },
];

export const SNAP_MODES = [
  { id: 'grid',  label: '2m',    step: 2 },      // whole cells
  { id: 'rail',  label: '1m',    step: 1 },      // cell edges (u = 0) + straight-rail centres (u = 1)
  { id: 'fine',  label: '0.5m',  step: 0.5 },
  { id: 'micro', label: '0.25m', step: 0.25 },   // rail / coping alignment
  { id: 'free',  label: 'Free',  step: 0 },
];
