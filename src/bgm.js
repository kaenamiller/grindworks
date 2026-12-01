// Playlist rotation via HTMLAudioElement (AAC in /music/), optionally routed
// through WebAudio for ducking and a pause/shop lowpass muffle.
//
// The whole track list is shuffled up front, then played straight through in
// that order. Each time the playlist wraps, it is reshuffled, avoiding starting
// the new pass on the same track that just finished.

export class Bgm {
  constructor(filenames, { volume = 0.42 } = {}) {
    this.tracks = filenames;
    this.volume = volume;
    this.playlist = [];
    this.idx = 0;
    this.lastTrack = null;
    this.audio = null;
    this.active = false;
    this.muted = false;
    this.muffled = false;
    this.ctx = null;
    this.filter = null;
    this.duckGain = null;
    this._src = null;
    this._onEnd = () => this.advance();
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

  _ensureCtx() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch { return null; }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  _graphFor(audio) {
    const ctx = this._ensureCtx();
    if (!ctx) return false;
    try {
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = this.muffled ? 720 : 18000;
      this.filter.Q.value = 0.7;
      this.duckGain = ctx.createGain();
      this.duckGain.gain.value = this.muted ? 0 : this.volume;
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
    return this.muted ? 0 : this.volume;
  }

  start() {
    if (!this.tracks.length) return;
    this.active = true;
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
  }

  playIndex(track) {
    this.detach();
    const a = new Audio(this.url(track));
    a.crossOrigin = 'anonymous';
    a.addEventListener('ended', this._onEnd);
    this.audio = a;
    const routed = this._graphFor(a);
    if (!routed) a.volume = this._targetVol();
    else a.volume = 1;
    a.play().catch(() => {});
  }

  detach() {
    if (!this.audio) return;
    this.audio.removeEventListener('ended', this._onEnd);
    this.audio.pause();
    this.audio = null;
    try { this._src?.disconnect(); } catch { /* */ }
    try { this.filter?.disconnect(); } catch { /* */ }
    try { this.duckGain?.disconnect(); } catch { /* */ }
    this._src = this.filter = this.duckGain = null;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.duckGain && this.ctx) {
      this.duckGain.gain.setTargetAtTime(this._targetVol(), this.ctx.currentTime, 0.04);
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
    const base = this.volume;
    const ducked = base * Math.pow(10, db / 20);
    if (this.duckGain && this.ctx) {
      const g = this.duckGain.gain;
      const t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(ducked, t, 0.03);
      g.setTargetAtTime(base, t + hold, release);
    } else if (this.audio) {
      this.audio.volume = ducked;
      setTimeout(() => { if (this.audio && !this.muted) this.audio.volume = base; }, (hold + release) * 1000);
    }
  }

  pause() {
    this.audio?.pause();
  }

  resume() {
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this.active && this.audio && !this.muted) this.audio.play().catch(() => {});
  }
}
