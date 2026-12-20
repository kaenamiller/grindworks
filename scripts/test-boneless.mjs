// Headless Boneless test — run with `node scripts/test-boneless.mjs`.
// Drives the real Input (stubbed DOM / gamepad) and the real Skater on a stub world.
import assert from 'node:assert/strict';

let clock = 0; // ms
const listeners = {};
globalThis.window = { addEventListener: (t, f) => { (listeners[t] ??= []).push(f); } };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad], maxTouchPoints: 0 }, configurable: true });
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });
let pad = null;

const { Input } = await import('../src/input.js');
const { Skater } = await import('../src/game/skater.js');
const { PHYS, BONELESS } = await import('../src/config.js');

const key = (code, down) => listeners[down ? 'keydown' : 'keyup'].forEach((f) => f({ code, target: {}, preventDefault() {} }));

// stub worlds
const flat = { heightAt: () => 0, pieceAt: () => null, isRampAt: () => false, graph: null };
// kicker: rises along +z at slope 0.6 from z=0 to z=2.5, then a 1.5 m drop back to 0
const RAMP_END = 2.5, RAMP_SLOPE = 0.6;
const kicker = {
  heightAt: (x, z) => (z >= 0 && z < RAMP_END ? z * RAMP_SLOPE : 0),
  pieceAt: () => null,
  isRampAt: (x, z) => z >= -0.5 && z < RAMP_END + 0.5,
  graph: null,
};

function run(world, opts) {
  const { boneless = false, upTaps = null, startZ = -6, speed = 10, rampRelease = false, holdUp = false } = opts;
  clock = 0;
  const input = new Input();
  const tricks = [];
  const sk = new Skater(world, { tally: { lift: 0, spin: 0, pressure: 0, flow: 0 }, mult: 1 }, { onTrick: (n) => tricks.push(n) });
  sk.spawn(0, startZ, 0);
  sk.speed = speed;
  const dt = 1 / 60;
  let apex = -Infinity, launched = false, t = 0;
  const ev = [];
  // schedule: hold ollie at 0.1 s, release at releaseT
  const releaseT = rampRelease ? null : 0.8;
  const taps = upTaps ?? (boneless ? [[0.40, 0.46], [0.55, 0.61]] : []);
  for (const [a, b] of taps) { ev.push([a, () => key('KeyW', true)]); ev.push([b, () => key('KeyW', false)]); }
  if (opts.down) { ev.push([0.66, () => key('KeyS', true)]); ev.push([0.70, () => key('KeyS', false)]); }
  if (holdUp) ev.push([0.05, () => key('KeyW', true)]);
  ev.push([0.1, () => key('Space', true)]);
  if (releaseT) ev.push([releaseT, () => key('Space', false)]);
  ev.sort((p, q) => p[0] - q[0]);
  let groundY0 = null, launchY = null;
  for (let i = 0; i < 60 * 5; i++) {
    t = i * dt;
    while (ev.length && ev[0][0] <= t + 1e-9) ev.shift()[1]();
    // ramp case: release Ollie just before the lip
    // ramp case: Up-Up double-tap timed off the distance to the lip (taps at ~4.2 m and ~2.3 m out)
    if (opts.lipTaps && !opts._tapT && sk.pos.z > RAMP_END - 4.2) opts._tapT = t;
    if (opts._tapT != null) {
      const u = t - opts._tapT;
      if (u < 0.06 || (u >= 0.13 && u < 0.19)) key('KeyW', true); else key('KeyW', false);
    }
    if (rampRelease && input.keys.has('Space') && sk.mode === 'ground' && sk.pos.z > RAMP_END - 0.15) key('Space', false);
    clock = t * 1000;
    input.poll();
    sk.update(dt, input);
    if (sk.mode === 'air' && !launched) { launched = true; launchY = sk.pos.y; opts.launchSpeed = sk.speed; opts.vy = sk.vy; }
    if (launched) apex = Math.max(apex, sk.pos.y);
    if (launched && sk.mode !== 'air') break;
  }
  key('KeyW', false); key('Space', false);
  return { apex, launchY, rise: apex - launchY, tricks, launched, vy: opts.vy, hs: opts.launchSpeed };
}

const results = {};
const fmt = (r) => `apex ${r.apex.toFixed(2)} m (rise ${r.rise.toFixed(2)} m)${r.vy != null ? ` vy0 ${r.vy.toFixed(2)} hs ${r.hs.toFixed(2)}` : ''} tricks=[${r.tricks.join(', ')}]`;

// 1. flat ground: full charge ollie vs boneless
results.flatOllie = run(flat, {});
results.flatBoneless = run(flat, { boneless: true });
// 2. kicker lip launch
// speed 15 = push cap, so the Up taps add no extra speed and the comparison is pure pop
results.rampOllie = run(kicker, { rampRelease: true, startZ: -14, speed: 15, upTaps: [] });
results.rampBoneless = run(kicker, { rampRelease: true, startZ: -14, speed: 15, upTaps: [], lipTaps: true });
// 3. pushing must not trigger: holding W the whole time while charging
results.holdPush = run(flat, { holdUp: true });
// 4. tap-push W twice before crouching, then a normal charged ollie: no Boneless
results.pushBeforeCrouch = (() => {
  clock = 0;
  const input = new Input();
  const tricks = [];
  const sk = new Skater(flat, { tally: { lift: 0, spin: 0, pressure: 0, flow: 0 }, mult: 1 }, { onTrick: (n) => tricks.push(n) });
  sk.spawn(0, 0, 0); sk.speed = 8;
  const dt = 1 / 60;
  const ev = [[0.0, () => key('KeyW', true)], [0.06, () => key('KeyW', false)], [0.15, () => key('KeyW', true)], [0.21, () => key('KeyW', false)],
    [0.6, () => key('Space', true)], [1.2, () => key('Space', false)]];
  let apex = -Infinity;
  for (let i = 0; i < 300; i++) {
    const t = i * dt;
    while (ev.length && ev[0][0] <= t + 1e-9) ev.shift()[1]();
    clock = t * 1000; input.poll(); sk.update(dt, input);
    if (sk.mode === 'air') apex = Math.max(apex, sk.pos.y);
    if (apex > -Infinity && sk.mode !== 'air') break;
  }
  return { apex, launchY: 0, rise: apex, tricks };
})();
// 5. slow double-tap (0.5 s apart) while charging: no Boneless
results.slowTaps = run(flat, { upTaps: [[0.20, 0.26], [0.60, 0.66]] });
// 6. Boneless armed then Ollie held too long past arm window: no Boneless
results.lateRelease = (() => { const r = run(flat, { upTaps: [[0.15, 0.2], [0.25, 0.3]] }); return r; })(); // release at 0.8 > 0.25+0.5
// 7. Up-Up then Down while charging must not start a manual
results.upUpDown = (() => { const k = key; return run(flat, { upTaps: [[0.40, 0.46], [0.55, 0.61]], down: true }); })();

for (const [k, r] of Object.entries(results)) console.log(k.padEnd(16), fmt(r));

const ratioFlat = results.flatBoneless.rise / results.flatOllie.rise;
const ratioRamp = results.rampBoneless.rise / results.rampOllie.rise;
console.log(`\nflat apex ratio ${ratioFlat.toFixed(2)}x  (pop ${BONELESS.popMult}x)`);
console.log(`ramp apex ratio ${ratioRamp.toFixed(2)}x`);

assert.ok(results.flatOllie.tricks.includes('Ollie') && !results.flatOllie.tricks.includes('Boneless'));
assert.ok(results.flatBoneless.tricks.includes('Boneless') && !results.flatBoneless.tricks.includes('Ollie'));
assert.ok(ratioFlat > 1.6, 'flat boneless clearly higher');
assert.ok(results.rampOllie.tricks.some((n) => /Ollie/.test(n)) && !results.rampOllie.tricks.includes('Boneless'), 'ramp ollie uses lip pop');
assert.ok(results.rampBoneless.tricks.includes('Boneless'));
assert.ok(ratioRamp > 1.3, 'ramp boneless clearly higher');
assert.ok(!results.holdPush.tricks.includes('Boneless'), 'holding W never triggers');
assert.ok(!results.pushBeforeCrouch.tricks.includes('Boneless'), 'tap-pushing before crouch never triggers');
assert.ok(!results.slowTaps.tricks.includes('Boneless'), 'slow taps never trigger');
assert.ok(!results.lateRelease.tricks.includes('Boneless'), 'arm window expires');
assert.ok(!results.upUpDown.tricks.some((n) => /Manual/.test(n)));
console.log('\nall Boneless assertions passed');
