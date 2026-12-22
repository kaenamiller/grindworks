// GRINDWORKS prototype — entry point. Wires world, skater, ghosts, build mode, HUD and rendering together.
import * as THREE from 'three';

import { PAL, CELL, GRID_W, GRID_H, HALF_W, HALF_H, BGM_TRACKS, BGM_META } from './config.js';
import { buildEnvironment, applyRenderSettings, loadHarborKit } from './render/environment.js';
import { createPostPipeline } from './render/postprocess.js';
import { createSkater, applyPose, updateCargo, loadRiderAsset, loadSkaterAnims, RIDERS, DEFAULT_RIDER_ID, getRiderId, setRiderId } from './render/skaterModel.js';
import { FX } from './render/fx.js';
import { GuideFx } from './render/guideFx.js';
import { createGuideState, resolveGuide } from './game/guide.js';
import { World } from './world/world.js';
import { MAP } from './world/map.js';
import { Actor } from './game/actor.js';
import { Skater } from './game/skater.js';
import { Recorder, Ghost, f32FromB64, collideGhosts, interactPlayerWithCrew, cloneGhost } from './game/ghosts.js';
import * as Ghosts from './game/ghosts.js';
import { Stats } from './game/stats.js';
import { Progression, attachProgression, CONTRACTS } from './game/progression.js';
import { Shop, BountyBoard, attachShop } from './game/shop.js';
import { Upgrades, UPGRADE_POOL } from './game/upgrades.js';
import { Tutorial, attachTutorial } from './game/tutorial.js';
import { FLAG } from './game/frame.js';
import { Input } from './input.js';
import { HUD } from './ui/hud.js';
import { TouchControls } from './ui/touch.js';
import { CruiseInput } from './game/cruise.js';
import { Minimap } from './ui/minimap.js';
import { BuildController } from './ui/build.js';
import { Sfx } from './audio.js';
import { Bgm } from './bgm.js';
import * as Saves from './game/saves.js';
import { BroadcastController, DISTRICT_BROADCASTS } from './game/broadcast.js';
import { RadioDrops } from './game/adlibs.js';
import { SettingsPanel } from './ui/settings.js';
import { QualityController, readDeviceEnv } from './render/quality.js';
import * as Gfx from './game/graphics.js';
import * as Settings from './game/settings.js';

// Saves live in src/game/saves.js (v3: separate AUTOSAVE + named saves). Pre-overhaul keys are wiped on boot.
Saves.purgeLegacySaves();
// Pad LB while recording: release under TAP fires rewind; hold CANCEL seconds cancels the take.
/** Popup colour / sparks / chime per council stunt kind (Skater hooks.onStunt). */
const STUNT_FX = {
  hawser: { css: '#24c8f0', hex: 0x28d8ff, tone: 330 },
  drum: { css: '#f06438', hex: 0xff7a3d, tone: 392 },
  tap: { css: '#f2b430', hex: 0xffbf1f, tone: 294 },
  beam: { css: '#f2b430', hex: 0xffd23b, tone: 262 },
  spine: { css: '#24c8f0', hex: 0x28d8ff, tone: 440 },
  acid: { css: '#3ae8b0', hex: 0x3ae8b0, tone: 370 },
  bank: { css: '#f2b430', hex: 0xffbf1f, tone: 310 },
};
const _rollQ = new THREE.Quaternion(), _rollAxis = new THREE.Vector3();
const REC_LB_TAP = 0.25;
const REC_LB_CANCEL = 1;
// Automated / screenshot URLs never get a GRIND FM cutscene on their own (they click NEW GAME headlessly).
const NO_AUTO_BROADCAST = (() => {
  try {
    const q = new URLSearchParams(location.search);
    return ['f4', 'f5', 'perf', 'autostart', 'propshot', 'envshot', 'train', 'rain', 'crane', 'nointro'].some((k) => q.has(k));
  } catch { return false; }
})();
const DISTRICT_BROADCAST_DELAY = 1.4; // s after an unlock: let the gate drop + unlock banner land first

class Game {
  constructor() {
    // ---------- renderer ----------
    // stencil: the ore-pit opening (world/pieces/ore.js) is a 2-pass stencil cut. The post pipeline's scene
    // target has a stencil buffer, but the direct-to-canvas path (outlines + bloom off, or a post-pass failure)
    // draws into the default framebuffer, which three.js creates WITHOUT stencil → the stencil test is skipped
    // and the depth reset punches through foreground terrain.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, stencil: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    document.getElementById('app').appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('[GW] WebGL context lost — waiting for restore');
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      console.warn('[GW] WebGL context restored');
      this.resize();
    });

    this.scene = new THREE.Scene();
    // near 0.25 (was 0.1): depth precision scales with `near` (far barely matters), so this is 2.5x fewer
    // z-fighting / shimmer artefacts on deck paint, decals and coplanar kit faces at mid/far range. The chase
    // cam never gets closer than ~0.35 m to solid geometry (updateCamera), so nothing is clipped.
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 2000);
    this.post = createPostPipeline(this.renderer, this.scene, this.camera);
    this.composer = this.post.composer;
    this.bloom = this.post.bloom;
    applyRenderSettings(this.renderer, this.bloom);
    window.addEventListener('resize', () => this.resize());

    this.env = buildEnvironment(this.scene);

    // ---------- systems ----------
    this.input = new Input();
    this.cruise = new CruiseInput(this.input);
    this.settings = Settings.loadSettings();
    this.controlScheme = this.settings.controls;
    this.baseFov = this.settings.fov;
    this.touch = new TouchControls(this.input);
    this.hud = new HUD();
    this.sfx = new Sfx();
    this.hud.onPopArrive = (kind) => this.sfx.stickerCollect?.(kind);
    this.bgm = new Bgm(BGM_TRACKS, { sfx: this.sfx });
    this.sfx.bindBgm?.(this.bgm);
    this.bgm.onTrack = (file) => this.hud.nowPlaying({
      title: BGM_META[file]?.title || file.replace(/\.[^.]+$/, ''),
      artist: BGM_META[file]?.artist || '',
    });
    this.env.bindSfx?.(this.sfx); // train horn/rumble + rain loop are driven from env.update
    this.stats = new Stats();
    this.fx = new FX(this.scene);
    this.fx.playerSink = (text, color, item, flavor) => this.hud.popEvent(text, color, item, flavor);
    this._popHead = new THREE.Vector3();
    this.world = new World(this.scene);
    this.minimap = new Minimap(this.world);
    // next-stop guidance: resolver state (4 Hz), in-world highlight, HUD tags (hud.updateGuide)
    this.guideState = createGuideState();
    this.guideFx = new GuideFx(this.scene);
    this._guideT = 0;
    // machines report finished crafts through the fx sink; tap it for positional audio
    this.craftSink = new Proxy(this.fx, { get: (fx, k) => k === 'craftBurst' ? (p, pos) => { fx.craftBurst(p, pos); this.sfx.craft(p.machine?.kind, pos ?? p.mesh?.position ?? { x: p.cx, y: 1, z: p.cz }); } : (typeof fx[k] === 'function' ? fx[k].bind(fx) : fx[k]) });
    this.world.onZoneUnlocked = (id) => {
      this.sfx.zoneUnlock();
      // in build mode, swing the camera over to the newly opened wing
      const c = this.world.zoneCenter?.(id);
      if (c && this.mode === 'build') this.build.target.set(c.x, 0, c.z);
    };
    this.ghosts = [];
    this.recorder = new Recorder();
    this.progression = new Progression();
    this.shop = new Shop();
    this.upgrades = new Upgrades();
    this.maxGhosts = this.upgrades.maxGhosts();
    this.bounties = new BountyBoard();
    this.tutorial = new Tutorial();
    this._levelUpOpen = false;   // Level-Up modal is up (gameplay frozen until a card is picked)
    this._levelUpCalm = 0;       // performance.now() when the calm (grounded, no combo) window began; 0 = not calm
    // GRIND FM 108.4: The Automator's intro + district-unlock stingers (live fly-through cutscenes)
    this.broadcast = new BroadcastController(this);
    this.radio = new RadioDrops(this);          // The Automator's between-song drops
    this.initSettings();                         // graphics quality (Auto by default), audio levels, gameplay options
    this.bgm.onSongChange = (prev) => this.radio.onSongChange(prev);
    // Any real gesture re-unlocks audio: a context the browser suspended (or created before activation) resumes, and
    // a BGM track whose play() was rejected outside a gesture restarts, so later GRIND FM stingers have a live graph.
    const wakeAudio = (event) => {
      if (event.repeat) return;
      const gesture = event.isTrusted && /^(pointerdown|pointerup|touchstart|touchend|keydown|click)$/.test(event.type);
      if (document.hidden || (!gesture && !this.started)) return;
      this.sfx.wake({ gesture });
      this.broadcast.wakeAudio({ foreground: !gesture });
      if (!this.paused) this.bgm.kick();
    };
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'click', 'pageshow', 'focus']) {
      window.addEventListener(type, wakeAudio, { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', (event) => {
      if (document.hidden) this.broadcast.holdAudio();
      else wakeAudio(event);
    });
    this.seenBroadcasts = new Set();
    this._bcQueue = [];
    this._bcAt = 0;
    this.onNewGameStarted = (opts = {}) => {
      if (opts.skipIntro || NO_AUTO_BROADCAST) return;
      this.seenBroadcasts.add('intro');
      // New Game: no BGM under the monologue — the intro DJ-cues "I Mine Ore at the Factory" so its first lyric lands
      // on The Automator's last word (or drops it at full volume on skip), then the shuffled rotation takes over.
      this.bgm.arm();
      if (!this.broadcast.play('intro', { music: true })) this.bgm.start();
    };

    this.actor = new Actor('You');
    this.skater = new Skater(this.world, this.actor, this.skaterHooks());
    this.riderId = getRiderId();
    this.model = createSkater();
    this.scene.add(this.model.root);

    this.build = new BuildController(this);
    this.mode = 'skate';
    this.modeBlend = 0;
    this.camYaw = 0;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.started = false;
    this.paused = false;
    this.time = 0;
    this.crewTime = 0;
    this._recLbT0 = 0;
    this._recLbFill = 0;

    // record start marker
    this.ring = new THREE.Group();
    const torus = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.12, 8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.pink).multiplyScalar(2.2), toneMapped: false }));
    torus.rotation.x = Math.PI / 2;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 14, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.pink).multiplyScalar(1.6), transparent: true, opacity: 0.6, toneMapped: false }));
    beam.position.y = 7;
    this.ring.add(torus, beam);
    this.ring.visible = false;
    this.scene.add(this.ring);

    this.stats.onEvent = (type, it, n, actor) => {
      if (type === 'ship' && !actor.isGhost) this.sfx.ship();
      if (type === 'pickup') this.sfx.pickup?.();
      if (type === 'scrapFound') {
        const scav = it.zone === 'dock' && this.progression?.active?.(this.stats).find((c) => c.id === 'scavenger' && !c.complete);
        this.hud.toast(scav ? `SCRAP PILE FOUND ${scav.parts[0].have}/${scav.parts[0].need}` : `SCRAP PILE FOUND ${it.found}/${it.total}`, 'info');
      }
      if (type === 'craft') { /* soft tick handled by fx */ }
      if (type === 'bowlCharged') { this.sfx.special?.(); this.hud.toast('BOWL CHARGED! TRUCK ASSEMBLING!'); this.hud.screenFlash?.('#18d8ff', 380); }
      if (type === 'cred' && it > 0 && !n?.isGhost) this.sfx.cred?.(it); // ('cred', amount, actor)
      if (type === 'bounty') {
        const added = this.stats.awardRushToken?.(1);
        if (added) this.hud.toast('⚡ +1 FREIGHT RUSH TOKEN (press F)', 'info');
      }
    };
    this._pendingRetake = null;
    this.setupRetakeModal();

    this.validateTimer = -1;
    this.world.onChange(() => { this.validateTimer = 0.12; this.saveSoon(); });

    // Title backdrop: the latest save (or a fresh starter yard) runs behind the Main Menu. Nothing is
    // "in play" until the player picks CONTINUE / NEW GAME / LOAD GAME.
    this._live = false;   // a run is in progress (true from start() until MAIN MENU)
    this._bg = null;      // { id, savedAt } of the save the scene currently mirrors (CONTINUE short-circuit)
    this.bootPreviewYard();
    this.hud.setMode('skate', 'keyboard');
    this.setupMenus();
    this.setupSaveUi();
    this.refreshTitle();
    window.addEventListener('pagehide', () => { if (this._live) this.saveToSlot(Saves.AUTO_SLOT, undefined, { silent: true }); });

    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.frame());
    this._booting = true;
    this.revealTitleWhenReady();
  }

  /**
   * Boot staging: the title starts as logo-only over an opaque backdrop (index.html `#title.booting`).
   * Once the 3D assets are in and a couple of frames have rendered, the yard fades in behind the logo
   * and the CONTINUE / NEW GAME / LOAD GAME bar appears with its final labels.
   */
  async revealTitleWhenReady() {
    const assets = Promise.allSettled([loadHarborKit(), loadRiderAsset(), loadSkaterAnims(), document.fonts?.ready]);
    await Promise.race([assets, new Promise((r) => setTimeout(r, 10000))]); // never strand the player on a slow asset
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)); // kit placed + shaders compiled
    this.refreshTitle();
    this._booting = false;
    document.getElementById('title')?.classList.remove('booting');
  }

  // ---------------- starter yard ----------------
  seed() {
    const w = this.world;
    w.resetMap();
    for (const g of this.ghosts) g.dispose();
    this.ghosts = [];
    w.placeStarter(MAP.starter);
    const sp = w.cellCenter(MAP.spawn.i, MAP.spawn.j);
    this.skater.spawn(sp.x, sp.z, MAP.spawn.heading);
    this.camYaw = MAP.spawn.heading;
  }

  // ---------------- skater hooks ----------------
  skaterHooks() {
    let trickN = 0;
    return {
      onTrick: (name) => { this.sfx.trick(trickN++ % 6); this.stats.trick(name); },
      onGain: (f, amt) => this.recorder.event('gain', { f, amt }),
      onMult: (m) => { this.recorder.event('mult', { m }); },
      onComboEnd: (banked, failed, mult) => {
        // only landed combos count toward best multiplier (and the Legend contract)
        if (!failed) this.stats.bestMult = Math.max(this.stats.bestMult, mult || 0);
        this.recorder.event('comboEnd'); this.hud.comboEnd(banked, failed); trickN = 0; },
      onBail: () => {
        this.sfx.bail();
        // Bail penalty: the bag spills. Recorded so the ghost replays the spill (and a rewind can undo it).
        const spill = this.actor.spillBag();
        this.recorder.event('bail', spill ? { spill } : {});
        if (spill) { const p = this.skater.pos; this.fx.pop(p.x, p.y + 2.2, p.z, `BAG SPILLED -${spill.items.length}`, '#ff5a3b'); }
        if (this.recorder.active && this.recorder.canRewind()) this.hud.toast(spill ? 'BAILED — bag spilled! Z rewinds 1.5s (bag back) · T retries' : 'BAILED! Press Z to rewind 1.5s or T to retry', 'warn');
        else if (this.recorder.active) this.hud.toast(spill ? 'BAILED — bag spilled! This ghost will bail too · T to retry' : 'BAILED — this ghost will bail too · T to retry', 'warn');
      },
      onLand: (air, impact = 0.5) => {
        if (air > 0.18 || impact > 0.25) this.sfx.land(impact);
        if (air > 1.2) this.env.startle?.(this.skater.pos.x, this.skater.pos.z); // big landings flush the pigeons
      },
      onOllie: (c = 0.5) => this.sfx.pop(c),
      onLaunch: () => {},
      onFlip: () => this.sfx.pop(),
      onBump: () => this.sfx.bump(),
      onGrindStart: (kind, edge) => {
        this.sfx.grindStart(kind === 'pipe' || kind === 'coping' || kind === 'ledge' ? kind : 'rail');
        if (edge?.harpNote != null) this.sfx.chime?.(edge.harpNote + 1);
      },
      onGrindCell: () => {
        this.stats.grindCells++;
        const e = this.world.graph.edges[this.skater.grind?.edge];
        this.stats.grindOn(e?.piece?.type, e?.kind);
      },
      onGrindEnd: () => {},
      onWallride: (start) => this.sfx.wallride(!!start),
      onWallplant: () => this.sfx.plant(),
      onRevert: () => this.sfx.tone(180, 0.07, 'triangle', 0.07),
      onLipStall: (start) => { this.sfx.lipStall(!!start); if (start) this.stats.lipStall(this.skater.lip?.piece?.type); },
      onTransfer: () => this.sfx.tone(420, 0.08, 'triangle', 0.08),
      onSpecialReady: () => {
        this.sfx.special?.();
        const touch = this.input.lastDevice === 'touch';
        this.hud.toast(this.isCruise() ? 'SPECIAL READY — your next tricks are specials!'
          : touch ? 'SPECIAL READY — tap the bolt, then swipe a trick' : 'SPECIAL READY — double-tap a direction', 'info');
      },
      onSpecial: () => { this.sfx.special?.(); },
      onSpecialState: (on) => this.recorder.event('special', { on: !!on }),
      onComboBank: () => {
        const pops = this.actor.bankEnergyToLastMachine?.() || [];
        const p = this.skater.pos;
        for (const pp of pops) this.fx.pop(p.x, p.y + 2, p.z, pp.text, pp.color, false, pp.item, pp.flavor);
      },
      onFactoryGap: (gapId, gapName) => {
        const first = this.stats.noteFactoryGap?.(gapId);
        this.sfx.special?.();
        if (first) {
          this.stats.cred = (this.stats.cred || 0) + 25;
          this.hud.toast('★ NEW GAP: ' + gapName + ' (+25 CRED)');
        }
      },
      onSkylineSpine: () => {
        const cred = this.stats.noteSkylineSpine?.(this.actor) ?? 0;
        const p = this.skater.pos;
        this.fx.pop(p.x, p.y + 2.6, p.z, `SKYLINE SPINE TRANSFER! +${cred} CRED`, '#ffd624', false);
        this.fx.sparks(p.x, p.y + 1.2, p.z, 0x28d8ff, 26, 8);
        this.fx.sparks(p.x, p.y + 1.2, p.z, 0xffbf1f, 20, 7);
        this.sfx.special?.();
        this.hud.toast(`SKYLINE SPINE TRANSFER! +${cred} CRED`);
        this.hud.screenFlash?.('#28d8ff', 460);
      },
      onCrewSync: () => this.stats.noteCrewSync?.(),
      onBoost: () => this.sfx.special?.(),
      onMagLift: (piece, pad) => {
        const p = this.skater.pos;
        this.recorder.event('maglift');
        this.sfx.pop(1);
        this.sfx.tone(260, 0.22, 'sawtooth', 0.07, 900);
        this.fx.pop(p.x, p.y + 2.2, p.z, pad?.label || 'MAG-LIFT!', '#24c8f0', false);
        this.fx.sparks(p.x, p.y + 0.3, p.z, 0x28d8ff, 22, 7);
      },
      // Tier 2/3 council set-piece callouts: HAWSER PULL! / SPIN-CAST LOOP! / TAP OUT! / BOTTOM'S UP!
      onStunt: (label, kind) => {
        const p = this.skater.pos, c = STUNT_FX[kind] ?? STUNT_FX.hawser;
        this.sfx.pop(1);
        this.sfx.tone(c.tone, 0.2, 'triangle', 0.07, c.tone * 3);
        this.fx.pop(p.x, p.y + 2.2, p.z, label, c.css, false);
        this.fx.sparks(p.x, p.y + 0.3, p.z, c.hex, 20, 7);
      },
    };
  }

  // ---------------- modes ----------------
  setMode(m) {
    if (m === this.mode) return;
    const entering = this.mode === 'skate';
    const overhead = m !== 'skate';
    if (!entering) this.build.exit();
    this.mode = m;
    this._guideT = 0;
    this.input.changeMode(m);
    if (overhead) this.build.enter(entering ? this.skater.pos : null);

    this.hud.setMode(m, this.hud.device || this.input.lastDevice);
    if (entering || !overhead) this.env.setBuildView?.(overhead);
    this.refreshGhostConflicts();
    this.world.setGrindOverlay?.(m === 'build');
    this.sfx.click();
  }

  toggleRecord(auto = false) {
    const r = this.recorder;
    if (!r.active) {
      if (!this.canRecordGhost()) return;
      r.start(this.skater.snapshot(), { heading: this.skater.heading, skaterState: this.skater.captureState() });
      this.ring.position.set(this.skater.pos.x, this.world.heightAt(this.skater.pos.x, this.skater.pos.z, this.skater.pos.y) + 0.05, this.skater.pos.z);
      this.ring.visible = true;
      this.sfx.rec();
      this.hud.toast('REC — skate your line, then come back to the ring · Z rewind · T retry', 'info');
      return;
    }
    if (!auto && !r.canClose(this.skater.pos)) {
      this.hud.toast(r.t < 2 ? 'Loop too short — skate a real line!' : 'Get back to the pink ring to close the loop (C cancels)', 'warn');
      return;
    }
    const retakeId = r.retakeId;
    const data = r.finish();
    this.ring.visible = false;
    if (auto) {
      const sp = this.skater.pos;
      this.fx.sparks(sp.x, sp.y + 1, sp.z, 0xff4fa3, 24, 7);
      this.fx.pop?.(sp.x, sp.y + 2.4, sp.z, 'LOOP LOCKED!', '#3ae8b0', true);
      this.hud.loopLocked?.(retakeId != null ? 'RETAKE CAPTURED' : `${data.duration.toFixed(1)}s loop`);
    }
    const old = retakeId != null ? this.ghosts.find((x) => x.id === retakeId) : null;
    if (old) { this.openRetakeModal(old, data); return; }
    const g = new Ghost(this.scene, data, { worldTime: this.crewTime });
    const res = g.validate(this.world);
    this.ghosts.push(g);
    this.stats.ghostsRecorded++;
    this.sfx.goal();
    this.hud.toast(`${g.name} joined the crew — ${data.duration.toFixed(1)}s loop`);
    this.hud.factoryDirty();
    if (res.nowBroken) this.hud.toast(`${g.name}'s line clips something — check it in Factory`, 'warn');
    this.onGhostsChanged();
  }

  /** Ghost slots in use: every recorded line (Shift Cloning twins ride free on their root's slot). */
  ghostSlotsUsed() { return this.ghosts.filter((g) => g.cloneOf == null).length; }

  /** Slot cap gate for a NEW recording (retakes replace a line, so they never need a slot). */
  canRecordGhost() {
    const used = this.ghostSlotsUsed(), max = this.maxGhosts ?? 3;
    if (used < max) return true;
    this.sfx.bump();
    this.hud.toast(`GHOST SLOTS FULL (${used}/${max}) — complete Jobs to level up +1 Ghost Slot, or delete a Ghost in M`, 'warn');
    return false;
  }

  /** Grind spark tint from the equipped Spark Trail (Prismatic cycles hue). */
  sparkColor() {
    const t = this.sparkTrail;
    if (!t) return 0xffd23b;
    if (t.prism) return (this._prismCol ??= new THREE.Color()).setHSL((this.time * 0.6) % 1, 1, 0.6).getHex();
    return t.hex ?? 0xffd23b;
  }

  // ---------------- Jobs → XP → Level-Ups ----------------
  /** Jobs (contracts) are the only XP source. Queues Level-Ups; the modal waits for a calm landing. */
  awardXp(n, contract = null) {
    const up = this.upgrades;
    if (!up || !(n > 0)) return 0;
    up.ghostCount = this.ghostSlotsUsed();
    const ups = up.gainXp(n);
    const p = this.skater.pos;
    this.hud.popEvent?.(`+${n} XP`, '#ffd23b');
    if (!this.hud.popEvent) this.fx.pop(p.x, p.y + 2.4, p.z, `+${n} XP`, '#ffd23b', false);
    this.hud.toast(`+${n} XP${contract?.title ? ` · ${contract.title}` : ''}`, 'info');
    this.hud.xpGain?.(n, ups);
    if (ups) {
      this.sfx.chime?.(4);
      this.hud.toast(ups > 1 ? `LEVEL UP ×${ups}! LVL ${up.level} — pick when you land` : `LEVEL UP! LVL ${up.level} — pick when you land`);
    }
    this._levelUpCalm = 0;
    this.saveSoon();
    return ups;
  }

  /** True when a queued Level-Up may open: grounded, no combo, not recording, nothing else on screen. */
  levelUpReady() {
    if (!this.upgrades?.pending.length || this._levelUpOpen) return false;
    if (!this.started || this.paused || this.mode !== 'skate' || this.broadcast?.active) return false;
    if (this.recorder.active || this._pendingRetake || this.modalOpen()) return false;
    if (this.hud.shopOpen || this.hud.bookOpen) return false;
    const sk = this.skater;
    return sk.mode === 'ground' && !sk.combo?.active;
  }

  openLevelUp() {
    const cur = this.upgrades?.current();
    if (!cur) return false;
    if (!cur.choices.length) { // everything maxed: bonus CRED instead of an empty modal
      const res = this.upgrades.choose(0, this);
      this.hud.toast(`LVL ${res.level} · ALL UPGRADES MAXED · +${res.bonusCred} CRED`);
      this.saveSoon();
      return false;
    }
    this._levelUpOpen = true;
    this.skater.endCombo?.(false);
    this.hud.levelUpModal?.({ level: cur.level, choices: cur.choices.map((id) => this._levelUpCard(id)), queued: this.upgrades.pending.length - 1 });
    this.sfx.goal?.();
    return true;
  }

  _levelUpCard(id) {
    const u = UPGRADE_POOL[id], rank = this.upgrades.rank(id), ranks = u.values.length - 1;
    return { id, name: u.name, tier: u.tier, icon: u.icon, color: u.color, rank, ranks, desc: u.desc(u.values[Math.min(ranks, rank + 1)]) };
  }

  /** Resolve the open Level-Up with choice index `i` (0..2). */
  pickLevelUp(i) {
    if (!this._levelUpOpen || this.hud._luLocked?.()) return false;
    const res = this.upgrades.choose(i, this);
    if (!res.ok) return false;
    this._levelUpOpen = false;
    this.hud.levelUpModal?.(null);
    this.hud.consumeUntilRelease?.();
    this.input.suppress?.(['ollie', 'grab', 'flip', 'grind', 'record', 'menu']);
    this.clock.getDelta();
    const u = UPGRADE_POOL[res.id];
    this.hud.toast(`${u?.name ?? 'UPGRADE'} ${res.rank > 1 || (u && u.values.length > 2) ? `RANK ${res.rank}` : 'UNLOCKED'}!`);
    if (res.id === 'ghostSlots') this.hud.factoryDirty();
    this.sfx.chime?.(3);
    this._levelUpCalm = 0;
    this.saveSoon();
    return true;
  }

  cancelRecord() {
    if (!this.recorder.active) return;
    const retakeId = this.recorder.retakeId;
    this.recorder.cancel();
    this.ring.visible = false;
    if (retakeId != null) this.endPacer(this.ghosts.find((x) => x.id === retakeId));
    this.hud.toast(retakeId != null ? 'Retake cancelled — kept the old take' : 'Recording cancelled', 'warn');
  }

  /** T while recording: snap back to the ring and restart the take (retake link kept). */
  retryRecord() {
    const r = this.recorder;
    if (!r.active) return;
    this.skater.retryAt(r.startPos.x, r.startPos.z, r.startHeading);
    r.retry(this.skater.snapshot(), this.skater.captureState());
    this.camYaw = r.startHeading;
    const g = r.retakeId != null ? this.ghosts.find((x) => x.id === r.retakeId) : null;
    if (g) { g.t = 0; g.evIdx = 0; g.clearTrail(); }
    this.sfx.rec();
    this.hud.toast('RETRY FROM RING', 'info');
  }

  /** Z while recording: VHS rewind ~1.5s of the take. */
  rewindRecord() {
    const res = this.recorder.rewind(1.5);
    if (!res) {
      this.hud.toast(this.recorder.rewindsLeft > 0 ? 'Nothing to rewind yet' : 'No rewinds left — T to retry', 'warn');
      return;
    }
    this.skater.restoreState(res.state);
    for (const spill of res.spills || []) this.actor.restoreBag(spill);
    this.camYaw = this.skater.heading;
    const g = this.recorder.retakeId != null ? this.ghosts.find((x) => x.id === this.recorder.retakeId) : null;
    if (g) { g.t = res.t; g.clearTrail(); g.seekEvents?.(false); }
    this.hud.vhsRewind?.();
    this.sfx.tone(620, 0.14, 'sawtooth', 0.08, -320);
    this.hud.toast('⏪ REWIND · ' + res.rewindsLeft + ' left', 'info');
  }

  /**
   * Pad LB while recording: tap (release < REC_LB_TAP) rewinds 1.5s; hold REC_LB_CANCEL
   * cancels the take. Rewind fires on release so a cancel-hold never also rewinds.
   * LB+RB (dismount) does not start or complete a cancel hold. Keyboard Z still rewinds on press.
   */
  _pollRecordLb(input) {
    const rec = this.recorder.active;
    const lb = !!input.padButtons[4];
    const rb = !!input.padButtons[5];
    const now = performance.now();
    if (rec && lb && !rb) {
      if (!this._recLbT0) this._recLbT0 = now;
      const held = (now - this._recLbT0) / 1000;
      this._recLbFill = Math.min(1, held / REC_LB_CANCEL);
      if (held >= REC_LB_CANCEL) {
        this._recLbT0 = 0;
        this._recLbFill = 0;
        this.cancelRecord();
      }
    } else {
      if (rec && this._recLbT0 && !rb) {
        const held = (now - this._recLbT0) / 1000;
        if (held < REC_LB_TAP) this.rewindRecord();
      }
      this._recLbT0 = 0;
      this._recLbFill = 0;
    }
    const padLbPress = lb && !input.prevPadButtons[4];
    if (rec && input.pressed('rewind') && !padLbPress) this.rewindRecord();
  }

  // ---------------- retake / cloning ----------------
  startRetake(ghostId) {
    const g = this.ghosts.find((x) => x.id === ghostId);
    if (!g || !g.frames?.length) return;
    if (this._pendingRetake) return;
    if (this.recorder.active) this.cancelRecord();
    this.setMode('skate');
    for (const o of this.ghosts) if (o !== g && o.pacerMode) this.endPacer(o);
    g.pacerMode = true;
    g.t = 0; g.evIdx = 0; g.clearTrail();
    const sp = g.startPoint();
    this.skater.retryAt(sp.x, sp.z, sp.yaw);
    this.camYaw = sp.yaw;
    this.ring.position.set(sp.x, sp.y + 0.05, sp.z);
    this.ring.visible = true;
    this.recorder.start(this.skater.snapshot(), { heading: sp.yaw, retakeId: g.id, skaterState: this.skater.captureState() });
    this.sfx.rec();
    this.hud.toast(`RETAKE ${g.name} — beat ×${g.peakMult ?? 1}, then close the loop`, 'info');
  }

  endPacer(g) {
    if (!g) return;
    g.pacerMode = false;
    g.restart?.();
  }

  setupRetakeModal() {
    const el = document.getElementById('retake-modal');
    el?.addEventListener('click', (e) => {
      const act = e.target.closest?.('[data-retake]')?.dataset.retake;
      if (act === 'new') this.resolveRetake(true);
      else if (act === 'old') this.resolveRetake(false);
    });
  }

  openRetakeModal(g, data) {
    this._pendingRetake = { ghost: g, data };
    const newPeak = this._peakOfEvents(data.events);
    this.hud.retakeModal?.({
      name: g.name, color: g.color,
      oldPeak: g.peakMult ?? 1, oldDur: g.duration,
      newPeak, newDur: data.duration,
    });
    this.sfx.goal();
  }

  _peakOfEvents(events = []) {
    let m = 1;
    for (const e of events) if (e.type === 'mult' && Number.isFinite(e.m)) m = Math.max(m, e.m);
    return m;
  }

  resolveRetake(keepNew) {
    const p = this._pendingRetake;
    if (!p) return;
    this._pendingRetake = null;
    this.hud.retakeModal?.(null);
    const g = p.ghost;
    if (keepNew && this.ghosts.includes(g)) {
      g.pacerMode = false;
      g.replaceRecording(p.data);
      const res = g.validate(this.world);
      this.onGhostsChanged();
      this.hud.toast('UPDATED ' + g.name + '!');
      if (res.nowBroken) this.hud.toast(`${g.name}'s line clips something — check it in Factory`, 'warn');
    } else {
      this.endPacer(g);
      this.hud.toast(`Kept ${g.name}'s old take`, 'info');
    }
    this.clock.getDelta();
  }

  cloneCrewGhost(ghostId) {
    const g = this.ghosts.find((x) => x.id === ghostId);
    if (!g) return;
    const maxClones = window.game?.maxClonesPerGhost ?? 0;
    if (maxClones === 0) { this.hud.toast('Unlock Shift Cloning with a Level-Up (complete Jobs for XP)', 'info'); return; }
    const rootId = g.cloneOf ?? g.id;
    const root = this.ghosts.find((x) => x.id === rootId) ?? g;
    if (this.clonesOf(rootId) >= maxClones) { this.hud.toast(`${root.name} is at the clone cap (${maxClones})`, 'warn'); return; }
    if (!this.stats.spend(60)) { this.hud.toast('Need 60 CRED to clone a shift', 'warn'); return; }
    const twin = cloneGhost(this.scene, root, this.ghosts);
    twin.validate(this.world);
    this.ghosts.push(twin);
    this.onGhostsChanged();
    this.sfx.chime?.(3);
    this.hud.toast('CLONED ' + twin.name + '!');
  }

  clonesOf(rootId) { return this.ghosts.filter((x) => x.cloneOf === rootId).length; }

  // ---------------- freight rush ----------------
  triggerFreightRush() {
    const r = this.stats.triggerFreightRush();
    if (!r.ok) {
      this.hud.toast(this.stats.isRushActive?.() ? 'Freight Rush already running!' : 'No Freight Rush tokens yet — ship goods or clear bounties', 'info');
      return;
    }
    this.sfx.zoneUnlock?.();
    this.hud.toast('⚡ FREIGHT RUSH! 2.5× CRED · 1.5× SPEED!');
  }

  // predicted ghost-vs-ghost collisions, shown as markers while planning in build mode
  refreshGhostConflicts() {
    const list = this.mode !== 'skate' ? (Ghosts.ghostConflicts?.(this.ghosts) ?? null) : null;
    Ghosts.showGhostConflicts?.(this.scene, list);
  }

  onGhostsChanged() {
    this.refreshGhostConflicts();
    this.saveSoon();
  }

  deleteGhost(id) {
    const i = this.ghosts.findIndex((g) => g.id === id);
    if (i < 0) return;
    this.ghosts[i].dispose();
    this.ghosts.splice(i, 1);
    this.onGhostsChanged();
  }

  validateGhosts() {
    for (const g of this.ghosts) {
      const r = g.validate(this.world);
      if (r.changed && r.nowBroken) this.hud.toast(`${g.name}'s line is broken!`, 'warn');
      else if (r.changed && r.wasBroken) this.hud.toast(`${g.name} is back on the line`);
      if (this.mode !== 'skate') g.pathLine.visible = true;
    }
  }

  // ---------------- main loop ----------------
  frame() {
    // frame-rate limit (settings): skip whole display refreshes until the cap interval has passed
    const cap = this.settings.fpsCap;
    if (cap) {
      const now = performance.now(), min = 1000 / cap;
      if (now - this._capAt < min - 1.5) return;
      this._capAt = Math.max(this._capAt + min, now - min);
    }
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, 1 / 30);
    this.gfxTick(raw);
    this.time += dt;
    const input = this.input;
    input.poll();
    this.touch.update(this);
    if (this.started && !this.paused && !document.hidden && input.padButtons.some((v, i) => v && !input.prevPadButtons[i])) {
      this.sfx.wake();
      this.bgm.kick();
    }

    if (!this.started) {
      // title: pad / arrow-key focus is routed through menuPad() and the menu keydown handler (modals first)
      this.attractCam(dt);
      this.env.update?.(dt);
      this.renderScene();
      return;
    }
    if (this.broadcast.active) { this.cutsceneFrame(dt, input); return; }
    if (this._levelUpOpen) {
      // gameplay is frozen while the player picks an upgrade (click / 1-2-3 / pad handled by the HUD)
      this.renderScene();
      return;
    }
    if (this._pendingRetake) {
      // gameplay is frozen while the player picks a take
      if (input.pressed('ollie')) this.resolveRetake(true);
      else if (input.pressed('menu') || input.pressed('grab') || input.pressed('cancel')) this.resolveRetake(false);
      this.renderScene();
      return;
    }
    if (input.pressed('menu') && !this.hud.shopOpen && !this.hud.bookOpen) { // Esc closes overlays first
      if (this.modalOpen()) this.backOut();
      else if (this.mode !== 'skate' && input.framePressed.has('Escape')) this.setMode('skate');
      else this.toggleMenu();
    }
    if (this.paused) { this.renderScene(); return; }
    if (this._pumpBroadcasts(dt)) { this.cutsceneFrame(0, input); return; }

    const overlay = this.hud.shopOpen || this.hud.bookOpen;
    if (overlay || this.mode !== 'skate') { this._recLbT0 = 0; this._recLbFill = 0; }
    if (!overlay && input.pressed('mode')) this.setMode(this.mode === 'skate' ? 'build' : 'skate');
    else if (!overlay && input.pressed('factory') && !input.padButtons[10]) {
      this.setMode(this.mode === 'factory' ? 'build' : 'factory');
    }

    if (!overlay && this.mode === 'skate') {
      if (input.pressed('record')) {
        input.suppress(['rush', 'factory']); // LS+RS chord must not also fire Freight Rush or Factory
        this.toggleRecord();
      }
      if (input.pressed('cancel')) this.cancelRecord();
      if (input.pressed('respawn')) {
        if (this.recorder.active) this.retryRecord();
        else this.skater.respawn();
      }
      this._pollRecordLb(input);
      if (input.pressed('rush') && !input.padButtons[11]) this.triggerFreightRush();
      const cruise = this.isCruise();
      this.skater.assist = cruise;
      this.skater.update(dt, cruise ? this.cruise.frame(dt, this.skater, this.world) : input, this.camYaw);
      if (this.recorder.active) {
        this.recorder.update(dt, this.skater.snapshot(), this.skater.captureState());
        if (this.recorder.tooLong) { this.cancelRecord(); this.hud.toast(`Loop too long (max ${this.recorder.maxDuration}s — upgrade Ghost Tape for longer runs)`, 'warn'); }
        else if (this.recorder.checkAutoClose(this.skater.pos)) this.toggleRecord(true);
      }
      const snap = this.skater.snapshot();
      const wasInside = this.actor.inside;
      this.actor.interact(this.world, snap.x, snap.y, snap.z, this.skater.trickState(), this.stats, this.fx);
      for (const id of this.actor.inside) if (!wasInside.has(id)) this.stats.gateCombo(this.actor.mult);
      if (this.skater.mode === 'grind') this.fx.sparks(snap.x, snap.y + 0.05, snap.z, this.sparkColor(), 2, 3.5);
      const sk = this.skater;
      const crew = interactPlayerWithCrew(sk.pos, sk.heading, sk.speed, this.ghosts, this.fx, this.time);
      sk.applyCrewDraft(crew.drafting, dt);
      if (crew.highFive) { sk.onHighFive(crew.highFive); this.sfx.chime(2); }
    } else if (!overlay && this.mode === 'build') {
      this.build.update(dt, input);
    } else if (!overlay && this.mode === 'factory') {
      this.hud.factoryInput(input);
      if (this.mode === 'factory') this.build.updateFactory(dt, input);
    }

    // world + ghosts keep running in both modes (the factory never stops)
    this.stats.now = this.time;
    const rRes = this.stats.updateRush(dt);
    if (rRes?.won) {
      const sp = this.skater.special;
      sp.value = 1; sp.ready = true; sp.remaining = 12;
      this.sfx.goal();
      this.hud.toast('⚡ RUSH JACKPOT! +' + rRes.jackpot + ' CRED + SPECIAL!');
    } else if (rRes?.ended && !rRes?.won) this.hud.toast('Freight Rush ended', 'info');
    this.crewTime += dt; // Only advance the common cycle clock while the yard is running.
    this.world.update(dt, this.stats, this.craftSink);
    this.skater.followDynamicRail?.();
    for (const g of this.ghosts) {
      g.actor.bagCap = this.actor.bagCap; // Bigger Bag upgrades the whole crew
      g.update(dt, this.world, this.stats, this.fx, this.crewTime);
      if (!g.waiting && g.broken < 0 && g.glitch <= 0 && g.model.root.visible && g.sample(g.t).flags & FLAG.grinding && Math.random() < 0.5) {
        const p = g.model.root.position;
        this.fx.sparks(p.x, p.y + 0.05, p.z, g.color, 1, 3);
      }
    }
    collideGhosts(this.ghosts, this.fx, this.time);
    this.stats.maxGhosts = Math.max(this.stats.maxGhosts, this.ghosts.filter((g) => g.broken < 0).length);
    // queued Level-Up: open on the first calm, grounded moment (never mid-combo / mid-air / while recording)
    if (this.upgrades?.pending.length) {
      // wall clock, so a slow frame rate (dt is capped) never stretches the 0.35 s landing beat
      const now = performance.now();
      if (!this.levelUpReady()) this._levelUpCalm = 0;
      else if (!this._levelUpCalm) this._levelUpCalm = now;
      else if (now - this._levelUpCalm > 350) { this._levelUpCalm = 0; this.openLevelUp(); }
    }
    if (this.validateTimer >= 0) { this.validateTimer -= dt; if (this.validateTimer < 0) this.validateGhosts(); }
    this.fx.update(dt);
    this.env.update?.(dt);

    // player model
    const s = this.skater.snapshot();
    this.model.root.position.set(s.x, s.y, s.z);
    this.model.root.rotation.set(0, s.yaw, 0);
    const sk = this.skater;
    applyPose(this.model, s.pose, s.p1, s.p2, s.boardYaw, this.time, dt, {
      steer: sk.steerSmooth,
      landImpact: sk.landImpact,
      speed: sk.speed,
      vy: sk.vy,
      fakie: sk.fakie,
      doubleFlip: !!sk.flip?.doubled,
      manualRoll: sk.manual ? (sk.manualExt?.roll ?? 0) : 0,
      grindFlip: sk.mode === 'grind' && !!sk.grind?.grindFlip,
    });
    // Spin-Cast Drum: bank the whole rig around the drum axis; otherwise apply ramp-transition / 90° vert-air tilt.
    const roll = sk.surfaceRoll?.();
    if (roll) this.model.root.quaternion.premultiply(_rollQ.setFromAxisAngle(_rollAxis.set(roll.axis.x, roll.axis.y, roll.axis.z), roll.angle));
    else if (sk.surfaceTilt) this.model.root.quaternion.premultiply(sk.surfaceTilt);
    updateCargo(this.model, this.actor.bag, this.time);
    if (this.ring.visible) { this.ring.children[0].scale.setScalar(1 + Math.sin(this.time * 6) * 0.08); this.ring.rotation.y += dt; }

    // audio loops (updateWorld owns the listener; updateSkate owns roll/grind/foley)
    this.sfx.updateAmbience(dt);
    this.env.setListener?.(this.camera.position);
    this.sfx.updateWorld(this.world, this.skater.pos, this.camYaw, dt);
    this.bgm.setMuffled?.(this.hud.bookOpen || this.hud.shopOpen);
    if (this.mode === 'skate') {
      this.sfx.updateSkate?.({
        mode: sk.mode,
        speed: sk.speed,
        steer: sk.steerSmooth,
        manual: sk.manual,
        braking: sk.isBraking,
        pushing: sk.pushing,
        airTime: sk.airTime,
        grindKind: sk.grind?.kind || 'rail',
      }, dt);
    } else {
      this.sfx.updateSkate?.({ mode: 'ground', speed: 0, steer: 0, manual: false, braking: false, pushing: false, airTime: 0 }, dt);
    }

    this.updateCamera(dt);
    this.hud.popTick(dt, this.skaterHeadScreen());
    this.updateGoals(dt);
    this._guideT -= dt;
    if (this._guideT <= 0) {
      this._guideT = 0.25;
      try { resolveGuide(this, this.guideState); } catch (err) { console.error('[GW guide] resolve failed', err); this.guideState.mode = 'off'; }
    }
    this.guideFx.update(dt, this.guideState, this);
    try {
      this.hud.syncDevice?.(input.lastDevice); // HUD owns the unified KB/M vs pad device (mouse also flips it)
      const device = this.hud.device || input.lastDevice;
      this.hud.update({ skater: sk, stats: this.stats, actor: this.actor, recorder: this.recorder, mode: this.mode, dt, device, recCancelHold: this._recLbFill || 0 });
      this.hud.updateGuide(this.guideState, this, dt);
      this.hud.hints(this.mode, device, {
        recording: this.recorder.active,
        recCancelHold: this._recLbFill || 0,
        rushTokens: this.stats.rushTokens || 0,
        snapMode: this.build.effectiveSnapMode?.() ?? 'smart',
        snapDeg: this.build.snapAngleDeg?.() ?? 0,
      });
      this.hud.factoryTick(this.ghosts);
      if (device !== this._lastDev) { this._lastDev = device; this.hud.setMode(this.mode, device); }
    } catch (hudErr) {
      this._hudErrors = (this._hudErrors ?? 0) + 1;
      if (this._hudErrors <= 3 || this._hudErrors % 120 === 0) console.error('[GW hud] update failed (3D render kept alive):', hudErr);
    }

    this.autosaveT = (this.autosaveT ?? 0) + dt;
    if (this.autosaveT > 15 || (this.saveAt && this.time > this.saveAt)) { this.save(); this.autosaveT = 0; this.saveAt = 0; }

    const t0 = performance.now();
    this.renderScene();
    const renderMs = performance.now() - t0;
    const gapMs = this._lastFrameT ? t0 - this._lastFrameT : 0;
    this._lastFrameT = t0 + renderMs;
    if (renderMs > 120 || gapMs > 250) {
      console.warn(`[GW stall] gap=${gapMs.toFixed(0)}ms render=${renderMs.toFixed(0)}ms mode=${this.mode}`);
    }
  }

  // ---------------- GRIND FM broadcasts ----------------
  /**
   * One cutscene frame: the yard keeps living (world, crew, conveyors, ocean, monorail, resource glow) while the
   * skater is frozen and The Automator flies the camera. Space / Enter / Esc or pad A / B / Start skip after the
   * debounce; Build / Pause / Shop / Factory toggles are swallowed.
   */
  cutsceneFrame(dt, input) {
    const bc = this.broadcast;
    if (bc.canSkip) {
      const fp = input.framePressed;
      const key = fp && (fp.has('Space') || fp.has('Enter') || fp.has('NumpadEnter') || fp.has('Escape'));
      const pad = [0, 1, 9].some((i) => input.padButtons[i] && !input.prevPadButtons[i]);
      if (key || pad) {
        bc.skip();
        // the skip press must not also ollie / grab / record / pause on the first live frame
        input.suppress(['ollie', 'grab', 'del', 'record', 'menu']);
      }
    }
    this.stats.now = this.time;
    this.crewTime += dt; // Only advance the common cycle clock while the yard is running.
    this.world.update(dt, this.stats, this.craftSink);
    for (const g of this.ghosts) {
      g.actor.bagCap = this.actor.bagCap;
      g.update(dt, this.world, this.stats, this.fx, this.crewTime);
    }
    collideGhosts(this.ghosts, this.fx, this.time);
    this.fx.update(dt);
    this.env.update?.(dt);
    const s = this.skater.snapshot();
    this.model.root.position.set(s.x, s.y, s.z);
    this.model.root.rotation.y = s.yaw;
    applyPose(this.model, s.pose, s.p1, s.p2, s.boardYaw, this.time, dt, { steer: 0, landImpact: 0, speed: 0, vy: 0 });
    updateCargo(this.model, this.actor.bag, this.time);
    this.sfx.updateAmbience(dt, this.camera.position);
    this.env.setListener?.(this.camera.position);
    this.sfx.updateSkate?.({ mode: 'ground', speed: 0, steer: 0, manual: false, braking: false, pushing: false, airTime: 0 }, dt);
    if (bc.active) bc.update(dt);
    else this.updateCamera(dt); // skipped this frame: start blending back to the chase cam right away
    this.renderScene();
  }

  /** Chase-cam pose the gameplay camera would take right now (no side effects): the cutscene's landing pose. */
  chasePose() {
    const cam = this.camera;
    const save = { pos: this.camPos.clone(), look: this.camLook.clone(), init: this._camInit, cp: cam.position.clone(), cq: cam.quaternion.clone(), fov: cam.fov, yaw: this.camYaw, blend: this.modeBlend };
    this._camInit = false;
    this.updateCamera(0);
    const out = { pos: this.camPos.clone(), look: this.camLook.clone(), fov: this.baseFov + Math.min(14, this.skater.speed * 0.55) };
    this.camPos.copy(save.pos); this.camLook.copy(save.look); this._camInit = save.init;
    cam.position.copy(save.cp); cam.quaternion.copy(save.cq); this.camYaw = save.yaw; this.modeBlend = save.blend;
    if (cam.fov !== save.fov) { cam.fov = save.fov; cam.updateProjectionMatrix(); }
    return out;
  }

  /** Queue the district stinger(s) for freshly unlocked zones — once per zone per save. */
  queueDistrictBroadcast(zones = []) {
    if (NO_AUTO_BROADCAST) return;
    for (const z of zones) {
      const id = DISTRICT_BROADCASTS[z];
      if (!id || this.seenBroadcasts.has(id) || this._bcQueue.includes(id)) continue;
      this._bcQueue.push(id);
      this.broadcast.prewarm(id);
    }
    if (this._bcQueue.length) this._bcAt = Math.max(this._bcAt || 0, performance.now() + DISTRICT_BROADCAST_DELAY * 1000);
  }

  /** Live frame: start the next queued stinger once the beat has passed and the player is free. Returns true if one began. */
  _pumpBroadcasts(dt) {
    if (!this._bcQueue.length || this.broadcast.active) return false;
    void dt;
    const late = (performance.now() - (this._bcAt || 0)) / 1000; // wall clock: slow frames never stretch the beat
    if (late < 0) return false;
    if (this.mode === 'factory' || this.recorder.active || this._pendingRetake || this.modalOpen() || this.hud.shopOpen || this.hud.bookOpen) return false;
    if (this.skater.mode === 'air' && late < 4) return false; // let a trick land first (max 4 s)
    const id = this._bcQueue.shift();
    if (this.mode !== 'skate') this.setMode('skate');
    this.seenBroadcasts.add(id);
    this.saveSoon();
    this.skater.endCombo?.(false);
    this._bcAt = performance.now() + 600; // a breath between back-to-back stingers
    return this.broadcast.play(id);
  }

  /** Pause menu → REPLAY INTRO. */
  replayIntro() {
    if (this.paused) this.toggleMenu(false);
    if (this.recorder.active) this.cancelRecord();
    if (this.mode !== 'skate') this.setMode('skate');
    this.broadcast.play('intro');
  }

  // WebGLAnimation requests its next frame before calling us. Keep render failures inside
  // this frame; otherwise the HUD continues ticking while the canvas retains its last image.
  renderScene() {
    this.minimap.setActive(this.started && !this.paused && !this._pendingRetake && !this.broadcast?.active && this.mode === 'skate'
      && !this.hud.shopOpen && !this.hud.bookOpen);
    this.minimap.update(this.camera, this.skater.pos, this.skater.heading);
    try {
      this.quality.render(this.scene, this.camera);
    } catch (error) {
      this._renderErrors = (this._renderErrors ?? 0) + 1;
      if (this._renderErrors <= 3 || this._renderErrors % 120 === 0) console.error('[GW render] scene failed; retrying without transient FX', error);
      const sprites = this.fx?.pops.map((p) => p.s) ?? [];
      const points = this.fx?.points;
      const previous = sprites.map((s) => s.visible);
      const pointsVisible = points?.visible;
      try {
        for (const s of sprites) s.visible = false;
        if (points) points.visible = false;
        this.renderer.setRenderTarget(null);
        this.renderer.clear();
        this.renderer.render(this.scene, this.camera);
      } catch (fallbackError) {
        if (this._renderErrors <= 3 || this._renderErrors % 120 === 0) console.error('[GW render] direct scene retry failed', fallbackError);
      } finally {
        sprites.forEach((s, i) => { s.visible = previous[i]; });
        if (points) points.visible = pointsVisible;
        this.renderer.setRenderTarget(null);
      }
    }
  }

  ghostHandlers() {
    return this._ghostHandlers ??= {
      del: (id) => this.deleteGhost(id),
      focus: (id) => this.focusGhost(id),
      retake: (id) => this.startRetake(id),
      toggle: (id) => this.toggleGhostEnabled(id),
      teleport: (id) => this.teleportToGhost(id),
      record: () => this.recordNewGhost(),
      clone: (id) => this.cloneCrewGhost(id),
      cloneInfo: (g) => {
        const max = this.maxClonesPerGhost ?? 0;
        const rootId = g.cloneOf ?? g.id;
        return { max, count: this.clonesOf(rootId), cost: 60, cred: this.stats.cred || 0 };
      },
    };
  }

  // ---------------- factory crew actions ----------------
  toggleGhostEnabled(id) {
    const g = this.ghosts.find((x) => x.id === id);
    if (!g) return;
    g.enabled = g.enabled === false;
    this.onGhostsChanged();
    this.hud.toast(`${g.name} ${g.enabled ? 'back on the line' : 'paused'}`, 'info');
  }

  /** Skate: warp the skater onto the ghost's start ring. Build: fly the camera there. */
  teleportToGhost(id) {
    const g = this.ghosts.find((x) => x.id === id);
    if (!g?.frames?.length) return;
    if (this.mode === 'build' || this.recorder.active) { this.focusGhost(id); this.hud.toast(`${g.name}'s start ring`, 'info'); return; }
    const sp = g.startPoint();
    this.skater.retryAt(sp.x, sp.z, sp.yaw);
    this.camYaw = sp.yaw;
    this.sfx.click?.();
    this.hud.toast(`Teleported to ${g.name}'s start ring`, 'info');
  }

  recordNewGhost() {
    if (this.recorder.active) { this.hud.toast('Already recording — skate back through the ring', 'warn'); return; }
    if (this.mode !== 'skate') this.setMode('skate');
    this.toggleRecord();
  }

  focusGhost(id) {
    const g = this.ghosts.find((x) => x.id === id);
    if (g && this.mode === 'factory') this.build.follow = g;
    else if (g) { const sp = g.startPoint(); this.build.target.set(sp.x, 0, sp.z); }
  }

  /** Skater's head (pos + 2.3 m) in viewport px for the player event stickers; null when behind the camera. */
  skaterHeadScreen() {
    const p = this.skater?.pos;
    if (!p) return null;
    const v = this._popHead.set(p.x, p.y + 2.3, p.z).project(this.camera);
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || v.z > 1) return null;
    return { x: (v.x + 1) * 0.5 * window.innerWidth, y: (1 - v.y) * 0.5 * window.innerHeight, visible: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 };
  }

  updateCamera(dt) {
    const sk = this.skater;
    // skate chase cam (in Caveman run mode, hold camera steady like a 3D platformer when running sideways/back)
    const lookDrag = this.input?.consumeLookDelta?.() || 0;
    if (lookDrag) { this.camYaw -= lookDrag * 0.0055; this._touchLookT = 0.45; }
    let d = sk.heading - this.camYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if ((this._touchLookT ?? 0) > 0) this._touchLookT -= dt;
    else if (sk.walking) {
      const rs = this.input?.rightStick?.();
      if (rs && Math.abs(rs.x) > 0.15) this.camYaw -= rs.x * 2.4 * dt;
      else if (sk.speed > 1.0 && Math.cos(d) > 0.25) this.camYaw += d * Math.min(1, dt * 0.75);
    } else {
      const followRate = sk.mode === 'air' ? (sk.vert ? 0.4 : 1.6) : sk.mode === 'grind' ? 4 : 3.2;
      if (sk.speed > 0.5 || sk.mode !== 'ground') this.camYaw += d * Math.min(1, dt * followRate);
    }
    const dist = 7.2 + Math.min(4, sk.speed * 0.12);
    const height = 3.2 + (sk.mode === 'air' ? 0.6 : 0);
    const sp = new THREE.Vector3(sk.pos.x - Math.sin(this.camYaw) * dist, sk.pos.y + height, sk.pos.z - Math.cos(this.camYaw) * dist);
    // keep the camera inside the yard walls and above terrain
    const lim = (v, h) => Math.max(-h + 0.8, Math.min(h - 0.8, v));
    const cx = lim(sp.x, HALF_W), cz = lim(sp.z, HALF_H);
    if (cx !== sp.x || cz !== sp.z) sp.y += Math.min(3, Math.hypot(cx - sp.x, cz - sp.z) * 0.6);
    sp.x = cx; sp.z = cz;
    // don't let walls, fences and props get between the camera and the skater: march out from the
    // pivot and stop just short of the first solid sample, lifting a little when pulled in
    const px = sk.pos.x, py = sk.pos.y + 1.6, pz = sk.pos.z;
    const steps = 24;
    let free = 1;
    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      const x = px + (sp.x - px) * f, y = py + (sp.y - py) * f, z = pz + (sp.z - pz) * f;
      if (this.world.heightAt(x, z, y) > y - 0.35) { free = Math.max(0.18, (k - 1.6) / steps); break; }
    }
    if (free < 1) {
      sp.set(px + (sp.x - px) * free, py + (sp.y - py) * free + (1 - free) * 1.6, pz + (sp.z - pz) * free);
    }
    const gh = this.world.heightAt(sp.x, sp.z, sp.y);
    if (gh < 50) sp.y = Math.max(sp.y, gh + 1.2);
    const sl = new THREE.Vector3(sk.pos.x + Math.sin(this.camYaw) * 3, sk.pos.y + 1.3, sk.pos.z + Math.cos(this.camYaw) * 3);
    if (sk.mode === 'air' && sk.predictedLanding &&
        [sk.predictedLanding.x, sk.predictedLanding.y, sk.predictedLanding.z, sk.predictedLanding.t].every(Number.isFinite) &&
        sk.predictedLanding.t >= 0 && sk.predictedLanding.t < 1.2) {
      const lookWeight = 0.28 * (1 - sk.predictedLanding.t / 1.2);
      sl.lerp(new THREE.Vector3(sk.predictedLanding.x, sk.predictedLanding.y + 0.9, sk.predictedLanding.z), lookWeight);
    }

    const target = this.mode !== 'skate' ? 1 : 0;
    this.modeBlend += (target - this.modeBlend) * Math.min(1, dt * 5);
    const e = this.modeBlend;
    let pos = sp, look = sl;
    if (e > 0.001) {
      const bp = this.build.cameraPose();
      pos = sp.clone().lerp(bp.pos, e);
      look = sl.clone().lerp(bp.look, e);
    }
    if (!this._camInit) { this.camPos.copy(pos); this.camLook.copy(look); this._camInit = true; }
    const k = this.mode !== 'skate' || e > 0.02 ? 1 : Math.min(1, dt * 10);
    if (pos.toArray().every(Number.isFinite) && look.toArray().every(Number.isFinite)) {
      this.camPos.lerp(pos, k);
      this.camLook.lerp(look, k);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    const fov = (this.baseFov + Math.min(14, sk.speed * 0.55)) * (1 - e) + 40 * e;
    if (Number.isFinite(fov) && fov > 1 && fov < 179 && Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4); this.camera.updateProjectionMatrix(); }
  }

  attractCam(dt) {
    const a = this.time * 0.08;
    this.camera.position.set(Math.sin(a) * 60, 32, Math.cos(a) * 60);
    this.camera.lookAt(0, 0, 0);
    this.crewTime += dt;
    this.world.update(dt, this.stats, null);
    for (const g of this.ghosts) g.update(dt, this.world, this.stats, null, this.crewTime);
    collideGhosts(this.ghosts, null, this.time);
    this.fx.update(dt);
    const s = this.skater.snapshot();
    this.model.root.position.set(s.x, s.y, s.z);
    this.model.root.rotation.y = s.yaw;
    applyPose(this.model, s.pose, s.p1, s.p2, s.boardYaw, this.time, dt);
  }

  updateGoals(dt) {
    this.goalT = (this.goalT ?? 0) + dt;
    if (this.goalT < 0.4) return;
    this.goalT = 0;
    if (this.progression.update(this.stats).length) { this.sfx.contract(); this.saveSoon(); }
  }

  // ---------------- UI ----------------
  start() {
    if (this.started) return;
    this.started = true;
    this._live = true;
    this.sfx.init();
    this.broadcast.prewarm();
    this.sfx.startAmbience();
    if (!this._introMusicNext) this.bgm.start(); // New Game with the intro: the broadcast cues track #1 itself
    document.getElementById('title').classList.add('hidden');
    this.hud.show();
    this.clock.getDelta();
    this._camInit = false;
  }

  setupMenus() {
    const title = document.getElementById('title');
    document.getElementById('title-actions')?.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-title]');
      if (b && !b.disabled) this.titleAction(b.dataset.title);
    });
    // clicking the bare backdrop takes the primary action (never while a modal sits on top)
    title.addEventListener('click', (e) => { if (e.target.id === 'title' && !this.modalOpen()) this.titleAction('primary'); });
    const menu = document.getElementById('menu');
    menu.addEventListener('click', (e) => {
      const act = e.target.closest?.('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'resume') this.toggleMenu(false);
      if (act === 'save') this.openSaveModal('save');
      if (act === 'load') this.openSaveModal('load');
      if (act === 'newgame') this.confirmNewGame();
      if (act === 'settings') this.settingsUi.open();
      // touch-only shortcuts for things that used to be on-screen buttons
      const pulse = { 't-rush': 'rush', 't-walk': 'dismount' }[act];
      if (pulse) { this.toggleMenu(false); this.input.virtualPulse(pulse); return; }
      if (act === 't-bag') { document.body.classList.toggle('touch-bag'); this.toggleMenu(false); return; }
      if (act === 'controls') this.openControls();
      if (act === 'tree') this.openTree();
      if (act === 'replay-intro') { this.replayIntro(); return; }
      if (act === 'mainmenu') this.toMainMenu();
      this.refreshPauseMenu(); // HUD's own listener (shop / skip / replay tutorial) has already run
    });
  }

  /** Cruise (one-button) controls: chosen in the pause menu, or automatic on touchscreens. */
  isCruise() {
    return this.controlScheme === 'cruise' || (this.controlScheme === 'auto' && this.input.lastDevice === 'touch');
  }

  // ---------------- settings: graphics / audio / gameplay ----------------
  initSettings() {
    this.quality = new QualityController({ renderer: this.renderer, post: this.post, env: this.env, fx: this.fx, scene: this.scene });
    this.deviceEnv = readDeviceEnv(this.renderer);
    this.deviceFp = Gfx.deviceFingerprint(this.deviceEnv);
    this.fpsMeter = { acc: 0, n: 0, fps: 0 };
    this._capAt = 0;
    this.fpsEl = document.getElementById('fps-readout');
    // ?gfx=<auto|ultra|high|medium|low|lowest> forces a mode for this session (not saved); ?perf pins High so
    // draw-call / triangle captures stay comparable run to run.
    const q = new URLSearchParams(location.search);
    const forced = q.get('gfx');
    this._gfxForced = Gfx.QUALITY_MODES.includes(forced) && forced !== 'custom' ? forced : (q.has('perf') ? 'high' : null);
    this.applyGraphicsMode();
    this.applySettings({ audio: true, fpsCap: true, hud: true, controls: true, camera: true, gameplay: true });
    this.settingsUi = new SettingsPanel(this);
  }

  saveSettings() { Settings.saveSettings(this.settings); }

  /** (Re)build the active graphics from the quality mode: Auto resumes this device's learned step, or guesses and tunes. */
  applyGraphicsMode() {
    const mode = this._gfxForced ?? this.settings.quality;
    if (mode === 'auto') {
      const saved = Settings.loadAutoStep(this.deviceFp);
      const guess = Gfx.detectDevice(this.deviceEnv);
      const start = saved ? saved.step : guess.step;
      this.gfxAdapter = Gfx.createAdapter({ step: start, calibrating: !saved, fpsCap: this.settings.fpsCap, settle: 4 });
      if (!saved) console.info(`[GW gfx] auto: first run on this device, starting at step ${start} (score ${guess.score}; ${guess.flags.join(', ') || 'no flags'})`);
      this.quality.apply(Gfx.graphicsAtStep(start));
    } else {
      this.gfxAdapter = null;
      this.quality.apply(mode === 'custom' ? this.settings.custom : Gfx.presetGraphics(mode));
    }
    this.updateFpsReadout();
  }

  setQualityMode(mode) {
    this._gfxForced = null;
    this.settings.quality = mode;
    this.applyGraphicsMode();
    this.saveSettings();
  }

  /** A single option was changed by hand: becomes Custom (or the preset it happens to match). */
  setCustomGraphics(g) {
    this._gfxForced = null;
    const norm = Gfx.normalizeGraphics(g);
    this.settings.custom = norm;
    this.settings.quality = Gfx.presetFor(norm);
    if (this.settings.quality === 'custom') { this.gfxAdapter = null; this.quality.apply(norm); this.updateFpsReadout(); }
    else this.applyGraphicsMode();
    this.saveSettings();
  }

  recalibrateGraphics() {
    Settings.clearAutoStep(this.deviceFp);
    this.setQualityMode('auto');
  }

  /** Per-frame: FPS meter, quality-controller housekeeping and the Auto adapter. */
  gfxTick(raw) {
    const m = this.fpsMeter;
    if (raw > 0 && raw < 0.5) { m.acc += raw; m.n++; }
    if (m.acc >= 0.5) {
      m.fps = m.n / m.acc; m.acc = 0; m.n = 0;
      this.updateFpsReadout();
      if (this.settingsUi?.isOpen) this.settingsUi.refreshStatus();
    }
    this.quality.frame(raw);
    const ad = this.gfxAdapter;
    if (!ad || document.hidden) return;
    const wasCalibrating = ad.calibrating;
    const r = Gfx.adapterFrame(ad, raw);
    if (r) {
      console.info(`[GW gfx] auto ${r.action} → step ${r.step}/${Gfx.MAX_STEP} at ${r.fps} fps`);
      this.quality.apply(Gfx.graphicsAtStep(r.step));
      if (!this._gfxForced) Settings.saveAutoStep(this.deviceFp, r.step, r.fps);
      if (this.settingsUi?.isOpen) this.settingsUi.render();
    } else if (wasCalibrating && !ad.calibrating && !this._gfxForced) {
      Settings.saveAutoStep(this.deviceFp, ad.step, ad.fps);
    }
  }

  updateFpsReadout() {
    if (!this.fpsEl || !this.settings.showFps || !this.quality?.g) return;
    this.fpsEl.textContent = Gfx.describe(this.quality.g, this._gfxForced ?? this.settings.quality, this.fpsMeter.fps);
  }

  /** Push (parts of) this.settings into the live systems. */
  applySettings(parts = {}) {
    const s = this.settings;
    if (parts.audio) {
      const a = s.audio, on = !a.muted;
      if (this.sfx.enabled !== on) this.sfx.enabled = on;
      this.sfx.setVolume(a.master * a.sfx);
      this.bgm.setVolume(a.master * a.music);
      this.bgm.setMuted(!on);
      this.broadcast.setVoiceVolume(on ? a.master * a.voice : 0);
      if (!on) this.radio?.cancel();
    }
    if (parts.fpsCap) { this._capAt = 0; if (this.gfxAdapter) this.gfxAdapter.fpsCap = s.fpsCap; }
    if (parts.hud) {
      this.fpsEl?.classList.toggle('hidden', !s.showFps);
      this.updateFpsReadout();
      this.applyUiScale();
    }
    if (parts.controls) this.controlScheme = s.controls;
    if (parts.camera) this.baseFov = s.fov;
    if (parts.gameplay) this.fx.ghostPopsEnabled = s.ghostPops;
  }

  toggleMenu(force) {
    const next = force ?? !this.paused;
    if (!next) this.closeModals();
    this.paused = next;
    document.getElementById('menu').classList.toggle('hidden', !this.paused);
    this.sfx.updateSkate?.({ mode: 'ground', speed: 0, steer: 0, manual: false, braking: false, pushing: false, airTime: 0 }, 0.05);
    if (this.paused) { this.bgm.pause(); this.radio?.pause(); this.refreshPauseMenu(); this._navEl = null; }
    else { this.bgm.resume(); this.radio?.resume(); }
  }

  /** Pause-menu labels that depend on live state (sound / ghost pops / tutorial skip vs replay). */
  refreshPauseMenu() {
    const menu = document.getElementById('menu');
    if (!menu) return;
    const btn = (a) => menu.querySelector(`[data-act="${a}"]`);
    const bag = btn('t-bag'); if (bag) bag.textContent = document.body.classList.contains('touch-bag') ? 'HIDE BAG' : 'SHOW BAG';
    const tutDone = !!this.tutorial?.done;
    btn('skip-tut')?.classList.toggle('hidden', tutDone);
    btn('replay-tut')?.classList.toggle('hidden', !tutDone);
  }

  showTitle() {
    document.getElementById('title').classList.remove('hidden');
    this._navEl = null;
    this.refreshTitle();
  }

  /** Main Menu: autosave, end the run, back to the title with the yard still running behind it. */
  toMainMenu() {
    if (this.broadcast.active) this.broadcast.skip();
    if (this.recorder.active) { this.recorder.cancel(); this.ring.visible = false; }
    if (this._pendingRetake) { this._pendingRetake = null; this.hud.retakeModal?.(null); }
    this._closeLevelUp(); // the pick stays pending in the save and re-opens on the next calm landing
    for (const g of this.ghosts) if (g.pacerMode) this.endPacer(g);
    this.skater.endCombo(false);
    this.saveToSlot(Saves.AUTO_SLOT, undefined, { silent: true });
    this.toggleMenu(false);
    if (this.mode !== 'skate') this.setMode('skate');
    if (this.hud.shopOpen) this.hud.toggleShop(false);
    if (this.hud.bookOpen) this.hud.toggleBook(false);
    this.started = false;
    this._live = false;
    this.bgm.stop(); this.radio?.cancel();
    this.sfx.setLoops(0, 0);
    document.getElementById('hud').classList.add('hidden');
    this.showTitle();
  }

  // ---------------- main menu (title) ----------------
  /** Rebuild the title button bar: CONTINUE / RESUME RUN / NEW GAME primary, NEW GAME + LOAD GAME secondary. */
  refreshTitle() {
    const title = document.getElementById('title');
    const primary = document.getElementById('start-btn');
    if (!title || !primary) return;
    const latest = Saves.latestSlot();
    const mode = this._live ? 'resume' : latest ? 'continue' : 'new';
    primary.dataset.mode = mode;
    const lbl = primary.querySelector('.tb-lbl');
    const sub = primary.querySelector('.tb-sub');
    if (lbl) lbl.textContent = mode === 'resume' ? 'RESUME RUN' : mode === 'continue' ? 'CONTINUE' : 'NEW GAME';
    if (sub) {
      const tier = (t) => (t === 'LEGEND' ? 'LEGEND' : `T${t}`);
      sub.textContent = mode === 'resume' ? 'BACK TO YOUR CURRENT RUN'
        : mode === 'continue' ? `${latest.label} · ${tier(latest.tier)} · ${latest.cred} CRED` : '';
      sub.classList.toggle('hidden', mode === 'new');
    }
    document.getElementById('title-new')?.classList.toggle('hidden', mode === 'new');
    const load = document.getElementById('title-load');
    if (load) { load.disabled = !latest; load.title = latest ? 'Load a saved game' : 'No saves yet'; }
  }

  titleAction(kind) {
    if (this._booting || this.modalOpen()) return;
    if (kind === 'primary') {
      const mode = document.getElementById('start-btn')?.dataset.mode;
      if (mode === 'resume') { this.start(); return; }
      if (mode === 'continue') { this.continueLatest(); return; }
      this.openRiderModal();
      return;
    }
    if (kind === 'new') this.confirmNewGame();
    if (kind === 'load') this.openSaveModal('load');
    if (kind === 'settings') this.settingsUi.open();
  }

  continueLatest() {
    const latest = Saves.latestSlot();
    if (!latest) { this.newGame(); return; }
    // the title backdrop already mirrors this exact save: just drop in
    if (this._bg && this._bg.id === latest.id && this._bg.savedAt === latest.savedAt) {
      this._enterGameplay();
      this.hud.toast(`CONTINUING ${latest.label}`, 'info');
      return;
    }
    this.loadFromSlot(latest.id);
  }

  confirmNewGame() {
    if (!this._live && !Saves.hasAnySave()) { this.openRiderModal(); return; }
    this.confirm({
      title: 'START A NEW GAME?',
      body: 'Fresh starter yard, tier 1, tutorial from the top. Your <b>named saves are kept</b>; the <b>AUTOSAVE</b> is replaced.'
        + (this._live ? '<br>Unsaved progress in this run will be lost.' : ''),
      yes: 'NEW GAME', danger: true,
      onYes: () => this.openRiderModal(),
    });
  }

  // ---------------- skater select modal (new game) ----------------
  setRider(id) {
    const valid = RIDERS.some((r) => r.id === id) ? id : DEFAULT_RIDER_ID;
    this.riderId = valid;
    return setRiderId(valid);
  }

  openRiderModal() {
    this._riderChoice = this.riderId || DEFAULT_RIDER_ID;
    const modal = document.getElementById('rider-modal');
    if (!modal) { this.newGame(); return; }
    modal.classList.remove('hidden');
    document.activeElement?.blur?.();
    this._navEl = null;
    this.renderRiderModal();
    this.sfx.click?.();
  }

  closeRiderModal() {
    const modal = document.getElementById('rider-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    this._navEl = null;
  }

  renderRiderModal() {
    const grid = document.getElementById('rd-grid');
    if (!grid) return;
    const base = (import.meta.env?.BASE_URL || '/');
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    grid.innerHTML = RIDERS.filter((r) => r.unlocked).map((r) => {
      const sel = r.id === this._riderChoice;
      return `<button type="button" class="rd-opt${sel ? ' is-sel' : ''}" style="--c:${esc(r.accent)}" data-rd="pick" data-id="${esc(r.id)}">
        <span class="rd-bar"></span>
        <span class="rd-thumb"><img src="${esc(base + r.thumb)}" alt="${esc(r.name)}" loading="eager"></span>
        <span class="rd-nm">${esc(r.name)}</span>
        <span class="rd-tag">${esc(r.tagline)}</span>
        <span class="rd-pick">${sel ? 'SELECTED' : 'SELECT'}</span>
      </button>`;
    }).join('');
    this._navEl = null;
  }

  // ---------------- modals: save / load + confirm ----------------
  modalOpen() {
    const open = (id) => { const el = document.getElementById(id); return !!el && !el.classList.contains('hidden'); };
    return open('confirm-modal') || open('rider-modal') || open('save-modal') || open('controls-modal') || open('tree-modal') || open('settings-modal');
  }

  /** Esc / pad B: close the top-most layer only (confirm → rider/save/load → pause menu). */
  backOut() {
    if (!document.getElementById('confirm-modal').classList.contains('hidden')) { this.closeConfirm(false); return; }
    if (!document.getElementById('rider-modal')?.classList.contains('hidden')) { this.closeRiderModal(); return; }
    if (!document.getElementById('save-modal').classList.contains('hidden')) { this.closeSaveModal(); return; }
    if (!document.getElementById('controls-modal').classList.contains('hidden')) { this.closeControls(); return; }
    if (!document.getElementById('tree-modal')?.classList.contains('hidden')) { this.closeTree(); return; }
    if (this.settingsUi?.isOpen) { this.settingsUi.close(); return; }
    if (this.paused) this.toggleMenu(false);
  }

  closeModals() { this.closeConfirm(false); this.closeRiderModal(); this.closeSaveModal(); this.closeControls(); this.closeTree(); this.settingsUi?.close(); }

  /** Full controls reference, opened from the pause menu (the title screen stays clean). */
  openControls() {
    const modal = document.getElementById('controls-modal');
    modal.classList.remove('hidden');
    document.getElementById('ctl-body')?.scrollTo?.(0, 0);
    this._navEl = null;
  }

  closeControls() {
    const modal = document.getElementById('controls-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    this._navEl = null;
  }

  /** Static crafting production tree reference, opened from the pause menu. */
  openTree() {
    const modal = document.getElementById('tree-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.getElementById('tree-body')?.scrollTo?.(0, 0);
    this._navEl = null;
  }

  closeTree() {
    const modal = document.getElementById('tree-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    this._navEl = null;
  }

  setupSaveUi() {
    const modal = document.getElementById('save-modal');
    modal.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === modal) { this.closeSaveModal(); return; } // backdrop
      const b = e.target.closest?.('[data-sv]');
      if (!b) return;
      const act = b.dataset.sv, id = b.dataset.id;
      if (act === 'close') this.closeSaveModal();
      else if (act === 'save-new') this.requestSaveNamed();
      else if (act === 'save') this.requestSave(id);
      else if (act === 'load') this.requestLoad(id);
      else if (act === 'delete') this.requestDelete(id);
    });
    document.getElementById('sv-new-name')?.addEventListener('input', () => this._syncNewSaveBtn());
    const rd = document.getElementById('rider-modal');
    rd?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === rd) { this.closeRiderModal(); return; }
      const b = e.target.closest?.('[data-rd]');
      if (!b) return;
      const act = b.dataset.rd;
      if (act === 'close') this.closeRiderModal();
      else if (act === 'pick') {
        const id = b.dataset.id;
        if (id) {
          const already = this._riderChoice === id;
          this._riderChoice = id;
          this.setRider(id);
          this.renderRiderModal();
          this.sfx.click?.();
          if (already) { this.closeRiderModal(); this.newGame({ riderId: id }); }
        }
      } else if (act === 'go') {
        const id = this._riderChoice || DEFAULT_RIDER_ID;
        this.closeRiderModal();
        this.newGame({ riderId: id });
      }
    });
    const ctl = document.getElementById('controls-modal');
    ctl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === ctl || e.target.closest?.('[data-ctl="close"]')) this.closeControls();
    });
    const tree = document.getElementById('tree-modal');
    tree?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === tree || e.target.closest?.('[data-tree="close"]')) this.closeTree();
    });
    const cf = document.getElementById('confirm-modal');
    cf.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === cf) { this.closeConfirm(false); return; }
      const v = e.target.closest?.('[data-cf]')?.dataset.cf;
      if (v) this.closeConfirm(v === 'yes');
    });
    // Keyboard for every menu layer. Capture phase so Esc/Enter never leak into gameplay input
    // behind an open modal; the HUD's own capture listener bails out while a modal is open.
    window.addEventListener('keydown', (e) => {
      const layer = this._navLayer();
      if (!layer) return;
      const modal = this.modalOpen();
      const inInput = e.target?.tagName === 'INPUT';
      if (e.code === 'Escape') {
        if (!modal) return; // pause menu: Input's Esc toggles it as before
        e.preventDefault(); e.stopPropagation(); this.backOut(); return;
      }
      if (inInput) {
        if (e.code === 'Enter') {
          e.preventDefault();
          if (e.target.id === 'sv-new-name') this.requestSaveNamed();
        }
        if (modal) e.stopPropagation();
        return;
      }
      if (layer.id === 'settings-modal') {
        const tab = { KeyQ: -1, KeyE: 1, PageUp: -1, PageDown: 1 }[e.code];
        if (tab) { e.preventDefault(); e.stopPropagation(); this.settingsUi.nextTab(tab); return; }
        const side = { ArrowLeft: -1, ArrowRight: 1, KeyA: -1, KeyD: 1 }[e.code];
        const btns = this._syncNav();
        if (side && btns?.[this._navIdx]?.classList.contains('st-row')) { e.preventDefault(); e.stopPropagation(); this.settingsUi.adjustFocused(side); return; }
      }
      const nav = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.code];
      if (nav) { e.preventDefault(); this._moveFocus(nav); if (modal) e.stopPropagation(); return; }
      if (e.code === 'Enter' || e.code === 'NumpadEnter' || (modal && e.code === 'Space')) {
        e.preventDefault(); e.stopPropagation();
        this._activateFocus();
        return;
      }
      if (modal) e.stopPropagation();
    }, true);
  }

  openSaveModal(mode = 'load') {
    this._svMode = mode === 'save' ? 'save' : 'load';
    this._svFlash = null;
    const modal = document.getElementById('save-modal');
    modal.classList.remove('hidden');
    modal.classList.toggle('mode-save', this._svMode === 'save');
    if (this._svMode === 'save') {
      const inp = document.getElementById('sv-new-name');
      if (inp) inp.value = Saves.suggestSaveName();
    }
    document.activeElement?.blur?.();
    this._navEl = null;
    this.renderSaveModal();
    this.sfx.click?.();
  }

  _syncNewSaveBtn() {
    const inp = document.getElementById('sv-new-name');
    const btn = document.getElementById('sv-new-go');
    if (!inp || !btn) return;
    const match = Saves.findByLabel(inp.value);
    btn.textContent = match ? 'OVERWRITE' : 'SAVE';
  }

  closeSaveModal() {
    const modal = document.getElementById('save-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    this._navEl = null;
    if (!document.getElementById('title').classList.contains('hidden')) this.refreshTitle();
  }

  renderSaveModal() {
    const modal = document.getElementById('save-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    const save = this._svMode === 'save';
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const slots = Saves.listSlots();
    const latest = Saves.latestSlot();
    const namedCount = slots.filter((x) => !x.auto && !x.empty).length;
    const validCount = slots.filter((x) => !x.empty).length;
    document.getElementById('sv-mode').textContent = save ? 'SAVE' : 'LOAD';
    document.getElementById('sv-title').textContent = save ? 'SAVE GAME' : 'LOAD GAME';
    document.getElementById('sv-sub').textContent = this._svFlash
      || (save
        ? `${namedCount} named save${namedCount === 1 ? '' : 's'} · autosave is saved separately`
        : `${validCount} save${validCount === 1 ? '' : 's'} on this browser`);
    document.getElementById('sv-create')?.classList.toggle('hidden', !save);
    if (save) this._syncNewSaveBtn();
    const plural = (n, one, many = one + 'S') => `${n} ${n === 1 ? one : many}`;
    const renderRow = (sl) => {
      const isLatest = latest && latest.id === sl.id;
      const pills = sl.empty ? '' : [
        `<span class="sv-pill tier${sl.tier === 'LEGEND' ? ' legend' : ''}">${sl.tier === 'LEGEND' ? 'LEGEND' : 'TIER ' + esc(sl.tier)}</span>`,
        `<span class="sv-pill cred">${esc(sl.cred)} CRED</span>`,
        `<span class="sv-pill">${plural(sl.ghosts, 'GHOST')}</span>`,
        `<span class="sv-pill">${plural(sl.machines, 'MACHINE')}</span>`,
        `<span class="sv-pill">${esc(sl.zones?.unlocked ?? 1)}/${esc(sl.zones?.total ?? 1)} ZONES</span>`,
        sl.bag ? `<span class="sv-pill">BAG ${esc(sl.bag)}</span>` : '',
      ].join('');
      const badges = (sl.auto ? `<span class="sv-badge">${save ? 'AUTO · SEPARATE' : 'AUTO'}</span>` : '')
        + (isLatest ? '<span class="sv-badge latest">LATEST</span>' : '')
        + (sl.corrupt ? '<span class="sv-badge bad">UNREADABLE</span>' : '');
      const acts = [];
      if (save && !sl.auto && !sl.empty) acts.push(`<button type="button" class="sv-go" data-sv="save" data-id="${esc(sl.id)}">OVERWRITE</button>`);
      if (!save && !sl.empty) acts.push(`<button type="button" class="sv-go" data-sv="load" data-id="${esc(sl.id)}">LOAD</button>`);
      if (!(save && sl.auto)) acts.push(`<button type="button" class="sv-del" data-sv="delete" data-id="${esc(sl.id)}">DELETE</button>`);
      const emptyTxt = sl.corrupt ? 'This save could not be read — delete it to remove.' : 'Nothing saved here yet.';
      return `<div class="sv-slot${sl.auto ? ' is-auto' : ''}${sl.empty ? ' is-empty' : ''}${isLatest ? ' is-latest' : ''}" data-slot="${esc(sl.id)}">
        <span class="sv-sw"></span>
        <div class="sv-main">
          <div class="sv-name"><span class="sv-nm">${esc(sl.label)}</span>${badges}<span class="sv-when">${sl.empty ? 'UNREADABLE' : esc(Saves.formatSavedAt(sl.savedAt))}</span></div>
          ${sl.empty ? `<div class="sv-empty">${emptyTxt}</div>` : `<div class="sv-pills">${pills}</div>`}
        </div>
        <div class="sv-acts">${acts.join('')}</div>
      </div>`;
    };
    let html = '';
    if (save) {
      const named = slots.filter((x) => !x.auto);
      const auto = slots.find((x) => x.auto);
      const rows = named.map(renderRow);
      if (!rows.length) rows.push('<div class="sv-empty-list">No named saves yet — enter a name above to save your run.</div>');
      if (auto) rows.push(renderRow(auto));
      html = rows.join('');
    } else {
      html = slots.length
        ? slots.map(renderRow).join('')
        : '<div class="sv-empty-list">No saved games on this browser yet.</div>';
    }
    document.getElementById('sv-list').innerHTML = html;
    document.getElementById('sv-foot').innerHTML = save
      ? 'Name your save above or overwrite an existing one · <b>AUTOSAVE</b> stays separate · <b>Enter</b> saves · <b>Esc</b> / pad <b>B</b> closes'
      : 'Sorted newest first · <b>CONTINUE</b> loads the most recent save · <b>AUTOSAVE</b> updates automatically · <b>Esc</b> / pad <b>B</b> closes';
    this._navEl = null; // rows changed: re-seat focus on the next nav tick
  }

  requestSaveNamed() {
    const inp = document.getElementById('sv-new-name');
    const raw = inp?.value ?? '';
    const cleaned = Saves.sanitizeLabel(raw);
    if (cleaned && Saves.isReservedName(cleaned)) {
      this._svFlash = 'AUTOSAVE is reserved — pick another name';
      this.renderSaveModal();
      inp?.focus?.();
      return;
    }
    const label = cleaned || Saves.suggestSaveName();
    const existing = Saves.findByLabel(label);
    if (existing) {
      this.confirm({
        title: `OVERWRITE "${existing.label}"?`,
        body: `Replace <b>${existing.label.replace(/[<>&]/g, '')}</b> (${Saves.formatSavedAt(existing.savedAt)}) with your current run?`,
        yes: 'OVERWRITE',
        onYes: () => {
          if (this.saveToSlot(existing.id, label) && inp) inp.value = Saves.suggestSaveName();
        },
      });
      return;
    }
    const id = Saves.makeSaveId(label);
    if (this.saveToSlot(id, label) && inp) {
      inp.value = Saves.suggestSaveName();
      this._syncNewSaveBtn();
    }
  }

  requestSave(id) {
    if (!Saves.isSlotId(id) || Saves.isAutoSlot(id)) return;
    const existing = Saves.listSlots().find((x) => x.id === id);
    if (existing && !existing.empty) {
      this.confirm({
        title: `OVERWRITE "${existing.label}"?`,
        body: `Replace <b>${existing.label.replace(/[<>&]/g, '')}</b> (${Saves.formatSavedAt(existing.savedAt)}) with your current run?`,
        yes: 'OVERWRITE',
        onYes: () => this.saveToSlot(id, existing.label),
      });
      return;
    }
    this.saveToSlot(id, existing?.label);
  }

  requestLoad(id) {
    const sl = Saves.listSlots().find((x) => x.id === id);
    const name = sl?.label || Saves.defaultLabel(id);
    const go = () => this.loadFromSlot(id);
    if (!this._live) { go(); return; }
    this.confirm({
      title: `LOAD "${name}"?`,
      body: 'Your current run will be replaced. Unsaved progress since your last save will be lost.',
      yes: 'LOAD', onYes: go,
    });
  }

  requestDelete(id) {
    const sl = Saves.listSlots().find((x) => x.id === id);
    if (!sl) return;
    const name = sl.label || Saves.defaultLabel(id);
    this.confirm({
      title: `DELETE "${name}"?`,
      body: sl.corrupt ? 'This unreadable save will be removed.' : `<b>${name.replace(/[<>&]/g, '')}</b> will be gone for good.`,
      yes: 'DELETE', danger: true,
      onYes: () => {
        Saves.deleteSlot(id);
        if (this._bg?.id === id) this._bg = null;
        this._svFlash = `DELETED ${name}`;
        this.renderSaveModal();
        this.refreshTitle();
        if (!Saves.hasAnySave() && this._svMode === 'load' && !this._live) this.closeSaveModal();
      },
    });
  }

  confirm({ title, body = '', yes = 'CONFIRM', no = 'CANCEL', danger = false, onYes }) {
    const el = document.getElementById('confirm-modal');
    document.getElementById('cf-title').textContent = title;
    document.getElementById('cf-body').innerHTML = body;
    el.querySelector('.cf-yes').textContent = yes;
    el.querySelector('.cf-no').textContent = no;
    document.getElementById('confirm-card').classList.toggle('danger', !!danger);
    this._confirmCb = onYes;
    this._confirmDanger = !!danger;
    el.classList.remove('hidden');
    document.activeElement?.blur?.();
    this._navEl = null;
    this.sfx.click?.();
  }

  closeConfirm(accept) {
    const el = document.getElementById('confirm-modal');
    if (!el || el.classList.contains('hidden')) return;
    el.classList.add('hidden');
    this._navEl = null;
    const cb = this._confirmCb;
    this._confirmCb = null;
    if (accept) cb?.();
  }

  // ---------------- layered menu focus (pad + arrow keys) ----------------
  _navLayer() {
    const vis = (id) => { const el = document.getElementById(id); return el && !el.classList.contains('hidden') ? el : null; };
    return vis('confirm-modal') || vis('rider-modal') || vis('save-modal') || vis('controls-modal') || vis('tree-modal') || vis('settings-modal') || (vis('title') && document.getElementById('title-actions')) || (this.paused && vis('menu')) || null;
  }

  _navButtons(layer) {
    return [...layer.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent !== null && !b.closest('.hidden'));
  }

  _syncNav() {
    const layer = this._navLayer();
    if (!layer) { this._navEl = null; return null; }
    const btns = this._navButtons(layer);
    if (layer !== this._navEl) {
      this._navEl = layer;
      let i = 0;
      if (layer.id === 'confirm-modal') i = btns.findIndex((b) => b.classList.contains(this._confirmDanger ? 'cf-no' : 'cf-yes'));
      else if (layer.id === 'rider-modal') i = btns.findIndex((b) => b.classList.contains('rd-go'));
      else if (layer.id === 'save-modal') i = btns.findIndex((b) => b.classList.contains('sv-go'));
      else if (layer.id === 'settings-modal') i = btns.findIndex((b) => b.classList.contains('st-row'));
      this._navIdx = Math.max(0, i);
    }
    if (this._navIdx >= btns.length) this._navIdx = Math.max(0, btns.length - 1);
    document.querySelectorAll('#title-actions .pad-focus, #menu .pad-focus, #rider-modal .pad-focus, #save-modal .pad-focus, #controls-modal .pad-focus, #tree-modal .pad-focus, #confirm-modal .pad-focus, #settings-modal .pad-focus')
      .forEach((b) => b.classList.remove('pad-focus'));
    btns[this._navIdx]?.classList.add('pad-focus');
    btns[this._navIdx]?.scrollIntoView?.({ block: 'nearest' });
    return btns;
  }

  _moveFocus(d) {
    const btns = this._syncNav();
    if (!btns?.length) return;
    this._navIdx = (this._navIdx + d + btns.length) % btns.length;
    this._syncNav();
  }

  _activateFocus() {
    const btns = this._syncNav();
    btns?.[this._navIdx]?.click();
  }

  /** Called by the HUD pad loop while the title, pause menu or a modal is up. */
  menuPad(ui) {
    if (!this._navLayer()) return;
    const btns = this._syncNav();
    if (this._navEl?.id === 'settings-modal') {
      // settings: up/down walk rows, left/right change the focused value, LB/RB switch tabs
      if (ui.edge(4) || ui.edge(5)) { this.settingsUi.nextTab(ui.edge(4) ? -1 : 1); return; }
      if (ui.dx && btns?.[this._navIdx]?.classList.contains('st-row')) { this.settingsUi.adjustFocused(ui.dx); return; }
    }
    const d = ui.dy || ui.dx;
    if (d) this._moveFocus(d);
    if (ui.edge(0)) this._activateFocus();
    else if (ui.edge(1)) this.backOut();
  }

  applyUiScale() {
    const scale = Settings.resolveUiScale(this.settings?.uiScale, window.innerWidth, window.innerHeight);
    document.documentElement.style.setProperty('--ui', String(scale));
    this.hud?._syncLayout?.();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (this.quality) this.quality.applyResolution();
    else { this.renderer.setSize(w, h); this.composer.setSize(w, h); }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyUiScale();
    if (this.settingsPanel?.isOpen && this.settings?.uiScale === 'auto') this.settingsPanel.render();
  }

  // ---------------- session lifecycle: new / save / load ----------------
  /** Drop every piece of per-run state (ghosts, recording, modals, combo, stats, bag, score). */
  _teardownSession() {
    if (this.broadcast?.active) this.broadcast.skip();
    this.radio?.cancel();
    this._bcQueue = [];
    this._bcAt = 0;
    this.seenBroadcasts = new Set();
    if (this.recorder.active) this.recorder.cancel();
    this.ring.visible = false;
    if (this._pendingRetake) { this._pendingRetake = null; this.hud.retakeModal?.(null); }
    this._closeLevelUp();
    this._recLbT0 = 0; this._recLbFill = 0;
    if (this.mode !== 'skate') this.setMode('skate');
    if (this.hud.shopOpen) this.hud.toggleShop(false);
    if (this.hud.bookOpen) this.hud.toggleBook(false);
    this.skater.endCombo(true);
    for (const g of this.ghosts) g.dispose();
    this.ghosts = [];
    this.crewTime = 0;
    Ghosts.resetGhostSeq?.();
    Ghosts.showGhostConflicts?.(this.scene, null);
    this.stats.reset();
    this.actor.bag.length = 0;
    this.actor.masterwork = {};
    this.actor.resetTally();
    this.skater.score = 0;
    const sp = this.skater.special;
    if (sp) { sp.value = 0; sp.ready = false; sp.remaining = 0; }
    this.guideState = createGuideState();
    this._guideT = 0;
    this.validateTimer = -1;
    this.saveAt = 0;
    this.autosaveT = 0;
  }

  /**
   * Swap in a run's progression / shop / bounties / tutorial and (re)bind them to the game + HUD.
   * Each call receives fresh instances and attachProgression is idempotent per instance, so no
   * listener is ever registered twice (stats → tutorial forwarding is hooked once for the Game).
   */
  _closeLevelUp() {
    this._levelUpOpen = false;
    this._levelUpCalm = 0;
    this.hud.levelUpModal?.(null);
  }

  _installSystems(progression, shop, bounties, tutorial, upgrades = new Upgrades()) {
    this.progression = progression;
    this.upgrades = upgrades;
    this.shop = shop;
    this.bounties = bounties;
    this.tutorial = tutorial;
    attachProgression(this, progression);
    attachShop(this, shop); // applies cosmetics + this.upgrades (stats, perks, Ghost slots)
    attachTutorial(this, tutorial); // HUD ticks it and polls the pad on its own loop
    this.build.refreshPalette?.();
    this.hud.factoryDirty();
    this.hud.renderCoach?.(this);
  }

  _freshRun() {
    this._teardownSession();
    this.seed();
    this._installSystems(new Progression(), new Shop(), new BountyBoard(), new Tutorial());
    this.camYaw = this.skater.heading;
    this._camInit = false;
  }

  /** Title backdrop on boot: the latest save if it reads cleanly, else a fresh starter yard. */
  bootPreviewYard() {
    const latest = Saves.latestSlot();
    const rec = latest ? Saves.readSlot(latest.id) : null;
    if (rec) {
      try {
        this._teardownSession();
        this._applySnapshot(rec.snapshot);
        this._bg = { id: latest.id, savedAt: rec.meta.savedAt };
        this.saveAt = 0;
        return;
      } catch (err) {
        console.warn('[GW saves] preview load failed — showing a fresh yard', err);
      }
    }
    this._freshRun();
    this._bg = null;
    this.saveAt = 0;
  }

  /** Close every menu layer and put the player on the board. */
  _enterGameplay() {
    this.closeModals();
    if (this.paused) this.toggleMenu(false);
    if (!this.started) this.start();
    else { this.clock.getDelta(); this._camInit = false; }
    this.camYaw = this.skater.heading;
  }

  /** NEW GAME: wipe the run in place, re-seed the starter yard and drop in at tutorial step 0. */
  newGame({ skipIntro = false, riderId = null } = {}) {
    if (riderId) this.setRider(riderId);
    this._freshRun();
    // the starting skater picked in #rider-modal is owned for free; the other riders unlock in the Skate Shop
    if (this.shop) this.shop.ownedRiders = new Set([this.riderId || DEFAULT_RIDER_ID]);
    this._introMusicNext = !skipIntro && !NO_AUTO_BROADCAST;
    try { this._enterGameplay(); } finally { this._introMusicNext = false; }
    // fresh run replaces the autosave; manual slots are untouched
    const ok = this.saveToSlot(Saves.AUTO_SLOT, undefined, { silent: true });
    if (!ok) Saves.deleteSlot(Saves.AUTO_SLOT);
    this.hud.toast('NEW GAME — welcome to the yard', 'info');
    this.sfx.goal?.();
    // GRIND FM intro (skipped for automation URLs / newGame({ skipIntro: true }))
    this.onNewGameStarted?.({ skipIntro });
    if (this.seenBroadcasts.has('intro')) this.saveToSlot(Saves.AUTO_SLOT, undefined, { silent: true });
  }

  /** Everything needed to rebuild the run exactly (v3). */
  snapshot() {
    const mw = {};
    for (const [k, n] of Object.entries(this.actor.masterwork || {})) if (n > 0) mw[k] = n;
    return {
      v: Saves.SAVE_VERSION,
      world: this.world.serialize(),
      progression: this.progression?.serialize?.(),
      shop: this.shop?.serialize?.(),
      upgrades: this.upgrades?.serialize?.(),
      bounties: this.bounties?.serialize?.(),
      tutorial: this.tutorial?.serialize?.(),
      seenBroadcasts: [...this.seenBroadcasts],
      crewTime: this.crewTime,
      ghosts: this.ghosts.map((g) => g.serialize()),
      stats: this.stats.serialize(),
      score: this.skater.score,
      player: {
        x: this.skater.pos.x, z: this.skater.pos.z, heading: this.skater.heading,
        bag: this.actor.bag.slice(), masterwork: mw, rider: this.riderId,
      },
    };
  }

  /**
   * Write the current run to a slot. Manual slots take an optional custom label; the autosave is
   * only ever written here with id 'auto'. Returns true on success.
   */
  saveToSlot(id, label, { silent = false } = {}) {
    if (!Saves.isSlotId(id)) return false;
    let res;
    try {
      res = Saves.writeSlot(id, this.snapshot(), { label, zonesTotal: this.world.zones?.length });
    } catch (err) {
      console.warn('[GW saves] snapshot failed', err);
      res = { ok: false, reason: 'snapshot' };
    }
    if (!res.ok) {
      if (!silent) {
        const msg = res.reason === 'quota' ? 'SAVE FAILED — browser storage is full' : 'SAVE FAILED';
        this.hud.toast(msg, 'warn');
        this._svFlash = msg;
        this.renderSaveModal();
      }
      return false;
    }
    this._bg = { id, savedAt: res.meta.savedAt };
    if (!silent) {
      this.hud.toast(`SAVED "${res.meta.label}"`);
      this.sfx.chime?.(3);
      this._svFlash = `✓ SAVED "${res.meta.label}"`;
      this.renderSaveModal();
    }
    return true;
  }

  /** Periodic / world-change autosave: only the 'auto' slot, only during live unpaused play. */
  save() {
    if (!this.started || this.paused) return false;
    return this.saveToSlot(Saves.AUTO_SLOT, undefined, { silent: true });
  }

  saveSoon() { this.saveAt = this.time + 1.0; }

  loadFromSlot(id) {
    const rec = Saves.readSlot(id);
    if (!rec) {
      this.hud.toast(`${Saves.defaultLabel(id)} is empty or unreadable`, 'warn');
      this.renderSaveModal();
      return false;
    }
    this._teardownSession();
    let ok = true;
    try {
      this._applySnapshot(rec.snapshot);
    } catch (err) {
      console.error('[GW saves] load failed — starting a fresh yard', err);
      ok = false;
      this._freshRun();
    }
    this._bg = ok ? { id, savedAt: rec.meta.savedAt } : null;
    this._enterGameplay();
    this.saveAt = 0;
    this.autosaveT = 0;
    if (ok) {
      this.hud.toast(rec.meta.auto ? 'LOADED AUTOSAVE' : `LOADED "${rec.meta.label}"`); this.sfx.chime?.(2);
      if (this.world.loadDropped?.length) this.hud.toast(`${this.world.loadDropped.length} piece(s) no longer fit after an update and were removed`, 'warn');
    } else this.hud.toast(`${Saves.defaultLabel(id)} could not be loaded — fresh yard instead`, 'warn');
    return ok;
  }

  /**
   * Rebuild a run from a v3 snapshot onto a torn-down session, in dependency order:
   * progression → unlocked zones → world → ghosts → stats → shop → bounties → tutorial → player.
   */
  _applySnapshot(d) {
    if (!d || typeof d !== 'object') throw new Error('empty snapshot');
    // progression first: zones it has rewarded must be open before saved pieces are placed in them
    const progression = new Progression().load(d.progression);
    const world = d.world ?? {};
    const zones = [...(world.zones ?? [])];
    for (const id of progression.unlockedZones) zones.push({ id, unlocked: true });
    this.world.load({ ...world, zones });
    this.crewTime = Number.isFinite(d.crewTime) ? d.crewTime : 0;
    for (const gd of d.ghosts ?? []) {
      const g = new Ghost(this.scene, { frames: f32FromB64(gd.frames), events: gd.events, duration: gd.duration }, { id: gd.id, name: gd.name, color: gd.color, ...Saves.ghostTiming(gd), worldTime: this.crewTime, enabled: gd.enabled, bag: gd.bag, cloneOf: gd.cloneOf });
      g.validate(this.world);
      this.ghosts.push(g);
    }
    if (d.stats) this.stats.load(d.stats);
    progression.ensureBaselines?.(this.stats); // backfill per-tier baselines missing from older saves
    const shop = new Shop().load(d.shop, { rider: d.player?.rider || DEFAULT_RIDER_ID });
    const upgrades = new Upgrades().load(d.upgrades);
    if (!d.upgrades) {
      // pre-split save: carry bought stat ranks + the equipped deck's old perk over, and back-pay Job XP
      upgrades.migrateLegacyShop(d.shop);
      const xp = CONTRACTS.filter((c) => progression.done.has(c.id)).reduce((a, c) => a + (c.xp || 0), 0);
      upgrades.ghostCount = this.ghostSlotsUsed();
      if (xp > 0) upgrades.gainXp(xp);
    }
    upgrades.ensureGhostSlots(this.ghostSlotsUsed()); // never strand Ghosts an older save already had
    this._installSystems(progression, shop, new BountyBoard().load(d.bounties), new Tutorial().load(d.tutorial), upgrades);
    this.skater.score = Number(d.score) || 0;
    this.seenBroadcasts = new Set((Array.isArray(d.seenBroadcasts) ? d.seenBroadcasts : []).filter((x) => typeof x === 'string'));
    const sp = this.world.cellCenter(MAP.spawn.i, MAP.spawn.j);
    this.skater.spawn(sp.x, sp.z, MAP.spawn.heading);
    const pl = d.player;
    this.setRider(pl?.rider || DEFAULT_RIDER_ID);
    const ph = pl && Number.isFinite(pl.x) && Number.isFinite(pl.z) ? this.world.heightAt(pl.x, pl.z) : 99;
    if (pl && ph < 50 && !this.world.isWaterAt?.(pl.x, pl.z)) {
      this.skater.pos.set(pl.x, ph, pl.z);
      if (Number.isFinite(pl.heading)) this.skater.heading = this.skater.bodyYaw = pl.heading;
    }
    // bag + Masterwork ✦ counts (shop.apply above has already restored the Bigger Bag cap)
    const bag = Array.isArray(pl?.bag) ? pl.bag.filter((x) => typeof x === 'string') : [];
    this.actor.bag.push(...bag);
    for (const [k, n] of Object.entries(pl?.masterwork ?? {})) {
      const held = bag.filter((x) => x === k).length;
      const v = Math.min(held, Math.floor(Number(n) || 0));
      if (v > 0) this.actor.masterwork[k] = v;
    }
    this.camYaw = this.skater.heading;
    this._camInit = false;
    this.hud.factoryDirty();
    this.refreshGhostConflicts();
  }
}

window.game = new Game();
void CELL; void GRID_W; void GRID_H;
