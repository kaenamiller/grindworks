// Headless checks for src/world/level-layout.json (Level Designer Console data) — run with `node scripts/test-level-layout.mjs`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateLayout, formatLayout, normalizeLayout, STARTER_TYPES } from '../src/editor/layoutSchema.js';
import { LEVEL, LEVEL_BUNDLED } from '../src/world/levelLayout.js';
import { MAP, DISPATCH_HUBS, RESOURCE_TYPES } from '../src/world/map.js';
import { PLANTERS, RING_PYLONS, SCENERY, SKATE_FURNITURE, KICKERS, LAYOUT, HUB_QUARTERS, DISPATCH_BACKSTOPS, rebuildSkateFurniture } from '../src/world/terrain.js';

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('  ✓', name); };
const text = readFileSync(new URL('../src/world/level-layout.json', import.meta.url), 'utf8');
console.log('level-layout.json');
test('validates against the editor schema', () => assert.deepEqual(validateLayout(JSON.parse(text)), []));
test('is in canonical editor format (saves diff cleanly)', () => assert.equal(formatLayout(JSON.parse(text)), text));
test('the game uses the bundled layout (no editor override)', () => assert.equal(LEVEL, LEVEL_BUNDLED));
test('terrain.js / map.js lists are the layout arrays (shared by reference)', () => {
  assert.equal(PLANTERS, LEVEL.scenery.planters);
  assert.equal(RING_PYLONS, LEVEL.scenery.ringPylons);
  assert.equal(SCENERY.CANOPIES, LEVEL.scenery.canopies);
  assert.equal(SCENERY.KIOSKS, LEVEL.scenery.kiosks);
  assert.equal(SCENERY.SKATE_KIOSKS, LEVEL.scenery.skateKiosks);
  assert.equal(SCENERY.LAMPS, LEVEL.scenery.lamps);
  assert.equal(SCENERY.CURB_STOPS, LEVEL.scenery.curbStops);
  assert.equal(MAP.statics, LEVEL.statics);
  assert.equal(MAP.scrapPiles, LEVEL.scrapPiles);
  assert.equal(MAP.ore, LEVEL.ore);
  assert.equal(MAP.starter, LEVEL.starter);
  assert.equal(MAP.resources, LEVEL.resources);
  assert.equal(KICKERS, LEVEL.kickers);
  assert.equal(LAYOUT.KICKERS, LEVEL.kickers);
});
test('ore pits: inclusive cell rects, tutorial seam first', () => {
  assert.ok(LEVEL.ore.length >= 1);
  for (const o of LEVEL.ore) { assert.equal(o.type, 'ore'); assert.ok(o.rect[0] <= o.rect[2] && o.rect[1] <= o.rect[3]); }
  assert.deepEqual(LEVEL.ore[0].rect, [84, 109, 89, 111]);
});
test('starter kit: placeable skate pieces, opening with the 6-rail run', () => {
  assert.ok(LEVEL.starter.every((p) => STARTER_TYPES.includes(p.type)));
  assert.deepEqual(LEVEL.starter.slice(0, 6).map((p) => p.type), Array(6).fill('rail'));
  const rails = LEVEL.starter.slice(0, 6);
  rails.slice(1).forEach((r, k) => assert.equal(Math.abs(r.i - rails[k].i) + Math.abs(r.j - rails[k].j), 1));
});
test('resource nodes: 3 copper / 1 carbon / 2 resin, unique ids', () => {
  const by = (t) => LEVEL.resources.filter((r) => r.type === t).length;
  assert.deepEqual([by('copper'), by('carbon'), by('resin')], [3, 1, 2]);
  assert.equal(new Set(LEVEL.resources.map((r) => r.id)).size, LEVEL.resources.length);
  assert.deepEqual([...RESOURCE_TYPES].sort(), ['carbon', 'copper', 'resin']);
});
test('terrain kickers: 5 whole-metre wedges, unique ids', () => {
  assert.equal(LEVEL.kickers.length, 5);
  assert.equal(new Set(LEVEL.kickers.map((k) => k.id)).size, 5);
  for (const k of LEVEL.kickers) for (const v of [k.x0, k.z0, k.x1, k.z1]) assert.ok(Number.isInteger(v));
});
test('schema rejects broken feature entries', () => {
  const L = JSON.parse(text);
  const bad = (mut, re) => { const c = structuredClone(L); mut(c); assert.ok(validateLayout(c).some((e) => re.test(e)), re); };
  bad((c) => { c.ore[0].rect = [5, 5, 4, 6]; }, /ore\[0\]\.rect/);
  bad((c) => { c.starter[0].type = 'container'; }, /starter\[0\]\.type/);
  bad((c) => { c.resources[1].id = c.resources[0].id; }, /not unique/);
  bad((c) => { c.resources[3].axis = 'y'; }, /resources\[3\]\.axis/);
  bad((c) => { c.kickers[0].high = 'up'; }, /kickers\[0\]\.high/);
  bad((c) => { c.kickers[0].x1 = c.kickers[0].x0; }, /kickers\[0\] needs/);
});
test('feature lists are optional on input and always written', () => {
  const L = JSON.parse(text);
  for (const k of ['ore', 'starter', 'resources', 'kickers']) delete L[k];
  assert.deepEqual(validateLayout(L), []);
  const N = normalizeLayout(L);
  assert.deepEqual([N.ore, N.starter, N.resources, N.kickers], [[], [], [], []]);
});
test('curb stops: editable scenery list, original wheel-stop poses preserved', () => {
  assert.deepEqual(LEVEL.scenery.curbStops.map((c) => [c.x, c.y, c.z, c.ry]), [[25, 0, 85.4, 0], [31, 0, 85.4, 0], [16.9, 0, 3.4, 0], [31.1, 0, 3.4, 0]]);
  const L = JSON.parse(text);
  delete L.scenery.curbStops;                                   // editor drafts from before the list existed
  assert.deepEqual(validateLayout(L), []);
  assert.deepEqual(normalizeLayout(L).scenery.curbStops, []);
  const bad = structuredClone(JSON.parse(text)); bad.scenery.curbStops[0].x = 'east';
  assert.ok(validateLayout(bad).some((e) => /curbStops\[0\]\.x/.test(e)));
});
test('two fixed Dispatch Terminals: Harbor Pier (dock) + NW Freight Station (scrapyard)', () => {
  assert.equal(DISPATCH_HUBS.length, 2);
  assert.deepEqual(DISPATCH_HUBS.map((h) => h.zone).sort(), ['dock', 'scrapyard']);
  assert.deepEqual(DISPATCH_HUBS.map((h) => [h.i, h.j, h.rot]), [[84, 141, 2], [25, 14, 0]]);
});
test('two Dispatch backstops; every other HUB_QUARTERS entry is a plain vert quarter', () => {
  assert.equal(DISPATCH_BACKSTOPS.length, 2);
  assert.deepEqual(DISPATCH_BACKSTOPS.map((q) => q.id).sort(), ['pierEndQuarter', 'scrapNorthQuarter']);
  const bay = HUB_QUARTERS.find((q) => q.id === 'bayQuayQuarter');
  assert.ok(bay && !bay.backstop && bay.a0 === 12 && bay.a1 === 78, '66 m Bayfront Vert Wall');
  assert.ok(!HUB_QUARTERS.some((q) => q.id === 'bayQuaySouth'));
  assert.equal(new Set(HUB_QUARTERS.map((q) => q.id)).size, HUB_QUARTERS.length);
  for (const q of HUB_QUARTERS) assert.ok(q.skin > 0 && typeof q.backstop === 'boolean');
});
test('the curved slag chute is gone (Foundry Drop roll-in instead)', () => {
  assert.equal(LAYOUT.SLAG, undefined);
  assert.ok(LAYOUT.RAMPS.some((r) => r.id === 'foundryDrop'));
  assert.ok(MAP.gates.some((g) => g.name === 'FOUNDRY DROP') && !MAP.gates.some((g) => g.name === 'SLAG CHUTE'));
});
test('rebuildSkateFurniture is deterministic and in place', () => {
  const before = JSON.stringify(SKATE_FURNITURE), ref = SKATE_FURNITURE;
  assert.equal(rebuildSkateFurniture(), ref);
  assert.equal(JSON.stringify(SKATE_FURNITURE), before);
});
console.log(`\n${n} tests passed`);
