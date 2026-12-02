// GRIND FM 108.4 · The Automator — pirate-radio broadcasts with a live 3D fly-through.
//
// One controller runs the whole cutscene:
//   · audio: the clean VO clip (/audio/vo/<clip>.m4a) through a LIVE Web Audio pirate-radio chain (RADIO_EQ below —
//     nothing is baked into the files, tweak the numbers or call `game.broadcast.setEq({...})` at runtime),
//     a squelch click-in / click-out, an AnalyserNode for the radio card's 16-bar EQ and smooth BGM ducking;
//   · camera: time-keyed Hermite splines over the real three.js camera (position + yaw/pitch, so pans never flip),
//     clamped above terrain / solids / pieces, ending exactly on the live chase-cam pose (zero-pop handoff);
//   · UI: the #broadcast overlay (letterbox, skip pill, GRIND FM radio card, timed subtitles) via HUD helpers.
//
// The clock is always our own frame clock, gently pulled toward audio.currentTime while the clip plays, so a muted
// game, a blocked autoplay, a failed load or a headless browser all fall back to a timer-driven cutscene that
// still ends on time and never hangs.
import * as THREE from 'three';

/** Pirate-radio voice chain, applied live over the clean clips. */
export const RADIO_EQ = {
  enabled: true,
  hp: 440,          // High-Pass filter frequency (Hz)
  midFreq: 2100,    // Presence peaking filter center (Hz)
  midQ: 1.35,       // Presence Q
  midGain: 1.5,     // Presence boost (+1.5 dB)
  lp: 8600,         // Low-Pass warmth frequency (Hz)
  wet: 0.90,        // 90% wet (dry = 0.10, wet = 0.90 * 1.18)
  compThreshold: -19,
  compRatio: 5.5,
  bgmDuck: 0.22,    // Duck BGM smoothly to 22% while The Automator speaks
};
const WET_MAKEUP = 1.18;
const COMP_ATTACK = 0.004;
const COMP_RELEASE = 0.14;
const SKIP_DEBOUNCE = 0.35;  // s: the press that started a New Game can't skip frame 1
const DEFAULT_FOV = 56;
const CAM_CLEAR = 1.2;       // m above terrain / solids / pieces (same margin as the chase cam)

// ---------------------------------------------------------------------------------------------------------------
// Clips. `dur` = measured clip length (ffprobe); `tail` = extra seconds of camera after the last word so the flight
// back to the skater never rushes. Subtitle markup: [a:...] amber keyword, [c:...] cyan trick keyword.
// Camera keys: { t, p:[x,y,z], l:[x,y,z] } world metres · p:'CAM' = wherever the camera is now · p:'CHASE' = the
// live chase-cam pose · rel:[back, up] = offset behind/above the chase pose looking at the chase look-point.
// t:'END' = dur + tail. Coordinates were checked against map.js / terrain.js (tiers, ramps, canal, crane boom
// y 21, viaduct deck y 23 on the (241,-70)→(66,23)→(-128,126) line) and are clamped at runtime as a safety net.
// ---------------------------------------------------------------------------------------------------------------
export const CLIPS = {
  intro: {
    src: '/audio/vo/intro.m4a', dur: 48.86, tail: 0, tag: 'DRYDOCK INTRO',
    subs: [
      [0.1, 4.4, 'Yo, check the dial — you\'re locked onto [a:GRIND FM]!'],
      [4.45, 10.9, 'This is [a:The Automator], broadcasting live from the top crane of Skyway Drydock Seven!'],
      [11.1, 14.7, 'The suits shut this harbor down and killed the grid.'],
      [14.7, 18.7, 'Left the whole waterfront packed with heavy steel rigs and raw [a:ore].'],
      [18.8, 22.95, 'Good news? Those kinetic machines don\'t need wall power —'],
      [22.95, 26.55, 'they run on [c:sparks, speed, and style].'],
      [26.6, 30.7, 'Lay a [c:rail] across the seams, grind out the [a:ore],'],
      [30.7, 34.2, 'and throw down tricks through the halls to smelt, stamp, and ship it off the dock.'],
      [34.25, 39.35, 'Land a clean loop, hit [c:record], and your [a:holo-ghost] runs that line forever.'],
      [39.35, 43.3, 'Build the park. Automate the crew. Wake up the whole bay.'],
      [43.35, 46.1, 'Board\'s under your feet, plaza\'s all yours...'],
      [46.1, 48.86, 'drop in and make some [a:noise]!'],
    ],
    // beats follow the actual read: crane 0–10.9 · harbor + Iron Ore seam 10.9–26.4 · build plaza 26.4–34.2 ·
    // skyline panorama 34.2–43.2 · down behind the skater 43.2–end
    cam: [
      { t: 0, p: [96, 52, 214], l: [20, 16, 132], fov: 50 },        // high over the turquoise bay, crane in frame
      { t: 4.6, p: [56, 40, 178], l: [14, 18, 128], fov: 52 },
      { t: 8.0, p: [30, 31, 146], l: [2, 2, 96], fov: 54 },         // 10 m over the gantry boom (y 21)
      { t: 10.9, p: [12, 11, 104], l: [-2, 0.6, 81] },             // sunlit Harbor Plaza, seam ahead
      { t: 14.6, p: [12, 8.5, 96], l: [-2, 0.6, 80] },             // low orbit around the magenta Iron Ore seam
      { t: 18.6, p: [-16, 8.5, 98], l: [-2, 0.6, 80] },            // (wide + high enough to clear the DOCK LEDGE sign)
      { t: 22.6, p: [-21, 8, 72], l: [-2, 0.6, 80] },
      { t: 26.4, p: [0, 8, 62], l: [-2, 0.6, 80] },
      { t: 29.8, p: [14, 7, 56], l: [18, 1, 116] },                // tracking glide: waterfront pier
      { t: 32.0, p: [32, 8, 48], l: [10, 4, 4] },                  // swing to the Harbor Steps portal
      { t: 34.2, p: [22, 11, 20], l: [-2, 6, -6] },
      { t: 37.2, p: [26, 30, 22], l: [100, -2, -12], fov: 58 },    // rise: Sunken Bowl Yard (east)
      { t: 40.2, p: [6, 42, 44], l: [30, 8, -110], fov: 58 },      // Upper Foundry + Overpass Deck (north)
      { t: 43.2, p: [-40, 42, 50], l: [-110, 6, -50], fov: 58 },   // Scrap Terraces (west)
      { t: 46.2, rel: [24, 10] },                                   // glide down behind the skater
      { t: 'END', p: 'CHASE' },
    ],
  },
  east_bay: {
    src: '/audio/vo/t2_bowl_yard.m4a', dur: 18.18, tail: 1.4, tag: 'UNLOCKED · SUNKEN BOWL YARD',
    subs: [
      [0.05, 3.9, 'Drawbridge is down — welcome to the [a:Sunken Bowl Yard]!'],
      [4.8, 8.15, 'See those glowing [a:Copper] coils bolted up the cliff wall?'],
      [8.25, 13.3, 'Drop a quarter pipe underneath, air out, and [c:grab] \'em right off the concrete.'],
      [13.55, 18.18, 'Spin up some gears, wire up a [a:Motor] and [a:Coil], and let\'s get loud!'],
    ],
    cam: [
      { t: 0, p: 'CAM' },
      { t: 3.2, p: [46, 16, 100], l: [66, 0, 80] },                // the lowered Drawbridge (x 60, z 80)
      { t: 5.0, p: [80, 6, 82], l: [104, -3, 56] },                // dive down the bridge ramp into the yard
      { t: 7.6, p: [74, 2.2, -2], l: [60.6, 1.5, -22] },           // the three Copper conduits on the west cliff
      { t: 10.4, p: [71, 2.4, -26], l: [60.6, 1.5, -36] },
      { t: 12.8, p: [80, 4.5, -50], l: [60.6, 1.5, -20] },
      { t: 15.8, p: [108, 10, 20], l: [91, -3, 41] },              // pan over Cooling Pond
      { t: 'END', p: 'CHASE' },
    ],
  },
  smelt_hall: {
    src: '/audio/vo/t3_upper_foundry.m4a', dur: 15.57, tail: 1.4, tag: 'UNLOCKED · UPPER FOUNDRY',
    subs: [
      [0.05, 3.6, 'Long Climb\'s wide open — head up to the [a:Upper Foundry]!'],
      [4.9, 8.6, 'Those steaming blast grates are loaded with raw [a:Carbon].'],
      [8.9, 12.1, 'Lock into a [c:Manual] across the vents to pop it loose,'],
      [12.1, 15.57, 'then grind it through the [a:Alloy Foundry] to pour real steel!'],
    ],
    cam: [
      { t: 0, p: 'CAM' },
      { t: 3.0, p: [50, 7, 40], l: [50, 8, -20] },                 // foot of the Long Climb (x 50)
      { t: 5.6, p: [53, 15, -48], l: [90, 10, -90] },              // up the climb onto the +10 terrace
      { t: 8.0, p: [84, 14.5, -77], l: [100, 10, -87] },           // low over the colonnade Carbon grates
      { t: 10.6, p: [106, 14.5, -108], l: [92, 10, -121] },        // the Ladle grate strip
      { t: 13.2, p: [86, 18, -108], l: [61, 12, -129] },           // The Ladle
      { t: 'END', p: 'CHASE' },
    ],
  },
  scrapyard: {
    src: '/audio/vo/t4_scrap_terraces.m4a', dur: 14.16, tail: 1.4, tag: 'UNLOCKED · SCRAP TERRACES',
    subs: [
      [0.05, 3.9, 'Scrap Gate just popped — [a:Scrap Terraces] are live!'],
      [4.6, 8.4, 'Watch the drops: there\'s fresh [a:Resin] pods hanging right over the gaps.'],
      [8.45, 11.3, 'Set a kicker, throw a [c:flip or spin] across the chasm to snag \'em,'],
      [11.3, 14.16, 'and press your own [a:Bearings]!'],
    ],
    cam: [
      { t: 0, p: 'CAM' },
      { t: 3.0, p: [-98, 10, 62], l: [-98, 4, 30] },               // through the Scrap Gate (x -98, z 40)
      { t: 5.6, p: [-84, 11, -12], l: [-58, 8.5, -38] },           // over the low terrace toward the lip
      { t: 8.0, p: [-66, 11, -27], l: [-56, 9, -37.5] },           // Resin pods over the lip drop
      { t: 10.4, p: [-69, 12.5, -56], l: [-80, 9.2, -70] },        // runway pods
      { t: 12.6, p: [-100, 15, -84], l: [-129, 7, -109] },         // Crusher Row
      { t: 'END', p: 'CHASE' },
    ],
  },
  rail_spur: {
    src: '/audio/vo/t5_overpass_deck.m4a', dur: 18.72, tail: 1.4, tag: 'UNLOCKED · OVERPASS DECK',
    subs: [
      [0.05, 4.9, 'Every gate in Drydock Seven is open — welcome to the [a:Overpass Deck]!'],
      [5.4, 10.4, 'Bring your Motors, bring your Bearings, and drop the big one: the [a:Truck Assembly Bowl].'],
      [10.6, 15.25, 'Charge the rim with a monster multi-trick combo, stamp those flagship trucks —'],
      [15.3, 18.72, 'and yeah, hit that [c:Skyline Spine] on your way down!'],
    ],
    cam: [
      { t: 0, p: 'CAM' },
      { t: 3.0, p: [-2, 4.5, 30], l: [-2, 6, -6] },                // up the Harbor Steps (x -2, z 0)
      { t: 5.4, p: [-2, 11, 4], l: [6, 6, -40] },                  // crest onto the +6 Overpass Deck
      { t: 8.2, p: [20, 13, -18], l: [44, 6, -48] },               // the wide central build deck
      { t: 10.8, p: [-4, 11, -42], l: [-19, 6, -59] },             // The Spur
      { t: 13.2, p: [-9, 13, -29], l: [6, 8, -23] },               // orbit the Skyline Spine Transfer
      { t: 15.2, p: [4, 13, -39], l: [6, 8, -23] },
      { t: 17.2, p: [21, 12.5, -25], l: [6, 8, -23] },
      { t: 'END', p: 'CHASE' },
    ],
  },
};
/** Unlocked zone id → broadcast clip id (district stingers). */
export const DISTRICT_BROADCASTS = { east_bay: 'east_bay', smelt_hall: 'smelt_hall', scrapyard: 'scrapyard', rail_spur: 'rail_spur' };

// ---------------------------------------------------------------------------------------------------------------
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _v = new THREE.Vector3();

function yawPitch(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), dist: Math.max(1, Math.hypot(dx, dy, dz)) };
}

/** Cubic Hermite through time-keyed scalars; endpoint tangents are zero (ease in / out). */
function hermite(keys, field, i, u) {
  const k0 = keys[i], k1 = keys[i + 1];
  const h = k1.t - k0.t;
  const tan = (j) => {
    if (j <= 0 || j >= keys.length - 1) return 0;
    const a = keys[j - 1], b = keys[j + 1];
    return (b[field] - a[field]) / Math.max(1e-3, b.t - a.t);
  };
  const m0 = tan(i), m1 = tan(i + 1);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * k0[field] + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * k1[field] + (u3 - u2) * h * m1;
}

export class BroadcastController {
  /** @param game the Game instance (camera, world, hud, bgm, sfx, chasePose()). */
  constructor(game) {
    this.game = game;
    this.eq = { ...RADIO_EQ };
    this.active = false;
    this.clipId = null;
    this.clip = null;
    this.t = 0;
    this.total = 0;
    this.elapsed = 0;         // real seconds since play() (skip debounce)
    this.audio = null;
    this.audioOk = false;     // clip is actually playing through the chain
    this.ctx = null;
    this.nodes = null;
    this.analyser = null;
    this.freq = null;
    this.keys = [];
    this.look = new THREE.Vector3();
    this.onEnd = null;        // (clipId, skipped) => void
    this._sub = -1;
    this._bars = new Float32Array(16);
  }

  /** Settings: radio voice level (intro / unlock broadcasts and between-song drops share this chain). */
  setVoiceVolume(v) {
    this.voiceVolume = Math.max(0, Math.min(1, v));
    if (this.nodes && this.ctx) this.nodes.master.gain.setTargetAtTime(this.voiceVolume, this.ctx.currentTime, 0.04);
  }

  // ---------------- audio graph ----------------
  _ensureGraph() {
    if (this.nodes) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      this.ctx = this.game.sfx?.ctx || new (window.AudioContext || window.webkitAudioContext)();
    } catch { return false; }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const c = this.ctx;
    try {
      const n = {};
      n.input = c.createGain();                       // per-clip media source lands here
      n.dry = c.createGain();
      n.hp = c.createBiquadFilter(); n.hp.type = 'highpass';
      n.mid = c.createBiquadFilter(); n.mid.type = 'peaking';
      n.lp = c.createBiquadFilter(); n.lp.type = 'lowpass';
      n.comp = c.createDynamicsCompressor();
      n.wet = c.createGain();
      n.analyser = c.createAnalyser();
      n.analyser.fftSize = 256;
      n.analyser.smoothingTimeConstant = 0.6;
      n.analyser.minDecibels = -92;
      n.analyser.maxDecibels = -18;
      n.master = c.createGain();
      n.master.gain.value = this.voiceVolume ?? 1;
      // dry: src -> dryGain -> analyser -> master -> out
      n.input.connect(n.dry); n.dry.connect(n.analyser);
      // wet FM: src -> HP -> presence peak -> LP -> compressor -> wetGain -> analyser -> master -> out
      n.input.connect(n.hp); n.hp.connect(n.mid); n.mid.connect(n.lp); n.lp.connect(n.comp); n.comp.connect(n.wet); n.wet.connect(n.analyser);
      n.analyser.connect(n.master); n.master.connect(c.destination);
      this.nodes = n;
      this.analyser = n.analyser;
      this.freq = new Uint8Array(n.analyser.frequencyBinCount);
      this._applyEq(true);
      return true;
    } catch (err) {
      console.warn('[GW broadcast] radio chain unavailable — timer-driven cutscene', err);
      this.nodes = null;
      return false;
    }
  }

  /** Push `this.eq` into the live nodes. */
  _applyEq(instant = false) {
    const n = this.nodes;
    if (!n) return;
    const e = this.eq, t = this.ctx.currentTime;
    const set = (p, v) => { if (instant) p.value = v; else p.setTargetAtTime(v, t, 0.03); };
    const on = e.enabled !== false;
    const wet = on ? Math.max(0, Math.min(1, e.wet)) : 0;
    set(n.dry.gain, 1 - wet);
    set(n.wet.gain, wet * WET_MAKEUP);
    set(n.hp.frequency, e.hp); n.hp.Q.value = 0.707;
    set(n.mid.frequency, e.midFreq); set(n.mid.Q, e.midQ); set(n.mid.gain, e.midGain);
    set(n.lp.frequency, e.lp); n.lp.Q.value = 0.707;
    set(n.comp.threshold, e.compThreshold); set(n.comp.ratio, e.compRatio);
    n.comp.attack.value = COMP_ATTACK; n.comp.release.value = COMP_RELEASE; n.comp.knee.value = 6;
  }

  /** Live tweak, e.g. `game.broadcast.setEq({ lp: 7200, wet: 0.8 })`. */
  setEq(patch = {}) {
    Object.assign(this.eq, patch);
    this._applyEq(false);
    return { ...this.eq };
  }

  _muted() {
    const g = this.game;
    return g.sfx?.enabled === false || !!g.bgm?.muted;
  }

  /** Radio squelch: band-limited static burst (~90 ms key-up, ~45 ms crisp click-out). */
  _squelch(out = false) {
    const n = this.nodes, c = this.ctx;
    if (!n || !c || c.state !== 'running' || this._muted()) return;
    try {
      const len = out ? 0.045 : 0.09;
      const sr = c.sampleRate, N = Math.max(1, Math.floor(sr * len));
      const buf = c.createBuffer(1, N, sr);
      const d = buf.getChannelData(0);
      for (let i = 0; i < N; i++) {
        const u = i / N;
        // key-up: a hard click, a crackle swell, then a fast squelch tail · key-down: click + short hiss
        const env = out ? Math.exp(-u * 7) : (u < 0.06 ? 1 : (0.55 + 0.45 * Math.sin(u * 38)) * Math.exp(-u * 3.2));
        d[i] = (Math.random() * 2 - 1) * env * (i < sr * 0.0025 ? 1.6 : 1);
      }
      const src = c.createBufferSource();
      src.buffer = buf;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = out ? 2600 : 1500; bp.Q.value = 0.9;
      const g = c.createGain();
      g.gain.value = out ? 0.2 : 0.26;
      src.connect(bp); bp.connect(g); g.connect(n.analyser);
      const t = c.currentTime;
      src.start(t);
      src.stop(t + len + 0.02);
      // a tiny square tick on the key itself
      const o = c.createOscillator(), og = c.createGain();
      o.type = 'square'; o.frequency.value = out ? 1900 : 1250;
      og.gain.setValueAtTime(0.06, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      o.connect(og); og.connect(n.analyser);
      o.start(t); o.stop(t + 0.02);
    } catch { /* closed context */ }
  }

  _startAudio(clip) {
    this.audioOk = false;
    if (this._muted()) return;                         // silent: timer-driven, subtitles + camera still run
    if (!this._ensureGraph()) return;
    try {
      const a = new Audio(clip.src);
      a.crossOrigin = 'anonymous';
      a.preload = 'auto';
      this.audio = a;
      const src = this.ctx.createMediaElementSource(a);
      const vg = this.ctx.createGain();                 // per-clip fader (click-out without a hard cut)
      src.connect(vg); vg.connect(this.nodes.input);
      this._clipNodes = { src, vg };
      a.addEventListener('error', () => { if (this.audio === a) this.audioOk = false; }, { once: true });
      const p = a.play();
      const ok = () => { if (this.audio === a) this.audioOk = true; };
      if (p?.then) p.then(ok).catch((err) => {
        if (this.audio === a) { this.audioOk = false; console.info('[GW broadcast] audio blocked/failed — timer-driven cutscene', err?.name || err); }
      });
      else ok();
    } catch (err) {
      console.warn('[GW broadcast] audio start failed — timer-driven cutscene', err);
      this.audioOk = false;
    }
  }

  _stopAudio() {
    const a = this.audio, cn = this._clipNodes;
    this.audio = null;
    this._clipNodes = null;
    this.audioOk = false;
    if (!a) return;
    const c = this.ctx;
    try { cn?.vg.gain.setTargetAtTime(0, c.currentTime, 0.02); } catch { /* */ }
    setTimeout(() => {
      try { a.pause(); a.removeAttribute('src'); a.load(); } catch { /* */ }
      try { cn?.src.disconnect(); cn?.vg.disconnect(); } catch { /* */ }
    }, 140);
  }

  // ---------------- camera ----------------
  _resolveKeys(clip) {
    const g = this.game;
    const chase = g.chasePose();
    this._chase = chase;
    const cam = g.camera;
    const camDir = cam.getWorldDirection(new THREE.Vector3());
    const camLook = cam.position.clone().addScaledVector(camDir, 12);
    const fwd = _v.copy(chase.look).sub(chase.pos).setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
    fwd.normalize();
    const end = clip.dur + clip.tail;
    const out = [];
    for (const k of clip.cam) {
      let p, l, fov = k.fov ?? DEFAULT_FOV;
      if (k.p === 'CAM') { p = cam.position.clone(); l = camLook; fov = cam.fov; }
      else if (k.p === 'CHASE') { p = chase.pos.clone(); l = chase.look.clone(); fov = chase.fov; }
      else if (k.rel) {
        p = chase.pos.clone().addScaledVector(fwd, -k.rel[0]); p.y += k.rel[1];
        l = chase.look.clone();
        fov = k.fov ?? (DEFAULT_FOV + chase.fov) / 2;
      } else { p = new THREE.Vector3(...k.p); l = new THREE.Vector3(...k.l); }
      const yp = yawPitch(p, l);
      out.push({ t: k.t === 'END' ? end : k.t, x: p.x, y: p.y, z: p.z, yaw: yp.yaw, pitch: yp.pitch, dist: yp.dist, fov });
    }
    out.sort((a, b) => a.t - b.t);
    // unwrap yaw so each step takes the short way round
    for (let i = 1; i < out.length; i++) out[i].yaw = out[i - 1].yaw + wrapPi(out[i].yaw - out[i - 1].yaw);
    return out;
  }

  _groundAt(x, z, y) {
    const w = this.game.world;
    if (!w?.inBounds?.(x, z)) return -1.1;              // open sea beyond the yard
    const h = w.heightAt(x, z, y);
    if (h < 40) return h;                                // (locked zones report a 99 m wall — use the raw tier)
    const b = w.baseHeightAt(x, z);
    const s = w.terrain?.solidTopAt?.(x, z);
    return Math.max(b, Number.isFinite(s) ? s : -Infinity);
  }

  _poseAt(t) {
    const K = this.keys;
    if (!K.length) return;
    const i = this._segAt(t);
    const k0 = K[i], k1 = K[i + 1] ?? K[i];
    const span = Math.max(1e-3, k1.t - k0.t);
    const u = Math.max(0, Math.min(1, (t - k0.t) / span));
    const f = (field) => (K.length < 2 ? k0[field] : hermite(K, field, i, u));
    const cam = this.game.camera;
    const x = f('x'), z = f('z');
    let y = f('y');
    // never inside terrain / walls / pieces (also sample a step ahead so cliff edges lift early)
    const ahead = Math.min(K[K.length - 1].t, t + 0.3);
    let g = this._groundAt(x, z, y);
    if (ahead > t + 1e-3) {
      const ia = this._segAt(ahead), ua = Math.max(0, Math.min(1, (ahead - K[ia].t) / Math.max(1e-3, K[ia + 1].t - K[ia].t)));
      g = Math.max(g, this._groundAt(hermite(K, 'x', ia, ua), hermite(K, 'z', ia, ua), y) - 0.4);
    }
    // ease the clearance margin down over the final second so the handoff matches the chase cam exactly
    const endT = K[K.length - 1].t;
    const margin = CAM_CLEAR + 0.3 * Math.min(1, Math.max(0, endT - t));
    if (t < endT - 0.02 && y < g + margin) y = g + margin;
    const yaw = f('yaw'), pitch = Math.max(-1.35, Math.min(1.35, f('pitch'))), dist = f('dist');
    cam.position.set(x, y, z);
    const cp = Math.cos(pitch);
    this.look.set(x + Math.sin(yaw) * cp * dist, y + Math.sin(pitch) * dist, z + Math.cos(yaw) * cp * dist);
    cam.lookAt(this.look);
    const fov = f('fov');
    if (Number.isFinite(fov) && Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  _segAt(t) {
    const K = this.keys;
    let i = 0;
    while (i < K.length - 2 && t >= K[i + 1].t) i++;
    return i;
  }

  // ---------------- lifecycle ----------------
  /** Start a broadcast. Returns false if the clip is unknown. Any running broadcast is cut first. */
  play(id, { onEnd } = {}) {
    const clip = CLIPS[id];
    if (!clip) return false;
    if (this.active) this._finish(true, { silent: true });
    this.clipId = id;
    this.clip = clip;
    this.t = 0;
    this.elapsed = 0;
    this._t0 = performance.now();
    this.total = clip.dur + clip.tail;
    this.onEnd = onEnd ?? null;
    this._sub = -1;
    this._bars.fill(0);
    this.active = true;
    this.keys = this._resolveKeys(clip);
    this._poseAt(0);
    this.game.radio?.cancel?.();   // a between-song drop never talks over a broadcast
    this.game.bgm?.setDuck?.(this.eq.bgmDuck);
    this._startAudio(clip);
    this._squelch(false);
    this.game.hud?.broadcastShow?.({ tag: clip.tag, device: this.game.hud?.device || this.game.input?.lastDevice });
    document.body.classList.add('cutscene-active');
    return true;
  }

  /** Player skip (after the debounce): smooth blend back to the chase cam. */
  skip() {
    if (!this.active) return false;
    this._finish(true);
    return true;
  }

  get canSkip() { return this.active && (performance.now() - this._t0) / 1000 >= SKIP_DEBOUNCE; }

  _finish(skipped, { silent = false } = {}) {
    if (!this.active) return;
    const id = this.clipId;
    this.active = false;
    if (!silent) this._squelch(true);
    this._stopAudio();
    this.game.bgm?.setDuck?.(1);
    this.game.hud?.broadcastHide?.();
    document.body.classList.remove('cutscene-active');
    const g = this.game;
    if (!skipped && this._chase) {
      // natural end: the camera is already sitting on the chase pose — lock it in, zero pop
      g.camPos.copy(this._chase.pos);
      g.camLook.copy(this._chase.look);
    } else {
      // skip: start the chase-cam lerp from exactly where the fly-through is right now
      g.camPos.copy(g.camera.position);
      g.camLook.copy(this.look);
    }
    g._camInit = true;
    const cb = this.onEnd;
    this.onEnd = null;
    cb?.(id, skipped);
  }

  /** Per frame while active: clock, camera, subtitles, EQ bars. */
  update(dt) {
    if (!this.active) return;
    this.elapsed = (performance.now() - this._t0) / 1000;
    this.t += dt;
    // follow the audio clock when it is genuinely running (smooth correction, never a jump backwards in a stall)
    const a = this.audio;
    if (this.audioOk && a && !a.paused && a.readyState >= 3 && Number.isFinite(a.currentTime)) {
      const drift = a.currentTime - this.t;
      if (drift > 0.08 || drift < -0.25) this.t += drift * Math.min(1, dt * 4);
    }
    // real-time floor: low frame rates (dt is clamped at 1/30) never stretch a cutscene past ~1.6x its length
    this.t = Math.max(this.t, this.elapsed / 1.6);
    if (this.t >= this.total) {
      this.t = this.total;
      this._poseAt(this.total);
      this._finish(false);
      return;
    }
    this._poseAt(this.t);
    this._tickUi(dt);
  }

  _tickUi(dt) {
    const subs = this.clip.subs;
    let s = -1;
    for (let i = 0; i < subs.length; i++) if (this.t >= subs[i][0] && this.t < subs[i][1]) { s = i; break; }
    if (s !== this._sub) {
      this._sub = s;
      this.game.hud?.broadcastSub?.(s >= 0 ? subs[s][2] : '');
    }
    // 16 bars: log-spaced analyser bins across the voice band, or a gentle synthetic pulse when silent
    const bars = this._bars;
    const live = this.audioOk && this.analyser && this.ctx?.state === 'running';
    if (live) {
      this.analyser.getByteFrequencyData(this.freq);
      const nb = this.freq.length;
      for (let b = 0; b < 16; b++) {
        const lo = Math.floor(2 * Math.pow(60 / 2, b / 16)), hi = Math.max(lo + 1, Math.floor(2 * Math.pow(60 / 2, (b + 1) / 16)));
        let m = 0, c = 0;
        for (let k = lo; k < hi && k < nb; k++) { m += this.freq[k]; c++; }
        // mean level per band, gated + curved so speech dances instead of pinning every bar at the top
        const lvl = c ? m / c / 255 : 0;
        const v = Math.min(1, Math.pow(Math.max(0, lvl - 0.12) / 0.78, 1.35) * (1 + b * 0.05));
        bars[b] = v > bars[b] ? v : bars[b] * Math.pow(0.02, dt);
      }
    } else {
      const talking = s >= 0;
      const tt = this.t;
      for (let b = 0; b < 16; b++) {
        const shape = 0.75 - Math.abs(b - 5.5) / 14;
        const wob = 0.5 + 0.5 * Math.sin(tt * (7.3 + b * 0.9) + b * 1.7) * Math.sin(tt * 3.1 + b * 0.6);
        const target = talking ? Math.max(0.08, shape * (0.35 + 0.65 * wob)) : 0.06 + 0.04 * Math.sin(tt * 2 + b);
        bars[b] += (target - bars[b]) * Math.min(1, dt * 14);
      }
    }
    this.game.hud?.broadcastBars?.(bars);
  }
}
