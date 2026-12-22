// Playlist rotation via Web Audio (fetch -> decodeAudioData -> AudioBufferSourceNode),
// routed through one persistent BiquadFilter -> GainNode chain for ducking and pause/shop muffle.
//
// Using AudioBufferSourceNode instead of HTMLAudioElement + MediaElementAudioSourceNode avoids
// Chromium's media-element pull-buffer sputtering, WebMediaPlayer load() dropouts, and separate
// media clock domain. Decoded tracks are kept in a small LRU cache (MAX_CACHED = 3) to bound RAM.
//
// The whole track list is shuffled up front, then played straight through in that order. Each time
// the playlist wraps, it is reshuffled, avoiding starting the new pass on the same track.
//
// New Game: `arm()` holds the music silent while The Automator's intro plays, `prime()` pre-decodes
// the cue track, and `playFirst()` drops it (DJ-timed by the broadcast) before normal rotation.

const MAX_CACHED = 3;
const ERROR_RETRY_MS = 800;

function cancelHold(param, t) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else param.cancelScheduledValues(t);
}

export class Bgm {
  constructor(filenames, { volume = 0.42, sfx = null } = {}) {
    this.tracks = filenames;
    this.volume = volume;
    this.baseVolume = volume;
    this.playlist = [];
    this.idx = 0;
    this.lastTrack = null;
    this._currentTrack = null;
    this._currentBuf = null;
    this._source = null;
    this._startedAt = 0;       // ctx.currentTime corresponding to track position 0
    this._pauseOffset = 0;     // s into track when paused or awaiting context resume
    this._loadToken = 0;       // incremented on every playIndex/detach to drop stale async loads
    this._cache = new Map();   // track -> AudioBuffer (LRU order: oldest first)
    this._inflight = new Map();// track -> Promise<AudioBuffer>
    this._retryTimer = 0;
    this._retries = 0;
    this.active = false;
    this._held = false;
    this.muted = false;
    this.muffled = false;
    this.duckMult = 1;         // long-form duck (radio broadcasts): multiplies the target volume
    this.sfx = sfx;
    this.filter = null;
    this.duckGain = null;
    this._graphCtx = null;
    this.onTrack = null;       // (filename) => void, fired whenever a new track starts
    this.onSongChange = null;  // (finishedFilename) => void, fired when a track ends and the next starts
  }

  /** Fisher-Yates shuffle of the track list, optionally not starting on `avoid`. */
  _shuffle(avoid = null) {
    const out = this.tracks.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    if (avoid && out.length > 1 && out[0] === avoid) {
      const j = 1 + Math.floor(Math.random() * (out.length - 1));
      [out[0], out[j]] = [out[j], out[0]];
    }
    return out;
  }

  url(name) {
    return `/music/${encodeURIComponent(name)}`;
  }

  get ctx() { return this.sfx?.ctx ?? null; }

  _clearRetry() {
    if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = 0; }
  }

  _ensureGraph() {
    const ctx = this.sfx?.ensureContext();
    if (!ctx || ctx.state === 'closed') return false;
    if (this.filter && this.duckGain && this._graphCtx === ctx) return true;
    try {
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = this.muffled ? 720 : 18000;
      this.filter.Q.value = 0.7;
      this.duckGain = ctx.createGain();
      this.duckGain.gain.value = this._targetVol();
      this.filter.connect(this.duckGain);
      this.duckGain.connect(ctx.destination);
      this._graphCtx = ctx;
      return true;
    } catch {
      this.filter = this.duckGain = this._graphCtx = null;
      return false;
    }
  }

  _targetVol() {
    return this.muted ? 0 : this.volume * this.duckMult;
  }

  _touchCache(track, buf) {
    this._cache.delete(track);
    this._cache.set(track, buf);
    while (this._cache.size > MAX_CACHED) {
      const oldest = this._cache.keys().next().value;
      if (oldest === this._currentTrack) break;
      this._cache.delete(oldest);
    }
  }

  _loadBuffer(track) {
    const cached = this._cache.get(track);
    if (cached) {
      this._touchCache(track, cached);
      return Promise.resolve(cached);
    }
    let pending = this._inflight.get(track);
    if (pending) return pending;
    const ctx = this.sfx?.ensureContext();
    if (!ctx || ctx.state === 'closed') return Promise.reject(new Error('no usable audio context'));
    pending = fetch(this.url(track))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((data) => new Promise((resolve, reject) => {
        const p = ctx.decodeAudioData(data, resolve, (err) => reject(err || new Error('decodeAudioData failed')));
        p?.then(resolve, reject);
      }))
      .then((buf) => {
        if (!(buf?.duration > 0)) throw new Error('empty decoded buffer');
        this._touchCache(track, buf);
        return buf;
      })
      .finally(() => {
        if (this._inflight.get(track) === pending) this._inflight.delete(track);
      });
    this._inflight.set(track, pending);
    return pending;
  }

  _stopSource() {
    const s = this._source;
    this._source = null;
    if (!s) return;
    s.onended = null;
    try { s.stop(); } catch { /* already stopped */ }
    try { s.disconnect(); } catch { /* */ }
  }

  _startSource(buf, offset = 0) {
    if (!this.active || this._held || !buf || !this._ensureGraph()) return false;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') {
      this._pauseOffset = Math.max(0, offset);
      return false;
    }
    const clamped = Math.max(0, offset);
    if (clamped >= buf.duration - 0.02) {
      this.advance();
      return true;
    }
    this._stopSource();
    try {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.connect(this.filter);
      const track = this._currentTrack;
      s.onended = () => {
        if (this._source !== s) return;
        this._source = null;
        try { s.disconnect(); } catch { /* */ }
        if (this.active && !this._held && this._currentTrack === track) this.advance();
      };
      this._source = s;
      this._startedAt = ctx.currentTime - clamped;
      this._pauseOffset = clamped;
      s.start(0, clamped);
      return true;
    } catch (err) {
      console.warn('[GW music] buffer start failed', this._currentTrack, err);
      this._stopSource();
      return false;
    }
  }

  /**
   * Smoothly hold the music at `mult` x its volume (e.g. 0.22 while The Automator is on air) until
   * called again with 1. `tau` is the WebAudio time constant (~3 tau to settle).
   */
  setDuck(mult = 1, tau = 0.18) {
    this.duckMult = Math.max(0, Math.min(1, Number.isFinite(mult) ? mult : 1));
    if (this.duckGain && this.ctx) {
      const g = this.duckGain.gain;
      const t = this.ctx.currentTime;
      cancelHold(g, t);
      g.setTargetAtTime(this._targetVol(), t, tau);
    }
  }

  /**
   * New Game: go live with no track yet (the intro broadcast cues the first one). Call from the New Game gesture so the
   * routing context is created/resumed while the page has activation. Anything already playing is cut.
   */
  arm() {
    if (!this.tracks.length) return;
    this.active = true;
    this._held = false;
    this.detach();
    this.playlist = [];
    this.idx = 0;
    this.sfx?.wake();
    this._ensureGraph();
  }

  /** Pre-decode `track` into the LRU cache so a later playFirst(track) starts with zero latency. */
  prime(track) {
    if (!track || this._cache.has(track) || this._inflight.has(track)) return;
    if (!this._ensureGraph()) return;
    this._loadBuffer(track).catch(() => { /* playFirst will retry */ });
  }

  /**
   * Play `track` now (from `offset` s), then carry on into a shuffled rotation of every other track (the first pass
   * never repeats it; later passes reshuffle as usual).
   */
  playFirst(track, offset = 0) {
    if (!this.tracks.includes(track)) { this.start(); return; }
    this.active = true;
    this._held = false;
    this.playlist = [track, ...this._shuffle().filter((t) => t !== track)];
    this.idx = 0;
    this.playIndex(track, offset);
  }

  /** Seconds into the current track (NaN if nothing is playing). */
  get position() {
    if (!this._currentTrack || !this._currentBuf) return NaN;
    if (this._source && this.ctx?.state === 'running') {
      return Math.max(0, this.ctx.currentTime - this._startedAt);
    }
    return this._held ? NaN : this._pauseOffset;
  }

  /** Re-cue the current track (drift correction for DJ-timed cues). */
  seek(sec) {
    if (!this._currentTrack || !this._currentBuf || !Number.isFinite(sec)) return;
    const clamped = Math.max(0, Math.min(this._currentBuf.duration - 0.05, sec));
    this._pauseOffset = clamped;
    if (this._source && !this._held && this.ctx?.state === 'running') {
      this._startSource(this._currentBuf, clamped);
    }
  }

  start() {
    if (!this.tracks.length) return;
    this.active = true;
    this._held = false;
    this.playlist = this._shuffle(this.lastTrack);
    this.idx = 0;
    this.playIndex(this.playlist[this.idx]);
  }

  stop() {
    this.active = false;
    this.detach();
  }

  advance() {
    if (!this.active) return;
    this.lastTrack = this.playlist[this.idx];
    this.idx += 1;
    if (this.idx >= this.playlist.length) {
      this.playlist = this._shuffle(this.lastTrack);
      this.idx = 0;
    }
    this.playIndex(this.playlist[this.idx]);
    try { this.onSongChange?.(this.lastTrack); } catch { /* radio drops must never break playback */ }
  }

  playIndex(track, offset = 0) {
    this._clearRetry();
    this._stopSource();
    this._retries = 0;
    this._currentTrack = track;
    this._currentBuf = null;
    this._pauseOffset = Math.max(0, offset);
    const token = ++this._loadToken;
    const t0 = performance.now();
    this._ensureGraph();
    this.sfx?.wake();
    try { this.onTrack?.(track); } catch { /* UI hook must never break playback */ }

    const cached = this._cache.get(track);
    if (cached) {
      this._touchCache(track, cached);
      this._currentBuf = cached;
      this._startSource(cached, offset);
      return;
    }

    const load = () => {
      this._loadBuffer(track)
        .then((buf) => {
          if (token !== this._loadToken || !this.active || this._currentTrack !== track) return;
          this._currentBuf = buf;
          const adjOffset = offset > 0.02 ? offset + (performance.now() - t0) / 1000 : 0;
          this._pauseOffset = adjOffset;
          if (!this._held) this._startSource(buf, adjOffset);
        })
        .catch((err) => {
          if (token !== this._loadToken || !this.active || this._currentTrack !== track) return;
          if (this._retries < 1) {
            this._retries++;
            console.warn('[GW music] track decode failed; retrying once', track, err);
            this._retryTimer = setTimeout(() => {
              this._retryTimer = 0;
              if (token === this._loadToken && this.active && this._currentTrack === track) load();
            }, ERROR_RETRY_MS);
          } else {
            console.warn('[GW music] track unavailable; advancing', track, err);
            this.advance();
          }
        });
    };
    load();
  }

  detach() {
    this._loadToken++;
    this._clearRetry();
    this._stopSource();
    this._currentTrack = null;
    this._currentBuf = null;
    this._pauseOffset = 0;
    this._retries = 0;
  }

  /** Settings: 0..1 scale on the base music level. */
  setVolume(v) {
    this.volume = this.baseVolume * Math.max(0, Math.min(1, v));
    this.setMuted(this.muted);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.duckGain && this.ctx) {
      this.setDuck(this.duckMult, 0.04);
    }
  }

  /** Lowpass muffle for pause / recipe book. Music keeps playing, just dull. */
  setMuffled(on) {
    const next = !!on;
    if (next === this.muffled) return;
    this.muffled = next;
    if (!this.filter || !this.ctx) return;
    const f = this.filter.frequency;
    const t = this.ctx.currentTime;
    cancelHold(f, t);
    f.setTargetAtTime(next ? 720 : 18000, t, 0.09);
  }

  /** Dip volume by `db` (negative), then restore. */
  duck(db = -6, hold = 0.14, release = 0.55) {
    if (this.muted || this.duckMult < 1) return;
    const base = this._targetVol();
    const ducked = base * Math.pow(10, db / 20);
    if (this.duckGain && this.ctx) {
      const g = this.duckGain.gain;
      const t = this.ctx.currentTime;
      cancelHold(g, t);
      g.setTargetAtTime(ducked, t, 0.03);
      g.setTargetAtTime(base, t + hold, release);
    }
  }

  pause() {
    this._held = true;
    this._clearRetry();
    if (this._source && this.ctx?.state === 'running') {
      this._pauseOffset = Math.max(0, this.ctx.currentTime - this._startedAt);
    }
    this._stopSource();
  }

  resume() {
    this._held = false;
    this.sfx?.wake();
    this.kick();
  }

  /**
   * Call from a user gesture or context statechange: starts a loaded track that was waiting for
   * the AudioContext to reach 'running'.
   */
  kick() {
    if (!this.active || this._held || this._source || !this._currentBuf) return;
    if (this.ctx?.state === 'running') {
      this._startSource(this._currentBuf, this._pauseOffset);
    }
  }
}
