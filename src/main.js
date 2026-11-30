// GRINDWORKS prototype — entry point. Wires world, skater, ghosts, build mode, HUD and rendering together.
import * as THREE from 'three';

import { PAL, CELL, GRID_W, GRID_H, HALF_W, HALF_H, BGM_TRACKS } from './config.js';
import { buildEnvironment, applyRenderSettings } from './render/environment.js';
import { createPostPipeline } from './render/postprocess.js';
import { createSkater, applyPose, updateCargo } from './render/skaterModel.js';
import { FX } from './render/fx.js';
import { World } from './world/world.js';
import { MAP } from './world/map.js';
import { Actor } from './game/actor.js';
import { Skater } from './game/skater.js';
import { Recorder, Ghost, f32FromB64, collideGhosts, interactPlayerWithCrew, cloneGhost } from './game/ghosts.js';
import * as Ghosts from './game/ghosts.js';
import { Stats } from './game/stats.js';
import { Progression, attachProgression } from './game/progression.js';
import { Shop, BountyBoard, attachShop } from './game/shop.js';
import { Tutorial, attachTutorial } from './game/tutorial.js';
import { FLAG } from './game/frame.js';
import { Input } from './input.js';
import { HUD } from './ui/hud.js';
import { BuildController } from './ui/build.js';
import { Sfx } from './audio.js';
import { Bgm } from './bgm.js';

const SAVE_KEY = 'grindworks-save-v2';

class Game {
  constructor() {
    // ---------- renderer ----------
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    document.getElementById('app').appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2000);
    this.post = createPostPipeline(this.renderer, this.scene, this.camera);
    this.composer = this.post.composer;
    this.bloom = this.post.bloom;
    applyRenderSettings(this.renderer, this.bloom);
    window.addEventListener('resize', () => this.resize());

    this.env = buildEnvironment(this.scene);

    // ---------- systems ----------
    this.input = new Input();
    this.hud = new HUD();
    this.sfx = new Sfx();
    this.bgm = new Bgm(BGM_TRACKS);
    this.sfx.bindBgm?.(this.bgm);
    this.env.bindSfx?.(this.sfx); // train horn/rumble + rain loop are driven from env.update
    this.stats = new Stats();
    this.fx = new FX(this.scene);
    this.world = new World(this.scene);
    // machines report finished crafts through the fx sink; tap it for positional audio
    this.craftSink = new Proxy(this.fx, { get: (fx, k) => k === 'craftBurst' ? (p) => { fx.craftBurst(p); this.sfx.craft(p.machine?.kind, p.mesh?.position ?? { x: p.cx, y: 1, z: p.cz }); } : (typeof fx[k] === 'function' ? fx[k].bind(fx) : fx[k]) });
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
    this.bounties = new BountyBoard();
    this.tutorial = new Tutorial();

    this.actor = new Actor('You');
    this.skater = new Skater(this.world, this.actor, this.skaterHooks());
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
      if (type === 'craft') { /* soft tick handled by fx */ }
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

    if (!this.load()) this.seed();
    attachProgression(this, this.progression);
    attachShop(this, this.shop);
    attachTutorial(this, this.tutorial); // HUD ticks it and polls the pad on its own loop
    this.hud.setMode('skate', 'keyboard');
    this.setupMenus();

    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------- starter yard ----------------
  seed() {
    const w = this.world;
    w.resetMap();
    this.progression?.load?.({});
    for (const g of this.ghosts) g.dispose();
    this.ghosts = [];
    const rails = MAP.starter.filter(p => p.type === 'rail');
    w.placeRailPath(rails);
    for (const p of MAP.starter) if (p.type !== 'rail') w.place(p.type, p.i, p.j, p.rot);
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
        if (this.recorder.active && this.recorder.canRewind()) this.hud.toast('BAILED! Press Z to rewind 1.5s or T to retry', 'warn');
      },
      onLand: (air, impact = 0.5) => {
        if (air > 0.18 || impact > 0.25) this.sfx.land(impact);
        if (air > 1.2) this.env.startle?.(this.skater.pos.x, this.skater.pos.z); // big landings flush the pigeons
      },
      onOllie: (c = 0.5) => this.sfx.pop(c),
      onLaunch: () => {},
      onFlip: () => this.sfx.pop(),
      onBump: () => this.sfx.bump(),
      onGrindStart: (kind) => this.sfx.grindStart(kind === 'pipe' || kind === 'coping' || kind === 'ledge' ? kind : 'rail'),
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
      onSpecialReady: () => { this.sfx.special?.(); this.hud.toast('SPECIAL READY — double-tap a direction', 'info'); },
      onSpecial: (name) => { this.sfx.special?.(); this.hud.toast(name); },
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
      onCrewSync: () => this.stats.noteCrewSync?.(),
      onBoost: () => this.sfx.special?.(),
    };
  }

  // ---------------- modes ----------------
  setMode(m) {
    if (m === this.mode) return;
    this.mode = m;
    if (m === 'build') this.build.enter(this.skater.pos);
    else this.build.exit();
    this.hud.setMode(m, this.input.lastDevice);
    this.env.setBuildView?.(m === 'build');
    this.refreshGhostConflicts();
    this.world.setGrindOverlay?.(m === 'build');
    this.sfx.click();
  }

  toggleRecord() {
    const r = this.recorder;
    if (!r.active) {
      r.start(this.skater.snapshot(), { heading: this.skater.heading, skaterState: this.skater.captureState() });
      this.ring.position.set(this.skater.pos.x, this.world.heightAt(this.skater.pos.x, this.skater.pos.z) + 0.05, this.skater.pos.z);
      this.ring.visible = true;
      this.sfx.rec();
      this.hud.toast('REC — skate your line, then come back to the ring · Z rewind · T retry', 'info');
      return;
    }
    if (!r.canClose(this.skater.pos)) {
      this.hud.toast(r.t < 2 ? 'Loop too short — skate a real line!' : 'Get back to the pink ring to close the loop (C cancels)', 'warn');
      return;
    }
    const retakeId = r.retakeId;
    const data = r.finish();
    this.ring.visible = false;
    const old = retakeId != null ? this.ghosts.find((x) => x.id === retakeId) : null;
    if (old) { this.openRetakeModal(old, data); return; }
    const g = new Ghost(this.scene, data);
    const res = g.validate(this.world);
    this.ghosts.push(g);
    this.stats.ghostsRecorded++;
    this.sfx.goal();
    this.hud.toast(`${g.name} joined the crew — ${data.duration.toFixed(1)}s loop`);
    if (res.nowBroken) this.hud.toast(`${g.name}'s line clips something — check it in build mode`, 'warn');
    this.onGhostsChanged();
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
    this.camYaw = this.skater.heading;
    const g = this.recorder.retakeId != null ? this.ghosts.find((x) => x.id === this.recorder.retakeId) : null;
    if (g) { g.t = res.t; g.clearTrail(); g.seekEvents?.(false); }
    this.hud.vhsRewind?.();
    this.sfx.tone(620, 0.14, 'sawtooth', 0.08, -320);
    this.hud.toast('⏪ REWIND · ' + res.rewindsLeft + ' left', 'info');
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
      g.replaceRecording(p.data);
      g.pacerMode = false;
      const res = g.validate(this.world);
      this.onGhostsChanged();
      this.hud.toast('UPDATED ' + g.name + '!');
      if (res.nowBroken) this.hud.toast(`${g.name}'s line clips something — check it in build mode`, 'warn');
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
    if (maxClones === 0) { this.hud.toast('Unlock Shift Cloning in the Skate Shop (G)', 'info'); return; }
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
    const list = this.mode === 'build' ? (Ghosts.ghostConflicts?.(this.ghosts) ?? null) : null;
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
      if (this.mode === 'build') g.pathLine.visible = true;
    }
  }

  // ---------------- main loop ----------------
  frame() {
    const dt = Math.min(this.clock.getDelta(), 1 / 30);
    this.time += dt;
    const input = this.input;
    input.poll();

    if (!this.started) {
      if (input.padButtons.some((b) => b)) this.start();
      this.attractCam(dt);
      this.env.update?.(dt);
      this.composer.render();
      return;
    }
    if (this._pendingRetake) {
      // gameplay is frozen while the player picks a take
      if (input.pressed('ollie')) this.resolveRetake(true);
      else if (input.pressed('menu') || input.pressed('grab') || input.pressed('cancel')) this.resolveRetake(false);
      this.composer.render();
      return;
    }
    if (input.pressed('menu') && !this.hud.shopOpen && !this.hud.bookOpen) this.toggleMenu(); // Esc closes overlays first
    if (this.paused) { this.composer.render(); return; }

    const overlay = this.hud.shopOpen || this.hud.bookOpen;
    if (!overlay && input.pressed('mode')) this.setMode(this.mode === 'skate' ? 'build' : 'skate');

    if (!overlay && this.mode === 'skate') {
      if (input.pressed('record')) this.toggleRecord();
      if (input.pressed('cancel')) this.cancelRecord();
      if (input.pressed('respawn')) {
        if (this.recorder.active) this.retryRecord();
        else this.skater.respawn();
      }
      if (this.recorder.active && input.pressed('rewind')) this.rewindRecord();
      if (input.pressed('rush')) this.triggerFreightRush();
      this.skater.update(dt, input);
      if (this.recorder.active) {
        this.recorder.update(dt, this.skater.snapshot(), this.skater.captureState());
        if (this.recorder.tooLong) { this.cancelRecord(); this.hud.toast('Loop too long (max 2 min)', 'warn'); }
      }
      const snap = this.skater.snapshot();
      const wasInside = this.actor.inside;
      this.actor.interact(this.world, snap.x, snap.y, snap.z, (snap.flags & FLAG.grinding) !== 0, this.stats, this.fx);
      for (const id of this.actor.inside) if (!wasInside.has(id)) this.stats.gateCombo(this.actor.mult);
      if (this.skater.mode === 'grind') this.fx.sparks(snap.x, snap.y + 0.05, snap.z, 0xffd23b, 2, 3.5);
      const sk = this.skater;
      const crew = interactPlayerWithCrew(sk.pos, sk.heading, sk.speed, this.ghosts, this.fx, this.time);
      sk.applyCrewDraft(crew.drafting, dt);
      if (crew.highFive) { sk.onHighFive(crew.highFive); this.sfx.chime(2); }
    } else if (!overlay && this.mode === 'build') {
      this.build.update(dt, input);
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
    this.world.update(dt, this.stats, this.craftSink);
    for (const g of this.ghosts) {
      g.actor.bagCap = this.actor.bagCap; // Bigger Bag upgrades the whole crew
      g.update(dt, this.world, this.stats, this.fx, this.time);
      if (g.broken < 0 && g.glitch <= 0 && g.model.root.visible && g.sample(g.t).flags & FLAG.grinding && Math.random() < 0.5) {
        const p = g.model.root.position;
        this.fx.sparks(p.x, p.y + 0.05, p.z, g.color, 1, 3);
      }
    }
    collideGhosts(this.ghosts, this.fx, this.time);
    this.stats.maxGhosts = Math.max(this.stats.maxGhosts, this.ghosts.filter((g) => g.broken < 0).length);
    if (this.validateTimer >= 0) { this.validateTimer -= dt; if (this.validateTimer < 0) this.validateGhosts(); }
    this.fx.update(dt);
    this.env.update?.(dt);

    // player model
    const s = this.skater.snapshot();
    this.model.root.position.set(s.x, s.y, s.z);
    this.model.root.rotation.y = s.yaw;
    const sk = this.skater;
    applyPose(this.model, s.pose, s.p1, s.p2, s.boardYaw, this.time, dt, {
      steer: sk.steerSmooth,
      landImpact: sk.landImpact,
      speed: sk.speed,
      vy: sk.vy,
    });
    updateCargo(this.model, this.actor.bag, this.time);
    if (this.ring.visible) { this.ring.children[0].scale.setScalar(1 + Math.sin(this.time * 6) * 0.08); this.ring.rotation.y += dt; }

    // audio loops
    this.sfx.updateAmbience(dt, this.camera.position);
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
      this.sfx.setLoops(sk.mode === 'ground' ? Math.min(1, sk.speed / 15) : 0, sk.mode === 'grind' ? 1 : 0);
    } else {
      this.sfx.updateSkate?.({ mode: 'ground', speed: 0, steer: 0, manual: false, braking: false, pushing: false, airTime: 0 }, dt);
      this.sfx.setLoops(0, 0);
    }

    this.updateCamera(dt);
    this.updateGoals(dt);
    this.hud.update({ skater: sk, stats: this.stats, actor: this.actor, recorder: this.recorder, mode: this.mode, dt, device: input.lastDevice });
    this.hud.hints(this.mode, input.lastDevice, {
      recording: this.recorder.active,
      rushTokens: this.stats.rushTokens || 0,
      snapMode: this.build.effectiveSnapMode?.() ?? 'smart',
      snapDeg: this.build.snapAngleDeg?.() ?? 0,
    });
    if (this.mode === 'build') this.hud.ghostPanel(this.ghosts, this.ghostHandlers());
    if (input.lastDevice !== this._lastDev) { this._lastDev = input.lastDevice; this.hud.setMode(this.mode, input.lastDevice); }

    this.autosaveT = (this.autosaveT ?? 0) + dt;
    if (this.autosaveT > 15 || (this.saveAt && this.time > this.saveAt)) { this.save(); this.autosaveT = 0; this.saveAt = 0; }

    this.composer.render();
  }

  ghostHandlers() {
    return this._ghostHandlers ??= {
      del: (id) => this.deleteGhost(id),
      focus: (id) => this.focusGhost(id),
      retake: (id) => this.startRetake(id),
      clone: (id) => this.cloneCrewGhost(id),
      cloneInfo: (g) => {
        const max = this.maxClonesPerGhost ?? 0;
        const rootId = g.cloneOf ?? g.id;
        return { max, count: this.clonesOf(rootId), cost: 60, cred: this.stats.cred || 0 };
      },
    };
  }

  focusGhost(id) {
    const g = this.ghosts.find((x) => x.id === id);
    if (g) this.build.target.set(g.model.root.position.x, 0, g.model.root.position.z);
  }

  updateCamera(dt) {
    const sk = this.skater;
    // skate chase cam
    const followRate = sk.mode === 'air' ? (sk.vert ? 0.4 : 1.6) : sk.mode === 'grind' ? 4 : 3.2;
    let d = sk.heading - this.camYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (sk.speed > 0.5 || sk.mode !== 'ground') this.camYaw += d * Math.min(1, dt * followRate);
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
      if (this.world.heightAt(x, z) > y - 0.35) { free = Math.max(0.18, (k - 1.6) / steps); break; }
    }
    if (free < 1) {
      sp.set(px + (sp.x - px) * free, py + (sp.y - py) * free + (1 - free) * 1.6, pz + (sp.z - pz) * free);
    }
    const gh = this.world.heightAt(sp.x, sp.z);
    if (gh < 50) sp.y = Math.max(sp.y, gh + 1.2);
    const sl = new THREE.Vector3(sk.pos.x + Math.sin(this.camYaw) * 3, sk.pos.y + 1.3, sk.pos.z + Math.cos(this.camYaw) * 3);
    if (sk.mode === 'air' && sk.predictedLanding && sk.predictedLanding.t < 1.2) {
      const lookWeight = 0.28 * (1 - sk.predictedLanding.t / 1.2);
      sl.lerp(new THREE.Vector3(sk.predictedLanding.x, sk.predictedLanding.y + 0.9, sk.predictedLanding.z), lookWeight);
    }

    const target = this.mode === 'build' ? 1 : 0;
    this.modeBlend += (target - this.modeBlend) * Math.min(1, dt * 5);
    const e = this.modeBlend;
    let pos = sp, look = sl;
    if (e > 0.001) {
      const bp = this.build.cameraPose();
      pos = sp.clone().lerp(bp.pos, e);
      look = sl.clone().lerp(bp.look, e);
    }
    if (!this._camInit) { this.camPos.copy(pos); this.camLook.copy(look); this._camInit = true; }
    const k = this.mode === 'build' || e > 0.02 ? 1 : Math.min(1, dt * 10);
    this.camPos.lerp(pos, k);
    this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    const fov = (62 + Math.min(14, sk.speed * 0.55)) * (1 - e) + 40 * e;
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4); this.camera.updateProjectionMatrix(); }
  }

  attractCam(dt) {
    const a = this.time * 0.08;
    this.camera.position.set(Math.sin(a) * 60, 32, Math.cos(a) * 60);
    this.camera.lookAt(0, 0, 0);
    this.world.update(dt, this.stats, null);
    for (const g of this.ghosts) g.update(dt, this.world, this.stats, null, this.time);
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
    this.sfx.init();
    this.sfx.startAmbience();
    this.bgm.start();
    document.getElementById('title').classList.add('hidden');
    this.hud.show();
    this.clock.getDelta();
    this._camInit = false;
  }

  setupMenus() {
    document.getElementById('start-btn').addEventListener('click', () => this.start());
    document.getElementById('title').addEventListener('click', (e) => { if (e.target.id === 'title') this.start(); });
    const menu = document.getElementById('menu');
    menu.addEventListener('click', (e) => {
      const act = e.target.dataset?.act;
      if (!act) return;
      if (act === 'resume') this.toggleMenu(false);
      if (act === 'sfx') {
        this.sfx.enabled = !this.sfx.enabled;
        this.bgm.setMuted(!this.sfx.enabled);
        e.target.textContent = `SOUND: ${this.sfx.enabled ? 'ON' : 'OFF'}`;
      }
      if (act === 'ghostpops') { this.fx.ghostPopsEnabled = !this.fx.ghostPopsEnabled; e.target.textContent = `GHOST POPUPS: ${this.fx.ghostPopsEnabled ? 'ON' : 'OFF'}`; }
      if (act === 'controls') {
        this.toggleMenu(false);
        this.bgm.stop();
        this.started = false;
        document.getElementById('title').classList.remove('hidden');
        document.getElementById('start-btn').textContent = 'BACK TO IT';
      }
      if (act === 'reset') {
        if (confirm('Reset the yard? This deletes all your pieces and ghosts.')) {
          localStorage.removeItem(SAVE_KEY);
          this.recorder.cancel(); this.ring.visible = false;
          if (this._pendingRetake) { this._pendingRetake = null; this.hud.retakeModal?.(null); }
          this.skater.endCombo(true);
          this.stats.reset();
          this.shop = new Shop(); this.bounties = new BountyBoard(); attachShop(this, this.shop); this.skater.score = 0;
          this.actor.bag.length = 0; this.actor.resetTally();
          this.tutorial.replay(); // a fresh yard gets the walkthrough again
          this.seed(); this.build.refreshPalette?.();
          this.toggleMenu(false);
        }
      }
    });
  }

  toggleMenu(force) {
    this.paused = force ?? !this.paused;
    document.getElementById('menu').classList.toggle('hidden', !this.paused);
    this.sfx.updateSkate?.({ mode: 'ground', speed: 0, steer: 0, manual: false, braking: false, pushing: false, airTime: 0 }, 0.05);
    this.sfx.setLoops(0, 0);
    if (this.paused) this.bgm.pause();
    else this.bgm.resume();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------- persistence ----------------
  saveSoon() { this.saveAt = this.time + 1.0; }

  save() {
    try {
      const data = {
        v: 2,
        world: this.world.serialize(),
        progression: this.progression?.serialize?.(),
        shop: this.shop?.serialize?.(),
        bounties: this.bounties?.serialize?.(),
        tutorial: this.tutorial?.serialize?.(),
        ghosts: this.ghosts.map((g) => g.serialize()),
        stats: this.stats.serialize(),
        score: this.skater.score,
        player: { x: this.skater.pos.x, z: this.skater.pos.z, heading: this.skater.heading },
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch (err) {
      console.warn('save failed', err);
    }
  }

  load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      // progression first: zones it has rewarded must be open before saved pieces are placed in them
      this.progression?.load?.(d.progression);
      const world = d.world ?? {};
      const zones = [...(world.zones ?? [])];
      for (const id of this.progression?.unlockedZones ?? []) zones.push({ id, unlocked: true });
      this.world.load({ ...world, zones });
      for (const gd of d.ghosts ?? []) {
        const g = new Ghost(this.scene, { frames: f32FromB64(gd.frames), events: gd.events, duration: gd.duration }, { id: gd.id, name: gd.name, color: gd.color, offset: gd.offset, enabled: gd.enabled, bag: gd.bag, cloneOf: gd.cloneOf });
        g.validate(this.world);
        this.ghosts.push(g);
      }
      if (d.stats) this.stats.load(d.stats);
      this.progression.ensureBaselines?.(this.stats); // backfill per-tier baselines missing from older saves
      this.shop = new Shop().load(d.shop);
      this.bounties = new BountyBoard().load(d.bounties);
      this.tutorial = new Tutorial().load(d.tutorial);
      this.skater.score = d.score || 0;
      const sp = this.world.cellCenter(MAP.spawn.i, MAP.spawn.j);
      this.skater.spawn(sp.x, sp.z, MAP.spawn.heading);
      const ph = d.player ? this.world.heightAt(d.player.x, d.player.z) : 99;
      if (d.player && ph < 50 && !this.world.isWaterAt?.(d.player.x, d.player.z)) {
        this.skater.pos.set(d.player.x, ph, d.player.z);
        this.skater.heading = this.skater.bodyYaw = d.player.heading;
      }
      this.camYaw = this.skater.heading;
      return true;
    } catch (err) {
      console.warn('load failed, starting fresh', err);
      return false;
    }
  }
}

window.game = new Game();
void CELL; void GRID_W; void GRID_H;
