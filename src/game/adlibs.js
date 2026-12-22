// GRIND FM 108.4 · The Automator's between-song drops.
//
// When a BGM track ends, maybe play a short voice drop over the start of the next track (music ducked like the
// broadcasts), through the same live pirate-radio chain as the broadcast clips. Song-specific lines only play right
// after their own song; station lines come from a shuffle bag so they don't repeat until most have played.
// Scripts + all takes: art/vo/automator-adlibs.md · scripts/gen_adlibs.py · /adlibs-preview.html (approval sheet).

/** Approved drops. `after` = the BGM filename this line follows (song-specific), or null for station lines. */
export const ADLIBS = [
  // after each song
  { id: 'adlib_ore_factory', after: 'I Mine Ore at the Factory.m4a' },
  { id: 'adlib_one_more_try', after: 'One More Try.m4a' },
  { id: 'adlib_five_year_plan', after: 'Your Five-Year Plan Can\'t.m4a' },
  { id: 'adlib_nobody_picked_us', after: 'Nobody Picked Us.m4a' },
  { id: 'adlib_every_dead_end', after: 'Every Dead End.m4a' },
  { id: 'adlib_somewhere_to_go', after: 'Somewhere to Go.m4a' },
  { id: 'adlib_clock_in', after: 'Clock In.m4a' },
  { id: 'adlib_combo_never_dies', after: 'Combo Never Dies.m4a' },
  { id: 'adlib_feed_me_heat', after: 'Feed Me Heat.m4a' },
  { id: 'adlib_ghost_on_the_line', after: 'Ghost on the Line.m4a' },
  { id: 'adlib_my_own_bad_tricks', after: 'My Own Bad Tricks.m4a' },
  { id: 'adlib_no_permit_problem', after: 'No Permit Problem.m4a' },
  { id: 'adlib_pink_seam', after: 'Pink Seam.m4a' },
  { id: 'adlib_harbor_haze', after: 'Harbor Haze.m4a' },
  { id: 'adlib_cut_it_up', after: 'Cut It Up.m4a' },
  { id: 'adlib_neon_on_the_rail', after: 'Neon on the Rail.m4a' },
  // station IDs, factory & vibes
  { id: 'adlib_id_crane' },
  { id: 'adlib_id_no_ads' },
  { id: 'adlib_id_stay_tuned' },
  { id: 'adlib_id_ladder' },
  { id: 'adlib_grid_dead' },
  { id: 'adlib_saw_that' },
  { id: 'adlib_ore_pit_psa' },
  { id: 'adlib_weather' },
  { id: 'adlib_traffic' },
  { id: 'adlib_ghost_crew' },
  { id: 'adlib_suits' },
  { id: 'adlib_push_pop' },
  { id: 'adlib_quarter_pipe' },
  { id: 'adlib_you_did_that' },
  { id: 'adlib_land_clean' },
  { id: 'adlib_requests' },
  { id: 'adlib_economy' },
];

export const ADLIB_TUNING = {
  chance: 0.5,        // chance of a drop at each song change
  songChance: 0.4,    // when the song that ended has its own line, how often that line is used
  leadIn: 0.6,        // s into the next track before the voice keys up
  minGap: 150,        // s of game time between drops, at minimum
};

const src = (id) => `/audio/vo/adlibs/${id}.m4a`;

export class RadioDrops {
  constructor(game) {
    this.game = game;
    this.enabled = true;
    this.bySong = new Map(ADLIBS.filter((a) => a.after).map((a) => [a.after, a]));
    this.station = ADLIBS.filter((a) => !a.after);
    this.bag = [];
    this.lastStation = null;
    this.lastAt = -Infinity;
    this.current = null;
  }

  /** Is it OK for the radio to talk right now? */
  _canTalk() {
    const g = this.game;
    if (!this.enabled || !g.started || g.paused) return false;
    if (g.broadcast?.active) return false;
    if (g.tutorial && !g.tutorial.done && !g.tutorial.skipped) return false;
    if (g.hud?.bookOpen || g.hud?.shopOpen || g.mode === 'factory') return false;
    if (g.sfx?.enabled === false || g.bgm?.muted) return false;
    return performance.now() / 1000 - this.lastAt >= ADLIB_TUNING.minGap;
  }

  _nextStation() {
    if (!this.bag.length) {
      this.bag = this.station.slice();
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      if (this.bag.length > 1 && this.bag[this.bag.length - 1] === this.lastStation) this.bag.unshift(this.bag.pop());
    }
    return (this.lastStation = this.bag.pop());
  }

  /** Bgm hook: `prev` just finished, the next track is starting. */
  onSongChange(prev) {
    if (!prev || !this._canTalk() || Math.random() >= ADLIB_TUNING.chance) return;
    const own = this.bySong.get(prev);
    const pick = own && Math.random() < ADLIB_TUNING.songChance ? own : this._nextStation();
    if (pick) this.play(pick.id);
  }

  /**
   * Play one drop now (also handy from the console: `game.radio.play('adlib_weather')`). Decoded once and played as
   * an AudioBufferSourceNode on the broadcast chain — an `HTMLAudioElement.play()` here runs from a song-end event /
   * timer (no user gesture) and autoplay policy rejects it.
   */
  play(id) {
    if (this.game.broadcast?.active || this.game.paused || this.game.broadcast?._muted()) return false;
    this.cancel();
    const bc = this.game.broadcast;
    if (!bc?._ensureGraph?.()) return false;
    this.lastAt = performance.now() / 1000;
    const c = bc.ctx;
    let vg;
    try {
      vg = c.createGain();
      vg.connect(bc.nodes.input);
    } catch { return false; }
    const cur = { id, vg, src: null, buf: null, offset: 0, startedAt: 0, due: false, held: false, timer: 0 };
    this.current = cur;
    bc.loadBuffer(src(id))
      .then((buf) => { if (this.current !== cur) return; cur.buf = buf; this._kick(cur); })
      .catch((err) => {
        if (this.current !== cur) return;
        console.warn('[GW radio] ad-lib unavailable', { id, error: err });
        this._end(cur, { silent: true });
      });
    cur.timer = setTimeout(() => {
      if (this.current !== cur) return;
      cur.due = true;
      this._kick(cur);
    }, ADLIB_TUNING.leadIn * 1000);
    return true;
  }

  /** Start (or restart after a pause) the current drop's buffer from `cur.offset`. */
  async _kick(cur) {
    if (this.current !== cur || cur.held || cur.src || cur.wait || !cur.due || !cur.buf) return;
    const bc = this.game.broadcast;
    const wait = new AbortController();
    cur.wait = wait;
    const running = await bc.whenRunning(wait.signal);
    if (this.current !== cur || cur.wait !== wait) return;
    cur.wait = null;
    if (!running) console.warn('[GW radio] ad-lib context did not resume', { id: cur.id, state: bc.ctx.state });
    if (!running || bc.active || bc._muted() || cur.offset >= cur.buf.duration) {
      this._end(cur, { silent: true });
      return;
    }
    try {
      const c = bc.ctx;
      const s = c.createBufferSource();
      cur.src = s;
      s.buffer = cur.buf;
      s.connect(cur.vg);
      s.onended = () => { if (cur.src === s) this._end(cur); };
      cur.startedAt = c.currentTime - cur.offset;
      s.start(0, cur.offset);
      this.game.bgm?.setDuck?.(bc.eq.bgmDuck, 0.25);
      if (!cur.offset) bc._squelch(false);
    } catch (err) {
      console.warn('[GW radio] ad-lib start failed', { id: cur.id, error: err });
      this._end(cur, { silent: true });
    }
  }

  _end(cur, { silent = false, immediate = false } = {}) {
    if (this.current !== cur) return;
    this.current = null;
    clearTimeout(cur.timer);
    cur.wait?.abort();
    const bc = this.game.broadcast;
    if (!silent) bc?._squelch(true);
    if (!bc?.active) this.game.bgm?.setDuck?.(1, 0.45);
    const s = cur.src;
    cur.src = null;
    const stop = () => {
      try { s?.stop(); } catch { /* */ }
      s?.disconnect();
      cur.vg.disconnect();
    };
    if (!s || immediate || bc.ctx.state !== 'running') { stop(); return; }
    cur.vg.gain.setTargetAtTime(0, bc.ctx.currentTime, 0.02);
    const finish = () => {
      clearTimeout(timer);
      this._finishFade = null;
      stop();
    };
    const timer = setTimeout(finish, 140);
    this._finishFade = finish;
  }

  /** Cut a drop mid-line (a broadcast is starting, pause, title screen…). */
  cancel() {
    this._finishFade?.();
    if (this.current) this._end(this.current, { silent: true, immediate: true });
  }

  pause() {
    const cur = this.current;
    if (!cur || cur.held) return;
    cur.held = true;
    cur.wait?.abort();
    cur.wait = null;
    if (!cur.src) return;
    const c = this.game.broadcast.ctx;
    cur.offset = Math.max(0, c.currentTime - cur.startedAt);
    const s = cur.src;
    cur.src = null;
    try { s.onended = null; s.stop(); s.disconnect(); } catch { /* */ }
    this.game.bgm?.setDuck?.(1);
  }

  resume() {
    const cur = this.current;
    if (!cur || !cur.held) return;
    cur.held = false;
    this._kick(cur);
  }
}
