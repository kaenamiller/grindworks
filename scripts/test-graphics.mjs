// Headless unit tests for src/game/graphics.js + src/game/settings.js — run with `node scripts/test-graphics.mjs`.
import assert from 'node:assert/strict';
import * as G from '../src/game/graphics.js';
import * as S from '../src/game/settings.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`ok  ${name}`); };

class FakeStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

// Feed the adapter `seconds` of frames at a steady fps; return every change it asked for.
function run(a, fps, seconds) {
  const out = [];
  const dt = 1 / fps;
  for (let t = 0; t < seconds; t += dt) {
    const r = G.adapterFrame(a, dt);
    if (r) out.push(r);
  }
  return out;
}

test('ladder: step 0 is Ultra, the High step is the High preset, the last step is the floor', () => {
  assert.deepEqual(G.graphicsAtStep(0), G.PRESETS.ultra);
  assert.deepEqual(G.graphicsAtStep(G.HIGH_STEP), G.PRESETS.high);
  const floor = G.graphicsAtStep(G.MAX_STEP);
  assert.equal(floor.renderScale, 0.5);
  assert.equal(floor.shadows, 'off');
  assert.equal(floor.outlines, 'off');
});

test('ladder: every step changes exactly one option, always downward', () => {
  for (let s = 1; s <= G.MAX_STEP; s++) {
    const a = G.graphicsAtStep(s - 1), b = G.graphicsAtStep(s);
    const diff = G.GRAPHICS_KEYS.filter((k) => a[k] !== b[k]);
    assert.equal(diff.length, 1, `step ${s} changes ${diff.join(',')}`);
    const k = diff[0];
    assert.ok(G.OPTIONS[k].indexOf(b[k]) < G.OPTIONS[k].indexOf(a[k]), `step ${s} raises ${k}`);
  }
});

test('ladder: ink outlines outlast native resolution and shadows', () => {
  const ink = G.LADDER.findIndex((s) => s.key === 'outlines');
  const firstRes = G.LADDER.findIndex((s) => s.key === 'renderScale' && s.value < 1);
  const shadowsOff = G.LADDER.findIndex((s) => s.key === 'shadows' && s.value === 'off');
  assert.ok(ink > firstRes && ink > shadowsOff);
});

test('presets normalize and round-trip through presetFor', () => {
  for (const n of G.PRESET_NAMES) assert.equal(G.presetFor(G.presetGraphics(n)), n);
  assert.equal(G.presetFor({ ...G.PRESETS.high, bloom: 'ultra' }), 'custom');
  assert.deepEqual(G.normalizeGraphics({ renderScale: 7, shadows: 'nope', bloom: 'low' }), { ...G.PRESETS.high, bloom: 'low' });
});

test('device guess: strong desktop GPU starts near the top, weak mobile near the bottom', () => {
  const desk = G.detectDevice({ hardwareConcurrency: 16, deviceMemory: 8, webglRenderer: 'ANGLE (NVIDIA GeForce RTX 4070)', devicePixelRatio: 1, screenWidth: 2560, screenHeight: 1440 });
  const igpu = G.detectDevice({ hardwareConcurrency: 8, deviceMemory: 8, webglRenderer: 'Intel(R) UHD Graphics 620', devicePixelRatio: 1, screenWidth: 1920, screenHeight: 1080 });
  const phone = G.detectDevice({ hardwareConcurrency: 4, deviceMemory: 2, webglRenderer: 'Mali-G52', maxTouchPoints: 5, devicePixelRatio: 3, screenWidth: 412, screenHeight: 915 });
  assert.ok(desk.step <= 1, `desktop ${desk.step}`);
  assert.ok(igpu.step > desk.step && igpu.step < phone.step, `igpu ${igpu.step}`);
  assert.ok(phone.step >= 10, `phone ${phone.step}`);
});

test('adapter: at a smooth 60 fps it climbs one step after the hold time', () => {
  const a = G.createAdapter({ step: G.HIGH_STEP });
  const changes = run(a, 60, 15);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].action, 'up');
  assert.equal(a.step, G.HIGH_STEP - 1);
});

test('adapter: a single hitch frame does not cost a step', () => {
  const a = G.createAdapter({ step: G.HIGH_STEP, settle: 0 });
  a.climbBlock = 999; // isolate the downgrade path
  for (let i = 0; i < 400; i++) {
    const r = G.adapterFrame(a, i === 90 ? 0.3 : 1 / 60);
    assert.equal(r, null, `changed at frame ${i}`);
  }
});

test('adapter: sustained 25 fps drops two steps at once after two windows, then waits before climbing', () => {
  const a = G.createAdapter({ step: G.HIGH_STEP, settle: 0 });
  const down = run(a, 25, 2.05);
  assert.equal(down.length, 1);
  assert.equal(down[0].action, 'down');
  assert.equal(down[0].step, G.HIGH_STEP + 2);
  // back to 60 fps: no climb inside the cooldown
  assert.equal(run(a, 60, G.AUTO.climbCooldownS - 3).length, 0);
});

test('adapter: a climb that cannot hold is reverted, and blocked after repeated failures', () => {
  const a = G.createAdapter({ step: 6, settle: 0 });
  a.climbBlock = 0;
  // smooth → climb to 5
  let ch = run(a, 60, G.AUTO.upgradeHoldS + 1.5);
  assert.equal(ch.at(-1).action, 'up');
  assert.equal(a.step, 5);
  // the new step is too heavy → revert to 6
  ch = run(a, 40, 4);
  assert.equal(ch[0].action, 'revert');
  assert.equal(a.step, 6);
  assert.equal(a.fails[5], 1);
  // after the fail cooldown, one more failed try, then no more attempts at step 5
  a.climbBlock = 0;
  run(a, 60, G.AUTO.upgradeHoldS + 1.5);
  run(a, 40, 4);
  assert.equal(a.fails[5], 2);
  a.climbBlock = 0;
  assert.equal(run(a, 60, 40).filter((c) => c.action === 'up').length, 0);
});

test('adapter: a drop soon after a climb marks that climb as failed', () => {
  const a = G.createAdapter({ step: 6, settle: 0 });
  run(a, 60, G.AUTO.upgradeHoldS + 4); // climb to 5 and pass probation
  assert.equal(a.step, 5);
  const ch = run(a, 40, 10);
  assert.equal(ch[0].action, 'down');
  assert.equal(a.fails[5], 1);
  assert.ok(a.climbBlock > G.AUTO.climbCooldownS);
});

test('adapter: a 30 fps cap retargets so a capped 30 fps never triggers a drop', () => {
  const a = G.createAdapter({ step: G.HIGH_STEP, fpsCap: 30, settle: 0 });
  assert.equal(run(a, 30, 30).filter((c) => c.action === 'down').length, 0);
});

test('adapter: ignores frames while settling and huge tab-switch deltas', () => {
  const a = G.createAdapter({ step: 3, settle: 4 });
  assert.equal(run(a, 10, 3.9).length, 0);
  assert.equal(G.adapterFrame(a, 5), null);
});

test('adapter: floor and ceiling are respected', () => {
  const lo = G.createAdapter({ step: G.MAX_STEP, settle: 0 });
  assert.equal(run(lo, 10, 10).length, 0);
  const hi = G.createAdapter({ step: 0, settle: 0 });
  assert.equal(run(hi, 60, 30).length, 0);
});

test('settings: defaults, normalization and the legacy control-style migration', () => {
  const st = new FakeStorage();
  st.setItem('gw-controls', 'cruise');
  const s = S.loadSettings(st);
  assert.equal(s.quality, 'auto');
  assert.equal(s.controls, 'cruise');
  s.audio.music = 0.3; s.quality = 'low'; s.fpsCap = 60;
  S.saveSettings(s, st);
  const back = S.loadSettings(st);
  assert.equal(back.audio.music, 0.3);
  assert.equal(back.quality, 'low');
  assert.equal(back.fpsCap, 60);
  const bad = S.normalizeSettings({ quality: 'mega', fpsCap: 7, audio: { master: 4, sfx: 'x' }, fov: 999 });
  assert.equal(bad.quality, 'auto'); assert.equal(bad.fpsCap, 0); assert.equal(bad.audio.master, 1); assert.equal(bad.audio.sfx, 1); assert.equal(bad.fov, 62);
});

test('settings: auto step memory is per device fingerprint', () => {
  const st = new FakeStorage();
  S.saveAutoStep('gpuA', 7, 58.6, st);
  S.saveAutoStep('gpuB', 2, 60, st);
  assert.equal(S.loadAutoStep('gpuA', st).step, 7);
  S.clearAutoStep('gpuA', st);
  assert.equal(S.loadAutoStep('gpuA', st), null);
  assert.equal(S.loadAutoStep('gpuB', st).step, 2);
});

test('settings: uiScale defaults to auto, scales down on small screens, and normalizes cleanly', () => {
  assert.equal(S.defaultSettings().uiScale, 'auto');
  assert.equal(S.autoUiScale(740, 390), 0.65);   // phone landscape
  assert.equal(S.autoUiScale(960, 600), 0.75);   // small tablet / handheld
  assert.equal(S.autoUiScale(1200, 720), 0.85);  // tablet / 720p laptop
  assert.equal(S.autoUiScale(1440, 900), 1);     // standard desktop
  assert.equal(S.autoUiScale(1920, 1080), 1.2);  // large desktop
  assert.equal(S.autoUiScale(2560, 1440), 1.5);  // 4K / ultrawide
  assert.equal(S.resolveUiScale('auto', 740, 390), 0.65);
  assert.equal(S.resolveUiScale(0.75, 1920, 1080), 0.75);
  assert.equal(S.normalizeSettings({ uiScale: 0.85 }).uiScale, 0.85);
  assert.equal(S.normalizeSettings({ uiScale: 99 }).uiScale, 'auto');
});

console.log(`\n${passed} passed`);
