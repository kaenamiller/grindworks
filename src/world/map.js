// 320 x 320 m open-air waterfront. Cell (i, j) covers x = -160 + 2i .. +2, z = -160 + 2j .. +2.
// Districts sit on real height tiers baked in terrain.js:
//   Sunken Bowl Yard -3/-6 · Harbor Plaza 0 · Spawn Overlook / Scrap Low +3 · Overpass Deck / Scrap High +6
//   · Upper Foundry Terrace +10. Zone ids are unchanged so contracts/HUD keep working.
import { LEVEL } from './levelLayout.js';

// Starter area on the Harbor Plaza, at the foot of the overlook roll-in (same relative layout as the old dock).
const J = 111; // old dock j0 equivalent (the spawn row sits at J + 9)

export const MAP = {
  zones: [
    // `rect` is the primary block (zone centre/labels); `rects` adds the rest of the district.
    { id: 'dock', name: 'Harbor Plaza', rect: [60, 80, 109, 139], rects: [[0, 100, 59, 159], [60, 140, 109, 159], [110, 140, 159, 159]], unlocked: true },
    { id: 'smelt_hall', name: 'Upper Foundry', rect: [101, 0, 159, 44], rects: [[101, 45, 109, 79]], unlocked: false },
    { id: 'east_bay', name: 'Sunken Bowl Yard', rect: [110, 45, 159, 139], unlocked: false },
    { id: 'scrapyard', name: 'Scrap Terraces', rect: [0, 0, 59, 99], unlocked: false },
    { id: 'rail_spur', name: 'Overpass Deck', rect: [60, 45, 100, 79], rects: [[60, 0, 100, 44]], unlocked: false },
  ],
  // Choke-point gates (world metres). `axis` is the direction the gate line runs along.
  gates: [
    { zone: 'smelt_hall', name: 'LONG CLIMB', kind: 'energy', x: 50, z: 0, w: 16, axis: 'x' },
    { zone: 'east_bay', name: 'DRAWBRIDGE', kind: 'bridge', x: 60, z: 80, w: 12, axis: 'z' },
    { zone: 'east_bay', name: 'FOUNDRY DROP', kind: 'energy', x: 138, z: -70, w: 16, axis: 'x' },
    { zone: 'scrapyard', name: 'SCRAP GATE', kind: 'energy', x: -98, z: 40, w: 14, axis: 'x' },
    { zone: 'rail_spur', name: 'VIADUCT', kind: 'energy', x: -40, z: -57, w: 18, axis: 'z' },
    { zone: 'rail_spur', name: 'WEST TERRACE', kind: 'energy', x: 42, z: -98, w: 16, axis: 'z' },
    { zone: 'rail_spur', name: 'HARBOR STEPS', kind: 'energy', x: -2, z: 0, w: 16, axis: 'x' },
  ],
  // Permanent static props + landmarks and the extra starting scrap heaps live in level-layout.json (edited with the
  // Level Designer Console, editor.html). Each entry is { type, i, j, rot } on the 2 m grid (+ an optional `note`).
  //   statics   : landmarks (one signature skate spot per district), district props, the Skyline Spine bonus landmark
  //               and the two fixed Dispatch Terminals (Harbor Pier + NW Freight Station, `ledge`). Static ids follow list order, so new
  //               entries are appended at the end and earlier ids never shift.
  //   scrapPiles: additional starting heaps + the Junk Cartographer hunt sites. On load, saved player builds get first
  //               claim on these sites.
  statics: LEVEL.statics,
  scrapPiles: LEVEL.scrapPiles,
  // Ore pits, trick-gated resource nodes and the starter skate kit also live in level-layout.json (shared by reference):
  //   ore      : sunken iron excavations, { type: 'ore', rect: [i0, j0, i1, j1] } inclusive cells. ore[0] is the
  //              tutorial seam (the player lays the first rail over it).
  //   resources: trick-gated raw nodes (world metres, absolute y). copper · Sunken Bowl Yard wall conduits
  //              ({ x, y, z } conduit centre on the wall face, (nx, nz) outward normal, w / h size, floorY); carbon ·
  //              Upper Foundry blast grates (rect x0, z0 .. x1, z1 at y, `axis` = the long manual direction); resin ·
  //              Scrap Terraces flip-pod clusters ({ x, y, z } centre, radius, span along `axis`, floorY, dropY?).
  //              Each sits on flat open floor inside its zone, off build pads / statics / scrap sites / gates.
  ore: LEVEL.ore,
  resources: LEVEL.resources,
  // Spawn on the +3 m overlook at the top of a 64 m-wide roll-in, facing the whole harbor.
  spawn: { i: 45, j: J + 9, heading: Math.PI / 2 },
  // Skate-only starter kit (level-layout.json `starter`, { type, i, j, rot }): the tutorial has the player build every
  // rail-over-ore and machine themselves, so nothing here touches an ore seam or does factory work.
  starter: LEVEL.starter,
};

// ---------- scrap sites (finite, refilling collectibles) ----------
// Static types that hold a finite scrap stock (mirrors `scrapCapacity` in pieces/props.js;
// kept here so stats/progression can count sites without importing the piece registry).
export const SCRAP_SITE_TYPES = new Set(['scrapPile', 'boiler', 'turbineHusk', 'anchorCradle']);
/** Stable per-site key, shared by world.js save data and the player's found-set. */
export const scrapSiteKey = ({ type, i, j }) => `${type}:${i}:${j}`;

/** Zone id that owns cell (i, j); first listed zone wins, as in World#zoneAtCell. */
export function zoneIdAtCell(i, j) {
  i = Math.floor(i); j = Math.floor(j);   // statics / starter may sit at sub-cell offsets
  for (const z of MAP.zones) {
    for (const r of [z.rect, ...(z.rects ?? [])]) if (i >= r[0] && i <= r[2] && j >= r[1] && j <= r[3]) return z.id;
  }
  return null;
}

/** The two fixed Dispatch Terminals (Harbor Pier + NW Drydock Freight Station) in MAP.statics: { type, i, j, rot, zone }. */
export const DISPATCH_HUBS = MAP.statics.filter((p) => p.type === 'ledge').map((p) => ({ ...p, zone: zoneIdAtCell(p.i, p.j) }));

/** Every scrap site on the map: { type, i, j, rot, key, zone }. */
export const SCRAP_SITES = [...MAP.statics, ...MAP.scrapPiles]
  .filter((p) => SCRAP_SITE_TYPES.has(p.type))
  .map((p) => ({ ...p, key: scrapSiteKey(p), zone: zoneIdAtCell(p.i, p.j) }));
export const SCRAP_SITE_ZONE = new Map(SCRAP_SITES.map((s) => [s.key, s.zone]));

// ---------- trick-gated resource nodes ----------
/** Raw items harvested from MAP.resources (not floor seams). */
export const RESOURCE_TYPES = new Set(MAP.resources.map((r) => r.type));
/** Guide / HUD prompt per resource type. */
export const RESOURCE_PROMPT = { copper: 'VERT GRAB', carbon: 'MANUAL', resin: 'FLIP GAP' };
/** World-space anchor of a resource node (centre of a grate strip, or the conduit / pod centre). */
export function resourceCenter(r) {
  if (r.x0 != null) return { x: (r.x0 + r.x1) / 2, y: r.y, z: (r.z0 + r.z1) / 2 };
  return { x: r.x, y: r.y, z: r.z };
}
