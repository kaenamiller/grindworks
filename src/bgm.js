// Playlist rotation via HTMLAudioElement (AAC in /music/), optionally routed
// through WebAudio for ducking and a pause/shop lowpass muffle.
//
// The whole track list is shuffled up front, then played straight through in
// that order. Each time the playlist wraps, it is reshuffled, avoiding starting
// the new pass on the same track that just finished.
//
// New Game: `arm()` (inside the New Game gesture) holds the music silent while The Automator's intro plays, `prime()`
// preloads the cue track, and `playFirst()` drops it (DJ-timed by the broadcast) before the normal shuffled rotation.

export class Bgm {
  constructor(filenames, { volume = 0.42, sfx = null } = {}) {
    this.tracks = filenames;
    this.volume = volume;
    this.baseVolume = volume;
    this.playlist = [];
    this.idx = 0;
    this.lastTrack = null;
    this.audio = null;
    this.active = false;
    this.muted = false;
    this.muffled = false;
    this.duckMult = 1;    // long-form duck (radio broadcasts): multiplies the target volume
    this.sfx = sfx;
    this.filter = null;
    this.duckGain = null;
    this._src = null;
    this._onEnd = (event) => { if (event.currentTarget === this.audio && !this._held) this.advance(); };
    this.onTrack = null; // (filename) => void, fired whenever a new track starts
    this.onSongChange = null; // (finishedFilename) => void, fired when a track ends and the next one starts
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

  get ctx() { return this.sfx?.ctx; }

  _graphFor(audio) {
    const ctx = this.sfx?.ensureContext();
    if (!ctx || ctx.state === 'closed') return false;
    try {
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = this.muffled ? 720 : 18000;
      this.filter.Q.value = 0.7;
      this.duckGain = ctx.createGain();
      this.duckGain.gain.value = this._targetVol();
      this._src = ctx.createMediaElementSource(audio);
      this._src.connect(this.filter);
      this.filter.connect(this.duckGain);
      this.duckGain.connect(ctx.destination);
      return true;
    } catch {
      this.filter = this.duckGain = this._src = null;
      return false;
    }
  }

  _targetVol() {
    return this.muted ? 0 : this.volume * this.duckMult;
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
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.setTargetAtTime(this._targetVol(), t, tau);
    } else if (this.audio) {
      this.audio.volume = this._targetVol();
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
  }

  /** Preload `track` so a later playFirst(track) starts with (near) zero latency. */
  prime(track) {
    if (!track || this._primed?.track === track) return;
    try {
      const a = new Audio();
      a.crossOrigin = 'anonymous';
      a.preload = 'auto';
      a.src = this.url(track);
      a.load();
      this._primed = { track, a };
    } catch { this._primed = null; }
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

  /** Seconds into the current track (NaN if nothing is loaded). */
  get position() { return this.audio ? this.audio.currentTime : NaN; }

  /** Re-cue the current track (drift correction for DJ-timed cues). */
  seek(sec) {
    const a = this.audio;
    if (!a || !Number.isFinite(sec)) return;
    try { a.currentTime = Math.max(0, sec); } catch { /* not seekable yet */ }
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
    this.detach();
    let a;
    if (this._primed?.track === track) { a = this._primed.a; this._primed = null; }
    else {
      a = new Audio();
      a.crossOrigin = 'anonymous';
      a.src = this.url(track);
    }
    if (offset > 0.02) {
      // join mid-track: seek once metadata is in, accounting for however long that took
      const t0 = performance.now();
      const seek = () => { try { a.currentTime = offset + (performance.now() - t0) / 1000; } catch { /* */ } };
      if (a.readyState >= 1) seek(); else a.addEventListener('loadedmetadata', seek, { once: true });
    }
    a.addEventListener('ended', this._onEnd);
    this.audio = a;
    const routed = this._graphFor(a);
    if (!routed) a.volume = this._targetVol();
    else a.volume = 1;
    this.kick();
    try { this.onTrack?.(track); } catch { /* UI hook must never break playback */ }
  }

  detach() {
    if (!this.audio) return;
    const audio = this.audio;
    this.audio = null;
    audio.removeEventListener('ended', this._onEnd);
    audio.pause();
    try { this._src?.disconnect(); } catch { /* */ }
    try { this.filter?.disconnect(); } catch { /* */ }
    try { this.duckGain?.disconnect(); } catch { /* */ }
    this._src = this.filter = this.duckGain = null;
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
    } else if (this.audio) {
      this.audio.volume = this._targetVol();
    }
  }

  /** Lowpass muffle for pause / recipe book. Music keeps playing, just dull. */
  setMuffled(on) {
    this.muffled = !!on;
    if (!this.filter || !this.ctx) return;
    this.filter.frequency.setTargetAtTime(on ? 720 : 18000, this.ctx.currentTime, 0.09);
  }

  /** Dip volume by `db` (negative), then restore. */
  duck(db = -6, hold = 0.14, release = 0.55) {
    if (this.muted) return;
    const base = this._targetVol();
    const ducked = base * Math.pow(10, db / 20);
    if (this.duckGain && this.ctx) {
      const g = this.duckGain.gain;
      const t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(ducked, t, 0.03);
      g.setTargetAtTime(base, t + hold, release);
    } else if (this.audio) {
      this.audio.volume = ducked;
      const audio = this.audio;
      setTimeout(() => { if (this.audio === audio && !this.muted) audio.volume = this._targetVol(); }, (hold + release) * 1000);
    }
  }

  pause() {
    this._held = true;
    this.audio?.pause();
  }

  resume() {
    this._held = false;
    this.sfx?.wake();
    if (this.audio?.ended && this.active) this.advance();
    else this.kick();
  }

  /**
   * Call from a user gesture: resume a suspended context and restart a track whose play() was rejected by autoplay
   * policy (a track change fires from the `ended` event, outside any gesture).
   */
  kick() {
    const audio = this.audio;
    if (this.active && !this._held && audio?.paused && !audio.ended) {
      audio.play().catch((err) => {
        if (this.audio !== audio || err.name === 'AbortError' || this._playWarning === audio) return;
        this._playWarning = audio;
        console.warn('[GW music] playback blocked or unavailable', err);
      });
    }
  }
}
