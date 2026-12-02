// Headless unit tests for src/game/saves.js — run with `node scripts/test-saves.mjs`.
import assert from 'node:assert/strict';
import * as S from '../src/game/saves.js';

const warns = [];
console.warn = (...a) => warns.push(a); // failure-path tests log on purpose

class FakeStorage {
  constructor(quotaBytes = Infinity) { this.m = new Map(); this.quota = quotaBytes; }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) {
    const size = [...this.m].reduce((n, [kk, vv]) => n + (kk === k ? 0 : vv.length), 0) + String(v).length;
    if (size > this.quota) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
    this.m.set(k, String(v));
  }
  removeItem(k) { this.m.delete(k); }
}

const snap = (o = {}) => ({
  world: { zones: [{ id: 'dock', unlocked: true }, { id: 'smelt_hall', unlocked: true }, { id: 'a', unlocked: false }, { id: 'b', unlocked: false }, { id: 'c', unlocked: false }],
    pieces: [{ type: 'smelter', machine: { kind: 'smelter' } }, { type: 'rail' }, { type: 'stash', machine: { kind: 'stash' } }, { type: 'ship', machine: { kind: 'ship' } }] },
  progression: { tier: 2, zones: ['dock', 'smelt_hall'], legend: false },
  stats: { cred: 340, scrapSitesFound: ['x'] },
  ghosts: [{ id: 1 }, { id: 2 }, { id: 3 }],
  score: 1234.4,
  player: { x: 1, z: 2, heading: 0, bag: ['ore', 'ore', 'ingot'], masterwork: { ingot: 1 } },
  ...o,
});

let n = 0;
const test = (name, fn) => { const st = new FakeStorage(); S.setStorage(st); fn(st); n++; console.log('  ✓', name); };

console.log('saves.js');

test('purgeLegacySaves removes v2 (and older) keys, keeps v3 + foreign keys', (st) => {
  st.setItem('grindworks-save-v2', '{"v":2}');
  st.setItem('grindworks-save', '{}');
  st.setItem('grindworks-save-v1', '{}');
  st.setItem('other-app', 'keep');
  S.writeSlot('slot-1', snap());
  const removed = S.purgeLegacySaves();
  assert.deepEqual(removed.sort(), ['grindworks-save', 'grindworks-save-v1', 'grindworks-save-v2']);
  assert.equal(st.getItem('grindworks-save-v2'), null);
  assert.equal(st.getItem('other-app'), 'keep');
  assert.ok(st.getItem('grindworks-v3:slot:slot-1'));
  assert.deepEqual(S.purgeLegacySaves(), []);
});

test('legacy v2 never shows up as a slot', (st) => {
  st.setItem('grindworks-save-v2', JSON.stringify({ v: 2, world: {} }));
  assert.equal(S.hasAnySave(), false);
  assert.equal(S.latestSlot(), null);
});

test('write/read round-trip with rich meta', () => {
  const r = S.writeSlot('slot-1', snap(), { zonesTotal: 5, label: 'My <b>Run</b>' });
  assert.equal(r.ok, true);
  const rec = S.readSlot('slot-1');
  assert.equal(rec.v, 3);
  assert.equal(rec.snapshot.v, 3);
  assert.deepEqual(rec.snapshot.player.bag, ['ore', 'ore', 'ingot']);
  assert.deepEqual(rec.snapshot.stats.scrapSitesFound, ['x']);
  const m = rec.meta;
  assert.equal(m.id, 'slot-1');
  assert.equal(m.label, 'My bRun/b');
  assert.equal(m.tier, 2);
  assert.equal(m.cred, 340);
  assert.equal(m.score, 1234);
  assert.equal(m.ghosts, 3);
  assert.equal(m.machines, 2); // smelter + ship (stash crates are storage, not machines)
  assert.deepEqual(m.zones, { unlocked: 2, total: 5 });
  assert.equal(m.bag, 3);
  assert.ok(Number.isFinite(m.savedAt) && m.savedAt > 0);
});

test('default labels + legend tier + label kept on overwrite', () => {
  S.writeSlot('slot-2', snap({ progression: { tier: 5, legend: true, zones: ['dock'] } }));
  assert.equal(S.readSlot('slot-2').meta.label, 'SLOT 2');
  assert.equal(S.readSlot('slot-2').meta.tier, 'LEGEND');
  S.writeSlot('slot-2', snap(), { label: 'Bowl Run' });
  S.writeSlot('slot-2', snap());
  assert.equal(S.readSlot('slot-2').meta.label, 'Bowl Run');
  S.writeSlot('auto', snap(), { label: 'nope' });
  assert.equal(S.readSlot('auto').meta.label, 'AUTOSAVE');
});

test('listSlots: auto first, 4 entries, empties marked', () => {
  S.writeSlot('slot-3', snap());
  const l = S.listSlots();
  assert.deepEqual(l.map((x) => x.id), ['auto', 'slot-1', 'slot-2', 'slot-3']);
  assert.deepEqual(l.map((x) => !!x.empty), [true, true, true, false]);
  assert.equal(l[0].label, 'AUTOSAVE');
  assert.equal(l[0].auto, true);
});

test('deleteSlot + hasAnySave', () => {
  assert.equal(S.hasAnySave(), false);
  S.writeSlot('slot-1', snap());
  assert.equal(S.hasAnySave(), true);
  assert.equal(S.deleteSlot('slot-1'), true);
  assert.equal(S.readSlot('slot-1'), null);
  assert.equal(S.hasAnySave(), false);
  assert.equal(S.deleteSlot('bogus'), false);
});

test('latestSlot picks the newest savedAt across auto + manual', () => {
  S.writeSlot('slot-1', snap(), { savedAt: 1000 });
  S.writeSlot('auto', snap(), { savedAt: 3000 });
  S.writeSlot('slot-3', snap(), { savedAt: 2000 });
  assert.equal(S.latestSlot().id, 'auto');
  S.writeSlot('slot-2', snap(), { savedAt: 5000 });
  assert.equal(S.latestSlot().id, 'slot-2');
});

test('corrupt JSON / wrong version / missing snapshot degrade gracefully', (st) => {
  st.setItem('grindworks-v3:slot:slot-1', '{not json');
  st.setItem('grindworks-v3:slot:slot-2', JSON.stringify({ v: 2, snapshot: {} }));
  st.setItem('grindworks-v3:slot:slot-3', JSON.stringify({ v: 3 }));
  S.writeSlot('auto', snap(), { savedAt: 10 });
  assert.equal(S.readSlot('slot-1'), null);
  assert.equal(S.readSlot('slot-2'), null);
  assert.equal(S.readSlot('slot-3'), null);
  const l = S.listSlots();
  assert.deepEqual(l.map((x) => !!x.corrupt), [false, true, true, true]);
  assert.equal(S.latestSlot().id, 'auto');
  assert.equal(S.hasAnySave(), true);
  assert.equal(S.deleteSlot('slot-1'), true);
  assert.equal(S.listSlots()[1].corrupt, undefined);
});

test('summary survives garbage fields inside a valid record', (st) => {
  st.setItem('grindworks-v3:slot:slot-1', JSON.stringify({ v: 3, meta: { savedAt: 5 }, snapshot: { world: { pieces: 'x', zones: 7 }, progression: null, stats: { cred: 'abc' }, ghosts: 3 } }));
  const sl = S.listSlots()[1];
  assert.equal(sl.empty, false);
  assert.equal(sl.cred, 0);
  assert.equal(sl.ghosts, 0);
  assert.equal(sl.tier, 1);
});

test('quota errors return { ok:false, reason:"quota" } and keep the old save', () => {
  const st = new FakeStorage(4000); S.setStorage(st);
  assert.equal(S.writeSlot('slot-1', snap()).ok, true);
  const big = snap({ ghosts: [{ frames: 'x'.repeat(10000) }] });
  const r = S.writeSlot('slot-1', big);
  assert.deepEqual(r, { ok: false, reason: 'quota' });
  assert.equal(S.readSlot('slot-1').meta.ghosts, 3);
});

test('no storage at all: nothing throws', () => {
  S.setStorage({ get length() { throw new Error('denied'); }, key() { throw new Error('denied'); }, getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } });
  assert.deepEqual(S.purgeLegacySaves(), []);
  assert.equal(S.hasAnySave(), false);
  assert.equal(S.readSlot('auto'), null);
  assert.equal(S.writeSlot('auto', snap()).ok, false);
  assert.equal(S.deleteSlot('auto'), false);
});

test('invalid ids / payloads rejected', () => {
  assert.equal(S.writeSlot('slot-9', snap()).ok, false);
  assert.equal(S.writeSlot('slot-1', null).ok, false);
  assert.equal(S.readSlot('slot-9'), null);
});

test('formatSavedAt', () => {
  assert.match(S.formatSavedAt(new Date(2026, 11, 1, 7, 55).getTime()), /^Dec 1, 7:55\s?AM$/);
  assert.equal(S.formatSavedAt(0), '');
});

S.setStorage(null);
console.log(`\n${n} tests passed (${warns.length} expected storage warnings captured)`);
