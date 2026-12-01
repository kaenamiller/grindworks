// 320 x 320 m open-air waterfront. Cell (i, j) covers x = -160 + 2i .. +2, z = -160 + 2j .. +2.
// Districts sit on real height tiers baked in terrain.js:
//   Sunken Bowl Yard -3/-6 · Harbor Plaza 0 · Spawn Overlook / Scrap Low +3 · Overpass Deck / Scrap High +6
//   · Upper Foundry Terrace +10. Zone ids are unchanged so contracts/HUD keep working.
const prop = (type, i, j, rot = 0) => ({ type, i, j, rot });

// Starter area on the Harbor Plaza, at the foot of the overlook roll-in (same relative layout as the old dock).
const L = 70, J = 111; // old i0/j0 equivalents; the tutorial ore seam sits at L+6..L+11, J+8..J+10

export const MAP = {
  zones: [
    // `rect` is the primary block (zone centre/labels); `rects` adds the rest of the district.
    { id: 'dock', name: 'Harbor Plaza', rect: [60, 80, 109, 139], rects: [[0, 100, 59, 159], [60, 140, 109, 159], [110, 140, 159, 159]], unlocked: true },
    { id: 'smelt_hall', name: 'Upper Foundry', rect: [60, 0, 159, 44], rects: [[100, 45, 109, 79]], unlocked: false },
    { id: 'east_bay', name: 'Sunken Bowl Yard', rect: [110, 45, 159, 139], unlocked: false },
    { id: 'scrapyard', name: 'Scrap Terraces', rect: [0, 0, 59, 99], unlocked: false },
    { id: 'rail_spur', name: 'Overpass Deck', rect: [60, 45, 99, 79], unlocked: false },
  ],
  // Choke-point gates (world metres). `axis` is the direction the gate line runs along.
  gates: [
    { zone: 'smelt_hall', name: 'LONG CLIMB', kind: 'energy', x: 50, z: 0, w: 16, axis: 'x' },
    { zone: 'east_bay', name: 'DRAWBRIDGE', kind: 'bridge', x: 60, z: 80, w: 12, axis: 'z' },
    { zone: 'east_bay', name: 'SLAG CHUTE', kind: 'energy', x: 133, z: -70, w: 16, axis: 'x' },
    { zone: 'scrapyard', name: 'SCRAP GATE', kind: 'energy', x: -98, z: 40, w: 14, axis: 'x' },
    { zone: 'rail_spur', name: 'VIADUCT', kind: 'energy', x: -40, z: -57, w: 18, axis: 'z' },
    { zone: 'rail_spur', name: 'DECK RAMP', kind: 'energy', x: 9, z: -70, w: 14, axis: 'x' },
    { zone: 'rail_spur', name: 'HARBOR STEPS', kind: 'energy', x: -2, z: 0, w: 16, axis: 'x' },
  ],
  statics: [
    // Landmarks — one signature skate spot per district, each on its own tier.
    prop('starterSpot', L + 7, J + 11),        // harbor plaza, just south of the tutorial ore seam
    prop('ladle', 110, 15),                    // upper foundry +10
    prop('coolingPond', 125, 100),             // sunken bowl yard -3
    prop('crusherRow', 15, 25),                // scrap high +6
    prop('theSpur', 70, 50),                   // overpass deck +6
    // Harbor plaza + overlook: sparse, kept to the edges so spawn sightlines stay wide open.
    prop('loadingDock', 64, 84), prop('column', 62, 88), prop('column', 62, 94),
    prop('container', 25, 126), prop('boiler', 20, 110),
    prop('scrapPile', 100, 130), prop('dumpster', 96, 136), prop('rubble', 104, 112),
    // Upper foundry: colonnade east of the build terrace, broken plant around the Ladle.
    ...[120, 130, 140].map(i => prop('column', i, 32)),
    prop('boiler', 96, 20), prop('container', 70, 18, 1), prop('loadingDock', 120, 26),
    prop('stairs', 100, 26), prop('dumpster', 144, 30), prop('rubble', 62, 8),
    // Scrap terraces.
    ...[[34, 70], [44, 84], [10, 76], [30, 90], [50, 66]].map(([i, j]) => prop('scrapPile', i, j)),
    prop('boiler', 40, 74), prop('container', 12, 64), prop('dumpster', 54, 92), prop('rubble', 22, 92),
    prop('loadingDock', 40, 30), prop('stairs', 30, 20),
    // Overpass deck.
    prop('loadingDock', 64, 70), prop('container', 62, 60), prop('stairs', 66, 50), prop('column', 96, 76),
    // Sunken bowl yard.
    prop('container', 150, 104), prop('boiler', 146, 128), prop('dumpster', 120, 52),
    prop('stairs', 142, 100), prop('scrapPile', 118, 108),
  ],
  // Additional starting heaps. On load, saved player builds get first claim on these sites.
  scrapPiles: [
    prop('scrapPile', 88, 117),               // open plaza, east of the roll-in
    prop('scrapPile', 45, 124, 1),            // overlook, around the south launch terrace
    prop('scrapPile', 29, 126, 1),            // beside the west overlook container
    prop('scrapPile', 66, 92, 1),             // north plaza, near the loading dock's columns
    // Junk Cartographer hunt: hidden sites in the later districts, several tucked into nooks.
    // Each was checked for a free 1-cell margin, flat walkable deck, no ramps/stairs/water/solids,
    // >=4 m from any grind line, >=10 m from gates, and an open approach arc.
    prop('scrapPile', 61, 75),                // overpass deck: west pocket behind the loading dock
    prop('scrapPile', 97, 46),                // overpass deck: far north-east corner
    prop('boiler', 77, 49),                   // overpass deck: tucked just east of The Spur
    prop('scrapPile', 76, 41),                // upper foundry: south lip above the overpass deck
    prop('scrapPile', 149, 8),                // upper foundry: far north-east corner, past the colonnade
    prop('scrapPile', 150, 38),               // upper foundry: south-east nook
    prop('scrapPile', 151, 72),               // sunken bowl yard: east wall nook
    prop('scrapPile', 110, 85),               // sunken bowl yard: west wall, under the plaza edge
    prop('scrapPile', 110, 50),               // sunken bowl yard: north-west corner
    prop('scrapPile', 58, 8),                 // scrap high: far north-east corner
    prop('scrapPile', 8, 60),                 // scrap high: west wall nook above the low terrace
  ],
  ore: [
    { type: 'ore', rect: [L + 6, J + 8, L + 11, J + 10] },   // tutorial seam: the player lays the first rail here
    { type: 'ore', rect: [80, 20, 87, 22] },                 // foundry terrace
    { type: 'ore', rect: [8, 86, 11, 89] },                  // scrap terrace
    { type: 'copper', rect: [116, 70, 120, 73] },            // bowl yard north floor
    { type: 'copper', rect: [140, 110, 144, 113] },          // bowl yard east floor
  ],
  // Spawn on the +3 m overlook at the top of a 64 m-wide roll-in, facing the whole harbor.
  spawn: { i: 45, j: J + 9, heading: Math.PI / 2 },
  // Skate-only starter kit: the tutorial has the player build every rail-over-ore and machine
  // themselves, so nothing here touches an ore seam or does factory work.
  starter: [
    ...Array.from({ length: 6 }, (_, k) => ({ type: 'rail', i: L + 3 + k, j: J + 3, rot: 1 })), // trick rail north of the seam
    { type: 'quarter', i: L + 21, j: J + 8, rot: 1 },
    { type: 'quarter', i: 43, j: J + 8, rot: 3 },            // backstop behind spawn on the overlook
    { type: 'kicker', i: L + 12, j: J + 13, rot: 3 },
  ],
};

// ---------- scrap sites (finite, refilling collectibles) ----------
// Static types that hold a finite scrap stock (mirrors `scrapCapacity` in pieces/props.js;
// kept here so stats/progression can count sites without importing the piece registry).
export const SCRAP_SITE_TYPES = new Set(['scrapPile', 'boiler']);
/** Stable per-site key, shared by world.js save data and the player's found-set. */
export const scrapSiteKey = ({ type, i, j }) => `${type}:${i}:${j}`;

/** Zone id that owns cell (i, j); first listed zone wins, as in World#zoneAtCell. */
export function zoneIdAtCell(i, j) {
  for (const z of MAP.zones) {
    for (const r of [z.rect, ...(z.rects ?? [])]) if (i >= r[0] && i <= r[2] && j >= r[1] && j <= r[3]) return z.id;
  }
  return null;
}

/** Every scrap site on the map: { type, i, j, rot, key, zone }. */
export const SCRAP_SITES = [...MAP.statics, ...MAP.scrapPiles]
  .filter((p) => SCRAP_SITE_TYPES.has(p.type))
  .map((p) => ({ ...p, key: scrapSiteKey(p), zone: zoneIdAtCell(p.i, p.j) }));
export const SCRAP_SITE_ZONE = new Map(SCRAP_SITES.map((s) => [s.key, s.zone]));
