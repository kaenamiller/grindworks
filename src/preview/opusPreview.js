// Opus guidance preview: stages the real GRINDWORKS game (renderer, post, Harbor Plaza, World pieces,
// skater, HUD) in a fixed "4 ore in the bag, Sheet Metal contract" moment and layers the three
// proposed building-guidance presentations on top. Preview only — no game file is modified, and the
// player's real save is never read or written (Storage is fenced off for this page before main.js loads).
//
//   /preview-opus.html?opt=A|B|C|BA&state=cruise|combo&shot=1
import * as THREE from 'three';
import { stickerTexture } from '../render/labels.js';
import { applyPose, updateCargo } from '../render/skaterModel.js';
import './opusPreview.css';

// ---------- 1. fence off the real save before the game boots ----------
{
  const P = Storage.prototype, get = P.getItem, set = P.setItem, rm = P.removeItem;
  const ours = (k) => String(k).startsWith('grindworks');
  P.getItem = function (k) { return ours(k) ? null : get.call(this, k); };
  P.setItem = function (k, v) { if (!ours(k)) set.call(this, k, v); };
  P.removeItem = function (k) { if (!ours(k)) rm.call(this, k); };
}

const q = new URLSearchParams(location.search);
const OPTS = ['A', 'B', 'C', 'BA'];
let opt = OPTS.includes((q.get('opt') || '').toUpperCase()) ? q.get('opt').toUpperCase() : 'BA';
let state = q.get('state') === 'combo' ? 'combo' : 'cruise';
const SHOT = q.has('shot');
if (SHOT) document.body.classList.add('opus-shot');

await import('../main.js');
const game = window.game;
const { world, skater, actor, camera, hud, scene } = game;
game.renderer.setAnimationLoop(null); // we drive a frozen-moment loop below

// ---------- 2. stage the moment ----------
document.getElementById('title')?.classList.add('hidden');
hud.show();
game.started = true;
game.tutorial.skip();
hud.bindTutorial(game.tutorial);
game.progression.load({ done: ['fire', 'crew'] }); // tier 2: Sheet Metal + Scavenger
hud.bindProgression(game.progression);

const place = (type, spots) => {
  for (const [i, j, rot] of spots) { const p = world.place(type, i, j, rot, { silent: true }); if (p) return p; }
  console.warn('[opus] could not place', type); return null;
};
const smelter = place('smelter', [[86, 112, 1], [86, 111, 1], [88, 112, 1], [86, 112, 0]]);
const press = place('press', [[89, 122, 1], [90, 123, 1], [88, 123, 0]]);
const ledgeSpots = [];
for (const [i0, j0] of [[64, 133], [62, 131], [66, 135], [68, 133]]) for (let dj = 0; dj < 6; dj++) for (let di = 0; di < 6; di++) for (const r of [0, 1]) ledgeSpots.push([i0 + di, j0 + dj, r]);
const ledge = place('ledge', ledgeSpots);
world.emitChange?.();
if (press) { press.machine.outBuf = 2; press.machine.made = 2; }

const ORE_CELLS = MAPSEAM();
function MAPSEAM() { const a = world.cellCenter(76, 119), b = world.cellCenter(81, 121); return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; }

const HEADING = Math.PI / 2 + 0.16;
const START = world.cellCenter(72, 121);

function pose() {
  skater.spawn(START.x, START.z, HEADING);
  actor.bag.length = 0; actor.bag.push('ore', 'ore', 'ore', 'ore');
  actor.masterwork = {};
  actor.onBagChanged?.();
  const t = actor.tally;
  const c = skater.combo;
  if (state === 'combo') {
    skater.pos.x += Math.sin(HEADING) * 4 - Math.cos(HEADING) * 0; skater.pos.z += Math.cos(HEADING) * 4 - 3.2; skater.pos.y += 2.3;
    skater.mode = 'air'; skater.speed = 11; skater.vy = 1.2;
    skater.grab = { variant: 0, t: 0.35, held: 0.35 };
    Object.assign(c, { active: true, points: 2840, mult: 4, names: ['Kickflip', 'Boardslide', 'Melon'], grace: 1 });
    actor.mult = 4;
    Object.assign(t, { heat: 3, spin: 2, lift: 1.5, pressure: 0.5 });
    skater.score = 18420;
  } else {
    skater.speed = 8;
    Object.assign(c, { active: false, points: 0, mult: 0, names: [] });
    actor.mult = 1;
    Object.assign(t, { heat: 1.5, spin: 0.5, lift: 0, pressure: 0 });
    skater.score = 15580;
  }
  actor.onTallyChanged?.();
  game.stats.cred = 340;
}
pose();

// ---------- 3. shared overlay helpers ----------
const ORE = '#e07aa8', INGOT = '#e09450', PLATE = '#a9b8c4', CYAN = '#36e2ff';
const ICON = {
  ore: '<svg viewBox="0 0 24 24"><path d="M5 17L3 10l6-5 8 1 4 6-3 6-7 2z"/></svg>',
  ingot: '<svg viewBox="0 0 24 24"><path d="M6 8h12l3 8H3z"/></svg>',
  plate: '<svg viewBox="0 0 24 24"><path d="M3 7h18v10H3zm3 2v2h2V9zm10 0v2h2V9zM6 13v2h2v-2zm10 0v2h2v-2z"/></svg>',
  ship: '<svg viewBox="0 0 24 24"><path d="M3 13h13V6h3l3 4v3h-2v4H3zm2 5a2 2 0 1 0 4 0zm10 0a2 2 0 1 0 4 0z"/></svg>',
};
const badge = (it, c) => `<span class="og-badge" style="--c:${c}">${ICON[it] || ''}</span>`;
const ov = document.getElementById('opus-overlay');
const el = (cls, html = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; ov.appendChild(d); return d; };

const anchor = (p, lift = 1.9) => new THREE.Vector3(p.cx, (p.y0 ?? 0) + (p.def?.labelY ?? 4.8) + lift, p.cz);
const A_SMELT = smelter ? anchor(smelter) : new THREE.Vector3();
const A_PRESS = press ? anchor(press) : new THREE.Vector3();
const A_LEDGE = ledge ? anchor(ledge, 0.6) : new THREE.Vector3();
const A_SEAM = new THREE.Vector3(ORE_CELLS.x, world.baseHeightAt(ORE_CELLS.x, ORE_CELLS.z) + 2.2, ORE_CELLS.z);

const _v = new THREE.Vector3();
const scr = { x: 0, y: 0, on: false, ang: 0 };
let W = innerWidth, H = innerHeight;
addEventListener('resize', () => { W = innerWidth; H = innerHeight; });
/** Project to CSS px; off-screen / behind points are clamped onto an inset ellipse (scr.ang = pointing angle). */
function project(v, ax = 0.86, ay = 0.7) {
  _v.copy(v).project(camera);
  let x = _v.x, y = _v.y;
  const behind = _v.z > 1;
  if (behind) { x = -x; y = -y; }
  scr.on = !behind && Math.abs(x) < 0.94 && Math.abs(y) < 0.9;
  if (!scr.on) {
    const k = 1 / Math.max(1e-4, Math.hypot(x / ax, y / ay));
    x *= k; y *= k;
  }
  scr.ang = Math.atan2(-y * H, x * W);
  scr.x = (x * 0.5 + 0.5) * W; scr.y = (-y * 0.5 + 0.5) * H;
  return scr;
}
// keep world tags off the HUD columns (rects refreshed on resize / every ~1 s, never per frame)
const hudRects = [];
function refreshHudRects() {
  hudRects.length = 0;
  for (const id of ['hud-tl', 'hud-tr', 'tally', 'hud-bc', 'hints']) {
    const r = document.getElementById(id)?.getBoundingClientRect();
    if (r && r.width) hudRects.push({ l: r.left - 12, r: r.right + 12, t: r.top - 12, b: r.bottom + 12 });
  }
}
// free vertical band at each screen edge between the HUD columns, for off-screen edge pins
const hudBand = { l: [120, 780], r: [120, 780] };
function refreshBands() {
  const g = (id) => document.getElementById(id)?.getBoundingClientRect();
  const vis = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
  const lowest = (sel) => { const rs = vis(sel); return rs.length ? { bottom: Math.max(...rs.map((r) => r.bottom)) } : null; };
  const tl = lowest('#hud-tl > *'), tal = g('tally'), tr = lowest('#hud-tr > *'), hi = g('hints');
  if (tl && tal) hudBand.l = [tl.bottom + 34, tal.top - 34];
  let hiTop = hi?.bottom ?? H;
  for (const c of document.querySelectorAll('#hints .hint-pill')) { const r = c.getBoundingClientRect(); if (r.height) hiTop = Math.min(hiTop, r.top); }
  if (tr) hudBand.r = [tr.bottom + 34, Math.max(tr.bottom + 60, hiTop - 40)];
}
const underHud = (x, y) => hudRects.some((r) => x > r.l && x < r.r && y > r.t && y < r.b);
const place2d = (node, x, y) => { node.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`; };
const distTo = (v) => Math.hypot(v.x - skater.pos.x, v.z - skater.pos.z);

// ---------- 4. 3D pieces ----------
const og = new THREE.Group(); og.name = 'opus-guide'; scene.add(og);
const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

// light shaft (A, BA)
const shaftMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  uniforms: { uCol: { value: hdr(ORE, 1.6) }, uT: { value: 0 }, uK: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform vec3 uCol; uniform float uT; uniform float uK; varying vec2 vUv;
    void main(){ float a = pow(1.0 - vUv.y, 1.6) * (0.55 + 0.45 * sin(uT * 7.5)) ;
      float band = smoothstep(0.0, 0.08, fract(vUv.y * 6.0 - uT * 0.6)) * 0.35 + 0.65;
      gl_FragColor = vec4(uCol * band, a * 0.55 * uK); }`,
});
const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 34, 28, 1, true).translate(0, 17, 0), shaftMat);
og.add(shaft);

// entry chevrons (A, BA): three ground arrows scrolling toward the intake
const chevShape = new THREE.Shape();
chevShape.moveTo(-1.1, -0.55); chevShape.lineTo(0, 0.35); chevShape.lineTo(1.1, -0.55); chevShape.lineTo(1.1, 0.05);
chevShape.lineTo(0, 0.95); chevShape.lineTo(-1.1, 0.05); chevShape.closePath();
const chevGeo = new THREE.ShapeGeometry(chevShape).rotateX(-Math.PI / 2);
const chevMats = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: hdr(ORE, 3.0), toneMapped: false }));
const chevrons = chevMats.map((m) => { const c = new THREE.Mesh(chevGeo, m); c.scale.setScalar(2.6); og.add(c); return c; });

// target footprint ring (A, BA, C) — soft ground halo around the hall
const haloMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uCol: { value: hdr(ORE, 1.4) }, uT: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform vec3 uCol; uniform float uT; varying vec2 vUv;
    void main(){ float r = vUv.x; float edge = smoothstep(0.0, 0.25, r) * (1.0 - smoothstep(0.6, 1.0, r));
      float sweep = 0.6 + 0.4 * sin(uT * 7.5); gl_FragColor = vec4(uCol, edge * 0.5 * sweep); }`,
});
function ringGeo(rIn, rOut) {
  const g = new THREE.RingGeometry(rIn, rOut, 64, 1);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setX(i, (Math.hypot(pos.getX(i), pos.getY(i)) - rIn) / (rOut - rIn));
  return g.rotateX(-Math.PI / 2);
}
const halo = new THREE.Mesh(ringGeo(6.2, 8.2), haloMat); og.add(halo);
for (const m of [haloMat]) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

// foot compass (A): ring at the skater's feet with a tick toward the target
const footRing = new THREE.Mesh(ringGeo(1.35, 1.5), new THREE.MeshBasicMaterial({ color: hdr(ORE, 1.6), transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
const tickShape = new THREE.Shape(); tickShape.moveTo(-0.32, 0); tickShape.lineTo(0, 0.62); tickShape.lineTo(0.32, 0); tickShape.closePath();
const footTick = new THREE.Mesh(new THREE.ShapeGeometry(tickShape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: hdr(ORE, 2.4), transparent: true, depthWrite: false, toneMapped: false }));
const foot = new THREE.Group(); foot.add(footRing, footTick); og.add(foot);

// stickers on the existing machine signs (A)
const sticker = (text, bg, fg, w = 3.7) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: stickerTexture(text, bg, fg), transparent: true, depthWrite: false }));
  s.scale.set(w, w * 192 / 512, 1); s.renderOrder = 6; og.add(s); return s;
};
const stSmelt = sticker('DROP ORE', '#ff5fa8', '#1b1230', 4.6);
const stPress = sticker('2 INGOT READY', '#ffb15a', '#1b1230', 4.4);
const stickerY = (p, lift) => (p.y0 ?? 0) + (p.def?.labelY ?? 4.8) + lift;

// flow ribbon (C): animated dashed chain seam -> smelter -> press -> dispatch on the ground
function ribbon() {
  // leg 0 = you -> smelter (current step); then smelter -> press -> dispatch
  const pts = [{ x: START.x, z: START.z }, smelter && { x: smelter.cx, z: smelter.cz }, press && { x: press.cx, z: press.cz }, ledge && { x: ledge.cx, z: ledge.cz }].filter(Boolean);
  const trim = [0, 5.2, 5.0, 5.5];
  const pos = [], uv = [], seg = [], idx = [];
  let base = 0, along = 0;
  for (let s = 0; s < pts.length - 1; s++) {
    const a = pts[s], b = pts[s + 1];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz * 0.6, nz = ux * 0.6;
    const t0 = s === 0 ? 2.4 : trim[s], t1 = trim[s + 1];
    const n = Math.max(2, Math.ceil((L - t0 - t1) / 0.8));
    for (let k = 0; k <= n; k++) {
      const d = t0 + (L - t0 - t1) * (k / n), x = a.x + ux * d, z = a.z + uz * d, y = world.baseHeightAt(x, z) + 0.22;
      pos.push(x + nx, y, z + nz, x - nx, y, z - nz);
      const al = along + (d - t0); uv.push(al, 0, al, 1); seg.push(s, s);
      if (k < n) { const i = base + k * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    along += L - t0 - t1 + 2.0;
    base += (n + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.map((v, i) => (i % 2 ? v : v / 1.8)), 2));
  // current step (segment 0: seam -> smelter) is hot pink; later steps a dim cyan
  const ca = hdr(ORE, 3.0), cb = hdr(CYAN, 1.0), col = [];
  for (const sg of seg) { const c = sg === 0 ? ca : cb; col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.beginPath();
  x.moveTo(18, 6); x.lineTo(70, 32); x.lineTo(18, 58); x.lineTo(44, 58); x.lineTo(96, 32); x.lineTo(44, 6); x.closePath(); x.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    // alpha-tested cut-out (not blended): the post pipeline's transparent pass washes out flat ground decals
    map: tex, vertexColors: true, alphaTest: 0.5, toneMapped: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
}
const flow = ribbon(); og.add(flow);
// draw after the plaza's own transparent ground layers (they otherwise paint over far guide decals)
og.traverse((o) => { if (o.isMesh) o.renderOrder = 10; });


// machine glow-mesh pulse: reuses each hall's own (per-instance) emissive glow kit
const glowParts = (p) => (p?.animations ?? []).filter((o) => o.userData.machineMotion?.kind === 'glow');
const GLOW = { smelter: glowParts(smelter), press: glowParts(press), ledge: glowParts(ledge) };
let flashT = 1.2; // target-acquired bloom flash (B, BA)

// ---------- 5. DOM pieces ----------
// B/BA primary tag
const tagP = el('og-tag og-primary', `<div class="og-card">${badge('ore', ORE)}<div class="og-txt"><b>SMELTER</b><span>DROP <em>4 ORE</em></span></div><span class="og-dist"></span></div><div class="og-chev"></div>`);
const tagS = el('og-tag og-secondary', `<div class="og-card">${badge('ingot', INGOT)}<div class="og-txt"><b>PRESS</b><span>PICK UP <em>2 INGOT</em></span></div></div><div class="og-stem"></div>`);
const edge = el('og-edge', `<span class="og-edge-arrow"></span><div class="og-edge-pill">${badge('ship', CYAN)}<div class="og-txt"><b>DISPATCH</b><span>SHIP PLATES · <i class="og-edist"></i></span></div></div>`);
// C role badges
const cBadges = [
  { v: A_SEAM, n: '✓', t: 'ORE', s: 'loaded 4/6', cls: 'done' },
  { v: A_SMELT, n: '1', t: 'SMELT', s: 'drop 4 ore', cls: 'cur' },
  { v: A_PRESS, n: '2', t: 'PRESS', s: 'ingot → plate', cls: '' },
  { v: A_LEDGE, n: '3', t: 'SHIP', s: 'plates', cls: '' },
].map((b) => ({ ...b, node: el(`og-role ${b.cls}`, `<span class="og-num">${b.n}</span><div class="og-txt"><b>${b.t}</b><span>${b.s}</span></div>`) }));
// C compass strip
const compass = el('og-compass', '<div class="og-cbar"><i class="og-cnorth"></i></div>');
const cbar = compass.firstChild;
const cTicks = [
  { v: A_SMELT, n: '1', t: 'SMELT', cur: true },
  { v: A_PRESS, n: '2', t: 'PRESS' },
  { v: A_LEDGE, n: '3', t: 'SHIP' },
].map((c) => { const d = document.createElement('div'); d.className = `og-ctick${c.cur ? ' cur' : ''}`; d.innerHTML = `<span class="og-num">${c.n}</span><b>${c.t}</b><i></i>`; cbar.appendChild(d); return { ...c, node: d, dist: d.querySelector('i') }; });
// C chain strip, docked inside the real contracts panel
const chain = document.createElement('div');
chain.className = 'og-chain';
chain.innerHTML = `<div class="og-chain-head">SHEET METAL · PRODUCTION LINE</div>
  <div class="og-chain-row">
    <span class="og-step done">${badge('ore', ORE)}ORE</span><i>›</i>
    <span class="og-step cur">${badge('ingot', INGOT)}SMELT</span><i>›</i>
    <span class="og-step">${badge('plate', PLATE)}PRESS</span><i>›</i>
    <span class="og-step">${badge('ship', CYAN)}SHIP</span>
  </div>
  <div class="og-chain-tip"><b>Smelter needs 🔥 HEAT 4</b> · you carry <span class="og-heat">1.5</span> — flips &amp; grinds</div>`;
document.getElementById('goals')?.appendChild(chain);

// ---------- 6. switcher ----------
const SW = [['A', 'cruise', 'Option A · Diegetic'], ['B', 'cruise', 'Option B · Beacons'], ['B', 'combo', 'B · Mid-Combo'], ['C', 'cruise', 'Option C · Chain'], ['BA', 'cruise', 'B+A · Recommended']];
const sw = document.getElementById('opus-switcher');
sw.innerHTML = `<span class="og-sw-lbl">GUIDANCE PREVIEW</span>${SW.map(([o, s, l], i) => `<button type="button" data-i="${i}">${l}</button>`).join('')}<button type="button" data-st="1" class="og-sw-st">combo ⇄</button>`;
sw.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.st) setView(opt, state === 'combo' ? 'cruise' : 'combo');
  else { const [o, s] = SW[+b.dataset.i]; setView(o, s); }
});

function setView(o, s) {
  opt = o; state = s;
  const u = new URL(location.href); u.searchParams.set('opt', o); u.searchParams.set('state', s); history.replaceState(null, '', u);
  document.body.dataset.opt = o; document.body.dataset.state = s;
  sw.querySelectorAll('button[data-i]').forEach((b) => { const [bo, bs] = SW[+b.dataset.i]; b.classList.toggle('on', bo === o && (bs === s || (o !== 'B' && bs === 'cruise'))); });
  flashT = 1.2;
  pose();
  hud.comboHold = undefined;
}
setView(opt, state);

// ---------- 7. frame loop ----------
const clock = new THREE.Clock();
let t = 0, frames = 0;
const has = (...o) => o.includes(opt);
const CHEV_R = 7.4;

function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  t += dt; frames++;
  if (frames % 60 === 1) { refreshHudRects(); refreshBands(); }
  game.time += dt;
  const combo = state === 'combo';

  world.update(dt, game.stats, game.fx);
  game.fx.update(dt);
  game.env.update?.(dt);
  if (press) press.machine.outBuf = 2;

  // skater model (frozen moment, animated idle)
  const s = skater.snapshot();
  game.model.root.position.set(s.x, s.y, s.z);
  game.model.root.rotation.y = s.yaw;
  applyPose(game.model, s.pose, s.p1, s.p2, s.boardYaw, t, dt, { steer: 0, landImpact: 0, speed: skater.speed, vy: skater.vy });
  updateCargo(game.model, actor.bag, t);

  // camera: chase cam framing the yard ahead
  const fx = Math.sin(HEADING), fz = Math.cos(HEADING);
  const p = skater.pos, back = combo ? 9.5 : 8.6, up = combo ? 3.2 : 4.4;
  const gy = world.baseHeightAt(START.x, START.z);
  camera.position.set(p.x - fx * back - fz * 1.4, Math.max(gy, p.y - (combo ? 2.1 : 0)) + up, p.z - fz * back + fx * 1.4);
  camera.lookAt(p.x + fx * 12, Math.max(gy, p.y - (combo ? 2.1 : 0)) + 1.2, p.z + fz * 12 + 1.5);
  if (camera.fov !== 64) { camera.fov = 64; camera.updateProjectionMatrix(); }

  // HUD (real)
  hud.update({ skater, stats: game.stats, actor, recorder: game.recorder, mode: 'skate', dt, device: 'keyboard' });
  if (frames === 2) hud.hints('skate', 'keyboard', { recording: false, rushTokens: 0, snapMode: 'smart', snapDeg: 0 });
  hud._bagQuietT = 0;

  // ---- 3D guide layer ----
  const pulse = 0.5 + 0.5 * Math.sin(t * 7.5); // ~1.2 Hz breathe
  flashT = Math.max(0, flashT - dt);
  shaftMat.uniforms.uT.value = t; haloMat.uniforms.uT.value = t; flow.material.map.offset.x = -t * 1.1;
  for (const g of GLOW.smelter) {
    const extra = has('A', 'B', 'BA', 'C') ? 3.2 * pulse + (has('B', 'BA') ? flashT * 5 : 0) : 0;
    g.material.emissiveIntensity += combo && has('B', 'BA') ? extra * 0.6 : extra;
  }
  if (has('C')) for (const g of [...GLOW.press, ...GLOW.ledge]) g.material.emissiveIntensity += 0.55;

  shaft.visible = has('A', 'BA') && !!smelter;
  if (smelter) shaft.position.set(smelter.cx, smelter.y0 ?? 0, smelter.cz);
  shaftMat.uniforms.uK.value = opt === 'BA' ? 0.55 : 1;
  halo.visible = has('A', 'BA', 'C') && !!smelter;
  if (smelter) halo.position.set(smelter.cx, world.baseHeightAt(smelter.cx, smelter.cz) + 0.06, smelter.cz);

  const chevOn = has('A', 'BA') && !!smelter;
  if (chevOn) {
    const dx = smelter.cx - p.x, dz = smelter.cz - p.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const yaw = Math.atan2(ux, uz);
    for (let k = 0; k < 3; k++) {
      const ph = (t * 0.9 + k / 3) % 1;
      const d = CHEV_R + 12 - ph * 12, x = smelter.cx - ux * d, z = smelter.cz - uz * d;
      chevrons[k].position.set(x, world.baseHeightAt(x, z) + 0.2, z);
      chevrons[k].rotation.y = yaw;
      chevrons[k].scale.setScalar(2.6 * Math.min(1, Math.sin(ph * Math.PI) * 1.6));
      chevrons[k].visible = true;
    }
  } else for (const c of chevrons) c.visible = false;

  foot.visible = opt === 'A' && !!smelter;
  if (foot.visible) {
    foot.position.set(p.x, world.baseHeightAt(p.x, p.z) + 0.07, p.z);
    const yaw = Math.atan2(smelter.cx - p.x, smelter.cz - p.z);
    footTick.position.set(Math.sin(yaw) * 1.75, 0, Math.cos(yaw) * 1.75);
    footTick.rotation.y = yaw;
  }

  stSmelt.visible = opt === 'A' && !!smelter;
  stPress.visible = opt === 'A' && !!press;
  if (smelter) stSmelt.position.set(smelter.cx, stickerY(smelter, 2.15 + Math.sin(t * 3) * 0.08), smelter.cz);
  if (press) stPress.position.set(press.cx, stickerY(press, 1.85), press.cz);

  flow.visible = opt === 'C';

  // ---- DOM guide layer ----
  const showB = has('B', 'BA');
  tagP.classList.toggle('og-hide', !showB || !smelter);
  tagP.classList.toggle('collapsed', combo);
  if (showB && smelter) {
    const sp = project(A_SMELT);
    place2d(tagP, sp.x, sp.y);
    tagP.classList.toggle('og-off', !sp.on);
    tagP.querySelector('.og-dist').textContent = `${Math.round(distTo(A_SMELT))}m`;
  }
  tagS.classList.toggle('og-hide', !showB || combo || !press);
  if (showB && press && !combo) { const sp = project(A_PRESS); place2d(tagS, sp.x, sp.y); tagS.classList.toggle('og-hide', !sp.on || underHud(sp.x, sp.y)); }
  edge.classList.toggle('og-hide', !showB || !ledge);
  edge.classList.toggle('dim', combo);
  if (showB && ledge) {
    const sp = project(A_LEDGE, 0.9, 0.62);
    edge.classList.toggle('og-hide', sp.on);
    const band = sp.x > W / 2 ? hudBand.r : hudBand.l;
    place2d(edge, sp.x, Math.max(band[0], Math.min(band[1], sp.y)));
    edge.style.setProperty('--ang', `${sp.ang}rad`);
    edge.classList.toggle('lft', Math.cos(sp.ang) < 0);
    edge.querySelector('.og-edist').textContent = `${Math.round(distTo(A_LEDGE))}m`;
  }

  for (const b of cBadges) {
    const on = opt === 'C';
    if (!on) { b.node.classList.add('og-hide'); continue; }
    const sp = project(b.v);
    b.node.classList.toggle('og-hide', !sp.on || underHud(sp.x, sp.y));
    place2d(b.node, sp.x, sp.y);
  }
  compass.classList.toggle('og-hide', opt !== 'C');
  if (opt === 'C') {
    const camYaw = Math.atan2(fx, fz);
    for (const c of cTicks) {
      let a = Math.atan2(c.v.x - p.x, c.v.z - p.z) - camYaw;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      const half = 260, xpx = Math.max(-half, Math.min(half, (-a / (Math.PI / 2)) * half));
      c.node.style.transform = `translate3d(${xpx.toFixed(1)}px,0,0)`;
      c.node.classList.toggle('edge', Math.abs(a) > Math.PI / 2);
      c.dist.textContent = `${Math.round(distTo(c.v))}m`;
    }
    const heat = chain.querySelector('.og-heat'); if (heat) heat.textContent = (Math.round(actor.tally.heat * 10) / 10).toString();
  }
  chain.classList.toggle('og-hide', opt !== 'C');

  game.renderScene();

  if (!window.__opusReady && frames > 90 && assetsReady()) {
    if (!readyAt) readyAt = t;
    else if (t - readyAt > 1.5) window.__opusReady = true;
  }
}
let readyAt = 0;
let fontsOk = false;
document.fonts?.ready.then(() => { fontsOk = true; });
const NEED = ['harbor_kit.glb', 'skater_anims.glb', 'skater.glb'];
function assetsReady() {
  if (!fontsOk) return false;
  const names = performance.getEntriesByType('resource').map((r) => r.name);
  return NEED.every((n) => names.some((x) => x.endsWith('/' + n) || x.endsWith(n)));
}
window.__opusInfo = () => ({ band: hudBand, flowDbg: { vis: flow.visible, idx: flow.geometry.index.count, bs: flow.geometry.boundingSphere && [flow.geometry.boundingSphere.center.toArray().map(Math.round), Math.round(flow.geometry.boundingSphere.radius)], first: Array.from(flow.geometry.attributes.position.array.slice(0, 6)).map((v) => +v.toFixed(1)), inScene: !!flow.parent?.parent,  }, chev: chevrons.map((c) => [c.visible, c.position.toArray().map((v) => +v.toFixed(1)), +c.material.opacity.toFixed(2)]), sk: skater.pos.toArray().map((v) => +v.toFixed(1)), ledgeAt: ledge && [ledge.i, ledge.j, ledge.rot], flowN: flow.geometry.attributes.position.count, flowY: flow.geometry.attributes.position.array[1], smelterY: smelter?.y0, gl: game.renderer.getContext().getParameter(game.renderer.getContext().RENDERER), frames });
game.renderer.setAnimationLoop(frame);
