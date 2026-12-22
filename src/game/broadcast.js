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
// A bounded pause in the cutscene clock gives the voice a chance to start or recover before the camera moves on.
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
const VO_WAIT_MS = 2400;
const BUFFER_TIMEOUT_MS = 3000;
const fallbackUrl = (url) => url.replace(/\.m4a$/, '.mp3');
const DEFAULT_FOV = 56;
const CAM_CLEAR = 1.2;       // m above terrain / solids / pieces (same margin as the chase cam)

// New Game music drop. LYRIC_START_S was measured on music/I Mine Ore at the Factory.m4a (mid/side vocal-band energy +
// spectrogram: steady synth pads until the first formant-rich, pitch-bending sung syllable at 10.55 s; the 0.0–0.35 s
// centre blip is a synth stab, not a voice). The Automator's last word ("noise!") decays out at ~48.50 s of the 48.86 s
// intro clip, so the track is cued at 48.86 − 10.55 = 38.31 s and its first lyric lands right after his last word.
export const INTRO_TRACK = 'I Mine Ore at the Factory.m4a';
export const LYRIC_START_S = 10.55;
const CUE_FIX_TOL = 0.12;    // s: re-seek the cued track if it drifts this far off the broadcast clock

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
    // DJ-timed New Game drop (play('intro', { music: true })): the track starts at dur − lyricAt under a low bed,
    // lifts a touch for the final line, then swells to full on the last word so the vocals hit the post at `dur`.
    music: { track: INTRO_TRACK, lyricAt: LYRIC_START_S, bed: 0.14, bedTau: 0.9, lift: [43.35, 0.26, 1.1], lastWord: 48.45, swellTau: 0.11 },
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
    // Beat-matched tour, one shot per line of the read:
    //   0–10.9 crane + bay · 10.9–14.7 dormant waterfront / seawall / locked gates · 14.7–18.7 Iron Ore pit swoop ·
    //   18.7–26.6 roll-in skate line + quay · 26.6–34.2 ore pit → build plaza → Harbor Pier (Dispatch Terminal,
    //   pier-end quarter) · 34.2–43.3 skyline panorama (Bowl Yard → Overpass Deck / Upper Foundry → Scrap Terraces) ·
    //   43.3–end dive behind the skater on the Spawn Overlook, landing on CHASE as the music drops.
    // Clearances (probed against the live scene): the gantry crane (legs x -8 / 36 at z 126 / 138, boom y 19–21) is only
    // passed alongside its legs below y 8 or above it at y > 24; the Drydock portal arch (x 3–25, z 115–118, y 14) and
    // the Dispatch Terminal (x 8–18, z 122–136, y 15) are tracked from x 29; the lighthouse (58, 152) stays > 10 m off; the viaduct
    // (deck y 23, soffit 20.45) is crossed below the deck (y < 11) or above it at x ~7, clear of the stay-cable fans
    // that run from each 75 m mast out to x ~8 (east) / x ~-65 (west); sea / bowl-yard keys sit over water or -3 floor.
    cam: [
      // "locked onto GRIND FM... top crane of Skyway Drydock Seven": high sunlit sweep over the turquoise bay
      { t: 0, p: [-46, 50, 218], l: [14, 16, 132], fov: 50 },
      { t: 3.8, p: [-14, 38, 190], l: [14, 18, 132], fov: 52 },
      { t: 7.4, p: [30, 29, 166], l: [14, 19, 132], fov: 54 },     // past the gantry crane, 8 m over its boom
      { t: 10.9, p: [74, 18, 128], l: [44, 2, 78], fov: 56 },      // swing east over the sea, inside the lighthouse
      // "The suits shut this harbor down and killed the grid": wide over the dead waterfront, canal seawall,
      // the raised DRAWBRIDGE and the LONG CLIMB gate beyond
      { t: 12.9, p: [84, 15, 100], l: [52, 2, 48], fov: 58 },
      { t: 14.7, p: [56, 12, 66], l: [8, 1, 82], fov: 58 },
      // "heavy steel rigs and raw ore": punchy swoop right over the magenta Iron Ore pit
      { t: 16.6, p: [6, 6.5, 88], l: [-4, 0, 79], fov: 62 },
      { t: 18.7, p: [-18, 7, 70], l: [-48, 3, 78], fov: 60 },     // out the far side, looking up the roll-in
      // "kinetic machines... sparks, speed, and style": skate-line sweep up the roll-in, across the lane, down the quay
      { t: 20.9, p: [-48, 10, 60], l: [-26, 1, 90], fov: 60 },     // north flank, down-lane over the hips
      { t: 23.2, p: [-44, 8, 104], l: [-12, 1, 108], fov: 60 },    // across the lane to the south quarter bank
      { t: 25.0, p: [-22, 6, 98], l: [2, 1, 108], fov: 58 },       // down along the waterfront quay
      // "Lay a rail across the seams... ship it off the dock": ore pit → build plaza → out along the Harbor Pier
      { t: 26.6, p: [-6, 8, 88], l: [12, 1, 124], fov: 56 },
      { t: 29.0, p: [23, 8, 100], l: [13, 3, 130], fov: 56 },     // the terminal framed in the Drydock portal arch
      { t: 31.2, p: [25, 6.5, 120], l: [13, 5, 132], fov: 54 },   // tracking down the pier's east side (inside the arch x 6..28,
      { t: 33.4, p: [29, 7, 140], l: [14, 2, 147], fov: 54 },     //   terminal x <= 18, crane legs x 36): pier-end quarter
      // "Land a clean loop... Wake up the whole bay": rising panorama, east → north → west
      { t: 35.8, p: [30, 24, 152], l: [96, -3, 60], fov: 56 },    // up out over the water, behind the crane
      { t: 38.2, p: [34, 34, 96], l: [100, -3, 30], fov: 58 },     // Sunken Bowl Yard: Cooling Pond + bowls
      { t: 40.6, p: [-6, 40, 34], l: [14, 8, -70], fov: 58 },      // Overpass Deck + Skyline Spine, Upper Foundry
      { t: 43.3, p: [-30, 36, 36], l: [-104, 5, -48], fov: 58 },   // Scrap Terraces
      // "Board's under your feet... drop in and make some noise!": dive down behind the skater on the overlook
      { t: 46.1, rel: [22, 9] },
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
    this.audioOk = false;     // clip is playing through the Web Audio chain
    this._buffers = new Map();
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
    this.voiceVolume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
    this._syncVolume();
  }

  _syncVolume() {
    const volume = this._muted() ? 0 : (this.voiceVolume ?? 1);
    if (volume === this._appliedVolume) return;
    this._appliedVolume = volume;
    if (this.nodes) {
      const gain = this.nodes.master.gain, t = this.ctx.currentTime;
      gain.cancelScheduledValues(t);
      if (this.ctx.state === 'running') gain.setTargetAtTime(volume, t, 0.04);
      else gain.setValueAtTime(volume, t);
    }
    this._syncMediaVolume(this._voice?.media);
    if (!volume) this._hideAudioButton();
    else if (this._voice?.mediaError === 'NotAllowedError') this._showAudioButton();
  }

  _syncMediaVolume(media) {
    if (!media) return;
    media.volume = this._appliedVolume;
    media.muted = this._appliedVolume === 0;
  }

  // ---------------- audio graph ----------------
  get ctx() { return this.game.sfx?.ctx ?? null; }

  _ensureGraph() {
    const c = this.game.sfx?.ensureContext();
    if (!c || c.state === 'closed') return false;
    if (this.nodes) return true;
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
      n.master.gain.value = this._muted() ? 0 : (this.voiceVolume ?? 1);
      n.input.connect(n.dry); n.dry.connect(n.master);
      n.input.connect(n.hp); n.hp.connect(n.mid); n.mid.connect(n.lp); n.lp.connect(n.comp); n.comp.connect(n.wet); n.wet.connect(n.master);
      n.master.connect(n.analyser); n.analyser.connect(c.destination);
      this.nodes = n;
      this.analyser = n.analyser;
      this.freq = new Uint8Array(n.analyser.frequencyBinCount);
      this._applyEq(true);
      return true;
    } catch (err) {
      console.warn('[GW broadcast] radio chain unavailable', err);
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
    if (!n || !c || c.state !== 'running' || !this._appliedVolume) return;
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
      src.connect(bp); bp.connect(g); g.connect(n.master);
      const t = c.currentTime;
      src.start(t);
      src.stop(t + len + 0.02);
      // a tiny square tick on the key itself
      const o = c.createOscillator(), og = c.createGain();
      o.type = 'square'; o.frequency.value = out ? 1900 : 1250;
      og.gain.setValueAtTime(0.06, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      o.connect(og); og.connect(n.master);
      o.start(t); o.stop(t + 0.02);
    } catch { /* closed context */ }
  }

  async _decode(url, cache) {
    const c = this.ctx;
    const abort = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('fetch/decode timed out'));
        abort.abort();
      }, BUFFER_TIMEOUT_MS);
    });
    const load = async () => {
      const response = await fetch(url, { cache, signal: abort.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.arrayBuffer();
      // Use both completion APIs. Older Safari returns undefined and only invokes callbacks.
      return new Promise((resolve, reject) => {
        const result = c.decodeAudioData(data, resolve, (err) => reject(err || new Error('decodeAudioData failed')));
        result?.then(resolve, reject);
      });
    };
    try {
      const buffer = await Promise.race([load(), timeout]);
      if (!(buffer?.duration > 0)) throw new Error('empty decoded buffer');
      return buffer;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Share in-flight work and cache successful decodes. Playback can retry a failed prewarm. */
  loadBuffer(url, alternate) {
    if (!this.ctx || this.ctx.state === 'closed') return Promise.reject(new Error('no usable audio context'));
    let pending = this._buffers.get(url);
    if (!pending) {
      pending = this._decode(url, 'default').catch((err) => {
        const retry = err?.name === 'EncodingError' && alternate ? alternate : url;
        console.warn('[GW radio] voice load failed; retrying', { url, retry, error: err });
        return this._decode(retry, 'reload').catch((retryErr) => {
          if (!alternate || retry === alternate) throw retryErr;
          console.warn('[GW radio] retry failed; decoding MP3', { url, error: retryErr });
          return this._decode(alternate, 'default');
        });
      });
      this._buffers.set(url, pending);
      pending.catch(() => { if (this._buffers.get(url) === pending) this._buffers.delete(url); });
    }
    return pending;
  }

  prewarm(...ids) {
    if (!this._ensureGraph()) return;
    for (const id of ids.length ? ids : ['intro', 'east_bay']) {
      const { src } = CLIPS[id];
      this.loadBuffer(src, fallbackUrl(src)).catch((err) => this._voiceWarning(id, 'prewarm failed', err));
    }
  }

  /** A canceled or paused ad-lib must release its listener even if resume() never settles. */
  whenRunning(signal) {
    const c = this.ctx;
    if (signal.aborted || !c || c.state === 'closed') return Promise.resolve(false);
    if (c.state === 'running') return Promise.resolve(true);
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        c.removeEventListener('statechange', check);
        signal.removeEventListener('abort', finish);
        resolve(!signal.aborted && c.state === 'running');
      };
      const check = () => {
        if (c.state === 'running' || c.state === 'closed') finish();
      };
      const timer = setTimeout(finish, VO_WAIT_MS);
      c.addEventListener('statechange', check);
      signal.addEventListener('abort', finish, { once: true });
      this.game.sfx.wake();
    });
  }

  _voiceWarning(id, reason, error) {
    console.warn('[GW broadcast] ' + reason, { clip: id, state: this.ctx?.state ?? 'unavailable', error });
  }

  _startAudio(clip) {
    const voice = { id: this.clipId, url: clip.src, buffer: null, wait: 0 };
    this._voice = voice;
    this._syncVolume();
    if (!this._ensureGraph()) {
      voice.graphFailed = true;
      return;
    }
    this.game.sfx.wake();
    this.loadBuffer(voice.url, fallbackUrl(voice.url)).then((buf) => {
      if (this._voice !== voice) return;
      voice.buffer = buf;
      this._tryBuffer(voice);
    }).catch((err) => {
      if (this._voice !== voice) return;
      voice.graphFailed = true;
      this._voiceWarning(voice.id, 'buffer load/decode failed', err);
    });
  }

  _tryBuffer(voice) {
    if (document.hidden || !voice.buffer || this._clipNodes || voice.finished || this.ctx.state !== 'running') return;
    if (Number.isFinite(this._audioPosition()) && voice.media?.currentTime > 0 && !voice.mediaFailed) return;
    const offset = this.t;
    if (offset >= Math.min(voice.buffer.duration, this.clip.dur)) return;
    this._releaseMedia(voice);
    const c = this.ctx;
    let src, vg;
    try {
      src = c.createBufferSource();
      vg = c.createGain();
      const cn = { src, vg, startedAt: c.currentTime - offset };
      src.buffer = voice.buffer;
      src.connect(vg); vg.connect(this.nodes.input);
      src.onended = () => {
        if (this._clipNodes !== cn) return;
        this._clipNodes = null;
        this.audioOk = false;
        voice.finished = true;
        src.disconnect();
        vg.disconnect();
      };
      src.start(0, offset);
      this._clipNodes = cn;
      this.audioOk = true;
      this._hideAudioButton();
      this._squelch(false);
    } catch (err) {
      src?.disconnect();
      vg?.disconnect();
      voice.graphFailed = true;
      voice.buffer = null;
      this._voiceWarning(voice.id, 'buffer start failed', err);
    }
  }

  _startMedia(voice) {
    if (!voice.media) {
      const reason = voice.graphFailed ? 'Web Audio unavailable' :
        this.ctx?.state === 'running' ? 'buffer startup delayed' : 'context did not resume';
      this._voiceWarning(voice.id, reason + '; trying native MP3');
      voice.media = new Audio(fallbackUrl(voice.url));
      this._syncMediaVolume(voice.media);
      voice.media.onended = () => { voice.finished = true; };
      voice.media.onplaying = () => {
        voice.mediaError = null;
        this._hideAudioButton();
      };
      voice.media.onerror = () => {
        voice.mediaFailed = true;
        this._voiceWarning(voice.id, 'native MP3 failed', voice.media?.error);
      };
    }
    const media = voice.media;
    if (!media.paused || voice.mediaFailed || this.t >= this.clip.dur) return;
    // Set the default playback start even if metadata has yet to arrive.
    media.currentTime = this.t;
    media.play().catch((err) => {
      if (this._voice !== voice || voice.media !== media || err.name === 'AbortError') return;
      if (voice.mediaError === err.name) return;
      voice.mediaError = err.name;
      this._voiceWarning(voice.id, 'native voice playback blocked or unavailable', err);
      if (err.name === 'NotAllowedError' && this._appliedVolume) this._showAudioButton();
    });
  }

  _showAudioButton() {
    const card = document.querySelector('#bc-card .bc-main');
    if (!card || this._audioButton) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bc-tag';
    button.textContent = 'Enable radio audio';
    button.style.pointerEvents = 'auto';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      this.game.sfx.wake({ gesture: event.isTrusted });
      this.wakeAudio();
    });
    button.addEventListener('keydown', (event) => {
      if (event.code === 'Space' || event.code === 'Enter') event.stopPropagation();
    });
    card.append(button);
    this._audioButton = button;
  }

  _hideAudioButton() {
    this._audioButton?.remove();
    this._audioButton = null;
  }

  wakeAudio({ foreground = false } = {}) {
    const voice = this._voice;
    if (!voice || voice.finished) return;
    if (foreground) this._clockAt = performance.now();
    this._tryBuffer(voice);
    if (voice.media) this._startMedia(voice);
  }

  holdAudio() {
    if (!this._voice) return;
    this._stopBuffer(false);
    this._voice.media?.pause();
  }

  _audioPosition() {
    const cn = this._clipNodes;
    if (cn && this.ctx.state === 'running') return this.ctx.currentTime - cn.startedAt;
    const media = this._voice?.media;
    if (media && !media.paused && !media.ended && !media.seeking && media.readyState >= 3) return media.currentTime;
    return NaN;
  }

  _tickAudio(wallMs) {
    const voice = this._voice;
    this._syncVolume();
    if (!voice || voice.finished || this.t >= this.clip.dur) return false;
    this._tryBuffer(voice);
    if (Number.isFinite(this._audioPosition()) || !this._appliedVolume) return false;
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.game.sfx.wake();
    voice.wait += wallMs;
    const useMedia = voice.graphFailed || this.ctx?.state === 'closed' || voice.wait >= VO_WAIT_MS - 900;
    if (useMedia && !voice.media) {
      this._stopBuffer(false);
      this._startMedia(voice);
    }
    if (voice.wait < VO_WAIT_MS) return true;
    if (!voice.reported) {
      voice.reported = true;
      this._voiceWarning(voice.id, 'voice still unavailable; continuing cutscene', voice.mediaError);
    }
    return false;
  }

  _releaseMedia(voice) {
    const media = voice?.media;
    if (!media) return;
    voice.media = null;
    media.onended = media.onerror = media.onplaying = null;
    media.pause();
    media.removeAttribute('src');
    media.load();
  }

  _stopBuffer(fade) {
    this._finishFade?.();
    const cn = this._clipNodes;
    this._clipNodes = null;
    this.audioOk = false;
    if (!cn) return;
    const { src, vg } = cn;
    const c = this.ctx;
    const stop = () => {
      try { src.stop(); } catch { /* already stopped */ }
      src.disconnect();
      vg.disconnect();
    };
    src.onended = null;
    if (fade && c.state === 'running') {
      vg.gain.setTargetAtTime(0, c.currentTime, 0.02);
      const finish = () => {
        clearTimeout(timer);
        this._finishFade = null;
        stop();
      };
      const timer = setTimeout(finish, 140);
      this._finishFade = finish;
    } else stop();
  }

  _stopAudio(fade) {
    const voice = this._voice;
    this._voice = null;
    this._hideAudioButton();
    this._releaseMedia(voice);
    this._stopBuffer(fade);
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
  play(id, { onEnd, music = false } = {}) {
    const clip = CLIPS[id];
    if (!clip) return false;
    if (this.active) this._finish(true, { silent: true });
    if (this.active) return true; // An onEnd callback started its own replacement.
    this._finishFade?.();
    this.clipId = id;
    this.clip = clip;
    this.t = 0;
    this.elapsed = 0;
    this._t0 = performance.now();
    this._clockAt = this._t0;
    this._clockElapsed = 0;
    this.total = clip.dur + clip.tail;
    this.onEnd = onEnd ?? null;
    this._sub = -1;
    this._bars.fill(0);
    this.active = true;
    this.keys = this._resolveKeys(clip);
    this._poseAt(0);
    this.game.radio?.cancel?.();   // a between-song drop never talks over a broadcast
    this.game.bgm?.setDuck?.(this.eq.bgmDuck);
    this._cue = music && clip.music ? { ...clip.music, at: clip.dur - clip.music.lyricAt, started: false, phase: 0, fixes: 0, fixAt: 0 } : null;
    if (this._cue) this.game.bgm?.prime?.(this._cue.track);
    this._startAudio(clip);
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
    this._stopAudio(!silent);
    // New Game always opens on the cue track: a skip before the drop starts it clean from the top at full volume;
    // a skip during the pre-roll keeps it rolling and just brings it up.
    const cue = this._cue;
    this._cue = null;
    if (cue && !cue.started) {
      this.game.bgm?.setDuck?.(1, 0.01);
      this.game.bgm?.playFirst?.(cue.track, skipped ? 0 : Math.max(0, this.t - cue.at));
    }
    this.game.bgm?.setDuck?.(1, cue ? 0.12 : 0.18);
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
    const now = performance.now();
    this.elapsed = (now - this._t0) / 1000;
    const wallMs = now - this._clockAt;
    this._clockAt = now;
    if (document.hidden || this._tickAudio(wallMs)) return;
    this._clockElapsed += wallMs / 1000;
    this.t += dt;
    // follow the audio clock when it is genuinely running (smooth correction, never a jump backwards in a stall)
    const at = this._audioPosition();
    if (Number.isFinite(at) && at >= 0 && at <= this.clip.dur) {
      const drift = at - this.t;
      if (drift > 0.08 || drift < -0.25) this.t += drift * Math.min(1, dt * 4);
    }
    // real-time floor: low frame rates (dt is clamped at 1/30) never stretch a cutscene past ~1.6x its length
    this.t = Math.max(this.t, this._clockElapsed / 1.6);
    this._tickCue();
    if (this.t >= this.total) {
      this.t = this.total;
      this._poseAt(this.total);
      this._finish(false);
      return;
    }
    this._poseAt(this.t);
    this._tickUi(dt);
  }

  /** DJ cue for the New Game drop: start on the pre-roll mark, ride the bed, swell on the last word, hold sync. */
  _tickCue() {
    const c = this._cue, bgm = this.game.bgm;
    if (!c || !bgm) return;
    // where the cued track should be right now: off the VO's own audio clock when it is playing (sample-accurate, no
    // frame lag), else the cutscene clock
    const at = this._audioPosition();
    const now = Number.isFinite(at) && at >= 0 && at <= this.clip.dur + 0.05 ? at : this.t;
    const rel = now - c.at;
    if (!c.started) {
      if (rel < 0) return;
      c.started = true;
      c.phase = 1;
      bgm.setDuck(0, 0.01);                            // in from silence...
      bgm.playFirst(c.track, rel);
      bgm.setDuck(c.bed, c.bedTau);                    // ...to a low bed under the voice
      c.fixAt = now + 0.6;
      return;
    }
    if (c.phase === 1 && now >= c.lift[0]) { c.phase = 2; bgm.setDuck(c.lift[1], c.lift[2]); }
    if (c.phase < 3 && now >= c.lastWord) { c.phase = 3; bgm.setDuck(1, c.swellTau); }
    // keep the first lyric on the post: re-seek if load latency / a stall pulled the track off the broadcast clock
    const pos = bgm.position;
    if (c.fixes < 4 && now >= c.fixAt && now < c.at + c.lyricAt - 0.6 && Number.isFinite(pos) && pos > 0.05 && !bgm.audio?.paused) {
      if (Math.abs(pos - rel) > CUE_FIX_TOL) {
        bgm.seek(rel + 0.02);
        c.fixes++;
        c.fixAt = now + 0.8;
      }
    }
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
