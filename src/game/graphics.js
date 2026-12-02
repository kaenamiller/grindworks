// Graphics quality: presets, the Auto ladder, device guess and the runtime adapter.
// Pure (no three.js, no DOM) so it can be unit tested with `node scripts/test-graphics.mjs`.
//
// Adapted from the Freecell Worlds graphics system (freecell-doublepro/js/graphics-*.js):
//   * a per-feature ladder, one step at a time, most-expensive / least-visible first
//   * resolution is independent of UI (the canvas keeps its CSS size; only the backbuffer scales)
//   * a device-capability guess picks the starting rung; the live adapter then walks the ladder
//   * hysteresis: drop fast on sustained low fps, climb slowly, and revert + back off when a climb fails
//   * the settled rung is remembered per device fingerprint so the next launch starts in the right place
// GRINDWORKS additions: supersampling (125 % / 150 %), 4096 wide-coverage shadows, a 5-level bloom chain and
// 16x anisotropic filtering at the top end; throttled shadow-map updates and a direct (no post) path at the bottom.

/** Allowed values per option, lowest quality first. */
export const OPTIONS = {
  renderScale: [0.5, 0.6, 0.75, 0.85, 1, 1.25, 1.5],
  shadows: ['off', 'low', 'medium', 'high', 'ultra'],
  bloom: ['off', 'low', 'high', 'ultra'],
  outlines: ['off', 'on'],
  effects: ['minimal', 'reduced', 'full'],
  textures: ['low', 'high', 'ultra'],
};
export const GRAPHICS_KEYS = Object.keys(OPTIONS);

export const PRESETS = {
  ultra:  { renderScale: 1.25, shadows: 'ultra',  bloom: 'ultra', outlines: 'on',  effects: 'full',    textures: 'ultra' },
  high:   { renderScale: 1,    shadows: 'high',   bloom: 'high',  outlines: 'on',  effects: 'full',    textures: 'high' },
  medium: { renderScale: 1,    shadows: 'medium', bloom: 'low',   outlines: 'on',  effects: 'reduced', textures: 'high' },
  low:    { renderScale: 0.85, shadows: 'low',    bloom: 'off',   outlines: 'on',  effects: 'reduced', textures: 'low' },
  lowest: { renderScale: 0.6,  shadows: 'off',    bloom: 'off',   outlines: 'off', effects: 'minimal', textures: 'low' },
};
export const PRESET_NAMES = Object.keys(PRESETS);
export const QUALITY_MODES = ['auto', ...PRESET_NAMES, 'custom'];

export function presetGraphics(name) {
  return { ...(PRESETS[name] || PRESETS.high) };
}

export function normalizeGraphics(raw, fallback = 'high') {
  const out = presetGraphics(fallback);
  if (!raw || typeof raw !== 'object') return out;
  for (const k of GRAPHICS_KEYS) if (OPTIONS[k].includes(raw[k])) out[k] = raw[k];
  return out;
}

export function graphicsEqual(a, b) {
  return GRAPHICS_KEYS.every((k) => a?.[k] === b?.[k]);
}

/** Name of the preset these settings match exactly, else 'custom'. */
export function presetFor(g) {
  return PRESET_NAMES.find((n) => graphicsEqual(PRESETS[n], g)) || 'custom';
}

// ---------------------------------------------------------------------------
// Auto ladder: step 0 is Ultra; each step lowers one option. Ordered so the cheapest-to-lose, most
// expensive features go first, native resolution holds until shadows are already cheap, and the
// ink outlines (the game's look) are the last feature to go before deep resolution cuts.
// ---------------------------------------------------------------------------
export const LADDER = [
  { key: 'renderScale', value: 1,         tag: 'SSAA' },
  { key: 'shadows',     value: 'high',    tag: 'shadow range' },
  { key: 'bloom',       value: 'high',    tag: 'bloom+' },
  { key: 'textures',    value: 'high',    tag: 'aniso 16x' },   // == High preset
  { key: 'shadows',     value: 'medium',  tag: 'shadow res' },
  { key: 'bloom',       value: 'low',     tag: 'bloom' },
  { key: 'effects',     value: 'reduced', tag: 'fx' },
  { key: 'renderScale', value: 0.85,      tag: '85%' },
  { key: 'shadows',     value: 'low',     tag: 'shadow rate' },
  { key: 'bloom',       value: 'off',     tag: 'glow' },
  { key: 'effects',     value: 'minimal', tag: 'fx−' },
  { key: 'renderScale', value: 0.75,      tag: '75%' },
  { key: 'shadows',     value: 'off',     tag: 'shadows' },
  { key: 'outlines',    value: 'off',     tag: 'ink' },
  { key: 'renderScale', value: 0.6,       tag: '60%' },
  { key: 'renderScale', value: 0.5,       tag: '50%' },
];
export const MAX_STEP = LADDER.length;
export const HIGH_STEP = 4;

export function graphicsAtStep(step) {
  const n = Math.max(0, Math.min(MAX_STEP, step | 0));
  const g = presetGraphics('ultra');
  for (let i = 0; i < n; i++) g[LADDER[i].key] = LADDER[i].value;
  return g;
}

/** Closest ladder rung at or below the given settings' quality (used to seed Auto from a preset). */
export function stepForGraphics(g) {
  for (let s = 0; s <= MAX_STEP; s++) if (graphicsEqual(graphicsAtStep(s), g)) return s;
  return HIGH_STEP;
}

// ---------------------------------------------------------------------------
// Device guess (heuristics ported from Freecell's graphics-detect.js, plus a strong-GPU bump)
// ---------------------------------------------------------------------------
const WEAK_GPU = /mali[-\s]?(?:4\d{2}|t6\d{2}|t7\d{2}|g31|g51|g52|g57)\b|powervr|sgx|adreno[^;]*?(?:3\d{2}|4\d{2}|5\d{2}|6[0-1]\d)\b|intel.*(?:hd graphics [2-5]\d{2,3}|gma)|swiftshader|llvmpipe|software/i;
const INTEGRATED_GPU = /intel|uhd|iris|apple gpu|vega \d+ graphics|radeon(?:\(tm\))? graphics|adreno|mali/i;
const STRONG_GPU = /rtx|gtx 1[06-9]\d0|rx [5-9]\d{3}|radeon pro|apple m\d (?:pro|max|ultra)|arc a[57]/i;

export function pixelLoad(env) {
  const dpr = Math.min(env.devicePixelRatio ?? 1, 2);
  return dpr * dpr * (env.screenWidth ?? 0) * (env.screenHeight ?? 0);
}

/** @returns {{ score:number, flags:string[], step:number }} */
export function detectDevice(env = {}) {
  const flags = [];
  let score = 50;
  const cores = env.hardwareConcurrency ?? 4;
  const mem = env.deviceMemory;
  const gpu = env.webglRenderer || '';
  const touch = env.coarsePointer || (env.maxTouchPoints ?? 0) > 0;
  if (cores <= 2) { score -= 28; flags.push('cores<=2'); } else if (cores <= 4) { score -= 12; flags.push('cores<=4'); } else if (cores >= 12) { score += 6; flags.push('cores>=12'); }
  if (mem != null && mem <= 2) { score -= 22; flags.push('mem<=2'); } else if (mem != null && mem <= 4) { score -= 10; flags.push('mem<=4'); }
  if (WEAK_GPU.test(gpu)) { score -= 35; flags.push('weak-gpu'); }
  else if (STRONG_GPU.test(gpu)) { score += 22; flags.push('strong-gpu'); }
  else if (INTEGRATED_GPU.test(gpu)) { score -= 10; flags.push('integrated-gpu'); }
  const load = pixelLoad(env);
  if (load >= 8_000_000) { score -= 16; flags.push('4k'); } else if (load >= 3_500_000) { score -= 8; flags.push('high-pixel-load'); }
  if (touch) { score -= 8; flags.push('touch'); }
  const step = score >= 68 ? 1 : score >= 46 ? HIGH_STEP : score >= 34 ? 7 : score >= 20 ? 10 : 13;
  return { score, flags, step };
}

export function deviceFingerprint(env = {}) {
  return [env.webglRenderer || 'gpu?', String(env.hardwareConcurrency ?? ''), String(env.deviceMemory ?? ''),
    String(Math.round(pixelLoad(env) / 10000)), (env.userAgent || '').slice(0, 80)].join('|').replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------------------
// Runtime adapter. Feed it one sample per frame; it averages over a time window (not a frame count,
// so 144 Hz displays behave like 60 Hz ones) and returns a new ladder step when it wants a change.
// ---------------------------------------------------------------------------
export const AUTO = {
  windowS: 1,             // measurement window
  calibWindowS: 0.5,      // first-run calibration uses shorter windows...
  calibS: 20,             // ...for this long
  targetFps: 50,          // below this (two windows running) we step down
  upgradeFps: 57,         // at or above this, sustained, we try one step up
  upgradeHoldS: 10,       // how long fps must stay high before climbing
  settleS: 2,             // ignore this long after any change (shader compiles, buffer reallocs)
  climbCooldownS: 20,     // no climbing for this long after a drop
  failCooldownS: 120,     // a climb that had to be undone blocks climbing this long
  maxFailsPerStep: 2,     // after this many failed climbs into a step, stop trying it this session
  climbTrustS: 45,        // a drop within this long of a climb counts that climb as failed (no slow flapping)
};

export function createAdapter({ step = HIGH_STEP, calibrating = false, fpsCap = 0, settle = AUTO.settleS } = {}) {
  return {
    step, calibrating, calibLeft: calibrating ? AUTO.calibS : 0, fpsCap,
    samples: [], elapsed: 0,
    fps: 0, lowStreak: 0, highFor: 0,
    settle, climbBlock: 0,
    probing: null,       // { from, to, windows } while checking a fresh climb
    clock: 0, lastClimb: null, // { to, at } most recent climb that passed probation
    fails: {},           // step -> failed climb count
  };
}

/** Targets scale down when the player caps the frame rate (30 fps cap → aim for ~27). */
function targets(a) {
  const cap = a.fpsCap > 0 ? a.fpsCap : 0;
  if (!cap || cap >= 60) return { down: AUTO.targetFps, up: AUTO.upgradeFps };
  return { down: cap * 0.88, up: cap * 0.96 };
}

/**
 * Window fps with the slowest ~5 % of frames (at least one) dropped: a one-off hitch (shader compile, GC,
 * a texture upload) shouldn't cost a quality step, while a sustained slowdown still shows in full.
 */
export function windowFps(samples) {
  if (!samples.length) return 0;
  const sorted = samples.slice().sort((x, y) => x - y);
  const drop = sorted.length >= 8 ? Math.max(1, Math.floor(sorted.length * 0.05)) : 0;
  const kept = sorted.slice(0, sorted.length - drop);
  const total = kept.reduce((t, v) => t + v, 0);
  return total > 0 ? kept.length / total : 0;
}

function downSteps(fps) {
  if (fps < 22) return 3;
  if (fps < 34) return 2;
  return 1;
}

/**
 * @param {object} a adapter state (mutated)
 * @param {number} dt seconds since the last frame (already clamped by the caller is fine)
 * @returns {null | { step:number, action:'down'|'up'|'revert', fps:number }}
 */
export function adapterFrame(a, dt) {
  if (!(dt > 0) || dt > 0.5) return null; // tab switches / debugger pauses are not performance
  if (a.settle > 0) { a.settle -= dt; a.samples.length = 0; a.elapsed = 0; return null; }
  a.clock += dt;
  if (a.climbBlock > 0) a.climbBlock -= dt;
  if (a.calibLeft > 0) { a.calibLeft -= dt; if (a.calibLeft <= 0) a.calibrating = false; }
  a.samples.push(dt); a.elapsed += dt;
  const win = a.calibrating ? AUTO.calibWindowS : AUTO.windowS;
  if (a.elapsed < win) return null;
  const fps = windowFps(a.samples);
  a.fps = fps;
  a.samples.length = 0; a.elapsed = 0;
  const { down, up } = targets(a);

  // A fresh climb is on probation for two windows: if it can't hold the target, undo it and back off.
  if (a.probing) {
    if (fps < down) {
      const { from, to } = a.probing;
      a.fails[to] = (a.fails[to] || 0) + 1;
      a.probing = null;
      a.climbBlock = AUTO.failCooldownS;
      return change(a, from, 'revert', fps);
    }
    if (++a.probing.windows >= 2) { a.lastClimb = { to: a.probing.to, at: a.clock }; a.probing = null; }
    return null;
  }

  if (fps < down) {
    a.highFor = 0;
    if (++a.lowStreak < 2) return null;
    if (a.step >= MAX_STEP) return null;
    a.lowStreak = 0;
    let block = a.calibrating ? 0 : AUTO.climbCooldownS;
    if (a.lastClimb && a.clock - a.lastClimb.at < AUTO.climbTrustS) {
      a.fails[a.lastClimb.to] = (a.fails[a.lastClimb.to] || 0) + 1;
      block = AUTO.failCooldownS;
    }
    a.lastClimb = null;
    a.climbBlock = Math.max(a.climbBlock, block);
    return change(a, Math.min(MAX_STEP, a.step + downSteps(fps)), 'down', fps);
  }
  a.lowStreak = 0;
  if (fps < up || a.step <= 0 || a.climbBlock > 0) { a.highFor = 0; return null; }
  a.highFor += win;
  if (a.highFor < (a.calibrating ? win * 2 : AUTO.upgradeHoldS)) return null;
  a.highFor = 0;
  const to = a.step - 1;
  if ((a.fails[to] || 0) >= AUTO.maxFailsPerStep) return null;
  a.probing = { from: a.step, to, windows: 0 };
  return change(a, to, 'up', fps);
}

function change(a, step, action, fps) {
  a.step = step;
  a.settle = AUTO.settleS;
  a.lowStreak = 0;
  a.highFor = 0;
  return { step, action, fps: Math.round(fps) };
}

/** Short label for the FPS readout, e.g. "AUTO · HIGH · 100% · 60 FPS". */
export function describe(g, mode, fps) {
  const p = presetFor(g);
  // Auto's in-between rungs match no preset: just say AUTO rather than "AUTO · CUSTOM"
  const head = mode === 'auto' ? (p === 'custom' ? 'AUTO' : `AUTO · ${p.toUpperCase()}`) : p.toUpperCase();
  return `${head} · ${Math.round(g.renderScale * 100)}%${fps ? ` · ${Math.round(fps)} FPS` : ''}`;
}
