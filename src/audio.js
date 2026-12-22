// Procedural SFX (WebAudio, no samples). Shared noise buffers; idle voices fade out.
// Steady state: 1 looping noise + a handful of filters/gains; ≤6 spatial machine voices.
// Skate foley is layered filtered noise + short transients (no 8-bit beeps, no external assets).

const MAX_MACHINES = 6;
const AMB_VOL = 0.045;
const SEAM_SPACING = 8.0;
const BOARD_DUCK = 0.55;
const BOARD_DUCK_DUR = 0.18;
const WHEELBASE = 0.55;

function nowSafe(ctx) { return ctx?.currentTime ?? 0; }

// Dedupe & cancel prior scheduled ramps before scheduling a new setTargetAtTime.
// Uses cancelAndHoldAtTime (no stale main-thread param.value step clicks).
const _paramCache = new WeakMap();
function setTarget(param, value, t, tau, eps = 1e-4) {
  if (!param || !Number.isFinite(value)) return;
  const prev = _paramCache.get(param);
  if (prev !== undefined && Math.abs(prev - value) <= eps) return;
  _paramCache.set(param, value);
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else param.cancelScheduledValues(t);
  param.setTargetAtTime(value, t, tau);
}

export class Sfx {
  constructor() {
    this.ctx = null;
    this._enabled = true;
    this.volume = 1; // settings: master x effects volume (0..1)
    this._bgm = null;
    this._grindKind = 'rail';
    this._wallOn = false;
    this._lipOn = false;
    this._ambienceOn = false;
    this._ambT = 0;
    this._nextEvent = 2.5;
    this._machines = new Map();
    this._carve = 0;
    this._brakeAmt = 0;
    this._pushing = false;
    this._pushSurge = 0;
    this._seamDist = 0;
    this._seamNext = SEAM_SPACING;
    this._loopRoll = 0;
    this._loopGrind = 0;
    this._skate = null;
    this._lastMode = 'ground';
    this._lastSpeed = 0;
    this._airLaunchSpeed = 0;
    this._listenerUpSet = false;
    this._lastListener = { x: 0, y: 1.5, z: 0 };
  }

  bindBgm(bgm) { this._bgm = bgm; }

  // The game owns one context, even when a consumer needs it before SFX starts.
  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { this.ctx = new AC({ latencyHint: 'playback' }); }
      catch {
        try { this.ctx = new AC(); } catch { return null; }
      }
      this.ctx.addEventListener?.('statechange', () => {
        if (!this.ctx) return;
        if (this.ctx.state === 'running') this._bgm?.kick?.();
        else if (this.ctx.state === 'interrupted') console.warn('[GW audio] context interrupted');
      });
      this._initGraph();
    }
    return this.ctx;
  }

  init() {
    this.wake();
  }

  _initGraph() {
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this._enabled ? 0.5 * this.volume : 0;
    this.master.connect(c.destination);

    this.boardBus = c.createGain();
    this.boardBus.gain.value = 1;
    this.boardBus.connect(this.master);

    const sr = c.sampleRate;
    this.noise = this._buf(sr * 2, () => Math.random() * 2 - 1);
    let b = 0;
    this.brown = this._buf(sr * 2, () => { b = (b + (Math.random() * 2 - 1) * 0.02) * 0.98; return b * 4; });

    this._src = c.createBufferSource();
    this._src.buffer = this.noise;
    this._src.loop = true;
    try { this._src.start(); } catch { /* already started / closed */ }

    this.roll = this._tap(400, 0.7, 0, this.boardBus);
    this.grind = this._tap(2600, 6, 0, this.boardBus);
    this._wall = this._tap(1100, 1.1, 0, this.boardBus);
    this._lip = this._tap(2400, 8, 0, this.boardBus);
    this._carveTap = this._tap(1600, 2.4, 0, this.boardBus);
    this._brakeTap = this._tap(2100, 8, 0, this.boardBus);
    this._wheels = this._tap(1100, 4.2, 0, this.boardBus);

    this._split = c.createGain();
    this._split.gain.value = 1;
    this._src.connect(this._split);
    this._applyMaster();
  }

  get enabled() { return this._enabled; }
  set enabled(v) {
    this._enabled = !!v;
    this._applyMaster();
    if (!v) this._silenceLoops();
  }

  _applyMaster() {
    if (!this.ctx || !this.master) return;
    const t = nowSafe(this.ctx);
    setTarget(this.master.gain, this._enabled ? 0.5 * this.volume : 0, t, 0.04);
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    this._applyMaster();
  }

  _buf(len, fn) {
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = fn(i);
    return buf;
  }

  _tap(freq, q, gain, dest) {
    return this._tapFrom(this.noise, 'bandpass', freq, q, gain, this._src, dest);
  }

  _tapFrom(buffer, type, freq, q, gain, sharedSrc, dest) {
    const c = this.ctx;
    let src = sharedSrc;
    if (!src) {
      src = c.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      try { src.start(); } catch { /* */ }
    }
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.value = gain;
    if (sharedSrc) sharedSrc.connect(f);
    else src.connect(f);
    f.connect(g);
    g.connect(dest || this.master);
    return { src, f, g };
  }

  wake({ gesture = false } = {}) {
    const c = this.ensureContext();
    if (!c || c.state === 'running' || c.state === 'closed' || document.hidden) return c;
    this._resume(gesture);
    return c;
  }

  _resume(gesture = false) {
    const c = this.ctx;
    if (!c || (c.state !== 'suspended' && c.state !== 'interrupted') || document.hidden) return;
    // resume() can stay pending until activation. A gesture must make its own synchronous attempt.
    const now = performance.now();
    if (!gesture && now < (this._resumeAfter ?? 0)) return;
    this._resumeAfter = now + 750;
    const failed = (err) => {
      const reason = err?.name ?? String(err);
      if (this._lastResumeError === reason) return;
      this._lastResumeError = reason;
      console.warn('[GW audio] context resume failed', c.state, err);
    };
    try { c.resume().catch(failed); } catch (err) { failed(err); }
  }

  _live() { return this.master && this._enabled && this.ctx.state !== 'closed'; }

  _duck() { this._bgm?.duck?.(-6, 0.14, 0.55); }

  _duckBoard(level = BOARD_DUCK, dur = BOARD_DUCK_DUR) {
    if (!this.boardBus || !this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.boardBus.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else g.cancelScheduledValues(t);
    g.setTargetAtTime(level, t, 0.005);
    g.setTargetAtTime(1, t + dur, 0.045);
  }

  _burst(buffer, { type = 'bandpass', freq = 1000, q = 1, vol = 0.08, dur = 0.04, t, dest } = {}) {
    if (!this._live() || vol <= 0) return;
    const c = this.ctx;
    const at = t ?? c.currentTime;
    const src = c.createBufferSource();
    src.buffer = buffer;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(Math.max(20, freq), at);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, vol), at);
    g.gain.exponentialRampToValueAtTime(0.001, at + Math.max(0.008, dur));
    src.connect(f); f.connect(g); g.connect(dest || this.master);
    src.onended = () => { try { src.disconnect(); f.disconnect(); g.disconnect(); } catch { /* */ } };
    try { src.start(at); src.stop(at + dur + 0.03); } catch { /* */ }
  }

  _blip(freq, dur, type, vol, slide = 0, t, dest) {
    if (!this._live() || vol <= 0) return;
    const c = this.ctx;
    const at = t ?? c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, freq), at);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), at + dur);
    g.gain.setValueAtTime(Math.max(0.0001, vol), at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.connect(g); g.connect(dest || this.master);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch { /* */ } };
    try { o.start(at); o.stop(at + dur + 0.02); } catch { /* */ }
  }

  setEnabled(on) { this.enabled = on; }

  // ---------- loops (roll / grind / wall / lip / carve / brake / wheels) ----------
  grindStart(kind = 'rail') {
    this._grindKind = kind || 'rail';
    this._tuneGrind();
    this._grindClank();
  }

  _tuneGrind() {
    if (!this.ctx || !this.grind) return;
    const t = this.ctx.currentTime;
    const f = this.grind.f;
    const table = {
      rail: [2600, 6.2],
      ledge: [720, 1.15],
      coping: [1750, 4.4],
      pipe: [880, 9],
    };
    const [hz, q] = table[this._grindKind] || table.rail;
    setTarget(f.frequency, hz, t, 0.05, 0.5);
    setTarget(f.Q, q, t, 0.05, 0.01);
  }

  _grindClank() {
    if (!this._live()) return;
    const t = this.ctx.currentTime;
    const kind = this._grindKind;
    if (kind === 'ledge') {
      this._burst(this.noise, { type: 'bandpass', freq: 640 + Math.random() * 120, q: 1.3, vol: 0.14, dur: 0.032, t });
      this._burst(this.brown, { type: 'lowpass', freq: 420, q: 0.7, vol: 0.1, dur: 0.05, t });
      this._blip(190, 0.045, 'triangle', 0.08, -70, t);
    } else {
      const ring = kind === 'pipe' ? 1480 : kind === 'coping' ? 2100 : 2450;
      this._burst(this.noise, { type: 'highpass', freq: 2800, q: 0.8, vol: 0.08, dur: 0.016, t });
      this._blip(ring, 0.09, 'sine', 0.07, -ring * 0.22, t);
      this._blip(ring * 1.41, 0.055, 'triangle', 0.045, -200, t);
      this._blip(ring * 0.5, 0.04, 'square', 0.025, 0, t);
    }
  }

  wallride(on) {
    this._wallOn = !!on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    setTarget(this._wall.g.gain, this._live() && on ? 0.09 : 0, t, 0.04);
    if (on) {
      setTarget(this._wall.f.frequency, 950 + Math.random() * 200, t, 0.08, 1);
    }
  }

  lipStall(on) {
    this._lipOn = !!on;
    if (!this.ctx) return;
    setTarget(this._lip.g.gain, this._live() && on ? 0.06 : 0, this.ctx.currentTime, 0.05);
  }

  setLoops(rollAmt, grindAmt) {
    if (!this.ctx) return;
    this._resume();
    this._loopRoll = rollAmt;
    this._loopGrind = grindAmt;
    if (grindAmt > 0.01) this._tuneGrind();
    this._applySkateLoops();
  }

  /**
   * Per-frame skate foley: seams, carve, manuals, brake scrape, push, wobble, air whirr.
   * @param {{ mode: string, speed: number, steer?: number, manual?: boolean, braking?: boolean, pushing?: boolean, airTime?: number, grindKind?: string }} state
   * @param {number} dt
   */
  updateSkate(state, dt) {
    if (!this.ctx) return;
    this._resume();
    const st = state || {};
    const mode = st.mode || 'ground';
    const speed = st.speed || 0;
    const steer = st.steer || 0;
    const manual = !!st.manual;
    const braking = !!st.braking;
    const pushing = !!st.pushing;
    const airTime = st.airTime || 0;
    if (st.grindKind) this._grindKind = st.grindKind;
    this._skate = {
      mode, speed, steer, manual, braking, pushing, airTime,
      grindKind: this._grindKind,
    };

    const k = Math.min(1, Math.max(0.08, dt * 10));
    this._carve += (Math.abs(steer) - this._carve) * k;

    if (mode === 'air' && this._lastMode !== 'air') this._airLaunchSpeed = Math.max(this._lastSpeed, speed);
    if (mode !== 'air') this._airLaunchSpeed = 0;

    if (pushing && !this._pushing && mode === 'ground') {
      this._pushSurge = 1;
      this._shoeScuff();
    }
    this._pushing = pushing;
    this._pushSurge *= Math.exp(-Math.max(0, dt) * 7);
    const wantBrake = braking && speed > 1.2 && !manual && mode === 'ground';
    const brakeK = Math.min(1, Math.max(0, dt) * 8);
    this._brakeAmt += ((wantBrake ? 1 : 0) - this._brakeAmt) * brakeK;

    if (mode === 'ground' && speed > 0.8) {
      this._seamDist += speed * Math.max(0, dt);
      if (this._seamDist >= this._seamNext) {
        this._seamDist = 0;
        this._seamNext = SEAM_SPACING * (0.85 + Math.random() * 0.3);
        this._seamClick(1);
        if (!manual) {
          const delay = WHEELBASE / Math.max(1, speed);
          this._seamClick(0.85, this.ctx.currentTime + delay);
        }
      }
    } else if (mode !== 'ground') {
      this._seamDist = 0;
    }

    this._lastMode = mode;
    this._lastSpeed = speed;
    this._loopRoll = 0;
    this._loopGrind = 0;
    this._applySkateLoops();
  }

  _applySkateLoops() {
    if (!this.ctx || !this.roll) return;
    const t = this.ctx.currentTime;
    const on = this._enabled ? 1 : 0;
    const st = this._skate;
    const speed = st?.speed || 0;
    const mode = st?.mode;
    const derivedRoll = (mode === 'ground' || mode === 'drum') ? Math.min(1, speed / 15) : 0;
    const rollAmt = Math.max(this._loopRoll, derivedRoll);
    const grindAmt = Math.max(this._loopGrind, mode === 'grind' ? 1 : 0);

    let rollGain = on * rollAmt * 0.25;
    let rollHz = 250 + rollAmt * 500;

    if (st) {
      const carveAmt = this._carve * Math.min(1, speed / 10);
      rollGain *= 1 + carveAmt * 0.22;
      rollHz += carveAmt * 420;
      if (st.manual && mode === 'ground') {
        rollGain *= 0.7;
        rollHz *= 0.6;
      }
      rollHz *= 1 + this._pushSurge * 0.2;
      if (mode === 'ground' && speed > 10) {
        const wob = Math.min(1, (speed - 10) / 8);
        rollHz += Math.sin(t * (16 + speed * 0.35)) * wob * 48;
      }
    }

    setTarget(this.roll.g.gain, rollGain, t, 0.05, 0.001);
    setTarget(this.roll.f.frequency, Math.max(80, rollHz), t, 0.1, 2);

    const grindVol = this._grindKind === 'ledge' ? 0.22 : this._grindKind === 'pipe' ? 0.14 : 0.18;
    setTarget(this.grind.g.gain, on * grindAmt * grindVol, t, 0.03, 0.001);
    setTarget(this._wall.g.gain, on && this._wallOn ? 0.09 : 0, t, 0.04, 0.001);
    setTarget(this._lip.g.gain, on && this._lipOn ? 0.06 : 0, t, 0.05, 0.001);

    if (!this._carveTap) return;

    const carveHiss = st && mode === 'ground'
      ? on * this._carve * Math.min(1, speed / 11) * Math.min(1, rollAmt * 1.4) * 0.045
      : 0;
    setTarget(this._carveTap.g.gain, carveHiss, t, 0.08, 0.001);
    setTarget(this._carveTap.f.frequency, 1600, t, 0.12, 1);

    const brakeHz = 1800 + Math.min(1, speed / 14) * 600;
    setTarget(this._brakeTap.f.frequency, brakeHz, t, 0.06, 5);
    setTarget(this._brakeTap.f.Q, 6 + Math.min(6, speed * 0.2), t, 0.08, 0.1);
    setTarget(this._brakeTap.g.gain, on * this._brakeAmt * 0.09 * Math.min(1, speed / 9), t, 0.06, 0.001);

    let wheelsGain = 0;
    let wheelsHz = 1100;
    if (st && mode === 'air' && (st.airTime || 0) > 0.15 && this._airLaunchSpeed > 1.5) {
      const hang = (st.airTime || 0) - 0.15;
      const fadeIn = Math.min(1, hang / 0.1);
      const decay = Math.max(0, 1 - hang / 1.2);
      wheelsGain = on * 0.03 * fadeIn * decay * Math.min(1, this._airLaunchSpeed / 13);
      wheelsHz = 900 + 400 * decay;
    } else if (st && mode === 'ground' && speed > 10) {
      const wob = Math.min(1, (speed - 10) / 8);
      wheelsGain = on * 0.016 * wob;
      wheelsHz = 1180 + Math.sin(t * 13.5) * 90 * wob;
    }
    const wheelTau = (st && mode === 'air') ? 0.08 : 0.03;
    setTarget(this._wheels.g.gain, wheelsGain, t, wheelTau, 0.001);
    setTarget(this._wheels.f.frequency, wheelsHz, t, 0.1, 4);
  }

  _seamClick(gainMul = 1, when) {
    if (!this._live()) return;
    const t = when ?? this.ctx.currentTime;
    const hz = 2000 + Math.random() * 500;
    this._burst(this.noise, { type: 'bandpass', freq: hz, q: 10, vol: 0.075 * gainMul, dur: 0.016, t });
    this._blip(320, 0.032, 'triangle', 0.065 * gainMul, -140, t);
  }

  _shoeScuff() {
    if (!this._live()) return;
    const t = this.ctx.currentTime;
    this._burst(this.noise, { type: 'highpass', freq: 1400, q: 0.7, vol: 0.055, dur: 0.04, t });
    this._blip(170, 0.05, 'sine', 0.04, -40, t);
  }

  _silenceLoops() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const n of [this.roll, this.grind, this._wall, this._lip, this._carveTap, this._brakeTap, this._wheels, this._wind, this._traffic]) {
      setTarget(n?.g.gain, 0, t, 0.04);
    }
    for (const v of this._machines.values()) setTarget(v.g.gain, 0, t, 0.05);
    setTarget(this._rain?.bed.gain, 0, t, 0.05);
    setTarget(this._rain?.patter.gain, 0, t, 0.05);
    setTarget(this._train?.g.gain, 0, t, 0.05);
  }

  // ---------- ambience ----------
  startAmbience() {
    this.init();
    if (!this.ctx) return;
    this._ambienceOn = true;
    if (!this._wind && this.ctx) {
      const brownSrc = this.ctx.createBufferSource();
      brownSrc.buffer = this.brown;
      brownSrc.loop = true;
      try { brownSrc.start(); } catch { /* */ }
      this._wind = this._tapFrom(this.brown, 'lowpass', 380, 0.7, 0, brownSrc);
      this._traffic = this._tapFrom(this.brown, 'lowpass', 90, 0.6, 0, brownSrc);
    }
    this._setAmb(true);
  }

  stopAmbience() {
    this._ambienceOn = false;
    this._setAmb(false);
  }

  _setAmb(on) {
    if (!this.ctx || !this._wind) return;
    const t = this.ctx.currentTime;
    const v = on && this._enabled ? 1 : 0;
    setTarget(this._wind.g.gain, v * AMB_VOL, t, 0.4);
    setTarget(this._traffic.g.gain, v * AMB_VOL * 0.7, t, 0.5);
  }

  updateAmbience(dt, listener) {
    if (!this.ctx || !this._ambienceOn || !this._wind) return;
    this._resume();
    if (listener) this._listen(listener, listener.yaw ?? 0);
    this._ambT += dt;
    const t = this.ctx.currentTime;
    const gust = 0.55 + 0.45 * Math.sin(this._ambT * 0.17) * Math.sin(this._ambT * 0.07);
    setTarget(this._wind.f.frequency, 220 + gust * 520, t, 0.6, 4);
    setTarget(this._wind.g.gain, this._enabled ? AMB_VOL * (0.7 + gust * 0.5) : 0, t, 0.4, 0.001);
    setTarget(this._traffic.g.gain, this._enabled ? AMB_VOL * 0.55 : 0, t, 0.5, 0.001);

    this._nextEvent -= dt;
    if (this._nextEvent <= 0 && this._enabled) {
      this._ambEvent();
      this._nextEvent = 4 + Math.random() * 9;
    }
  }

  _ambEvent() {
    const r = Math.random();
    if (r < 0.28) this._horn();
    else if (r < 0.5) this._creak();
    else if (r < 0.72) this._drip();
    else if (r < 0.88) this._flutter();
    else this._rumble();
  }

  _horn() {
    this.tone(168, 0.9, 'sine', 0.035, -18);
    setTimeout(() => this.tone(148, 1.1, 'sine', 0.03, -12), 180);
  }
  _creak() {
    this.tone(210 + Math.random() * 80, 0.35, 'sawtooth', 0.025, -90);
  }
  _drip() {
    this.tone(1400 + Math.random() * 400, 0.06, 'sine', 0.04, -400);
  }
  _flutter() {
    this.tone(900, 0.08, 'square', 0.02, 400);
    this.tone(1200, 0.12, 'triangle', 0.018, -600);
  }
  _rumble() {
    this.tone(55, 1.4, 'sine', 0.04, -15);
  }

  // ---------- spatial machines ----------
  _listen(pos, yaw = 0) {
    const L = this.ctx.listener;
    const x = pos.x ?? 0, y = pos.y ?? 1.5, z = pos.z ?? 0;
    this._lastListener.x = x; this._lastListener.y = y; this._lastListener.z = z;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    try {
      // Plain .value writes keep AudioListener on Chromium's cheap k-rate path (no per-sample a-rate panning).
      if (L.positionX) {
        L.positionX.value = x;
        L.positionY.value = y;
        L.positionZ.value = z;
        L.forwardX.value = fx;
        L.forwardY.value = 0;
        L.forwardZ.value = fz;
        if (!this._listenerUpSet) {
          this._listenerUpSet = true;
          L.upX.value = 0;
          L.upY.value = 1;
          L.upZ.value = 0;
        }
      } else {
        L.setPosition(x, y, z);
        L.setOrientation(fx, 0, fz, 0, 1, 0);
      }
    } catch { /* old webkit */ }
  }

  _posOf(p) {
    const m = p.mesh?.position || p.label?.sprite?.position;
    if (m) return m;
    return null;
  }

  _voice() {
    const c = this.ctx;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 200;
    f.Q.value = 1;
    const panner = c.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 10;
    panner.maxDistance = 70;
    panner.rolloffFactor = 1.15;
    const g = c.createGain();
    g.gain.value = 0;
    this._split.connect(f);
    f.connect(panner);
    panner.connect(g);
    g.connect(this.master);
    return { f, panner, g, id: null, kind: null };
  }

  _tuneMachine(v, kind, t) {
    const spec = {
      smelter: ['lowpass', 280, 0.8, 0.11],
      press: ['bandpass', 140, 2.2, 0.1],
      mill: ['bandpass', 2100, 7, 0.07],
      foundry: ['lowpass', 190, 0.7, 0.12],
      drawer: ['bandpass', 640, 2.4, 0.06],
      lathe: ['bandpass', 3200, 9, 0.055],
      winder: ['bandpass', 480, 1.3, 0.07],
      assembler: ['bandpass', 900, 1.6, 0.08],
    }[kind] || ['bandpass', 400, 1, 0.06];
    const [type, hz, q, vol] = spec;
    v.f.type = type;
    _paramCache.delete(v.f.frequency);
    _paramCache.delete(v.f.Q);
    setTarget(v.f.frequency, hz, t, 0.08, 1);
    setTarget(v.f.Q, q, t, 0.08, 0.01);
    v.baseVol = vol;
  }

  _panTo(panner, pos) {
    try {
      // Plain .value writes keep PannerNode k-rate (avoids per-sample a-rate panning cost).
      if (panner.positionX) {
        panner.positionX.value = pos.x;
        panner.positionY.value = pos.y ?? 1.2;
        panner.positionZ.value = pos.z;
      } else panner.setPosition(pos.x, pos.y ?? 1.2, pos.z);
    } catch { /* */ }
  }

  updateWorld(world, listenerPos, listenerYaw, dt) {
    if (!this.ctx) return;
    this._resume();
    if (listenerPos) this._listen(listenerPos, listenerYaw ?? 0);
    const t = this.ctx.currentTime;
    const lx = listenerPos?.x ?? 0, ly = listenerPos?.y ?? 1.5, lz = listenerPos?.z ?? 0;
    if (!this._enabled) {
      for (const v of this._machines.values()) setTarget(v.g.gain, 0, t, 0.05);
      return;
    }
    const ranked = [];
    for (const p of world?.machinePieces || []) {
      const m = p.machine;
      if (!m || m.kind === 'ship' || !m.busy) continue;
      const pos = this._posOf(p);
      if (!pos) continue;
      const dist = Math.hypot(pos.x - lx, (pos.y ?? 0) - ly, pos.z - lz);
      ranked.push({ p, pos, kind: m.kind, dist, progress: m.progress || 0 });
    }
    ranked.sort((a, b) => a.dist - b.dist);
    const keep = ranked.slice(0, MAX_MACHINES);
    const keepIds = new Set(keep.map((k) => k.p.id));

    const idle = [];
    for (const [id, v] of [...this._machines]) {
      if (!keepIds.has(id)) {
        setTarget(v.g.gain, 0, t, 0.08);
        v.id = null;
        this._machines.delete(id);
        idle.push(v);
      }
    }

    for (const item of keep) {
      let v = this._machines.get(item.p.id);
      if (!v) {
        v = idle.pop() || (this._machines.size + idle.length < MAX_MACHINES ? this._voice() : idle.shift());
        if (!v) continue;
        this._machines.set(item.p.id, v);
        v.id = item.p.id;
        this._tuneMachine(v, item.kind, t);
        v.kind = item.kind;
      } else if (v.kind !== item.kind) {
        this._tuneMachine(v, item.kind, t);
        v.kind = item.kind;
      }
      this._panTo(v.panner, item.pos, t);
      let vol = v.baseVol || 0.08;
      if (item.kind === 'press') {
        const thump = (item.progress * 6 + t * 1.7) % 1;
        vol *= thump < 0.12 ? 1.4 : 0.22;
      } else if (item.kind === 'assembler') {
        const hiss = (t * 2.2) % 1;
        vol *= hiss < 0.18 ? 1.2 : 0.35;
      } else if (item.kind === 'foundry') {
        vol *= 0.85 + 0.2 * Math.sin(t * 11);
      }
      const near = Math.max(0.25, 1 - item.dist / 80);
      setTarget(v.g.gain, vol * near, t, 0.06, 0.002);
    }
    void dt;
  }

  craft(kind, pos) {
    if (!this._live()) return;
    if (pos) {
      const L = this._lastListener;
      const dist = Math.hypot((pos.x ?? 0) - L.x, (pos.y ?? 1) - L.y, (pos.z ?? 0) - L.z);
      if (dist > 75) return;
    }
    this._resume();
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    const panner = c.createPanner();
    panner.panningModel = 'equalpower';
    panner.refDistance = 8;
    const px = pos?.x ?? 0, py = pos?.y ?? 1, pz = pos?.z ?? 0;
    try {
      if (panner.positionX) {
        panner.positionX.setValueAtTime(px, t);
        panner.positionY.setValueAtTime(py, t);
        panner.positionZ.setValueAtTime(pz, t);
      } else panner.setPosition(px, py, pz);
    } catch { /* */ }
    const hz = { smelter: 520, press: 180, mill: 880, foundry: 240, drawer: 640, lathe: 1100, winder: 400, assembler: 330 }[kind] || 440;
    o.type = 'triangle';
    o.frequency.setValueAtTime(hz, t);
    o.frequency.exponentialRampToValueAtTime(hz * 1.35, t + 0.08);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g); g.connect(panner); panner.connect(this.master);
    o.onended = () => { try { o.disconnect(); g.disconnect(); panner.disconnect(); } catch { /* */ } };
    try { o.start(t); o.stop(t + 0.25); } catch { /* */ }
    this.tone(hz * 0.5, 0.07, 'square', 0.04);
    this.tone(96, 0.1, 'sine', 0.07, -38); // mechanical clunk as the item lands on the side Output Bay
  }

  /** Output Bay pickup: quick rising two-note blip. */
  pickup() {
    if (!this._live?.()) return;
    this.tone(660, 0.05, 'triangle', 0.06, 220);
    setTimeout(() => this.tone(990, 0.06, 'triangle', 0.05, 160), 55);
  }

  // ---------- one-shots ----------
  tone(freq, dur = 0.1, type = 'square', vol = 0.15, slide = 0) {
    if (!this.ctx || !this._enabled) return;
    this._resume();
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(Math.max(20, freq), t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch { /* */ } };
    try { o.start(t); o.stop(t + dur + 0.02); } catch { /* */ }
  }

  pop(ch = 0.5) {
    if (!this._live()) return;
    this._resume();
    const k = Math.max(0, Math.min(1, ch));
    const t = this.ctx.currentTime;
    this._burst(this.noise, { type: 'highpass', freq: 1800, q: 0.9, vol: 0.11 * (0.45 + k), dur: 0.022, t });
    this._blip(240, 0.07 + k * 0.03, 'triangle', 0.22 + k * 0.14, -130, t);
    this._blip(110 + k * 20, 0.05, 'sine', 0.08 + k * 0.05, -30, t);
  }

  land(impact = 0.5) {
    if (!this._live()) return;
    this._resume();
    const k = Math.max(0, Math.min(1, impact));
    const t = this.ctx.currentTime;
    this._blip(110, 0.11 + k * 0.05, 'sine', 0.28 + k * 0.18, -65, t);
    this._burst(this.brown, { type: 'lowpass', freq: 280 + k * 80, q: 0.65, vol: 0.16 + k * 0.12, dur: 0.07 + k * 0.04, t });
    this._burst(this.noise, { type: 'lowpass', freq: 380, q: 0.8, vol: 0.08 + k * 0.06, dur: 0.045, t });
    if (k > 0.35) {
      this._duckBoard(BOARD_DUCK, BOARD_DUCK_DUR);
      this._burst(this.noise, { type: 'bandpass', freq: 3200, q: 14, vol: 0.055 * k, dur: 0.022, t: t + 0.015 });
      this._burst(this.noise, { type: 'bandpass', freq: 4800, q: 16, vol: 0.04 * k, dur: 0.018, t: t + 0.018 });
      this._blip(2100, 0.03, 'square', 0.02 * k, 400, t + 0.015);
    }
  }

  bail() {
    if (!this._live()) return;
    this._resume();
    const t = this.ctx.currentTime;
    this._blip(78, 0.16, 'sine', 0.28, -30, t);
    this._burst(this.brown, { type: 'lowpass', freq: 160, q: 0.6, vol: 0.14, dur: 0.12, t });
    const hits = [
      { at: 0.04, wood: 210, metal: 2650, vol: 0.12 },
      { at: 0.11, wood: 160, metal: 1980, vol: 0.09 },
      { at: 0.2, wood: 120, metal: 1420, vol: 0.06 },
    ];
    for (const h of hits) {
      this._blip(h.wood, 0.055, 'triangle', h.vol, -80, t + h.at);
      this._burst(this.noise, { type: 'bandpass', freq: h.metal, q: 8, vol: h.vol * 0.55, dur: 0.028, t: t + h.at });
    }
  }

  bump() { this.tone(70, 0.1, 'sine', 0.3); }

  trick(n = 0) {
    if (!this._live()) return;
    this._resume();
    const t = this.ctx.currentTime;
    const penta = [0, 2, 4, 7, 9, 12, 14];
    const deg = penta[((n % penta.length) + penta.length) % penta.length];
    const base = 392 * Math.pow(2, deg / 12);
    this._blip(base, 0.09, 'triangle', 0.07, -base * 0.06, t);
    this._blip(base * 1.25, 0.07, 'sine', 0.045, 0, t);
    this._blip(base * 1.5, 0.12, 'sine', 0.038, -base * 0.04, t);
    this._blip(base * 1.875, 0.16, 'sine', 0.022, 0, t);
    this._burst(this.noise, { type: 'bandpass', freq: base * 2.2, q: 6, vol: 0.018, dur: 0.03, t });
  }

  chime(i = 0) { const base = [523, 659, 784, 1046][i % 4]; this.tone(base, 0.15, 'triangle', 0.12); this.tone(base * 1.5, 0.2, 'sine', 0.06); }
  ship() { this.tone(784, 0.08, 'square', 0.07); setTimeout(() => this.tone(1175, 0.12, 'square', 0.07), 70); this._duck(); }
  rec() { this.tone(1200, 0.08, 'sine', 0.15); }
  goal() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, 'triangle', 0.12), i * 90)); this._duck(); }
  click() { this.tone(1400, 0.03, 'square', 0.05); }
  plant() { this.tone(110, 0.09, 'triangle', 0.28, -50); this.tone(420, 0.05, 'square', 0.08); }

  zoneUnlock() {
    this._duck();
    this.tone(70, 0.35, 'sawtooth', 0.22, -40);
    this.tone(180, 0.25, 'square', 0.1, -80);
    setTimeout(() => { this.tone(140, 0.4, 'sawtooth', 0.16, -100); this.tone(90, 0.5, 'sine', 0.12); }, 120);
    setTimeout(() => {
      this.tone(520, 0.08, 'square', 0.07);
      this.tone(660, 0.1, 'triangle', 0.06);
      this.tone(390, 0.12, 'square', 0.05);
    }, 280);
  }

  contract() {
    this._duck();
    this.tone(90, 0.08, 'sine', 0.28);
    this.tone(140, 0.06, 'triangle', 0.12);
    setTimeout(() => { this.tone(392, 0.1, 'square', 0.08); }, 70);
    setTimeout(() => { this.tone(523, 0.12, 'square', 0.08); }, 140);
    setTimeout(() => { this.tone(659, 0.16, 'triangle', 0.09); }, 210);
  }

  special() {
    this._duck();
    this.tone(180, 0.22, 'sawtooth', 0.1, 420);
    this.tone(90, 0.3, 'sine', 0.12, 80);
    this.tone(700, 0.18, 'triangle', 0.07, 500);
  }

  /** Spatial freight rumble + optional horn. Pass `null` to silence. */
  setTrain(pos, { horn = false } = {}) {
    if (!this._train && !pos) return;
    this.init();
    if (!this.ctx) return;
    this._resume();
    if (!this._train) {
      const c = this.ctx;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 85;
      f.Q.value = 0.7;
      const panner = c.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = 22;
      panner.maxDistance = 200;
      panner.rolloffFactor = 0.95;
      const g = c.createGain();
      g.gain.value = 0;
      this._split.connect(f);
      f.connect(panner);
      panner.connect(g);
      g.connect(this.master);
      this._train = { f, panner, g };
    }
    const t = this.ctx.currentTime;
    if (!pos || !this._enabled) {
      setTarget(this._train.g.gain, 0, t, 0.12);
      return;
    }
    this._panTo(this._train.panner, { x: pos.x, y: pos.y ?? 3, z: pos.z }, t);
    setTarget(this._train.g.gain, 0.16, t, 0.08);
    if (horn) this._trainHorn();
  }

  _trainHorn() {
    if (!this._live() || !this._train) return;
    const c = this.ctx, t = c.currentTime;
    const blast = (freq, delay, dur) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t + delay);
      o.frequency.linearRampToValueAtTime(freq - 14, t + delay + dur);
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(0.09, t + delay + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
      o.connect(g); g.connect(this._train.panner);
      o.onended = () => { try { o.disconnect(); g.disconnect(); } catch { /* */ } };
      try { o.start(t + delay); o.stop(t + delay + dur + 0.02); } catch { /* */ }
    };
    blast(172, 0, 0.85);
    blast(148, 0.12, 1.05);
    blast(128, 0.55, 0.7);
  }

  /**
   * 0..1 rain ambience: a warm, soft low/mid bed plus a quiet droplet patter.
   * No raw >2 kHz white-noise hiss — the bed is brown-ish noise shaped by a
   * lowpass→bandpass, and the patter is a pre-baked loop of tiny decaying
   * droplet "tocks" rolled off well below the harsh band.
   */
  setRain(amt = 0) {
    const a = Math.max(0, Math.min(1, amt));
    if (!this._rain && a <= 0) return;
    this.init();
    if (!this.ctx) return;
    this._resume();
    if (!this._rain) this._rain = this._buildRain();
    const on = this._enabled && a > 0;
    const t = this.ctx.currentTime;
    // Peak ~0.045 (bed) + ~0.03 (patter) → a comfortable, subtle wash.
    setTarget(this._rain.bed.gain, on ? a * 0.045 : 0, t, 0.6, 0.0005);
    setTarget(this._rain.patter.gain, on ? a * 0.03 : 0, t, 0.6, 0.0005);
    this._rainAmt = a;
  }

  _buildRain() {
    const c = this.ctx;
    const sr = c.sampleRate;
    // Pink-ish bed: Paul Kellet's economy pink filter over white noise.
    let b0 = 0, b1 = 0, b2 = 0;
    const pink = this._buf(sr * 3, () => {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.0990460;
      b1 = 0.96300 * b1 + w * 0.2965164;
      b2 = 0.57000 * b2 + w * 1.0526913;
      return (b0 + b1 + b2 + w * 0.1848) * 0.22;
    });
    const bedSrc = c.createBufferSource();
    bedSrc.buffer = pink; bedSrc.loop = true;
    try { bedSrc.start(); } catch { /* */ }
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1050; lp.Q.value = 0.5;
    const bp = c.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 650; bp.Q.value = 0.8; bp.gain.value = 4;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 140; hp.Q.value = 0.5;
    const bed = c.createGain(); bed.gain.value = 0;
    bedSrc.connect(hp); hp.connect(lp); lp.connect(bp); bp.connect(bed); bed.connect(this.master);

    // Droplet patter: sparse, randomly pitched soft decaying ticks (0.4–1.5 kHz)
    // baked into a 4 s loop, then gently lowpassed so nothing is sharp.
    const len = sr * 4;
    const drops = new Float32Array(len);
    const count = 260;
    for (let k = 0; k < count; k++) {
      const at = Math.floor(Math.random() * len);
      const hz = 420 + Math.random() * 1100;
      const amp = 0.15 + Math.random() * 0.35;
      const dec = 0.006 + Math.random() * 0.014;
      const n = Math.floor(dec * sr * 5);
      for (let i = 0; i < n; i++) {
        const tt = i / sr;
        const j = (at + i) % len;
        drops[j] += amp * Math.sin(2 * Math.PI * hz * tt) * Math.exp(-tt / dec) * Math.min(1, i / (sr * 0.0012));
      }
    }
    const dropBuf = c.createBuffer(1, len, sr);
    dropBuf.getChannelData(0).set(drops);
    const dropSrc = c.createBufferSource();
    dropSrc.buffer = dropBuf; dropSrc.loop = true;
    try { dropSrc.start(); } catch { /* */ }
    const dlp = c.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 1600; dlp.Q.value = 0.4;
    const patter = c.createGain(); patter.gain.value = 0;
    dropSrc.connect(dlp); dlp.connect(patter); patter.connect(this.master);
    return { bed, patter, srcs: [bedSrc, dropSrc] };
  }

  /** Crisp arcade "plop/chime" when a flying sticker lands in the bag, trick meter, or CRED chip. */
  stickerCollect(kind = 'bag') {
    if (!this._live()) return;
    if (kind === 'bag') {
      this.tone(520, 0.055, 'triangle', 0.09);
      setTimeout(() => this.tone(780, 0.075, 'sine', 0.08), 35);
    } else if (kind === 'energy') {
      this.tone(660, 0.05, 'triangle', 0.085);
      setTimeout(() => this.tone(990, 0.07, 'triangle', 0.075), 32);
    } else {
      this.tone(880, 0.05, 'triangle', 0.08);
      setTimeout(() => this.tone(1320, 0.08, 'sine', 0.075), 36);
    }
  }

  cred(n = 1) {
    const hits = Math.max(1, Math.min(5, Math.round(Math.log2(1 + Math.abs(n)))));
    for (let i = 0; i < hits; i++) {
      setTimeout(() => {
        this.tone(880 + i * 40, 0.05, 'square', 0.06);
        this.tone(1320 + i * 30, 0.08, 'triangle', 0.05);
      }, i * 55);
    }
    if (n > 8) this._duck();
  }
}
