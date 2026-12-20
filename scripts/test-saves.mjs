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
  S.writeSlot('harbor-run', snap(), { label: 'Harbor Run' });
  const removed = S.purgeLegacySaves();
  assert.deepEqual(removed.sort(), ['grindworks-save', 'grindworks-save-v1', 'grindworks-save-v2']);
  assert.equal(st.getItem('grindworks-save-v2'), null);
  assert.equal(st.getItem('other-app'), 'keep');
  assert.ok(st.getItem('grindworks-v3:slot:harbor-run'));
  assert.deepEqual(S.purgeLegacySaves(), []);
});

test('legacy v2 never shows up as a save', (st) => {
  st.setItem('grindworks-save-v2', JSON.stringify({ v: 2, world: {} }));
  assert.equal(S.hasAnySave(), false);
  assert.equal(S.latestSlot(), null);
  assert.deepEqual(S.listSlots(), []);
});

test('write/read round-trip with rich meta', () => {
  const id = S.makeSaveId('My <b>Run</b>');
  const r = S.writeSlot(id, snap(), { zonesTotal: 5, label: 'My <b>Run</b>' });
  assert.equal(r.ok, true);
  const rec = S.readSlot(id);
  assert.equal(rec.v, 3);
  assert.equal(rec.snapshot.v, 3);
  assert.deepEqual(rec.snapshot.player.bag, ['ore', 'ore', 'ingot']);
  assert.deepEqual(rec.snapshot.stats.scrapSitesFound, ['x']);
  const m = rec.meta;
  assert.equal(m.id, id);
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

test('unlimited named saves + makeSaveId uniqueness + reserved autosave check', () => {
  assert.equal(S.isReservedName('autosave'), true);
  assert.equal(S.isReservedName('  AUTOSAVE  '), true);
  assert.equal(S.isReservedName('auto'), true);
  assert.equal(S.isReservedName('Auto Loop'), false);

  const ids = [];
  for (let i = 1; i <= 5; i++) {
    const label = `Run ${i}`;
    const id = S.makeSaveId(label);
    ids.push(id);
    assert.equal(S.writeSlot(id, snap(), { label, savedAt: i * 1000 }).ok, true);
  }
  assert.equal(new Set(ids).size, 5);
  assert.equal(S.listSlots().length, 5);
  // Duplicate slug produces a unique id and never collides with 'auto'
  assert.equal(S.makeSaveId('Run 1'), 'run-1-2');
  assert.notEqual(S.makeSaveId('auto'), 'auto');
});

test('findByLabel matches case-insensitively and ignores autosave', () => {
  S.writeSlot('auto', snap(), { savedAt: 100 });
  S.writeSlot('bowl-run', snap(), { label: 'Bowl Run', savedAt: 200 });
  assert.equal(S.findByLabel('bowl run')?.id, 'bowl-run');
  assert.equal(S.findByLabel('  BOWL   RUN ')?.id, 'bowl-run');
  assert.equal(S.findByLabel('autosave'), null);
  assert.equal(S.findByLabel('missing'), null);
});

test('suggestSaveName skips existing Save N names', () => {
  assert.equal(S.suggestSaveName(), 'Save 1');
  S.writeSlot(S.makeSaveId('Save 1'), snap(), { label: 'Save 1' });
  S.writeSlot(S.makeSaveId('save 2'), snap(), { label: 'save 2' });
  assert.equal(S.suggestSaveName(), 'Save 3');
});

test('legacy slot-1..3 compatibility + legend tier + label kept on overwrite', () => {
  S.writeSlot('slot-2', snap({ progression: { tier: 5, legend: true, zones: ['dock'] } }));
  assert.equal(S.readSlot('slot-2').meta.label, 'SLOT 2');
  assert.equal(S.readSlot('slot-2').meta.tier, 'LEGEND');
  S.writeSlot('slot-2', snap(), { label: 'Bowl Run' });
  S.writeSlot('slot-2', snap());
  assert.equal(S.readSlot('slot-2').meta.label, 'Bowl Run');
  S.writeSlot('auto', snap(), { label: 'nope' });
  assert.equal(S.readSlot('auto').meta.label, 'AUTOSAVE');
  assert.equal(S.readSlot('auto').meta.auto, true);
});

test('listSlots sorts newest first across autosave + named saves', () => {
  S.writeSlot('harbor', snap(), { label: 'Harbor', savedAt: 1000 });
  S.writeSlot('auto', snap(), { savedAt: 3000 });
  S.writeSlot('tier-3', snap(), { label: 'Tier 3', savedAt: 2000 });
  const l1 = S.listSlots();
  assert.deepEqual(l1.map((x) => x.id), ['auto', 'tier-3', 'harbor']);
  assert.equal(l1[0].auto, true);
  assert.equal(l1[1].auto, false);
  S.writeSlot('harbor', snap(), { label: 'Harbor', savedAt: 5000 });
  const l2 = S.listSlots();
  assert.deepEqual(l2.map((x) => x.id), ['harbor', 'auto', 'tier-3']);
});

test('deleteSlot + hasAnySave', () => {
  assert.equal(S.hasAnySave(), false);
  S.writeSlot('harbor', snap(), { label: 'Harbor' });
  assert.equal(S.hasAnySave(), true);
  assert.equal(S.deleteSlot('harbor'), true);
  assert.equal(S.readSlot('harbor'), null);
  assert.equal(S.hasAnySave(), false);
  assert.equal(S.deleteSlot('harbor'), false); // already deleted
  assert.equal(S.deleteSlot('bad id!'), false);
});

test('latestSlot picks the most recently modified file across auto + named saves', () => {
  S.writeSlot('run-a', snap(), { label: 'Run A', savedAt: 1000 });
  S.writeSlot('auto', snap(), { savedAt: 3000 });
  S.writeSlot('run-b', snap(), { label: 'Run B', savedAt: 2000 });
  assert.equal(S.latestSlot().id, 'auto');
  S.writeSlot('run-c', snap(), { label: 'Run C', savedAt: 5000 });
  assert.equal(S.latestSlot().id, 'run-c');
  S.writeSlot('auto', snap(), { savedAt: 6000 });
  assert.equal(S.latestSlot().id, 'auto');
});

test('corrupt JSON / wrong version / missing snapshot degrade gracefully', (st) => {
  st.setItem('grindworks-v3:slot:bad-json', '{not json');
  st.setItem('grindworks-v3:slot:old-ver', JSON.stringify({ v: 2, snapshot: {} }));
  st.setItem('grindworks-v3:slot:no-snap', JSON.stringify({ v: 3 }));
  S.writeSlot('auto', snap(), { savedAt: 10 });
  assert.equal(S.readSlot('bad-json'), null);
  assert.equal(S.readSlot('old-ver'), null);
  assert.equal(S.readSlot('no-snap'), null);
  const l = S.listSlots();
  assert.equal(l[0].id, 'auto');
  assert.equal(l[0].corrupt, undefined);
  assert.deepEqual(l.slice(1).map((x) => !!x.corrupt), [true, true, true]);
  assert.equal(S.latestSlot().id, 'auto');
  assert.equal(S.hasAnySave(), true);
  assert.equal(S.deleteSlot('bad-json'), true);
  assert.equal(S.listSlots().length, 3);
});

test('summary survives garbage fields inside a valid record', (st) => {
  st.setItem('grindworks-v3:slot:weird', JSON.stringify({ v: 3, meta: { savedAt: 5, label: 'Weird' }, snapshot: { world: { pieces: 'x', zones: 7 }, progression: null, stats: { cred: 'abc' }, ghosts: 3 } }));
  const sl = S.listSlots()[0];
  assert.equal(sl.empty, false);
  assert.equal(sl.cred, 0);
  assert.equal(sl.ghosts, 0);
  assert.equal(sl.tier, 1);
});

test('quota errors return { ok:false, reason:"quota" } and keep the old save', () => {
  const st = new FakeStorage(4000); S.setStorage(st);
  assert.equal(S.writeSlot('my-save', snap(), { label: 'My Save' }).ok, true);
  const big = snap({ ghosts: [{ frames: 'x'.repeat(10000) }] });
  const r = S.writeSlot('my-save', big, { label: 'My Save' });
  assert.deepEqual(r, { ok: false, reason: 'quota' });
  assert.equal(S.readSlot('my-save').meta.ghosts, 3);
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
  assert.equal(S.writeSlot('', snap()).ok, false);
  assert.equal(S.writeSlot('bad id with spaces!', snap()).ok, false);
  assert.equal(S.writeSlot('valid-id', null).ok, false);
  assert.equal(S.readSlot('bad/id'), null);
});

test('formatSavedAt', () => {
  assert.match(S.formatSavedAt(new Date(2026, 11, 1, 7, 55).getTime()), /^Dec 1, 7:55\s?AM$/);
  assert.equal(S.formatSavedAt(0), '');
});

S.setStorage(null);
console.log(`\n${n} tests passed (${warns.length} expected storage warnings captured)`);
