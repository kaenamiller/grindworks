// Multi-tier open-air waterfront terrain.
//
// Authored as analytic primitives (plateaus, eased ramps, banks, stair sets, circular-arc vert quarters,
// carved bowls, water and boundary berms), baked once into a 0.5 m Float32 heightfield plus kind /
// colour byte grids. heightAt() is bilinear on smooth ground and falls back to the exact analytic
// surface wherever a 0.5 m cell spans more than 0.6 m, so retaining walls stay perfectly vertical
// (and therefore wallrideable / bounce-able by the existing skater wall probes).
import * as THREE from 'three';
import { HALF_W, HALF_H } from '../config.js';
import { LEVEL } from './levelLayout.js';

export const KIND = { FLAT: 0, SLOPE: 1, BANK: 2, ROLLER: 3, BOWL: 4, WATER: 5, BERM: 6, STAIRS: 7, PAD: 8 };
const RAMP_KINDS = new Set([KIND.BANK, KIND.ROLLER, KIND.BOWL, KIND.BERM]);

export const WATER_Y = -1.1;       // sea / canal surface
export const SEABED = -3.5;
export const RIM_Y = 18;           // berms climb to this height at the world edge (outer land sits here)
const BERM_W = 16, BERM_START = HALF_W - BERM_W;
const RES = 0.5;                   // bake spacing (m)
const NX = Math.round((HALF_W * 2) / RES) + 1, NZ = Math.round((HALF_H * 2) / RES) + 1;
const CLIFF_SPAN = 0.6;

// ---------- palette (vertex colours) — Direction G "Vertical Skyway Drydock" ----------
// Sunlit warm-cream concrete decks, cool slate / charcoal retaining walls, restrained safety-coral and
// ochre coping accents, turquoise harbor water. Tiers differ by small value/temperature shifts only.
export const COLORS = [
  '#efe2c8', // 0 harbor plaza concrete (sunlit cream)
  '#e5d8be', // 1 spawn overlook deck
  '#e8dbc0', // 2 scrap low deck
  '#ddcfb3', // 3 scrap high deck
  '#e9ddc6', // 4 overpass deck
  '#e2d9c8', // 5 upper foundry terrace (slightly cooler)
  '#e6dcc8', // 6 bowl yard floor
  '#eadabd', // 7 ramp lane (warm cream)
  '#f2b830', // 8 lane edge (ochre)
  '#e3d6bf', // 9 bank / embankment shoulder
  '#e9d3b2', // 10 roller chute
  '#d3d9e2', // 11 bowl (cool pale concrete)
  '#b9bcc8', // 12 boundary embankment (pale slate concrete)
  '#f3ead8', // 13 stairs
  '#1a8fa6', // 14 seabed (turquoise)
  '#e4dccb', // 15 factory terrace pad
  '#f06438', // 16 pad border (safety coral)
  '#ece4d4', // 17 seawall / quay
  '#cfcdc6', // 18 painted apron (muted slate-grey concrete)
  '#f7f2e6', // 19 lane / zebra stripe (warm white)
  '#e07a58', // 20 safety hatch / quay edge (muted coral)
  '#e9e1cf', // 21 raised quay terrace
  '#d9d3c6', // 22 planter plinth (hidden under the kit planter)
  '#f5eddd', // 23 poured curb apron (smooth, lighter ring around ramps / terraces / plinths)
  '#f3ead8', // 24 stairs descending along x (treads alternate on x)
  '#cdd5e0', // 25 sculpted quarter-pipe / hip bank face (cool pale concrete)
  '#ebe3d1', // 26 skate terrace deck (never takes deck paint)
  '#4b5263', // 27 track ballast bed (dark slate)
  '#a9b2bf', // 28 flush steel track stripe
  '#6a5f58', // 29 sleeper tie (weathered timber-brown)
];
// retaining-wall colour for the higher side's surface (cool slate, charcoal for the big cliffs + sea walls)
const WALL_OF = ['#4a5672', '#4a5672', '#4a5672', '#3b465e', '#4a5672', '#3b465e', '#4a5672', '#4a5672', '#4a5672',
  '#4a5672', '#3b465e', '#4a5672', '#7d879e', '#4a5672', '#283044', '#4a5672', '#4a5672', '#3b465e',
  '#4a5672', '#4a5672', '#4a5672', '#4a5672', '#4a5672', '#4a5672', '#4a5672', '#3b465e', '#3b465e'];
const CAP = '#efe6d2';          // concrete coping on top of every retaining wall
const CAP_OCHRE = '#f2b830', CAP_CORAL = '#f06438';
const AO_TINT = '#5a6b88';      // baked corner occlusion pulls toward cool slate
const AO_MAX = 0.4, AO_REACH = 3;  // up to ~40 % toward slate, over 3 bake nodes (1.5 m)

// ---------- layout ----------
const P = (id, x0, z0, x1, z1, y, col, kind = KIND.FLAT) => ({ id, x0, z0, x1, z1, y, col, kind });
// later entries win
const PLATEAUS = [
  P('sea', -HALF_W, 118, HALF_W, HALF_H, SEABED, 14, KIND.WATER),
  // South Slipway Wharf: the 16 m waterfront apron under the overlook promenade (frames the viaduct sea mast)
  P('swWharf', -144, 110, -18, 126, 0, 17),
  P('plaza', -40, 0, 60, 118, 0, 0),
  P('overlook', -HALF_W, 40, -58, 110, 3, 1),
  P('scrapLow', -HALF_W, -36, -40, 40, 3, 2),
  P('scrapHigh', -HALF_W, -HALF_H, -40, -36, 6, 3),
  P('overpass', -40, -70, 60, 0, 6, 4),
  P('foundry', -40, -HALF_H, HALF_W, -70, 10, 5),
  P('bowlYard', 60, -70, 150, 118, -3, 6),
  P('bay', 150, -70, HALF_W, 118, SEABED, 14, KIND.WATER),
  P('canal', 60, 20, 72, 116, SEABED, 14, KIND.WATER),
  P('seawallCanal', 72, 18, 74, 116, 0, 17),
  P('seawallNorth', 60, 18, 74, 20, 0, 17),
  P('seawallBay', 148, -70, 150, 118, 0, 17),
  P('seawallSea', 60, 116, 150, 118, 0, 17),
  P('bridge', 56, 74, 76, 86, 0, 17),
  P('pier', 6, 116, 28, 148, 0, 0),
];

// Straight eased ramps. yA at the min coordinate along `axis`, yB at the max.
const R = (id, x0, z0, x1, z1, axis, yA, yB, kind = KIND.SLOPE) => ({ id, x0, z0, x1, z1, axis, yA, yB, kind });
const RAMPS = [
  // spawn overlook → harbor plaza, 7.5%: painted as a multi-lane launch ramp (dashed lane dividers,
  // slate speed lane down the middle, slate apron where it lands on the plaza)
  { ...R('rollIn', -58, 40, -18, 110, 'x', 3, 0), paint: (x, z) => {
    const lz = Math.floor(z);
    if (x >= -22) return 18;
    if ((lz === 57 || lz === 93) && (Math.floor(x / 3) & 1)) return 19;
    if (lz >= 73 && lz < 77) return 18;
    if (lz === 72 || lz === 77) return 19;
    return 7;
  } },
  R('longClimb', 42, -81, 58, 44, 'z', 10, 0),         // harbor → upper foundry, 8%
  R('deckClimb', 2, -80, 16, -30, 'z', 10, 6),         // overpass deck → foundry, 8%
  R('bridgeDown', 76, 74, 112, 86, 'x', 0, -3),        // drawbridge → sunken bowl yard, 8.3%
  R('scrapBank', -128, -46, -108, -2, 'z', 6, 3),      // scrap low → scrap high, 6.8%
  R('nwPlatRampE', -98, -108, -88, -102, 'z', 6.9, 6),  // NW Freight Station: Platform 2 → Track 2 concourse
  // South Slipway Wharf → spawn overlook: 26 m at 11.5% rising east along the promenade wall to the keel deck
  R('keelRampW', -142, 110, -116, 116, 'x', 0, 3),
  // Foundry Drop: 16 x 60 m super roll-in, Upper Foundry (+10) → Sunken Bowl Yard (-3), 21.7% average, flush against
  // the east berm. Painted like the spawn roll-in: dashed lane dividers, chevroned slate speed lane, slate runout apron.
  { ...R('foundryDrop', 130, -108, 146, -48, 'z', 10, -3), paint: (x, z) => {
    const lx = Math.floor(x);
    if (z >= -53) return 18;
    if ((lx === 134 || lx === 141) && (Math.floor(z / 3) & 1)) return 19;
    if (lx >= 136 && lx < 140) return ((Math.floor(z) - (lx < 138 ? 137 - lx : lx - 138)) & 3) === 0 ? 19 : 18;
    if (lx === 135 || lx === 140) return 19;
    return 7;
  } },
];

// Quadratic banks against walls; `high` names the side that rises.
const B = (id, x0, z0, x1, z1, high, rise) => ({ id, x0, z0, x1, z1, high, rise });
const BANKS = [
  // (the old harbor / deck / yard / scrap wall banks are circular-arc vert quarters now: see HUB_QUARTERS)
  // harbor-edge quay banks: ride up onto the raised waterfront terraces (bank-to-ledge lines)
  B('quayBankW', -18, 108, 2, 112, 'z1', 0.8),
  B('quayBankE', 38, 108, 51, 112, 'z1', 0.8),
  B('canalBank', 51, 88, 55, 108, 'x1', 0.8),
  // South Slipway Wharf → spawn overlook: 2.7 m bank lands 0.3 m under the promenade (< stepUp 0.35), so it rolls up
  B('promenadeBank', -84, 110, -62, 114, 'z0', 2.7),
];

// ---------- tiered skate architecture (foreground / mid-ground density) ----------
// Flat terraces at an absolute deck height, stamped over whatever lies below (ramps included), so
// every kerb is a true retaining wall (coping cap + accent band from the wall renderer).
const TR = (id, x0, z0, x1, z1, y, col = 26) => ({ id, x0, z0, x1, z1, y, col });
export const TERRACES = [
  TR('rollInTerrace', -54, 40, -24, 47, 4.2),          // roll-in north flank: kiosk + mural wall facing the lane
  // launch terraces flanking the top of the plunge (2.2-2.6 m graffiti walls, stair sets facing the spawn deck).
  // They start 5 m east of spawn and leave the overlook around it flat (spawn-side building + the F4 sweep).
  TR('launchTerraceN', -64, 60, -52, 71, 5.2),
  TR('launchTerraceS', -64, 91, -52, 102, 5.2),
  TR('scrapKioskTerrace', -68, 9, -57, 14, 5.4),       // scrap low: kiosk terrace on the lane crossing
  TR('keelDeck', -116, 110, -100, 116, 3),              // wharf keel deck: top of keelRampW, flush with the overlook
  TR('pourDeck', 84, -132, 108, -114, 11.5),            // Upper Foundry pour deck (+1.5 over the terrace)
  // NW Drydock Freight Station (Scrap High +6), see NW_STATION. Platform 1 (west / outbound): a 42 m platform with two
  // long coping edges, west of Track 2; the Control Signal Box deck (cab on top, environment.js) at its north-west
  // corner leaves a 6 m skate lane beside it. Platform 2 (east / freight): a 0.9 m ollie-able platform whose 20 m coping
  // runs parallel to Track 2, with a gentle ramp off its south end.
  TR('scrapTierA', -124, -128, -112, -86, 7.5),
  TR('scrapTierB', -124, -98, -118, -90, 9.0),
  TR('nwPlatformE', -98, -128, -88, -108, 6.9),
];
// Quarter-pipe banks laid over a slope (additive), rising toward `high`, eased to zero at both run ends.
const QB = (id, x0, z0, x1, z1, high, rise, taper) => ({ id, x0, z0, x1, z1, high, rise, taper });
const QUARTERS = [
  QB('rollInQuarterS', -58, 103, -18, 110, 'z1', 2.2, [9, 6]),   // roll-in south flank: sculpted coping bank
];
// Hip funboxes: cosine banks on all four sides rising `h` over `b` m to a flat painted deck (additive,
// so the two on the roll-in ride its grade). Jump mounds only — no grind edges (see buildSceneryGrinds).
const HB = (id, x0, z0, x1, z1, h, b = 3) => ({ id, x0, z0, x1, z1, h, b });
const HIPS = [
  HB('rollInHipN', -50, 48, -34, 59, 1.1),
  HB('rollInHipS', -50, 92, -34, 102, 1.1),
  HB('scrapHip', -76, -18, -62, -7, 1.0),
  HB('overlookHip2', -104, 50, -90, 58, 1.0),
  HB('overlookHip', -136, 76, -120, 88, 1.2),
  HB('quayHip', 4, 96, 18, 106, 1.0),
  HB('deckSouthHip', -18, -16, -6, -8, 1.0),            // Overpass Deck: hip on the way to the Harbor Steps
];
// Launch kickers tied into the scenery units: a quadratic (transition-curved) wedge rising `h` toward `high`
// ('+x' | '-x' | '+z' | '-z': the edge carrying the lip), additive over flat deck, with a sheer back + sides so the lip
// is a real drop-off (Skater.launch fires as the ground falls away). Footprints are whole metres so the 1 m terrain
// quads under them sink cleanly beneath the smooth kicker skin + steel lip environment.js draws from this list.
// Each is aimed at a scenery line (canopy bench end, kiosk awning, planter wing) and was checked flat-floored, clear
// of solids / roofs, PADS, MAP.ore / statics / scrap sites / resources / gates, dispatch hubs and the spawn lane.
// Authored in level-layout.json `kickers` ({ id, x0, z0, x1, z1, high, h, aim?, note? }), edited with the Level Designer
// Console; shared by reference (editing one needs a terrain rebake: the wedge is baked into the heightfield).
export const KICKERS = LEVEL.kickers;
/** 0 at the toe .. 1 at the lip, for a point inside kicker k. */
export const kickerT = (k, x, z) => k.high === '+x' ? (x - k.x0) / (k.x1 - k.x0) : k.high === '-x' ? (k.x1 - x) / (k.x1 - k.x0)
  : k.high === '+z' ? (z - k.z0) / (k.z1 - k.z0) : (k.z1 - z) / (k.z1 - k.z0);
const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
// West-wall vert quarter pipes: true circular-arc transitions (radius WQ_R) cut into the foot of the west boundary
// berm. Each rises toward -x from a flat-bottom toe at WQ_TOE to a near-vertical lip + steel coping at WQ_LIP, backed by
// a flat painted deck that blends straight into the berm (containment unchanged: the berm still climbs to RIM_Y at the
// edge). Ends taper over WQ_TAPER m along z so the sides ride as mellow banks instead of cliff walls. Every site was
// checked clear of lamps, planters, canopies, PADS, MAP.statics / scrapPiles / ore / resources and the gates.
export const WQ_R = 4.8, WQ_RUN = 4.5, WQ_TAPER = 3;
export const WQ_BACK = -BERM_START;                  // x = -144: berm foot (the deck ends here, berm takes over)
export const WQ_TOE = WQ_BACK + 6, WQ_LIP = WQ_TOE - WQ_RUN;   // flat-bottom toe x = -138, coping x = -142.5 (1.5 m deck)
// the smooth skin (environment.js) also covers the deck's run up the berm, so its tapered corners never facet
export const WQ_SKIN_X0 = -HALF_W + 1;
// ~3.13 m lip, ~70 deg (slope ~2.7) at the coping: a 12.3 m/s entry reaches the coping, a full push (15 m/s) airs ~1.7 m
export const WQ_H = WQ_R - Math.sqrt(WQ_R * WQ_R - WQ_RUN * WQ_RUN);
export const WALL_QUARTERS = [
  { id: 'overlookVertSouth', z0: 86, z1: 100, base: 3 },   // Spawn Overlook west wall, south section (ends short of the promenade canopy)
  { id: 'overlookVert', z0: 56, z1: 80, base: 3 },         // Spawn Overlook west wall, between the berm-foot lamps
  { id: 'scrapLowVertSouth', z0: 8, z1: 32, base: 3 },     // Scrap Low west wall (west of the Scrap Terrace pad)
  { id: 'scrapLowVertNorth', z0: -32, z1: -10, base: 3 },  // Scrap Low west wall, north end
  { id: 'scrapHighVert', z0: -96, z1: -52, base: 6 },      // Scrap High west wall
  { id: 'scrapHighVertNorth', z0: -134, z1: -110, base: 6 }, // Scrap High west wall, by the Scrap High dispatch
];
/** Lip-height factor (0..1) along a wall quarter's z span (eased tapers at both ends). */
export const wallQuarterTaper = (q, z) => smooth01((z - q.z0) / WQ_TAPER) * smooth01((q.z1 - z) / WQ_TAPER);
// Terrain vert quarters (HUB_QUARTERS): the same WQ_R circular-arc vert transition (WQ_RUN run, WQ_H lip, steel coping)
// as the west-wall quarters, but free to face any axis. `backstop` (default true) marks the two Dispatch backstops;
// `backstop: false` entries are map-wide vert quarters sharing the exact same terrain, coping grind and skin. One stands past the exit of each fixed Dispatch Terminal (MAP.statics) so
// a rider who grinds the terminal rail carries straight up the wall, turns on the vert launch and rides back the way
// they came. `rise` = the world direction the face climbs toward ('+z': a rider heading +z rides up it); `toe` = that
// axis's coordinate of the flat-bottom toe (coping at toe ± WQ_RUN); [a0, a1] = span along the other axis (WQ_TAPER
// eased ends); `deck` = flat deck behind the coping (Infinity: it carries on under the boundary berm, which blends it
// to RIM_Y); `skin` = how far past the toe the smooth skin (environment.js) runs / the 1 m terrain quads sink.
// `taper` = eased lateral ends (m; 0 = full height wall to wall). Water-backed quarters are sealed instead: full height
// across their span, `cheeks` (concrete side walls, HUB_CHEEK_W thick, HUB_CHEEK_H over the deck) at both ends and a
// `parapet` guardrail along the back of the deck, so no line — straight, off-centre or angled — rolls or flies into the
// sea (Skater.launch also treats every launch off a hub-quarter face as vert: see Terrain#backstopAt).
// Each was checked flat-floored, clear of PADS, MAP.statics / scrapPiles / ore / resources, gates, lamps, solids and
// quay rails (f5 `dispatchChecks`, src/world/dispatchHubs.js). A quarter whose back faces a higher (locked) district is
// kept well under that district's deck (lip + a full-push air stays below it) or guarded by a QUAY_RAILS rail.
export const HUB_CHEEK_W = 0.4, HUB_CHEEK_H = 1.0;
const HQ = (q) => ({ skin: 5, backstop: true, ...q });
export const HUB_QUARTERS = [
  // Harbor Pier tip (deck y 0): toe z 142, coping z 146.5, 1.5 m deck flush with the pier end at z 148, wall to wall
  // across the 22 m pier (the pier guardrails stop at the toe; the cheeks take over).
  { id: 'pierEndQuarter', rise: '+z', toe: 142, a0: 6, a1: 28, base: 0, deck: 1.5, skin: 5, taper: 0, cheeks: true, parapet: true },
  // NW Drydock Freight Station terminus (Scrap High, deck y +6): the 48 m buffer wall at the end of Track 2. Toe z -138,
  // coping z -142.5, deck runs back under the north berm (no water: the ends just ease out). The hydraulic buffer stops
  // (NW_STATION.buffers) + the NORTH TERMINAL marquee stand on that deck, past the coping.
  { id: 'scrapNorthQuarter', rise: '-z', toe: -138, a0: -126, a1: -78, base: 6, deck: Infinity, skin: 5 },
  // ---- map-wide vert quarters (backstop: false) ----
  // Harbor Plaza: wall quarter under the overpass deck (coping 3.1 m, deck wall +6 behind it)
  { id: 'harborWallQuarter', rise: '-z', toe: 5.5, a0: -38, a1: -14, base: 0, deck: 1, backstop: false },
  // Harbor Plaza SE loading bays: a 16 m flat-bottom mini-ramp (free-standing decks, 1.5 m each)
  { id: 'loadingBayW', rise: '-x', toe: 22, a0: 80, a1: 97, base: 0, deck: 1.5, backstop: false },
  { id: 'loadingBayE', rise: '+x', toe: 38, a0: 80, a1: 97, base: 0, deck: 1.5, backstop: false },
  // Sunken Bowl Yard: under the three copper wall conduits (x 60.6) left flat for player-placed quarter pipes.
  // Sunken Bowl Yard: under the 13 m foundry cliff (coping 0.1 m, the +10 foundry rim far overhead)
  { id: 'yardFoundryCliffVert', rise: '-z', toe: -64.5, a0: 70, a1: 106, base: -3, deck: 1, backstop: false },
  // Sunken Bowl Yard: the 66 m Bayfront Vert Wall facing the Bayfront Twin-Vert Arena (floor y -3): toe x 142, coping
  // x 146.5, deck x 146.5..148 (y +0.13) meets the bay seawall (y 0) behind it; sealed (open water past the seawall).
  { id: 'bayQuayQuarter', rise: '+x', toe: 142, a0: 12, a1: 78, base: -3, deck: 1.5, skin: 5, taper: 0, cheeks: true, parapet: true, backstop: false },
  // Upper Foundry: north + east berm quarters (deck runs back under the berm)
  { id: 'foundryNorthVertW', rise: '-z', toe: -138, a0: -28, a1: 12, base: 10, deck: Infinity, backstop: false },
  { id: 'foundryNorthVertE', rise: '-z', toe: -138, a0: 64, a1: 118, base: 10, deck: Infinity, backstop: false },
  { id: 'foundryEastVert', rise: '+x', toe: 138, a0: -134, a1: -116, base: 10, deck: Infinity, backstop: false },
  // Overpass Deck: under the foundry wall (coping +9.1; QUAY_RAILS foundryLipRail guards the +10 rim behind it)
  { id: 'deckFoundryQuarter', rise: '-z', toe: -64.5, a0: -36, a1: -4, base: 6, deck: 1, backstop: false },
  // Scrap Terraces: Scrap Low quarter whose coping (+6.13) rolls straight onto the same-zone Scrap High deck
  { id: 'scrapTierQuarter', rise: '-z', toe: -31.5, a0: -88, a1: -62, base: 3, deck: 0, backstop: false },
  // South Slipway Wharf: sealed sea-end quarter at the west end of the wharf (toe kept west of the viaduct sea mast leg)
  { id: 'swSeaQuarter', rise: '-x', toe: -134, a0: 116, a1: 126, base: 0, deck: 1.5, taper: 0, cheeks: true, parapet: true, backstop: false },
].map(HQ);
/** The two Dispatch-terminal backstops (HUB_QUARTERS with backstop !== false): pierEndQuarter + scrapNorthQuarter. */
export const DISPATCH_BACKSTOPS = HUB_QUARTERS.filter((q) => q.backstop);
/** (x, z) → { v: distance past the toe toward the rise, a: lateral coordinate } for a hub quarter. */
export function hubQuarterLocal(q, x, z) {
  const s = q.rise[0] === '-' ? -1 : 1, alongX = q.rise[1] === 'x';
  return { v: ((alongX ? x : z) - q.toe) * s, a: alongX ? z : x };
}
/** Inverse of hubQuarterLocal. */
export function hubQuarterWorld(q, v, a) {
  const s = q.rise[0] === '-' ? -1 : 1, along = q.toe + v * s;
  return q.rise[1] === 'x' ? { x: along, z: a } : { x: a, z: along };
}
/** Lip-height factor (0..1) along a hub quarter's lateral span. */
export const hubQuarterTaper = (q, a) => {
  const t = q.taper ?? WQ_TAPER;
  return t > 0 ? smooth01((a - q.a0) / t) * smooth01((q.a1 - a) / t) : 1;
};
/** Lateral stretch [lo, hi] of a hub quarter's full-height coping (inside the cheeks, or past the tapers). */
export function hubCopingSpan(q) {
  const inset = q.cheeks ? HUB_CHEEK_W : (q.taper ?? WQ_TAPER);
  return [q.a0 + inset, q.a1 - inset];
}
/** World rects { x0, z0, x1, z1, y0, top } of a hub quarter's side cheek walls (toe to the back of the deck). */
export function hubCheeks(q) {
  if (!q.cheeks) return [];
  const v1 = WQ_RUN + Math.min(q.deck, 2);
  return [[q.a0, q.a0 + HUB_CHEEK_W], [q.a1 - HUB_CHEEK_W, q.a1]].map(([a0, a1]) => {
    const p = hubQuarterWorld(q, -0.2, a0), r = hubQuarterWorld(q, v1, a1);
    return { x0: Math.min(p.x, r.x), z0: Math.min(p.z, r.z), x1: Math.max(p.x, r.x), z1: Math.max(p.z, r.z), y0: q.base, top: q.base + WQ_H + HUB_CHEEK_H };
  });
}
/** Direction G induction-ring pylons (kit InductionRingPylon) framing the roll-in; each stands on a solid plinth. */
export const RING_PYLONS = LEVEL.scenery.ringPylons;   // level-layout.json scenery.ringPylons

// Raised flat-topped plinths (> CLIFF_SPAN, so their kerbs are true walls): the waterfront quay
// terraces and the planter-island bases under the harbor kit's PlanterBenchIsland modules.
const PL = (id, x0, z0, x1, z1, h, col) => ({ id, x0, z0, x1, z1, h, col });
/**
 * Planter islands (kit PlanterBenchIsland, 6.4 x 2.4 m). Integer centres; ry 0 = long side along x.
 * `wings: [w-, w+]` = concrete wing ledges (PLANTER_WING) bolted onto the planter's local -x / +x end, m. They carry
 * both long rim-cap coping lines straight on past the end bollard, so the 6.56 m planter edge becomes a 10-14 m
 * grind-and-pop line. Each wing (+2 m runout past its end) was checked flat, clear of solids / roofs / lamps, PADS,
 * MAP.ore / statics / scrap sites / resources / gates, the dispatch hubs and the spawn roll-in lane.
 */
export const PLANTERS = LEVEL.scenery.planters;   // level-layout.json scenery.planters
export const PLANTER_H = 0.65;
export const PLANTER_RIM = 0.74;      // top of the kit planter's chamfered rim cap (collision + grind)
export const PLANTER_HX = 3.28, PLANTER_HZ = 1.28;   // half extents of that rim cap (the grind lines run along it)
/** Planter wing ledge (planter-local): from just inside the rim cap's end out `w` m, |z| zIn..PLANTER_HZ, rim height.
 *  Two arms per end (front + back) leave a slot for the kit's end bollard (r 0.14 at z 0) between them. */
export const PLANTER_WING = { tuck: 0.06, zIn: 0.45, top: PLANTER_RIM };
const PLINTHS = [
  PL('quayW', -18, 112, 2, 118, 0.8, 21),
  PL('quayE', 38, 112, 60, 118, 0.8, 21),
  PL('quayCorner', 51, 108, 60, 112, 0.8, 21),
  PL('quayCanal', 55, 88, 60, 108, 0.8, 21),
  ...PLANTERS.map((p, i) => {
    const along = Math.abs(Math.sin(p.ry)) > 0.5, hx = along ? 1 : 3, hz = along ? 3 : 1;
    return PL(`planter${i}`, p.x - hx, p.z - hz, p.x + hx, p.z + hz, PLANTER_H, 22);
  }),
  // scrap low: two-tier planter terrace (graffiti-tagged kerbs, planter island on the upper tier)
  PL('scrapTier1', -74, 24, -62, 36, 1.0, 21),
  PL('scrapTier2', -71, 27, -65, 33, 0.8, 21),
  // induction-ring pylon footings (hidden inside the kit's own charcoal plinth)
  ...RING_PYLONS.map((p, i) => {
    const along = Math.abs(Math.sin(p.ry)) > 0.5, hx = along ? 1.1 : 1.4, hz = along ? 1.4 : 1.1;
    return PL(`ringPylon${i}`, p.x - hx, p.z - hz, p.x + hx, p.z + hz, 0.85, 22);
  }),
];

/**
 * Waterfront guardrails along the quay / apron / canal drop-offs. One source of truth: environment.js draws the
 * steel from these runs, buildSolids() makes them a blocking wall (ollie over: 1.0 m) and buildSceneryGrinds()
 * registers the top bar as a grindable rail at exactly the drawn height. y = deck height under the run.
 * Gaps: the pier mouth (x 6..28 on the south edge) and the canal bridge deck (z 73.6..86.4).
 */
export const QUAY_RAIL_H = 1.0;       // top bar height above the deck
export const QUAY_RAIL_POST_GAP = 3;
const QR = (id, x0, z0, x1, z1, y) => ({ id, x0, z0, x1, z1, y });
export const QUAY_RAILS = [
  // harbor edge facing the boats (west apron at 0, quay terraces at +0.8, pier-side apron at 0)
  // South Slipway Wharf sea edge (split around the swSeaQuarter, whose cheek walls + parapet seal its stretch) and the
  // short N-S return where the wharf meets the quay terraces
  QR('harborWestApron', -133.9, 125.9, -18.2, 125.9, 0), QR('harborWestEnd', -142, 125.9, -140.1, 125.9, 0),
  QR('harborWestReturn', -18.1, 117.9, -18.1, 125.9, 0),
  QR('harborW', -17.8, 117.9, 1.7, 117.9, 0.8), QR('harborApronW', 2.3, 117.9, 6, 117.9, 0),
  QR('harborApronE', 28, 117.9, 37.7, 117.9, 0), QR('harborE', 38.3, 117.9, 59.7, 117.9, 0.8),
  // pier edges extending out toward the boats
  // (they stop at the pier-end quarter's toe: its cheek walls carry on to the tip)
  QR('pierW', 6.2, 117.9, 6.2, 141.8, 0), QR('pierE', 27.8, 117.9, 27.8, 141.8, 0),
  // canal banks
  QR('canalWQuay', 59.7, 88.3, 59.7, 117.9, 0.8), QR('canalWN', 59.7, 20.3, 59.7, 73.6, 0),
  QR('canalEN', 72.3, 20.3, 72.3, 73.6, 0), QR('canalES', 72.3, 86.4, 72.3, 116.3, 0),
  // guardrails on the +10 foundry rim over the Overpass Deck quarter and along the Foundry Drop trench (airs stay home)
  QR('foundryLipRail', -36, -70.2, -4, -70.2, 10),
  QR('rollInRimW', 129.9, -108, 129.9, -70.2, 10),
  // dispatch-hub quarter parapets: along the back of each water-backed deck, between the cheek walls
  ...HUB_QUARTERS.filter(q => q.parapet).map(q => {
    const v = WQ_RUN + q.deck - 0.1, a = hubQuarterWorld(q, v, q.a0 + HUB_CHEEK_W), b = hubQuarterWorld(q, v, q.a1 - HUB_CHEEK_W);
    return QR(`hubParapet.${q.id}`, a.x, a.z, b.x, b.z, q.base + WQ_H);
  }),
];

/**
 * Retaining-wall bays (kit TerraceWallBay / TerraceWallBayTall). Pose: top of wall at y, wall face at (x, z), ry turns
 * local +Z out of the wall (toward the low side). 8 m wide. art: ['wild', i] | ['posters', i, j] (environment.js).
 * rail: false = no deck handrail on top (the 2 m bowl-yard seawall strip already carries the canal guardrail).
 */
const FACE_Z = 0, FACE_X = Math.PI / 2;
export const WALL_BAYS = [
  // overpass deck wall over the harbor bank
  { x: -32, y: 6, z: 0, ry: FACE_Z, art: ['wild', 0], tall: true }, { x: -21, y: 6, z: 0, ry: FACE_Z, art: ['wild', 3], tall: true },
  // overpass deck wall east of the Harbor Steps, alternating with kiosks
  { x: 9.8, y: 6, z: 0, ry: FACE_Z, art: ['wild', 2], tall: true }, { x: 24, y: 6, z: 0, ry: FACE_Z, art: ['wild', 1], tall: true },
  { x: 38, y: 6, z: 0, ry: FACE_Z, art: ['wild', 0], tall: true },
  // scrap-low retaining wall along the plaza's west edge
  { x: -40, y: 3, z: 12, ry: FACE_X, art: ['wild', 3] }, { x: -40, y: 3, z: 20, ry: FACE_X, art: ['wild', 1] },
  { x: -40, y: 3, z: 28, ry: FACE_X, art: ['wild', 2] }, { x: -40, y: 3, z: 36, ry: FACE_X, art: ['posters', 2, 3] },
  // overlook promenade wall facing the sea: the two bays over the keel steps (the keel ramp / deck and the promenade
  // bank open the rest of the wall up to the South Slipway Wharf)
  { x: -96, y: 3, z: 110, ry: FACE_Z, art: ['wild', 0] }, { x: -88, y: 3, z: 110, ry: FACE_Z, art: ['posters', 1, 4] },
  // foundry wall above the overpass deck
  { x: 22, y: 10, z: -70, ry: FACE_Z, art: ['wild', 0] }, { x: 30, y: 10, z: -70, ry: FACE_Z, art: ['wild', 2] },
  { x: 38, y: 10, z: -70, ry: FACE_Z, art: ['posters', 3, 0] },
  // bowl-yard sea wall
  { x: 74, y: 0, z: 40, ry: FACE_X, art: ['wild', 3], rail: false }, { x: 74, y: 0, z: 100, ry: FACE_X, art: ['wild', 1], rail: false },
  // east foundry cliff over the Sunken Bowl Yard (13 m wall; continuous handrail along the +10 rim)
  ...[['wild', 2], ['posters', 2, 0], ['wild', 3], ['wild', 1], ['posters', 4, 1], ['wild', 0], ['wild', 2]]
    .map((art, i) => ({ x: 68 + i * 8, y: 10, z: -70, ry: FACE_Z, art })),
  // overpass deck's west wall, facing the scrap terraces (alternating with kiosks)
  { x: -40, y: 6, z: -13, ry: -FACE_X, art: ['wild', 1] }, { x: -40, y: 6, z: -31, ry: -FACE_X, art: ['wild', 2] },
];
export const WALL_BAY_W = 8;
/** Coping cap on every bay (kit: x ±4.02, z -0.35..0.36 from the wall face, 0.03 proud of the deck). */
const WALL_COPING = { hx: 4.02, z0: -0.35, z1: 0.36, top: 0.03 };
/**
 * Deck handrails along the top of the wall bays. Drawn by environment.js, blocked by buildSolids(), grindable via
 * buildSceneryGrinds() — all from these runs. Adjacent collinear bays merge into one continuous rail.
 * { id, x0, z0, x1, z1, y, ox, oz } — y = deck height, (ox, oz) = out of the wall (toward the drop).
 */
export const WALL_RAIL_H = 1.08;       // top bar above the deck (the old baked kit rail height)
export const WALL_RAIL_SET = 0.12;     // rail line sits this far behind the wall face, on the high deck
export const WALL_RAIL_END = 0.15;     // rail stops this far short of the outer bay edges
export const WALL_RAILS = (() => {
  const groups = new Map();
  for (const b of WALL_BAYS) {
    if (b.rail === false) continue;
    const c = Math.round(Math.cos(b.ry)), n = Math.round(Math.sin(b.ry));   // local +Z = (n, c), local +X = (c, -n)
    const alongX = c !== 0, line = alongX ? b.z - c * WALL_RAIL_SET : b.x - n * WALL_RAIL_SET;
    const key = `${alongX}|${line.toFixed(3)}|${b.y}|${n}|${c}`;
    if (!groups.has(key)) groups.set(key, { alongX, line, y: b.y, ox: n, oz: c, spans: [] });
    const m = alongX ? b.x : b.z;
    groups.get(key).spans.push([m - WALL_BAY_W / 2, m + WALL_BAY_W / 2]);
  }
  const out = [];
  for (const g of groups.values()) {
    g.spans.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const s of g.spans) {
      const last = merged.at(-1);
      if (last && s[0] - last[1] < 0.6) last[1] = Math.max(last[1], s[1]); else merged.push([...s]);
    }
    for (const [a0, a1] of merged) {
      const a = a0 + WALL_RAIL_END, b = a1 - WALL_RAIL_END;
      out.push(g.alongX ? { id: `wall${out.length}`, x0: a, z0: g.line, x1: b, z1: g.line, y: g.y, ox: g.ox, oz: g.oz }
        : { id: `wall${out.length}`, x0: g.line, z0: a, x1: g.line, z1: b, y: g.y, ox: g.ox, oz: g.oz });
    }
  }
  return out;
})();

// Painted Direction G port-deck zoning (colour only, flat deck surfaces): transit lanes, zebra
// crossings, slate aprons and muted coral safety hatching. f(x, z) returns a colour index.
const DECK_COLS = new Set([0, 1, 2, 3, 4, 21]);
const fl = Math.floor;
// NW Drydock Freight Station track beds (see NW_STATION): flat, flush paint only (no collision, no grind).
const NW_TRACK2 = { x0: -112, x1: -98, z0: -118, z1: -80, cx: -105 };   // central Dispatch concourse (flat y +6)
const NW_TRACK3 = { x0: -86, x1: -82, z0: -132, z1: -112, cx: -84 };    // freight siding (the freightCar drops in here)
/** Ballast bed `bed` m either side of the centre line: sleeper ties every 1.5 m, twin flush steel stripes at gauge
 *  ±0.75, white platform-edge lines + slate apron outside the bed. */
function nwTrackPaint(x, z, cx, bed) {
  const d = Math.abs(x - cx);
  if (d >= bed) return d >= bed + 0.5 && d < bed + 1 ? 19 : 18;
  const hx = fl((x - cx) * 2);   // half-metre column across the bed
  if (hx === -2 || hx === 1) return 28;          // twin rails at cx ±(0.5..1.0) (≈ standard gauge)
  if (d < 1.6 && (fl(z / 1.5) & 1) === 0) return 29;
  return 27;
}
const PAINT = [
  // transit lane across the foot of the Harbor Steps, zebra crossing in line with the stair set
  { x0: -36, z0: 13, x1: 41, z1: 19, f: (x, z) => (z < 14 || z >= 18) ? 19 : (x >= -9 && x < 5 && (fl(x) & 1)) ? 19 : 18 },
  // east lane carrying the Long Climb down to the quay: ochre edges, dashed centre line
  { x0: 44, z0: 44, x1: 56, z1: 108, f: (x, z) => (x < 45 || x >= 55) ? 8 : (fl(x) === 49 && (fl(z / 3) & 1)) ? 19 : 18 },
  // slate apron ringing the Harbor Build Plaza (the pad itself is never painted)
  { x0: -4, z0: 34, x1: 40, z1: 72, f: () => 18 },
  // overlook launch apron in front of spawn: zebra start grid at the top of the roll-in
  { x0: -66, z0: 58, x1: -58, z1: 104, f: (x, z) => (x >= -64 && x < -60 && (fl(z / 2) & 1)) ? 19 : 18 },
  // overlook promenade band along the sea wall + north band along the scrap gate line (hatched at the gate)
  { x0: -156, z0: 102, x1: -66, z1: 108, f: (x, z) => z < 103 ? 19 : 18 },
  { x0: -156, z0: 41, x1: -66, z1: 45, f: (x, z) => (x >= -107 && x < -89 && ((fl(x) + fl(z)) & 3) === 0) ? 20 : (z >= 44 ? 19 : 18) },
  // scrap-low service lanes (N-S toward the overlook, E-W along the terrace) with a zebra where they cross
  { x0: -56, z0: 2, x1: -50, z1: 8, f: (x) => (fl(x) & 1) ? 19 : 18 },
  { x0: -56, z0: -34, x1: -50, z1: 40, f: (x, z) => (x < -55 || x >= -51) ? 19 : (fl(x) === -54 && (fl(z / 3) & 1)) ? 8 : 18 },
  { x0: -50, z0: 2, x1: -46, z1: 8, f: (x, z) => (((fl(x) + fl(z)) & 3) === 0 ? 20 : 18) },   // hatched landing atop the stairs
  { x0: -142, z0: 2, x1: -40, z1: 8, f: (x, z) => (z < 3 || z >= 7) ? 19 : 18 },
  // kiosk forecourt under the overpass deck wall: slate apron, coral hatch in front of the kiosk bays
  { x0: -46, z0: -36, x1: -40, z1: 0, f: (x, z) => (x >= -43 && ((fl(x) - fl(z)) & 3) === 0) ? 20 : 18 },
  // speed lane carried off the roll-in foot onto the plaza: white chevrons on slate
  { x0: -18, z0: 73, x1: -6, z1: 78, f: (x, z) => (((fl(x) + Math.abs(fl(z) - 75)) & 3) === 0 ? 19 : 18) },
  // plaza south loading bays: dashed white 6 x 22 m bay outlines
  { x0: 22, z0: 84, x1: 41, z1: 106, f: (x, z) => {
    const onX = ((fl(x) - 22) % 6) === 0, onZ = fl(z) === 84 || fl(z) === 105;
    return (onX && (fl(z) & 1)) || (onZ && (fl(x) & 1)) ? 19 : 0;
  } },
  // quay box junction: ochre criss-cross keep-clear hatch with a solid border
  { x0: 24, z0: 106, x1: 37, z1: 114, f: (x, z) => {
    const X = fl(x), Z = fl(z);
    if (X === 24 || X === 36 || Z === 106 || Z === 113) return 8;
    return ((X + Z) & 3) === 0 || ((X - Z) & 3) === 0 ? 8 : 18;
  } },
  // Upper Foundry "Spine Highway": ochre-edged transit lane with a dashed centre line, colonnade → pour deck → drop
  { x0: 60, z0: -112, x1: 128, z1: -106, f: (x, z) => (z < -111 || z >= -107) ? 8 : (fl(z) === -109 && (fl(x / 3) & 1)) ? 19 : 18 },
  // Scrap High "Resin Runway": slate lane under the flip pods, white edges, coral hatch at both ends
  { x0: -104, z0: -76, x1: -70, z1: -64, f: (x, z) => (z < -75 || z >= -65) ? 19 : (x < -101 || x >= -73) && (((fl(x) + fl(z)) & 3) === 0) ? 20 : 18 },
  // Overpass Deck: zebra crossing toward the Harbor Steps
  { x0: -14, z0: -6, x1: 10, z1: -3, f: (x) => (fl(x) & 1) ? 19 : 18 },
  // Sunken Bowl Yard: slate lanes from the drawbridge foot to the Graving Dock basin + along the bayfront
  { x0: 112, z0: 70, x1: 140, z1: 74, f: (x, z) => (z < 71 || z >= 73) ? 19 : (fl(x / 3) & 1) ? 18 : 8 },
  { x0: 128, z0: 16, x1: 140, z1: 22, f: (x, z) => ((fl(x) - fl(z)) & 3) === 0 ? 20 : 18 },
  { x0: 100, z0: -30, x1: 104, z1: 14, f: (x, z) => (x < 101 || x >= 103) ? 19 : (fl(z / 3) & 1) ? 8 : 18 },
  // South Slipway Wharf: white quay edge + slate apron along the water
  { x0: -130, z0: 122, x1: -20, z1: 125, f: (x, z) => z >= 124 ? 20 : (z < 123 && (fl(x / 4) & 1)) ? 19 : 18 },
  // quay terraces: muted coral safety edge at the water
  { x0: -18, z0: 117, x1: 60, z1: 118, f: () => 20 },
  { x0: 59, z0: 88, x1: 60, z1: 118, f: () => 20 },
  // NW Drydock Freight Station: Track 2 (the Scrap High dispatch concourse) + the Track 3 freight siding
  { x0: NW_TRACK2.x0, z0: NW_TRACK2.z0, x1: NW_TRACK2.x1, z1: NW_TRACK2.z1, f: (x, z) => nwTrackPaint(x, z, NW_TRACK2.cx, 4.5) },
  { x0: NW_TRACK3.x0, z0: NW_TRACK3.z0, x1: NW_TRACK3.x1, z1: NW_TRACK3.z1, f: (x, z) => nwTrackPaint(x, z, NW_TRACK3.cx, 2) },
];

// Stair sets (1 m treads, 0.5 m risers) descending toward +axis from `top`.
// `dir` is the descent direction (default +z); bottom null = treads stop where they meet the ground below.
// `rail` lists the across-axis coordinates of steel handrails (dressed in environment.js).
const S = (id, x0, z0, x1, z1, top, bottom, dir = '+z', rail = []) => ({ id, x0, z0, x1, z1, top, bottom, dir, rail });
const STAIRS = [
  S('harborSteps', -10, 0, 6, 12, 6, 0),               // 12-stair down from the overpass deck
  S('scrapSteps', -100, -36, -90, -30, 6, 3, '+z', [-95]),   // 6-stair scrap high → low
  S('scrapLowSteps', -46, 2, -40, 8, 3, 0, '+x', [5]),       // 6-stair scrap low → harbor plaza, end of the service lane
  S('terraceSteps', -58, 40, -54, 47, 4.2, null, '-x', [43.5]), // roll-in terrace stair set, facing the spawn deck
  S('launchStepsN', -68, 61, -64, 66, 5.2, null, '-x', [63.5]),  // launch terraces → spawn deck
  S('launchStepsS', -68, 96, -64, 101, 5.2, null, '-x', [98.5]),
  S('keelSteps', -100, 110, -94, 116, 3, 0, '+x', [113]),           // keel deck → wharf, 6-stair with a centre rail
  S('pourSteps', 90, -114, 102, -111, 11.5, 10, '+z', [96]),        // pour deck → foundry terrace
  S('scrapTierSteps', -120, -86, -113, -83, 7.5, 6, '+z', [-116.5]),  // NW Freight Station Platform 1 → concourse
];

// Carved bowls (smooth cosine transitions, flat bottom).
const BOWLS = [
  { id: 'yardBowl', cx: 96, cz: -34, rx: 13, rz: 10, depth: 3 },
  { id: 'dockPool', cx: 130, cz: 80, rx: 9, rz: 9, depth: 2.5 },
  // Graving Dock Basin: the reclaimed arena at the foot of the Foundry Drop (separate from yardBowl: never stacks)
  { id: 'gravingBowl', cx: 116, cz: -2, rx: 11, rz: 16, depth: 3 },
];

// Flat "Factory Terrace" pads (visual + buildable callouts).
export const PADS = [
  { id: 'harborPad', name: 'HARBOR BUILD PLAZA', x0: -2, z0: 36, x1: 38, z1: 70 },
  { id: 'foundryPad', name: 'UPPER FOUNDRY TERRACE', x0: -28, z0: -136, x1: 44, z1: -88 },
  { id: 'yardPad', name: 'BOWL YARD TERRACE', x0: 90, z0: 92, x1: 140, z1: 112 },
  { id: 'scrapPad', name: 'SCRAP TERRACE', x0: -136, z0: 6, x1: -106, z1: 34 },
  { id: 'deckPad', name: 'OVERPASS DECK', x0: 20, z0: -66, x1: 38, z1: -10 },
];

// curb aprons: a 1.2 m band of smooth poured concrete around raised features standing on flat decks
const APRON_W = 1.2;
const APRONS = [...TERRACES, ...HIPS, ...KICKERS, ...STAIRS.slice(2), ...PLINTHS.filter(p => !p.id.startsWith('quay'))];

export const LAYOUT = { PLATEAUS, RAMPS, BANKS, STAIRS, BOWLS, PADS, PLINTHS, PAINT, TERRACES, QUARTERS, HIPS, KICKERS, WALL_QUARTERS, HUB_QUARTERS };

// ---------- helpers ----------
function ease(t, e = 0.12) {
  // trapezoid velocity profile: linear middle, eased ends, max grade only ~1.14x the average
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const v = 1 / (1 - e);
  if (t < e) return v * t * t / (2 * e);
  if (t > 1 - e) return 1 - v * (1 - t) * (1 - t) / (2 * e);
  return v * (t - e / 2);
}

const inRect = (r, x, z) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;
/** Distance down a stair set from its top edge (negative before the top, on the deck). */
const stairU = (s, x, z) => s.dir === '+z' ? z - s.z0 : s.dir === '-z' ? s.z1 - z : s.dir === '+x' ? x - s.x0 : s.x1 - x;
const stairLat = (s, x, z) => s.dir[1] === 'z' ? (x >= s.x0 && x < s.x1) : (z >= s.z0 && z < s.z1);

/**
 * Exact analytic surface. Writes { h, kind, col } into `out` and returns h.
 */
export function evalSurface(x, z, out = {}) {
  let h = 0, kind = KIND.FLAT, col = 0;
  for (const p of PLATEAUS) if (inRect(p, x, z)) { h = p.y; kind = p.kind; col = p.col; }
  // bowls carve the floor first so ramps / quarters can still ride over them
  for (const b of BOWLS) {
    const u = (x - b.cx) / b.rx, v = (z - b.cz) / b.rz, r = Math.sqrt(u * u + v * v);
    if (r < 1) {
      const f = r < 0.55 ? 1 : 0.5 * (1 + Math.cos(Math.PI * (r - 0.55) / 0.45));
      h -= b.depth * f; kind = KIND.BOWL; col = 11;
    }
  }
  for (const bk of BANKS) if (inRect(bk, x, z)) {
    const t = bk.high === 'z0' ? (bk.z1 - z) / (bk.z1 - bk.z0) : bk.high === 'z1' ? (z - bk.z0) / (bk.z1 - bk.z0)
      : bk.high === 'x0' ? (bk.x1 - x) / (bk.x1 - bk.x0) : (x - bk.x0) / (bk.x1 - bk.x0);
    h += bk.rise * t * t; kind = KIND.BANK; col = 9;
  }
  for (const r of RAMPS) if (inRect(r, x, z)) {
    const a = r.axis === 'x' ? (x - r.x0) / (r.x1 - r.x0) : (z - r.z0) / (r.z1 - r.z0);
    h = r.yA + (r.yB - r.yA) * ease(a);
    kind = r.kind;
    const across = r.axis === 'x' ? Math.min(z - r.z0, r.z1 - z) : Math.min(x - r.x0, r.x1 - x);
    col = across < 1 ? 8 : (r.paint ? r.paint(x, z) : 7);
  }
  // flat terraces (absolute height), then quarter banks + hip funboxes (additive over whatever is below)
  for (const t of TERRACES) if (inRect(t, x, z)) { h = t.y; kind = KIND.FLAT; col = t.col; }
  for (const q of QUARTERS) if (inRect(q, x, z)) {
    const alongZ = q.high[0] === 'z';
    const t = (q.high === 'z0' ? q.z1 - z : q.high === 'z1' ? z - q.z0 : q.high === 'x0' ? q.x1 - x : x - q.x0)
      / (alongZ ? q.z1 - q.z0 : q.x1 - q.x0);
    const a = alongZ ? x - q.x0 : z - q.z0, b = alongZ ? q.x1 - x : q.z1 - z;
    const r = q.rise * smooth01(a / q.taper[0]) * smooth01(b / q.taper[1]) * t * t;
    if (r > 0.01) { h += r; kind = KIND.BANK; col = t > 0.94 ? 19 : 25; }
  }
  for (const hb of HIPS) if (inRect(hb, x, z)) {
    const d = Math.min(x - hb.x0, hb.x1 - x, z - hb.z0, hb.z1 - z);
    const f = d >= hb.b ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * d / hb.b);
    h += hb.h * f;
    if (f < 1) { kind = KIND.BANK; col = 25; } else col = 18;   // plain slate deck: no ochre coping band (not grindable)
  }
  for (const k of KICKERS) if (inRect(k, x, z)) {
    const t = kickerT(k, x, z);
    h += k.h * t * t; kind = KIND.BANK; col = t > 0.88 ? 19 : 25;
  }
  // west-wall vert quarters (additive; the deck behind the coping carries on under the berm, which blends it to RIM_Y)
  for (const q of WALL_QUARTERS) if (x < WQ_TOE + 1 && z >= q.z0 && z < q.z1) {
    const f = wallQuarterTaper(q, z);
    if (x >= WQ_TOE) { if (kind === KIND.FLAT) col = (Math.floor(z) & 1) ? 8 : 19; continue; }   // ochre/white hazard toe
    const v = Math.min(WQ_RUN, WQ_TOE - x), prof = WQ_R - Math.sqrt(WQ_R * WQ_R - v * v), r = prof * f;
    h += r;
    if (x >= WQ_LIP) { if (r > 0.01) { kind = KIND.BANK; col = prof > WQ_H - 0.3 ? 19 : 25; } }
    else { kind = KIND.FLAT; col = ((Math.floor(x * 2) + Math.floor(z * 2)) & 3) === 0 ? 20 : 18; }   // hatched deck
  }
  // hub / map-wide vert quarters (additive, same profile as the west-wall quarters, any facing)
  for (const q of HUB_QUARTERS) {
    const { v, a } = hubQuarterLocal(q, x, z);
    if (v < -1 || v >= WQ_RUN + q.deck || a < q.a0 || a >= q.a1) continue;
    if (v < 0) { if (kind === KIND.FLAT) col = (Math.floor(a) & 1) ? 8 : 19; continue; }   // ochre/white hazard toe
    const w = Math.min(WQ_RUN, v), prof = WQ_R - Math.sqrt(WQ_R * WQ_R - w * w), r = prof * hubQuarterTaper(q, a);
    h += r;
    if (v <= WQ_RUN) { if (r > 0.01) { kind = KIND.BANK; col = prof > WQ_H - 0.3 ? 19 : 25; } }
    else { kind = KIND.FLAT; col = ((Math.floor(x * 2) + Math.floor(z * 2)) & 3) === 0 ? 20 : 18; }   // hatched deck
  }
  // Stair sets are one continuous pitched surface (0.5 m drop per 1 m tread, i.e. the nose line the terrain
  // mesh already draws between its 1 m nodes) instead of a 0.5 m sawtooth, so walking, rolling and ollieing
  // them never snags on a riser or pops off a step. A 1 m lead-in at the top blends the deck into the pitch.
  for (const s of STAIRS) {
    const u = stairU(s, x, z);
    if (inRect(s, x, z)) {
      h = Math.max(s.bottom ?? h, s.top - 0.5 * (u + 1)); kind = KIND.STAIRS; col = s.dir[1] === 'x' ? 24 : 13;
    } else if (u > -1 && u <= 0 && stairLat(s, x, z) && Math.abs(h - s.top) < 0.02) h = Math.min(h, s.top - 0.5 * (u + 1));
  }
  // pads (flat terraces): recolour only
  if (kind === KIND.FLAT) {
    for (const p of PADS) if (inRect(p, x, z)) {
      const edge = Math.min(x - p.x0, p.x1 - x, z - p.z0, p.z1 - z);
      col = edge < 1 ? 16 : 15; kind = KIND.PAD;
    }
    // raised quay terraces + planter plinths
    for (const p of PLINTHS) if (inRect(p, x, z)) { h += p.h; col = p.col; }
    // painted zoning, then smooth poured curb aprons ringing every raised feature
    if (DECK_COLS.has(col)) for (const p of PAINT) if (inRect(p, x, z)) { col = p.f(x, z); break; }
    if (DECK_COLS.has(col)) for (const r of APRONS) {
      if (x >= r.x0 - APRON_W && x < r.x1 + APRON_W && z >= r.z0 - APRON_W && z < r.z1 + APRON_W && !inRect(r, x, z)) { col = 23; break; }
    }
  }
  // boundary berms (north, west, and the foundry's east flank) rising to the outer land
  if (kind !== KIND.WATER) {
    let d = Math.max(-BERM_START - x, -BERM_START - z, z < -70 ? x - BERM_START : -1);
    if (d > 0) {
      const t = Math.min(1, d / BERM_W);
      h = h + (RIM_Y - h) * Math.pow(t, 1.6); kind = KIND.BERM; col = 12;
    }
  }
  out.h = h; out.kind = kind; out.col = col;
  return h;
}

// ---------- bake ----------
export class Terrain {
  constructor() {
    this.res = RES; this.nx = NX; this.nz = NZ;
    this.H = new Float32Array(NX * NZ);
    this.K = new Uint8Array(NX * NZ);
    this.C = new Uint8Array(NX * NZ);
    const o = {};
    for (let j = 0; j < NZ; j++) {
      const z = -HALF_H + j * RES;
      for (let i = 0; i < NX; i++) {
        const x = -HALF_W + i * RES, k = i + j * NX;
        evalSurface(Math.min(x, HALF_W - 1e-3), Math.min(z, HALF_H - 1e-3), o);
        this.H[k] = o.h; this.K[k] = o.kind; this.C[k] = o.col;
      }
    }
    this.layout = LAYOUT;
    this.waterY = WATER_Y;
    this._buildScenery();
  }

  // ---- plaza scenery: collision volumes + grindable edges (kit art is drawn by environment.js) ----
  _buildScenery() {
    const { solids, overhangs } = buildSolids(this);
    this.solids = solids;
    this.overhangs = overhangs;
    const bucketize = (list) => {
      const map = new Map();
      for (const sd of list) {
        const ex = Math.abs(sd.ux) * sd.hu + Math.abs(sd.uz) * sd.hv, ez = Math.abs(sd.uz) * sd.hu + Math.abs(sd.ux) * sd.hv;
        for (let i = Math.floor((sd.cx - ex) / SOLID_BUCKET); i <= Math.floor((sd.cx + ex) / SOLID_BUCKET); i++) {
          for (let j = Math.floor((sd.cz - ez) / SOLID_BUCKET); j <= Math.floor((sd.cz + ez) / SOLID_BUCKET); j++) {
            const key = i * 4096 + j;
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(sd);
          }
        }
      }
      return map;
    };
    this._solidBuckets = bucketize(this.solids);
    this._overhangBuckets = bucketize(this.overhangs);
    this.grinds = buildSceneryGrinds(this);
  }

  /** Top of the tallest solid scenery volume (kiosk pier, canopy column, planter body...) covering (x, z), or -Infinity. */
  solidTopAt(x, z) {
    const list = this._solidBuckets.get(Math.floor(x / SOLID_BUCKET) * 4096 + Math.floor(z / SOLID_BUCKET));
    let top = -Infinity;
    if (!list) return top;
    for (const sd of list) {
      const dx = x - sd.cx, dz = z - sd.cz;
      if (Math.abs(dx * sd.ux + dz * sd.uz) <= sd.hu && Math.abs(dz * sd.ux - dx * sd.uz) <= sd.hv && sd.top > top) top = sd.top;
    }
    return top;
  }

  /**
   * Elevated overhangs (canopy roofs, kiosk awnings + headers, pipe-rack decks, sign boards) are height-aware:
   * relative to a body whose feet are at `y`, an overhang is
   *   - a floor when the feet are at / just under its top (within OVERHANG_REACH): land on it, ride it, roll off it;
   *   - a wall when the body would be inside the slab (feet within OVERHANG_BODY under its underside);
   *   - ignored when the body passes cleanly underneath — skate freely below the roof.
   * Returns the overhang top that applies at (x, z) for feet height y, or -Infinity. Without a y (placement checks,
   * spawn, ground-level queries) overhangs never count.
   */
  overhangTopAt(x, z, y) {
    if (y === undefined || y === null || !Number.isFinite(y)) return -Infinity;
    const list = this._overhangBuckets.get(Math.floor(x / SOLID_BUCKET) * 4096 + Math.floor(z / SOLID_BUCKET));
    let top = -Infinity;
    if (!list) return top;
    for (const oh of list) {
      const dx = x - oh.cx, dz = z - oh.cz, v = dz * oh.ux - dx * oh.uz;
      if (Math.abs(dx * oh.ux + dz * oh.uz) > oh.hu || Math.abs(v) > oh.hv) continue;
      const t = oh.top + oh.gv * v;
      if (t > top && (y >= t - OVERHANG_REACH || y + OVERHANG_BODY > t - oh.thick)) top = t;
    }
    return top;
  }

  /** Raw overhang roof surface at (x, z) regardless of the rider's height (tests / art alignment), or -Infinity. */
  overhangSurfaceAt(x, z) {
    const list = this._overhangBuckets.get(Math.floor(x / SOLID_BUCKET) * 4096 + Math.floor(z / SOLID_BUCKET));
    let top = -Infinity;
    for (const oh of list ?? []) {
      const dx = x - oh.cx, dz = z - oh.cz, v = dz * oh.ux - dx * oh.uz;
      if (Math.abs(dx * oh.ux + dz * oh.uz) <= oh.hu && Math.abs(v) <= oh.hv) top = Math.max(top, oh.top + oh.gv * v);
    }
    return top;
  }

  /** Walkable height for the skater: terrain surface, raised by any solid scenery volume (and overhangs, given feet y). */
  collisionHeightAt(x, z, y) {
    const h = this.heightAt(x, z), s = this.solidTopAt(x, z), o = this.overhangTopAt(x, z, y);
    return Math.max(h, s, o);
  }

  /** True when scenery (a solid volume, or any roof / awning overhead) occupies (x, z): nothing may be built there. */
  solidAt(x, z) { return this.solidTopAt(x, z) > this.heightAt(x, z) + 0.05 || this.overhangSurfaceAt(x, z) > -Infinity; }

  /** Fast height: bilinear on smooth ground, exact analytic across cliffs / retaining walls. */
  heightAt(x, z) {
    let fx = (x + HALF_W) / RES, fz = (z + HALF_H) / RES;
    if (fx < 0) fx = 0; else if (fx > NX - 1.001) fx = NX - 1.001;
    if (fz < 0) fz = 0; else if (fz > NZ - 1.001) fz = NZ - 1.001;
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = i + j * NX;
    const H = this.H, a = H[k], b = H[k + 1], c = H[k + NX], d = H[k + NX + 1];
    const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
    if (hi - lo > CLIFF_SPAN) return evalSurface(x, z, _o);
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  kindAt(x, z) {
    const i = Math.round((x + HALF_W) / RES), j = Math.round((z + HALF_H) / RES);
    if (i < 0 || j < 0 || i >= NX || j >= NZ) return KIND.BERM;
    return this.K[i + j * NX];
  }

  isRampAt(x, z) { return RAMP_KINDS.has(this.kindAt(x, z)); }
  /** The Dispatch backstop quarter whose transition face covers (x, z) (toe .. just past the coping), or null. */
  backstopAt(x, z) {
    for (const q of DISPATCH_BACKSTOPS) {
      const { v, a } = hubQuarterLocal(q, x, z);
      if (v >= 0 && v <= WQ_RUN + 0.35 && a >= q.a0 && a < q.a1) return q;
    }
    return null;
  }
  isWaterAt(x, z) { return this.kindAt(x, z) === KIND.WATER; }
  isSlopeAt(x, z) { const k = this.kindAt(x, z); return k === KIND.SLOPE || k === KIND.STAIRS; }

  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 0.35;
    const h0 = this.heightAt(x, z);
    let hx = this.heightAt(x + e, z) - h0, hz = this.heightAt(x, z + e) - h0;
    if (Math.abs(hx) > CLIFF_SPAN) hx = h0 - this.heightAt(x - e, z);
    if (Math.abs(hz) > CLIFF_SPAN) hz = h0 - this.heightAt(x, z - e);
    return out.set(-hx / e, 1, -hz / e).normalize();
  }
}
const _o = {};

let _terrain = null;
export function getTerrain() {
  if (!_terrain) _terrain = new Terrain();
  return _terrain;
}


// ---------- plaza scenery: collision volumes + grindable edges ----------
// environment.js dresses the map with kit art (kiosk bays, transit canopies, planter islands, lamp masts, induction-ring
// pylons, wall bays, portals, pipe racks, vent clusters, wheel stops) plus a few procedural sign boards. The kit meshes
// have no physics of their own, and baking them into the heightfield would draw tall slate walls under the art, so they
// get a separate invisible collision layer here (queried through World.heightAt) plus a registry of grindable edges
// merged into the world's rail graph. environment.js places the art from these very lists, so art, collision and grind
// lines can never drift apart.
//   solids    : 2.5D columns (ground up to `top`): piers, columns, legs, posts, rails, plinths.
//   overhangs : height-aware slabs (canopy roofs, kiosk awnings + headers, pipe-rack decks, sign boards) — see
//               Terrain.overhangTopAt: ride on top, bump into the slab, or skate freely underneath.
export const SCENERY = {
  // The editable lists live in level-layout.json (Level Designer Console, editor.html):
  //   KIOSKS (explicit y) · SKATE_KIOSKS (kiosks on the tiered skate architecture: y resolved against the sloped ground,
  //   lowest point under the bay) · CANOPIES (cantilevered transit canopies: column line at the pose, roof cantilevers
  //   toward local +Z; each carries a long skate bench (CANOPY_BENCH) across its full roof span, `bench: [lx0, lx1]`
  //   trims it where a lamp stands in the way) · LAMPS (double-arm dock light masts, arms along local X).
  KIOSKS: LEVEL.scenery.kiosks,
  SKATE_KIOSKS: LEVEL.scenery.skateKiosks,
  CANOPIES: LEVEL.scenery.canopies,
  LAMPS: LEVEL.scenery.lamps,
  // Split-shell induction-ring portals (kit DrydockPortalArch: pylons at local x ±11.5).
  PORTALS: [
    { x: -2, y: 6, z: -3.2, ry: 0, s: 0.85, neon: true },   // frames the Harbor Steps, lintel clears the gate sign
    { x: 17.9, y: 0, z: 116.5, ry: Math.PI, s: 0.8, sx: 1.425 },  // clear the west terrace and the new east lane
  ],
  // Overhead pipe bridges (12 m bays, chained end to end): along the overpass deck edge either side of the Harbor Steps
  // portal, and flanking the Long Climb's west cheek across the plaza. Their pipe tops are a grindable catwalk.
  PIPE_RACKS: [
    { x: -32, y: 6, z: -2.2, ry: 0 }, { x: -20, y: 6, z: -2.2, ry: 0 }, { x: 20.5, y: 6, z: -2.2, ry: 0 }, { x: 32.5, y: 6, z: -2.2, ry: 0 },
    { x: 39.4, y: 0, z: 16, ry: Math.PI / 2 }, { x: 39.4, y: 0, z: 28, ry: Math.PI / 2 },
  ],
  // Vent clusters at the foot of bare retaining walls (origin at the wall foot, local +Z out of the wall).
  VENT_CLUSTERS: [
    { x: -45, y: 3, z: -36, ry: 0 },                                         // scrap-high wall over scrap low
    { x: 42, y: 0, z: 5, ry: -Math.PI / 2 },                                 // Long Climb west cheek, plaza side
    { x: 60, y: -3, z: -45, ry: Math.PI / 2 }, { x: 60, y: -3, z: 5, ry: Math.PI / 2 },   // bowl-yard cliff
  ],
  // Precast wheel stops (kit CurbBumper, 2.0 x 0.32 x 0.16 m, long axis along local X): heads of the plaza's south
  // loading bays + in front of the plaza kiosks. Low grindable curbs. level-layout.json scenery.curbStops (editable
  // in the Level Designer Console).
  CURB_STOPS: LEVEL.scenery.curbStops,
};
/** Procedural sign boards on two posts (environment.js addWallArt draws them from these). World-space. */
export const SIGNS = [
  // PLAZA neon at the end of the pier
  // (stands on pilings 1.4 m past the pier-end quarter's deck, board high over its coping, so airs never clip it)
  { id: 'pierPlaza', x: 14, z: 149.4, w: 7, d: 0.3, y0: 6.6, y1: 8.4, neon: 'plaza', posts: [[10.8, 149.4], [17.2, 149.4]], postW: 0.35, postY0: SEABED, postY1: 6.7 },
  // FLOW gantry over the top of the Foundry Drop (posts stand outside the 16 m lane; the neon stays 5.6 m wide).
  // face -1: the lit face looks north, readable as riders roll in from the Upper Foundry.
  { id: 'slagFlow', x: 138, z: -110, w: 17.6, d: 0.3, y0: 12.4, y1: 14.0, neon: 'flow', neonW: 5.6, face: -1, posts: [[129.4, -110.1], [146.6, -110.1]], postW: 0.35, postY0: 9.5, postY1: 12.9 },
  // NW Drydock Freight Station marquee behind the terminus buffer wall (scrapNorthQuarter): board high over the berm,
  // posts 3.5 m behind the coping, lit face south down Track 2.
  { id: 'nwTerminus', x: -105, z: -146, w: 16, d: 0.3, y0: 17.0, y1: 19.2, neon: 'nwTerminus', face: 1, posts: [[-114, -146], [-96, -146]], postW: 0.35, postY0: 6, postY1: 17.1 },
];
/**
 * DRYDOCK FREIGHT — NORTH TERMINAL · 01: the bespoke freight station wrapped around the Scrap High Dispatch Terminal
 * (MAP.statics `ledge` i 25, j 14, rot 0: x -110..-100, z -132..-118, deck y +6). One source of truth: environment.js
 * (addNwFreightStation) draws the train shed, signal cab and buffer stops from it; buildSolids() gives the piers, buffer
 * stops and cab their collision. Terrain parts (platform terraces, ramp, steps, track paint, the 48 m terminus buffer
 * wall) live in TERRACES / RAMPS / STAIRS / PAINT / HUB_QUARTERS.
 *  - shed: 5 bowstring portal arches at `arches` (z) spanning pier `pierW` → `pierE` (x), apex `apexY`; frosted roof
 *    wings over the outer bays (`roofWings`, x spans) leave an open sky-slot over Track 2 and open sky north of z -132.
 *  - tracks: Track 2 = the flat dispatch concourse (rider line into the terminal), Track 3 = the freightCar siding.
 *  - platforms: P1 west (+7.5), P2 east (+6.9); the signal box deck (+9.0) carries the Control Signal Cab (`cab`).
 *  - buffers: hydraulic buffer stops on the terminus deck past the coping (front face `z1`, outside the ride band).
 */
export const NW_STATION = {
  deckY: 6,
  arches: [-130, -120, -110, -100, -90],
  pierW: -127, pierE: -77, pierHalf: 0.7, apexY: 25, springY: 13,
  roofWings: [[-127, -111], [-99, -77]],
  track2: NW_TRACK2, track3: NW_TRACK3,
  platformW: { x0: -124, x1: -112, z0: -128, z1: -86, y: 7.5 },
  platformE: { x0: -98, x1: -88, z0: -128, z1: -108, y: 6.9 },
  signalBox: { x0: -124, x1: -118, z0: -98, z1: -90, y: 9.0 },
  cab: { x0: -123.4, x1: -118.6, z0: -97.2, z1: -90.8, h: 3.6 },
  buffers: [-118, -105, -92].map((x) => ({ x, w: 3.2, z0: -146, z1: -143.8, h: 1.7 })),
  portal: { z: -88.5, text: 'DRYDOCK FREIGHT · TRACK 02' },
  marquee: 'DRYDOCK FREIGHT · NORTH TERMINAL',
};
/** Free-standing arrow boards on the Long Climb cheeks (solid slabs standing on the ramp edge). World-space. */
export const BOARDS = [
  { id: 'climbArrowW', x: 42.4, z: -30, w: 0.2, d: 5.4, y0: 5.85, y1: 7.35, ry: Math.PI / 2 },
  { id: 'climbArrowE', x: 57.6, z: -30, w: 0.2, d: 5.4, y0: 5.85, y1: 7.35, ry: -Math.PI / 2 },
];
/** Harbor viaduct anchors (environment.js builds the deck + masts from these; the canal mast leg lands on land). */
// Guideway top. Soffit sits at y - 2.55. Plaza assembler ~13.2 m; overlook along the line is +3.
// mastScale 0.72 keeps kit feet at world y ≈ -10 (buried through seawall / seabed, not floating).
export const VIADUCT = { y: 23, p1: { x: -128, z: 126 }, p2: { x: 66, z: 23 }, mastScale: 0.72 };

// Kit geometry shared with scripts/build_harbor_kit.py (local coordinates, metres, three.js axes: +Y up, +Z front).
/** HarborCanopyBay skateable roof plane y(z) = 5.27 - 0.093 (z + 0.7), x ±6.3, steel coping bars `bar` above it. */
export const CANOPY_ROOF = { hx: 6.3, z0: -1.0, z1: 6.4, zb: -0.95, zf: 6.32, bar: 0.06, plane: (z) => 5.27 - 0.093 * (z + 0.7) };
/** KioskBay striped awning top plane (x ±3.0, z 0.75..2.79) + the steel lip bar along its front. */
export const KIOSK_AWNING = { hx: 3.0, z0: 0.75, z1: 2.79, plane: (z) => 3.0863 - 0.275 * (z - 0.75), lipZ: 2.77, lipY: 2.555 };
/** PipeRack (12 m bay along local X): steel service line + cable-tray lip bar on top, landable pipe deck. */
export const PIPE_RACK = { L: 12, line: { z: -0.6, y: 6.18 }, lip: { z: 0.95, y: 6.19 }, deck: { z0: -0.75, z1: 0.95, top: 6.18, under: 4.58 } };

const SOLID_BUCKET = 8;
const MIN_HALF = 0.34;       // thin posts are padded so a rolling skater can never step across one between frames
export const OVERHANG_REACH = 0.35;   // feet up to this far under a roof's top still land on it (PHYS.stepUp)
export const OVERHANG_BODY = 1.0;     // feet within this of a roof's underside put the body inside the slab: it blocks

/** Local (lx, lz) of a kit pose -> world [x, z]. */
function poseXZ(p, lx, lz) {
  lx *= p.sx ?? 1; // match the kit's horizontal stretch for portal solids and grind loops
  const s = p.s ?? 1, c = Math.cos(p.ry ?? 0), n = Math.sin(p.ry ?? 0);
  return [p.x + (lx * c + lz * n) * s, p.z + (-lx * n + lz * c) * s];
}

// ---------- skate furniture: long canopy benches + planter wing ledges ----------
// One list drives the art (environment.js addSkateFurniture), the collision box (buildSolids) and the grind lines
// (buildSceneryGrinds), so the three can never drift apart.
/**
 * Canopy long bench (canopy-local): a poured skate bench in front of the raked column line (columns + footings end at
 * z 0.7), spanning the whole 12.6 m roof so twin bays chained roof-to-roof weld into one 25 m line. Steel angle coping
 * along the open front edge (z1) is the grind line; the kit's short waiting bench stays behind it between the columns.
 */
export const CANOPY_BENCH = { z0: 1.2, z1: 1.8, top: 0.52 };
/**
 * Skate furniture boxes in world space: { id, kind: 'bench' | 'wing', cx, cz, y (ground), ry, len (local x), dep
 * (local z), top (height over y), front: local z sign of the coping edge, end: local x sign of a wing's free end }.
 */
export const SKATE_FURNITURE = [];
/** Re-derive SKATE_FURNITURE in place from the current CANOPIES / PLANTERS (the level editor calls this after edits). */
export function rebuildSkateFurniture() {
  const out = SKATE_FURNITURE;
  out.length = 0;
  const box = (id, kind, p, lx0, lx1, lz0, lz1, top, front, end = 0) => {
    const [cx, cz] = poseXZ(p, (lx0 + lx1) / 2, (lz0 + lz1) / 2);
    out.push({ id, kind, cx, cz, y: p.y, ry: p.ry ?? 0, len: lx1 - lx0, dep: lz1 - lz0, top, front, end });
  };
  const B = CANOPY_BENCH, W = PLANTER_WING;
  SCENERY.CANOPIES.forEach((c, i) => {
    const [a, b] = c.bench ?? [-CANOPY_ROOF.hx, CANOPY_ROOF.hx];
    box(`canopyBench.${i}`, 'bench', c, a, b, B.z0, B.z1, B.top, 1);
  });
  PLANTERS.forEach((p, i) => (p.wings ?? []).forEach((w, e) => {
    if (!(w > 0)) return;
    const sx = e ? 1 : -1, l0 = PLANTER_HX - W.tuck, l1 = PLANTER_HX + w;
    for (const sz of [-1, 1]) {
      box(`planterWing.${i}.${sx}.${sz}`, 'wing', p, sx > 0 ? l0 : -l1, sx > 0 ? l1 : -l0,
        sz > 0 ? W.zIn : -PLANTER_HZ, sz > 0 ? PLANTER_HZ : -W.zIn, W.top, sz, sx);
    }
  }));
  return out;
}
rebuildSkateFurniture();

/** Kiosk ground: lowest terrain under the front of the bay (same rule environment.js uses to seat the kit art). */
export function kioskGround(terrain, k) {
  const ax = Math.cos(k.ry ?? 0), az = -Math.sin(k.ry ?? 0), ox = Math.sin(k.ry ?? 0) * 0.8, oz = Math.cos(k.ry ?? 0) * 0.8;
  const w = 2.6 * (k.s ?? 1);
  return Math.min(terrain.heightAt(k.x + ax * w + ox, k.z + az * w + oz), terrain.heightAt(k.x - ax * w + ox, k.z - az * w + oz));
}
/** Every kiosk pose with its ground height resolved. */
export function kioskPoses(terrain) {
  return [...SCENERY.KIOSKS, ...SCENERY.SKATE_KIOSKS.map(k => ({ ...k, y: kioskGround(terrain, k) }))];
}

/**
 * Steel handrail down a stair set (shared by environment.js art, buildSolids() and buildSceneryGrinds()):
 * straight rail parallel to the nose line with flat 0.45 m extensions. at(u) -> [x, z]; railY(u) -> bar height.
 */
export function stairRailPath(terrain, st, lat) {
  const alongX = st.dir[1] === 'x', L = alongX ? st.x1 - st.x0 : st.z1 - st.z0;
  const at = (u) => { const a = st.dir === '+x' ? st.x0 + u : st.dir === '-x' ? st.x1 - u : st.dir === '+z' ? st.z0 + u : st.z1 - u; return alongX ? [a, lat] : [lat, a]; };
  let uEnd = L;
  for (let u = 0.25; u < L; u += 0.25) { const [px, pz] = at(u); if (terrain.heightAt(px, pz) > st.top - 0.5 * (Math.floor(u) + 1) + 0.02) { uEnd = Math.floor(u); break; } }
  const railY = (u) => st.top - 0.5 * Math.max(0, Math.min(u, uEnd)) + 0.92;
  return { at, uEnd, railY, alongX, u0: -0.45, u1: uEnd + 0.45 };
}

/** Footprint of the canal cable-mast leg that lands on land (the other leg + the sea mast stand in water). */
function viaductLegs() {
  const { p1, p2, y: VY, mastScale: s } = VIADUCT;
  const L = Math.hypot(p1.x - p2.x, p1.z - p2.z), ux = (p1.x - p2.x) / L, uz = (p1.z - p2.z) / L;
  const yaw = Math.atan2(-uz, ux), c = Math.cos(yaw), n = Math.sin(yaw);
  const out = [];
  for (const m of [p1, p2]) for (const sz of [-1, 1]) {
    // kit CableBridgePylon leg: beam (0,-46,±10.5) -> (0,56,±1.6), 2.4 (local x) x 3.0 (local z) section
    const lzAt = (wy) => { const ly = (wy - VY) / s; return sz * (10.5 - 8.9 * (ly + 46) / 102) * s; };
    const a = lzAt(-3), b = lzAt(6), lz = (a + b) / 2;
    const cx = m.x + lz * n, cz = m.z + lz * c;
    out.push({ cx, cz, ux: c, uz: -n, hu: 1.2 * s + 0.1, hv: 1.5 * s + Math.abs(a - b) / 2 + 0.1, top: VY });
  }
  return out;
}

function buildSolids(terrain) {
  const out = [], oh = [];
  const o = {};
  // oriented box: local rect [lx0..lx1] x [lz0..lz1] of pose p, top = p.y + h
  const box = (p, lx0, lz0, lx1, lz1, h, y = p.y) => {
    const s = p.s ?? 1, c = Math.cos(p.ry ?? 0), n = Math.sin(p.ry ?? 0);
    const [cx, cz] = poseXZ(p, (lx0 + lx1) / 2, (lz0 + lz1) / 2);
    out.push({ cx, cz, ux: c, uz: -n, hu: Math.max(MIN_HALF, Math.abs(lx1 - lx0) / 2 * s * (p.sx ?? 1)), hv: Math.max(MIN_HALF, Math.abs(lz1 - lz0) / 2 * s), top: y + h * s });
  };
  const post = (p, lx, lz, h, r = 0.15) => box(p, lx - r, lz - r, lx + r, lz + r, h);
  // overhang slab over local rect, top running linearly from yA (at lz0) to yB (at lz1), `thick` deep (pose-scaled)
  const roof = (p, lx0, lz0, lx1, lz1, yA, yB, thick) => {
    const s = p.s ?? 1, c = Math.cos(p.ry ?? 0), n = Math.sin(p.ry ?? 0);
    const [cx, cz] = poseXZ(p, (lx0 + lx1) / 2, (lz0 + lz1) / 2);
    oh.push({ cx, cz, ux: c, uz: -n, hu: Math.abs(lx1 - lx0) / 2 * s * (p.sx ?? 1), hv: Math.abs(lz1 - lz0) / 2 * s,
      top: p.y + s * (yA + yB) / 2, gv: (yB - yA) / (lz1 - lz0), thick: thick * s });
  };
  const A = KIOSK_AWNING;
  for (const k of kioskPoses(terrain)) {
    box(k, -3.3, -0.05, -2.5, 0.85, 4.5); box(k, 2.5, -0.05, 3.3, 0.85, 4.5);  // piers, solid up through the cornice
    roof(k, -2.5, -0.05, 2.5, 0.85, 4.5, 4.5, 1.4);                            // header + cornice over the shopfront (underside 3.1)
    roof(k, -A.hx, A.z0, A.hx, A.z1, A.plane(A.z0), A.plane(A.z1), 0.4);       // striped awning (skate under, ride on top)
    box(k, -2.3, 0.3, 0.6, 0.82, 1.05);                                        // sales counter
    box(k, 2.55, 1.0, 3.25, 2.2, 0.62);                                        // brick planter
    post(k, -3.6, 1.3, 0.9); post(k, 3.6, 1.3, 0.9);                          // bollards
  }
  const R = CANOPY_ROOF;
  for (const c of SCENERY.CANOPIES) {
    for (const x of [-5, 0, 5]) box(c, x - 0.45, -0.45, x + 0.45, 0.7, 4.95);  // raked columns (lean toward the cantilever)
    box(c, -4.6, 0.25, -0.4, 0.75, 0.5);                                           // kit waiting bench (between columns)
    post(c, -5.9, 6.0, 0.9); post(c, 5.9, 6.0, 0.9);                               // bollards at the roof tip
    roof(c, -R.hx, R.z0, R.hx, R.z1, R.plane(R.z0), R.plane(R.z1), 0.6);           // louvre roof (underside ~4.0 at the fascia)
  }
  // long canopy benches + planter wing ledges: one solid block each, top flush with the drawn coping
  for (const f of SKATE_FURNITURE) {
    out.push({ cx: f.cx, cz: f.cz, ux: Math.cos(f.ry), uz: -Math.sin(f.ry), hu: f.len / 2, hv: Math.max(MIN_HALF, f.dep / 2), top: f.y + f.top });
  }
  for (const l of SCENERY.LAMPS) { box(l, -0.5, -0.5, 0.5, 0.5, 0.5); box(l, -0.2, -0.2, 0.2, 0.2, 9.6); }
  for (const p of RING_PYLONS) {
    box(p, -1.7, -1.2, 1.7, 1.2, 0.9);                                              // charcoal plinth
    box(p, -1.3, -0.85, 1.3, 0.85, 11);                                             // split-shell monolith
  }
  for (const p of PLANTERS) {
    box(p, -3.28, -1.28, 3.28, 1.28, PLANTER_RIM);                                  // body + chamfered rim cap
    post(p, -3.55, 0, 0.84); post(p, 3.55, 0, 0.84);                               // bollards at both ends
    box(p, -1.95, -0.7, -1.55, -0.3, 3.4);                                          // tree trunk
  }
  // retaining-wall bays: the coping cap (pilasters + panels stand proud of the wall face underneath it)
  for (const b of WALL_BAYS) box(b, -WALL_COPING.hx, WALL_COPING.z0, WALL_COPING.hx, WALL_COPING.z1, WALL_COPING.top);
  // drydock portals: plinth + split-shell pylon per side, lintel overhead
  for (const p of SCENERY.PORTALS) {
    for (const sx of [-1, 1]) {
      box(p, sx * 11.5 - 2.22, -1.82, sx * 11.5 + 2.22, 1.82, 1.02);
      box(p, sx * 11.5 - 1.7, -1.3, sx * 11.5 + 1.7, 1.3, 14.4);
    }
    roof(p, -9.8, -1.3, 9.8, 1.3, 14.5, 14.5, 3.5);
  }
  // pipe racks: four columns (footings + hazard sleeves) per bay, landable pipe / cable-tray deck on top
  const D = PIPE_RACK.deck;
  for (const r of SCENERY.PIPE_RACKS) {
    for (const x of [-5, 5]) for (const z of [-1, 1]) box(r, x - 0.4, z - 0.4, x + 0.4, z + 0.4, 5.9);
    roof(r, -PIPE_RACK.L / 2, D.z0, PIPE_RACK.L / 2, D.z1, D.top, D.top, D.top - D.under);
  }
  // vent clusters at retaining-wall feet
  for (const v of SCENERY.VENT_CLUSTERS) {
    box(v, -2.7, 0, 2.7, 1.5, 0.22);                    // equipment plinth
    box(v, -2.52, 0.06, 0.12, 1.27, 2.21);              // louvred air handler + fan shroud
    box(v, -2.38, 0, -1.72, 0.74, 6.42);                // vent stacks up the wall face (to the rain caps)
    box(v, -1.62, 0, -1.08, 0.62, 5.42);
    box(v, 0.31, 0, 0.89, 0.7, 5.92);
    box(v, 0.93, 0.05, 2.32, 0.64, 1.9);                // electrical cabinet
    for (const x of [-1.6, 1.2]) box(v, x - 1, 1.84, x + 1, 2.16, 0.16);   // precast curb bumpers
    post(v, -2.95, 1.7, 0.84); post(v, 2.95, 1.7, 0.84);                     // bollards
  }
  for (const c of SCENERY.CURB_STOPS) box(c, -1, -0.16, 1, 0.16, 0.16);
  // sign boards: posts are solid, the board overhead is an overhang
  for (const s of SIGNS) {
    for (const [px, pz] of s.posts) out.push({ cx: px, cz: pz, ux: 1, uz: 0, hu: MIN_HALF, hv: MIN_HALF, top: s.postY1 });
    oh.push({ cx: s.x, cz: s.z, ux: 1, uz: 0, hu: s.w / 2, hv: Math.max(MIN_HALF, s.d / 2), top: s.y1, gv: 0, thick: s.y1 - s.y0 });
  }
  for (const b of BOARDS) out.push({ cx: b.x, cz: b.z, ux: 1, uz: 0, hu: Math.max(MIN_HALF, b.w / 2), hv: Math.max(MIN_HALF, b.d / 2), top: b.y1 });
  // NW Drydock Freight Station: shed piers, terminus buffer stops (on the deck past the coping), signal cab
  { const N = NW_STATION;
    for (const z of N.arches) for (const x of [N.pierW, N.pierE]) out.push({ cx: x, cz: z, ux: 1, uz: 0, hu: N.pierHalf, hv: N.pierHalf, top: N.apexY });
    for (const b of N.buffers) {
      const cz = (b.z0 + b.z1) / 2;
      out.push({ cx: b.x, cz, ux: 1, uz: 0, hu: b.w / 2, hv: (b.z1 - b.z0) / 2, top: terrain.heightAt(b.x, b.z1) + b.h });
    }
    const c = N.cab;
    out.push({ cx: (c.x0 + c.x1) / 2, cz: (c.z0 + c.z1) / 2, ux: 1, uz: 0, hu: (c.x1 - c.x0) / 2, hv: (c.z1 - c.z0) / 2, top: N.signalBox.y + c.h });
  }
  // the canal cable mast's north leg standing on the canal-head seawall / bowl-yard floor
  for (const leg of viaductLegs()) {
    evalSurface(leg.cx, leg.cz, o);
    if (o.kind !== KIND.WATER) out.push(leg);
  }
  // stair handrails: a stepped run of thin blocks hugging the sloped bar (ollie over, grind on top)
  for (const st of STAIRS) for (const lat of st.rail ?? []) {
    const { at, railY, alongX, u0, u1 } = stairRailPath(terrain, st, lat);
    for (let u = u0; u < u1 - 1e-6; u += 0.5) {
      const ub = Math.min(u1, u + 0.5), [ax, az] = at(u), [bx, bz] = at(ub);
      out.push({ cx: (ax + bx) / 2, cz: (az + bz) / 2, ux: alongX ? 1 : 0, uz: alongX ? 0 : 1, hu: (ub - u) / 2 + 0.02, hv: MIN_HALF,
        top: Math.max(railY(u), railY(ub)) + 0.2 });
    }
  }
  // waterfront guardrails + wall-bay deck handrails: continuous blocking barrier (solid top 0.2-0.25 m over the bar so
  // neither fast skaters nor Caveman runners step/tunnel through, while an ollie clears it and the top bar grinds at
  // exactly the drawn height)
  const barrier = (r, H, half, shift) => {
    const len = Math.hypot(r.x1 - r.x0, r.z1 - r.z0), n = Math.max(1, Math.ceil(len / 4));
    const dx = (r.x1 - r.x0) / len, dz = (r.z1 - r.z0) / len;
    for (let i = 0; i < n; i++) {
      const a = len * i / n, b = len * (i + 1) / n, m = (a + b) / 2;
      out.push({ cx: r.x0 + dx * m + (r.ox ?? 0) * shift, cz: r.z0 + dz * m + (r.oz ?? 0) * shift, ux: dx, uz: dz, hu: (b - a) / 2 + 0.08, hv: half, top: r.y + H });
    }
  };
  for (const r of QUAY_RAILS) barrier(r, QUAY_RAIL_H + 0.25, 0.5, 0);
  // dispatch-hub quarter cheek walls
  for (const q of HUB_QUARTERS) for (const c of hubCheeks(q)) {
    out.push({ cx: (c.x0 + c.x1) / 2, cz: (c.z0 + c.z1) / 2, ux: 1, uz: 0, hu: Math.max(MIN_HALF, (c.x1 - c.x0) / 2), hv: Math.max(MIN_HALF, (c.z1 - c.z0) / 2), top: c.top });
  }
  // wall rails: 0.8 m thick, from 0.45 m behind the wall face (deck side) out to the coping lip over the drop
  for (const r of WALL_RAILS) barrier(r, WALL_RAIL_H + 0.2, 0.4, 0.07);
  // keep every volume honest: tops below local ground are redundant
  return { solids: out.filter(sd => sd.top > terrain.heightAt(sd.cx, sd.cz) + 0.05), overhangs: oh };
}

/**
 * Hard edges registered as grindable ledges / rails (consumed by World.rebuildGraph). Each entry is
 * { id, kind, pts: [[x, y, z], ...] } in world space. Edges follow the surface (sampled every ~1.5 m).
 */
function buildSceneryGrinds(terrain) {
  const out = [];
  const o = {};
  const H = (x, z) => evalSurface(x, z, o);
  const add = (id, kind, pts, extra) => { if (pts.length >= 2) out.push({ id, kind, pts, ...extra }); };
  /** Runs of a rectangle's perimeter that overlook a real drop (>= 0.3 m): terrace rims, plinth kerbs, quay lips. */
  const rimRuns = (id, r, kind = 'ledge', step = 1.5) => {
    const sides = [[r.x0, r.z0, r.x1, r.z0, 0, -1], [r.x1, r.z0, r.x1, r.z1, 1, 0], [r.x1, r.z1, r.x0, r.z1, 0, 1], [r.x0, r.z1, r.x0, r.z0, -1, 0]];
    sides.forEach(([ax, az, bx, bz, nx, nz], si) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / step));
      let run = [], k = 0;
      const flush = () => { if (run.length >= 2) add(`${id}.${si}.${k++}`, kind, run); run = []; };
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        // inside sample: pulled in off the rect's edge on both axes (rect edges are half-open)
        const ix = Math.min(Math.max(x - nx * 0.1, r.x0 + 0.05), r.x1 - 0.05), iz = Math.min(Math.max(z - nz * 0.1, r.z0 + 0.05), r.z1 - 0.05);
        const hin = H(ix, iz), hout = H(x + nx * 0.3, z + nz * 0.3);
        // a real drop outside, and no kiosk pier / lamp base standing on the lip
        if (hin - hout >= 0.3 && terrain.solidTopAt(ix, iz) < hin + 0.3) run.push([x, hin, z]); else flush();
      }
      flush();
    });
  };
  const loop = (id, p, hx, hz, y, kind = 'ledge') => {
    const c = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz], [-hx, -hz]];
    add(id, kind, c.map(([lx, lz]) => { const [x, z] = poseXZ(p, lx, lz); return [x, y, z]; }));
  };
  // straight kit edge between two local points, y given in kit-local units at each end (pose-scaled, pose-raised)
  const edge = (id, p, lx0, lz0, ly0, lx1, lz1, ly1, kind = 'ledge') => {
    const s = p.s ?? 1, [x0, z0] = poseXZ(p, lx0, lz0), [x1, z1] = poseXZ(p, lx1, lz1);
    add(id, kind, [[x0, p.y + ly0 * s, z0], [x1, p.y + ly1 * s, z1]]);
  };
  for (const t of TERRACES) rimRuns(`terrace.${t.id}`, t);
  for (const p of PLINTHS) if (!p.id.startsWith('planter') && !p.id.startsWith('ringPylon')) rimRuns(`plinth.${p.id}`, p);
  // Hip funboxes (HIPS) are pure jump mounds: their deck edges are deliberately NOT registered as grinds.
  // quarter-bank coping along the promenade lip
  for (const q of QUARTERS) {
    const alongZ = q.high[0] === 'z', pts = [];
    const lo = alongZ ? q.x0 + q.taper[0] : q.z0 + q.taper[0], hi = alongZ ? q.x1 - q.taper[1] : q.z1 - q.taper[1];
    const fix = q.high === 'z1' ? q.z1 - 0.15 : q.high === 'z0' ? q.z0 + 0.15 : q.high === 'x1' ? q.x1 - 0.15 : q.x0 + 0.15;
    const n = Math.max(1, Math.ceil((hi - lo) / 1.5));
    for (let i = 0; i <= n; i++) { const a = lo + (hi - lo) * i / n, x = alongZ ? a : fix, z = alongZ ? fix : a; pts.push([x, H(x, z), z]); }
    add(`quarter.${q.id}`, 'coping', pts);
  }
  // west-wall vert quarters: steel coping along the full-height stretch of each lip
  for (const q of WALL_QUARTERS) {
    const pts = [], lo = q.z0 + WQ_TAPER, hi = q.z1 - WQ_TAPER, n = Math.max(1, Math.ceil((hi - lo) / 1.5));
    for (let i = 0; i <= n; i++) { const z = lo + (hi - lo) * i / n; pts.push([WQ_LIP, H(WQ_LIP, z), z]); }
    add(`wallQuarter.${q.id}`, 'coping', pts, { name: 'West Wall Vert', vert: true });   // vert: lip stalls buffer like a Quarter Pipe
  }
  // dispatch-hub backstop quarters: steel coping along the full-height stretch of each lip
  for (const q of HUB_QUARTERS) {
    const pts = [], [lo, hi] = hubCopingSpan(q), n = Math.max(1, Math.ceil((hi - lo) / 1.5));
    for (let i = 0; i <= n; i++) { const { x, z } = hubQuarterWorld(q, WQ_RUN, lo + (hi - lo) * i / n); pts.push([x, H(x, z), z]); }
    add(`hubQuarter.${q.id}`, 'coping', pts, { name: q.backstop ? 'Dispatch Backstop' : 'Vert Quarter', vert: true });
  }
  // stair handrails (same geometry environment.js draws): grind the steel
  for (const st of STAIRS) for (const lat of st.rail ?? []) {
    const { at, uEnd, railY } = stairRailPath(terrain, st, lat);
    add(`stairRail.${st.id}.${lat}`, 'rail', [-0.45, 0, uEnd, uEnd + 0.45].map(u => { const [px, pz] = at(u); return [px, railY(u), pz]; }));
  }
  // kit scenery lips
  // planter rim caps: a closed loop, or — with wing ledges — both long coping lines run straight on along the wings
  // (sampled ~1.5 m so the line reads continuous), plus the bare short ends
  for (const p of PLANTERS) {
    const id = `planter.${p.x},${p.z}`, y = p.y + PLANTER_RIM, [w0, w1] = p.wings ?? [0, 0];
    if (!(w0 > 0) && !(w1 > 0)) { loop(id, p, PLANTER_HX, PLANTER_HZ, y); continue; }
    const a = -PLANTER_HX - w0, b = PLANTER_HX + w1, n = Math.max(1, Math.ceil((b - a) / 1.5));
    for (const sz of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= n; k++) { const [x, z] = poseXZ(p, a + (b - a) * k / n, sz * PLANTER_HZ); pts.push([x, y, z]); }
      add(`${id}.${sz > 0 ? 'front' : 'back'}`, 'ledge', pts);
    }
    for (const [sx, w] of [[-1, w0], [1, w1]]) if (!(w > 0)) edge(`${id}.end${sx}`, { ...p, y }, sx * PLANTER_HX, -PLANTER_HZ, 0, sx * PLANTER_HX, PLANTER_HZ, 0);
  }
  for (const p of RING_PYLONS) loop(`pylon.${p.x},${p.z}`, p, 1.7, 1.2, p.y + 0.9);
  const A = KIOSK_AWNING;
  kioskPoses(terrain).forEach((k, i) => {
    const s = k.s ?? 1;
    edge(`awning.${i}`, k, -A.hx, A.lipZ, A.lipY, A.hx, A.lipZ, A.lipY, 'rail');   // steel lip bar along the awning front
    edge(`cornice.${i}`, k, -3.3, 0.82, 4.5, 3.3, 0.82, 4.5);                       // cornice cap, front edge
    loop(`kioskPlanter.${i}`, { ...k, x: poseXZ(k, 2.9, 1.6)[0], z: poseXZ(k, 2.9, 1.6)[1] }, 0.35, 0.6, k.y + 0.62 * s);
  });
  // canopy roofs: steel coping bars round all four roof edges (adjacent bays share their seam bar once)
  const R = CANOPY_ROOF, seams = new Set();
  const seamKey = (p, lx) => { const [x0, z0] = poseXZ(p, lx, R.zb), [x1, z1] = poseXZ(p, lx, R.zf); return [x0, z0, x1, z1].map(v => v.toFixed(1)).join(','); };
  SCENERY.CANOPIES.forEach((c, i) => {
    const yb = R.plane(R.zb) + R.bar, yf = R.plane(R.zf) + R.bar;
    edge(`canopyFascia.${i}`, c, -R.hx, R.zf, yf, R.hx, R.zf, yf, 'rail');        // front (low) edge over the fascia
    edge(`canopyBack.${i}`, c, -R.hx, R.zb, yb, R.hx, R.zb, yb, 'rail');          // back (high) edge
    for (const sx of [-1, 1]) {
      const key = seamKey(c, sx * R.hx);
      if (seams.has(key)) continue;
      seams.add(key);
      edge(`canopySide.${i}.${sx}`, c, sx * R.hx, R.zb, yb, sx * R.hx, R.zf, yf, 'rail');   // sloped side edges
    }
  });
  // long canopy benches: steel coping along the open front edge, full span (chained bays share end points -> one line)
  for (const f of SKATE_FURNITURE) if (f.kind === 'bench') {
    const c = Math.cos(f.ry), n = Math.sin(f.ry), hl = f.len / 2, fz = f.dep / 2;
    const at = (lx) => [f.cx + lx * c + fz * n, f.y + f.top, f.cz - lx * n + fz * c];
    const k = Math.max(1, Math.ceil(f.len / 1.5));
    add(f.id, 'ledge', Array.from({ length: k + 1 }, (_, j) => at(-hl + f.len * j / k)));
  }
  // pipe racks: the steel service line + the cable-tray lip bar along the top of every bay (chained bays weld end to end)
  SCENERY.PIPE_RACKS.forEach((r, i) => {
    const hl = PIPE_RACK.L / 2;
    edge(`pipeLine.${i}`, r, -hl, PIPE_RACK.line.z, PIPE_RACK.line.y, hl, PIPE_RACK.line.z, PIPE_RACK.line.y, 'rail');
    edge(`pipeLip.${i}`, r, -hl, PIPE_RACK.lip.z, PIPE_RACK.lip.y, hl, PIPE_RACK.lip.z, PIPE_RACK.lip.y, 'ledge');
  });
  // portal plinths: ledge loop round each pylon's plinth
  SCENERY.PORTALS.forEach((p, i) => {
    for (const sx of [-1, 1]) { const [x, z] = poseXZ(p, sx * 11.5, 0); loop(`portalPlinth.${i}.${sx}`, { ...p, x, z }, 2.22, 1.82, p.y + 1.02 * (p.s ?? 1)); }
  });
  // vent clusters: air-handler top front edge + the two precast curbs in front
  SCENERY.VENT_CLUSTERS.forEach((v, i) => {
    edge(`ventHandler.${i}`, v, -2.52, 1.27, 2.05, 0.12, 1.27, 2.05);
    for (const x of [-1.6, 1.2]) edge(`ventCurb.${i}.${x}`, v, x - 1, 2.0, 0.16, x + 1, 2.0, 0.16);
  });
  SCENERY.CURB_STOPS.forEach((c, i) => edge(`curb.${i}`, c, -1, 0, 0.16, 1, 0, 0.16));
  // waterfront guardrail + wall-bay handrail top bars (same coordinates environment.js draws)
  const bar = (id, r, y) => {
    const len = Math.hypot(r.x1 - r.x0, r.z1 - r.z0), n = Math.max(1, Math.ceil(len / 1.5)), pts = [];
    for (let i = 0; i <= n; i++) pts.push([r.x0 + (r.x1 - r.x0) * i / n, y, r.z0 + (r.z1 - r.z0) * i / n]);
    add(id, 'rail', pts);
  };
  for (const r of QUAY_RAILS) bar(`quayRail.${r.id}`, r, r.y + QUAY_RAIL_H);
  for (const r of WALL_RAILS) bar(`wallRail.${r.id}`, r, r.y + WALL_RAIL_H);
  return out;
}

// ---------- render mesh ----------
const _cols = COLORS.map(c => new THREE.Color(c));
const CHECKER = new Set([0, 1, 2, 3, 4, 5, 6, 15, 17, 18, 21, 22, 26]);   // poured slabs: varied tones + worn paths
// 4 m slabs laid in running bond (odd rows offset 2 m, matching the ground texture's joints), each with one
// of three hashed cream tones instead of a binary checkerboard.
const SLAB_TONE = [1, 0.976, 0.955];
function slabTone(qx, qz) {
  const row = qz >> 2, colI = (qx + ((row & 1) << 1)) >> 2;
  let h = (colI * 374761393 + row * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) % 3;
}
// Darker worn skate lines where riders actually carve (world-space segments: x0, z0, x1, z1, half-width).
export const WEAR = [
  [-66, 81, -18, 79, 1.6], [-18, 79, -6, 81, 1.6],         // spawn → down the roll-in → starter yard
  [-66, 81, -112, 81, 1.3],                                 // overlook promenade toward the west terraces
  [-6, 81, 14, 92, 1.3], [14, 92, 44, 100, 1.1],            // plaza south loop toward the quay
  [-2, 1, -2, 13, 1.6],                                     // up the Harbor Steps ramp
  [-2, 13, -2, 32, 2.0], [-2, 32, 10, 40, 1.2],             // Harbor Steps runout
  [-53, -30, -53, 38, 1.1], [-53, 5, -46, 5, 1.0],          // scrap low service lane → plaza stairs
  [49, 44, 49, 106, 1.2],                                   // east lane under the Long Climb
  [138, -108, 138, -40, 1.4],                               // down the Foundry Drop speed lane
];
const WEAR_K = [1, 0.968, 0.94];
function wearAt(qx, qz) {
  const x = qx - HALF_W + 0.5, z = qz - HALF_H + 0.5;
  let best = 0;
  for (const [x0, z0, x1, z1, w] of WEAR) {
    const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz;
    const u = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / l2));
    const d = Math.hypot(x - x0 - dx * u, z - z0 - dz * u);
    if (d < w) return 2;
    if (d < w + 1.1) best = 1;
  }
  return best;
}
/** Per-quad shading variant: slab tone (0..2) x wear (0..2), or the tread parity for stairs. */
function quadAlt(col, qx, qz) {
  if (CHECKER.has(col)) return slabTone(qx, qz) * 3 + wearAt(qx, qz);
  if (col === 13) return qz & 1;
  if (col === 24) return qx & 1;
  return 0;
}
const _wallCols = WALL_OF.map(c => new THREE.Color(c));
const _cap = new THREE.Color(CAP);
const _capOchre = new THREE.Color(CAP_OCHRE), _capCoral = new THREE.Color(CAP_CORAL);
const _aoTint = new THREE.Color(AO_TINT);
const _wallFoot = new THREE.Color(), _wallKnee = new THREE.Color(), _wallPanel = new THREE.Color();
const _wallStreak = new THREE.Color(), _wallStreakTop = new THREE.Color(), _wallUnder = new THREE.Color();

/**
 * Baked ambient occlusion at a surface point of height h: how much higher ground (retaining walls,
 * stair risers, cliff feet) crowds it within ~1.5 m. Reads the raw 0.5 m bake grid. Returns 0..1.
 */
function aoAt(terrain, x, z, h) {
  const H = terrain.H, nx = terrain.nx, nz = terrain.nz;
  const ci = Math.round((x + HALF_W) / RES), cj = Math.round((z + HALF_H) / RES);
  let occ = 0, norm = 0;
  for (let dj = -AO_REACH; dj <= AO_REACH; dj++) for (let di = -AO_REACH; di <= AO_REACH; di++) {
    if (!di && !dj) continue;
    const d = Math.hypot(di, dj) * RES;
    if (d > AO_REACH * RES + 0.01) continue;
    const w = 1 - d / (AO_REACH * RES + 0.5);
    norm += w;
    const i = ci + di, j = cj + dj;
    if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
    const dh = H[i + j * nx] - h;
    if (dh > 0.3) occ += w * Math.min(1, dh / 1.2);
  }
  // a straight wall fills about half the neighbourhood; saturate there
  const broad = norm ? Math.min(1, (occ / norm) * 2.1) : 0;
  // contact crease: share of the 8 immediate (0.5 m) neighbours standing proud. A straight wall foot
  // scores 3/8, an inside corner 5/8 -> a crisp dark seam right where wall meets deck.
  let near = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    if (!di && !dj) continue;
    const i = ci + di, j = cj + dj;
    if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
    if (H[i + j * nx] - h > 0.3) near++;
  }
  return Math.max(broad * 0.85, Math.min(1, near / 8 * 2.4));
}
// cheap 2D hash -> [0, 1)
function hash01(a, b) {
  let h = (Math.round(a * 7) * 374761393 + Math.round(b * 7) * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Cel terrain mesh in 80 m chunks: greedy-merged flat terraces, smooth-normalled slopes and
 * vertical retaining walls with a yellow cap band. Returns { ground: Group, walls: Group }.
 */
export function buildTerrainMeshes(terrain, { groundMat, wallMat, chunk = 80 } = {}) {
  const ground = new THREE.Group(); ground.name = 'terrain';
  const walls = new THREE.Group(); walls.name = 'terrainWalls';
  const N = HALF_W * 2;            // 1 m quads
  const step = 2;                  // bake nodes per metre
  const H = terrain.H, C = terrain.C, NXb = terrain.nx;
  const node = (ix, iz) => H[ix * step + iz * step * NXb];
  const ctr = (ix, iz) => C[(ix * step + 1) + (iz * step + 1) * NXb];
  const o = {};
  // corner heights for quad (qx, qz), coherent with the quad's own surface across cliffs
  // quads under a west-wall quarter's smooth skin (environment.js) sit 0.4 m low so the 1 m facets never poke through
  const underSkin = (qx, qz) => {
    const X = qx - HALF_W, Z = qz - HALF_H;
    if (X >= WQ_SKIN_X0 && X + 1 <= WQ_TOE && WALL_QUARTERS.some(q => Z >= q.z0 && Z + 1 <= q.z1)) return true;
    if (KICKERS.some(k => X >= k.x0 && X + 1 <= k.x1 && Z >= k.z0 && Z + 1 <= k.z1)) return true;
    return HUB_QUARTERS.some(q => {
      const p = hubQuarterLocal(q, X + 0.5, Z + 0.5);
      return p.v > 0 && p.v < q.skin && p.a > q.a0 && p.a < q.a1;
    });
  };
  const quadCorners = (qx, qz, out) => {
    const r = quadCorners0(qx, qz, out);
    if (underSkin(qx, qz)) for (let k = 0; k < 4; k++) out[k] -= 0.4;
    return r;
  };
  const quadCorners0 = (qx, qz, out) => {
    const a = node(qx, qz), b = node(qx + 1, qz), c = node(qx, qz + 1), d = node(qx + 1, qz + 1);
    const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
    if (hi - lo <= CLIFF_SPAN) { out[0] = a; out[1] = b; out[2] = c; out[3] = d; return false; }
    const X = qx - HALF_W, Z = qz - HALF_H, e = 0.02;
    const pick = (exact, ix, iz) => { const hi2 = evalSurface(ix, iz, o); return Math.abs(hi2 - exact) < 0.15 ? exact : hi2; };
    out[0] = pick(a, X + e, Z + e); out[1] = pick(b, X + 1 - e, Z + e);
    out[2] = pick(c, X + e, Z + 1 - e); out[3] = pick(d, X + 1 - e, Z + 1 - e);
    return true;
  };
  const tint = (col, qx, qz, outC) => {
    outC.copy(_cols[col]);
    // subtle 4 m slab checker on concrete-ish surfaces
    const alt = quadAlt(col, qx, qz);
    if (CHECKER.has(col)) outC.multiplyScalar(SLAB_TONE[(alt / 3) | 0] * WEAR_K[alt % 3]);
    else if ((col === 13 || col === 24) && alt) outC.multiplyScalar(0.93);
    return outC;
  };
  const corners = new Float32Array(4);
  const tmpC = new THREE.Color();
  // corner AO is shared by up to 4 quads: memoise per 1 m node (keyed on the corner height)
  const NN = N + 1, aoH = new Float32Array(NN * NN).fill(NaN), aoV = new Float32Array(NN * NN);
  const nodeAo = (qx, qz, h) => {
    const n = qx + qz * NN;
    if (aoH[n] === h) return aoV[n];
    const a = aoAt(terrain, qx - HALF_W, qz - HALF_H, h);
    aoH[n] = h; aoV[n] = a;
    return a;
  };
  const chunks = N / chunk;
  const hAt = (x, z) => terrain.heightAt(x, z);

  for (let cz = 0; cz < chunks; cz++) for (let cx = 0; cx < chunks; cx++) {
    const pos = [], nor = [], colA = [], uv = [];
    const wpos = [], wnor = [], wcol = [], wuv = [];
    const qx0 = cx * chunk, qz0 = cz * chunk;
    // per-quad info for this chunk (+1 ring for wall checks)
    const W = chunk;
    const flat = new Uint8Array(W * W), qh = new Float32Array(W * W * 4), qc = new Uint8Array(W * W), qa = new Uint8Array(W * W);
    const qao = new Float32Array(W * W * 4), hasAo = new Uint8Array(W * W);
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const qx = qx0 + lx, qz = qz0 + lz, k = lx + lz * W;
      quadCorners(qx, qz, corners);
      qh.set(corners, k * 4);
      qc[k] = ctr(qx, qz);
      qa[k] = quadAlt(qc[k], qx, qz);
      flat[k] = (Math.abs(corners[0] - corners[1]) < 1e-4 && Math.abs(corners[0] - corners[2]) < 1e-4 && Math.abs(corners[0] - corners[3]) < 1e-4) ? 1 : 0;
      if (qc[k] === 14 || qc[k] === 12) continue;       // seabed + boundary embankment slope: no AO
      let any = 0;
      for (let c = 0; c < 4; c++) {
        const a = nodeAo(qx + (c & 1), qz + (c >> 1), corners[c]);
        qao[k * 4 + c] = a; if (a > 0.01) any = 1;
      }
      hasAo[k] = any;
    }
    const shade = (c, a, out) => out.copy(c).lerp(_aoTint, a * AO_MAX);
    const aoC = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
    const pushV = (arrP, arrN, arrC, arrU, x, y, z, nx, ny, nz, c, u, v) => {
      arrP.push(x, y, z); arrN.push(nx, ny, nz); arrC.push(c.r, c.g, c.b); arrU.push(u, v);
    };
    // greedy flat rects: same height + same tinted colour
    const used = new Uint8Array(W * W);
    const colKey = (lx, lz) => { const k = lx + lz * W; return qc[k] * 16 + qa[k]; };
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const k = lx + lz * W;
      if (used[k] || !flat[k] || hasAo[k]) continue;
      const h = qh[k * 4], key = colKey(lx, lz);
      let w = 1;
      while (lx + w < W) { const k2 = k + w; if (used[k2] || !flat[k2] || hasAo[k2] || qh[k2 * 4] !== h || colKey(lx + w, lz) !== key) break; w++; }
      let d = 1;
      outer: while (lz + d < W) {
        for (let a = 0; a < w; a++) { const k2 = lx + a + (lz + d) * W; if (used[k2] || !flat[k2] || hasAo[k2] || qh[k2 * 4] !== h || colKey(lx + a, lz + d) !== key) break outer; }
        d++;
      }
      for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) used[lx + a + (lz + b) * W] = 1;
      const X0 = qx0 + lx - HALF_W, Z0 = qz0 + lz - HALF_H, X1 = X0 + w, Z1 = Z0 + d;
      const c = tint(qc[k], qx0 + lx, qz0 + lz, tmpC);
      // two CCW (from above) triangles
      pushV(pos, nor, colA, uv, X0, h, Z0, 0, 1, 0, c, X0 / 8, Z0 / 8);
      pushV(pos, nor, colA, uv, X0, h, Z1, 0, 1, 0, c, X0 / 8, Z1 / 8);
      pushV(pos, nor, colA, uv, X1, h, Z0, 0, 1, 0, c, X1 / 8, Z0 / 8);
      pushV(pos, nor, colA, uv, X1, h, Z0, 0, 1, 0, c, X1 / 8, Z0 / 8);
      pushV(pos, nor, colA, uv, X0, h, Z1, 0, 1, 0, c, X0 / 8, Z1 / 8);
      pushV(pos, nor, colA, uv, X1, h, Z1, 0, 1, 0, c, X1 / 8, Z1 / 8);
    }
    // flat quads touching a wall / riser foot: per-corner baked AO
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const k = lx + lz * W;
      if (!flat[k] || !hasAo[k]) continue;
      const X0 = qx0 + lx - HALF_W, Z0 = qz0 + lz - HALF_H, h = qh[k * 4];
      const c = tint(qc[k], qx0 + lx, qz0 + lz, tmpC);
      for (let ci = 0; ci < 4; ci++) shade(c, qao[k * 4 + ci], aoC[ci]);
      for (const vi of [0, 2, 1, 1, 2, 3]) {
        const x = X0 + (vi & 1), z = Z0 + (vi >> 1);
        pushV(pos, nor, colA, uv, x, h, z, 0, 1, 0, aoC[vi], x / 8, z / 8);
      }
    }
    // sloped quads with smooth normals
    const nrm = new THREE.Vector3();
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const k = lx + lz * W;
      if (flat[k]) continue;
      const X0 = qx0 + lx - HALF_W, Z0 = qz0 + lz - HALF_H;
      const hs = qh.subarray(k * 4, k * 4 + 4);
      const c = tint(qc[k], qx0 + lx, qz0 + lz, tmpC);
      const vtx = [[X0, Z0, hs[0]], [X1(X0), Z0, hs[1]], [X0, Z0 + 1, hs[2]], [X1(X0), Z0 + 1, hs[3]]];
      const ns = vtx.map(([x, z, y]) => {
        const ix = Math.min(Math.max(x, X0 + 0.05), X0 + 0.95), iz = Math.min(Math.max(z, Z0 + 0.05), Z0 + 0.95);
        let gx = hAt(ix + 0.3, iz) - hAt(ix - 0.3, iz), gz = hAt(ix, iz + 0.3) - hAt(ix, iz - 0.3);
        if (Math.abs(gx) > 1.2 || Math.abs(gz) > 1.2) {
          // fall back to this quad's own face gradient across cliffs
          gx = ((hs[1] - hs[0]) + (hs[3] - hs[2])) * 0.3; gz = ((hs[2] - hs[0]) + (hs[3] - hs[1])) * 0.3;
        }
        nrm.set(-gx / 0.6, 1, -gz / 0.6).normalize();
        return [nrm.x, nrm.y, nrm.z];
      });
      for (let ci = 0; ci < 4; ci++) shade(c, qao[k * 4 + ci], aoC[ci]);
      for (const vi of [0, 2, 1, 1, 2, 3]) {
        const [x, z, y] = vtx[vi], n = ns[vi];
        pushV(pos, nor, colA, uv, x, y, z, n[0], n[1], n[2], aoC[vi], x / 8, z / 8);
      }
    }
    // retaining walls between this chunk's quads and their +x / +z neighbours (and chunk seams)
    const getQuad = (qx, qz, out) => {
      if (qx >= qx0 && qx < qx0 + W && qz >= qz0 && qz < qz0 + W) {
        const k = (qx - qx0) + (qz - qz0) * W;
        out[0] = qh[k * 4]; out[1] = qh[k * 4 + 1]; out[2] = qh[k * 4 + 2]; out[3] = qh[k * 4 + 3];
        return qc[k];
      }
      quadCorners(qx, qz, out); return ctr(qx, qz);
    };
    const A = new Float32Array(4), Bq = new Float32Array(4);
    const wall = (x0, z0, x1, z1, la0, la1, lb0, lb1, colHi, nx, nz) => {
      // a: one side's edge heights, b: the other's. Emit the vertical strip between them.
      const top0 = Math.max(la0, lb0), bot0 = Math.min(la0, lb0), top1 = Math.max(la1, lb1), bot1 = Math.min(la1, lb1);
      if (top0 - bot0 < 0.05 && top1 - bot1 < 0.05) return;
      const wc = _wallCols[colHi] ?? _wallCols[0];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const strip = (y0a, y1a, y0b, y1b, cb, ct = cb) => {
        // quad: (x0, y0a)-(x1, y0b) bottom, (x0, y1a)-(x1, y1b) top; wind so the normal faces (nx, nz)
        const v = [[x0, y0a, z0, 0, y0a, cb], [x1, y0b, z1, len, y0b, cb], [x0, y1a, z0, 0, y1a, ct], [x1, y1b, z1, len, y1b, ct]];
        // decide winding: cross((p1-p0),(p2-p0)) · n
        const ex = x1 - x0, ez = z1 - z0;
        const flip = (ez * 1 * nx - ex * 1 * nz) > 0; // (e × up) · n
        const order = flip ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2];
        for (const i of order) pushV(wpos, wnor, wcol, wuv, v[i][0], v[i][1], v[i][2], nx, 0, nz, v[i][5], v[i][3] / 4, v[i][4] / 4);
      };
      const h0 = top0 - bot0, h1 = top1 - bot1;
      if (Math.max(h0, h1) < 0.6) {                  // kerb / riser: plain slate, darker foot
        strip(bot0, top0, bot1, top1, _wallFoot.copy(wc).lerp(_aoTint, 0.45).multiplyScalar(0.78), wc);
        return;
      }
      // weathering: every 1 m wall panel gets its own slight tone, and roughly one in six carries a
      // darker rain streak bleeding down from the coping
      const hv = hash01(Math.floor((x0 + x1) / 8), Math.floor((z0 + z1) / 8));
      const panel = _wallPanel.copy(wc).multiplyScalar(0.955 + hv * 0.07);
      const streak = hash01(x0 + x1 + 0.3, z0 + z1 - 0.7) > 0.84;
      // coping: cream cap over an accent band (coral on the tall deck / foundry walls, ochre elsewhere)
      const capH = 0.16, bandH = 0.14;
      const accent = Math.max(h0, h1) > 4.5 ? _capCoral : _capOchre;
      const c0 = top0 - capH, c1 = top1 - capH, b0 = Math.max(bot0, c0 - bandH), b1 = Math.max(bot1, c1 - bandH);
      // AO: the foot of the wall darkens toward slate over ~1.2 m (crisper + deeper at the contact)
      const f0 = Math.min(b0, bot0 + 1.2), f1 = Math.min(b1, bot1 + 1.2);
      const k0 = Math.min(f0, bot0 + 0.3), k1 = Math.min(f1, bot1 + 0.3);
      const foot = _wallFoot.copy(panel).lerp(_aoTint, 0.5).multiplyScalar(0.66);
      strip(bot0, k0, bot1, k1, foot, _wallKnee.copy(panel).lerp(_aoTint, 0.32).multiplyScalar(0.84));
      strip(k0, f0, k1, f1, _wallKnee, panel);
      if (streak) {
        // the streak fades from just under the coping (darkest) down to clean wall over ~60 % of the height
        const m0 = b0 - (b0 - f0) * 0.6, m1 = b1 - (b1 - f1) * 0.6;
        strip(f0, m0, f1, m1, panel, _wallStreak.copy(panel).multiplyScalar(0.93));
        strip(m0, b0, m1, b1, _wallStreak, _wallStreakTop.copy(panel).lerp(_aoTint, 0.2).multiplyScalar(0.8));
      } else {
        strip(f0, b0, f1, b1, panel, _wallUnder.copy(panel).multiplyScalar(0.9));   // shade under the coping lip
      }
      strip(b0, c0, b1, c1, accent);
      strip(c0, top0, c1, top1, _cap);
    };
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const qx = qx0 + lx, qz = qz0 + lz;
      const ca = getQuad(qx, qz, A);
      // +x neighbour: shared edge x = X+1, from z to z+1 — A uses corners 1,3; B uses 0,2
      if (qx + 1 < N) {
        const cb = getQuad(qx + 1, qz, Bq);
        const X = qx + 1 - HALF_W, Z = qz - HALF_H;
        const aHigher = (A[1] + A[3]) > (Bq[0] + Bq[2]);
        wall(X, Z, X, Z + 1, A[1], A[3], Bq[0], Bq[2], aHigher ? ca : cb, aHigher ? 1 : -1, 0);
      }
      if (qz + 1 < N) {
        const cb = getQuad(qx, qz + 1, Bq);
        const X = qx - HALF_W, Z = qz + 1 - HALF_H;
        const aHigher = (A[2] + A[3]) > (Bq[0] + Bq[1]);
        wall(X, Z, X + 1, Z, A[2], A[3], Bq[0], Bq[1], aHigher ? ca : cb, 0, aHigher ? 1 : -1);
      }
    }
    // outer-edge skirts so the world edge never shows a seam against the outer land
    const make = (p, n, c, u, mat, name) => {
      if (!p.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new THREE.Mesh(g, mat); m.name = name; return m;
    };
    const gm = make(pos, nor, colA, uv, groundMat, `terrain_${cx}_${cz}`);
    if (gm) { gm.receiveShadow = true; ground.add(gm); }
    const wm = make(wpos, wnor, wcol, wuv, wallMat ?? groundMat, `terrainWalls_${cx}_${cz}`);
    if (wm) { wm.receiveShadow = true; wm.castShadow = true; walls.add(wm); }
  }
  return { ground, walls };
}
function X1(x) { return x + 1; }

/** Rectangles (x0,z0,x1,z1) covering the water surface, inside and outside the playable area. */
export function waterRects(far = 1800) {
  return [
    [-far, 118, far, far],                 // open sea south
    [HALF_W, -70, far, 118],               // bay east (outside)
    [150, -70, HALF_W, 118],               // bay strip inside
    [60, 20, 72, 116],                     // canal
  ];
}

/** Shoreline segments (for foam): edges between WATER and land nodes inside the world. */
export function shoreSegments(terrain) {
  const segs = [];
  const N = HALF_W * 2;
  const isW = (qx, qz) => {
    if (qx < 0 || qz < 0 || qx >= N || qz >= N) return true;
    return terrain.C[(qx * 2 + 1) + (qz * 2 + 1) * terrain.nx] === 14;
  };
  for (let qz = 0; qz < N; qz++) for (let qx = 0; qx < N; qx++) {
    if (!isW(qx, qz)) continue;
    const X = qx - HALF_W, Z = qz - HALF_H;
    if (qx + 1 < N && !isW(qx + 1, qz)) segs.push([X + 1, Z, X + 1, Z + 1, -1, 0]);
    if (qx > 0 && !isW(qx - 1, qz)) segs.push([X, Z, X, Z + 1, 1, 0]);
    if (qz + 1 < N && !isW(qx, qz + 1)) segs.push([X, Z + 1, X + 1, Z + 1, 0, -1]);
    if (qz > 0 && !isW(qx, qz - 1)) segs.push([X, Z, X + 1, Z, 0, 1]);
  }
  return segs;
}
