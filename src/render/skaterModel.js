// Street skater: an authored, skinned GLB rider (scripts/build_skater.py -> public/models/skater.glb) driven by
// the procedural IK rig below, plus an instant procedural look for frame 0 and headless pose checks.
//
//   driver rig (Groups, animated by applyPose)  ->  bone = rootInv * driverWorld * inverse(driverBind)
//   - live rider: THREE.SkinnedMesh (detached bind, identity bind matrix), cel materials, 4 draw calls
//     (Body vertex colours with baked AO, Grip, DeckBottom graphic, emissive Visor)
//   - ghosts:     one plain Mesh, ghostJoint/ghostWeight attributes in the spray shader, 1 draw call
// The GLB is modelled in the driver's bind pose, so Blender bone orientation never matters and the
// 9-float ghost frames (semantic poses, not bones) stay 100% compatible.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toon, addOutlines } from './toon.js';
import { ITEMS, WALK_POSE } from '../config.js';
import { POSE } from '../game/frame.js';

// Direction G "industrial transit-skater" palette (keep PAL in scripts/build_skater.py in sync).
// Mid-value cool slates (never near-black) so the 2-tone cel shader keeps readable lit/shadow bands.
const LOOK = { jacket: 0x3d485e, pants: 0x465672, skin: 0xc99272, hair: 0x1a1d26, deck: 0xf26438,
  white: 0xf3f1ea, shell: 0xf4f6f9, coral: 0xf26438, char: 0x323a4a, char2: 0x2a3140, tread: 0x262a33,
  lens: 0x36e2ff, metal: 0xc8d0db, wheel: 0xf2ead8, cuff: 0xe8e6de, knee: 0x354259, pocket: 0x354259,
  grey: 0xc9ced8, mouth: 0x7d4640 };
// Joint layout shared with scripts/build_skater.py (bind pose: hips yaw 0, limbs straight, arms A-posed).
// Athletic ~6-head stylisation: long legs, broad shoulders, tapered waist, compact helmeted head.
const RIG = { hip: 1.09, thigh: 0.445, shin: 0.445, upperArm: 0.305, forearm: 0.305, board: 0.16,
  hipX: 0.14, shoulderX: 0.245, shoulderY: 0.44, headY: 0.68, armA: 0.22, stance: 1.12,
  hood: [0, 0.475, -0.105], rack: [0, 0.115, -0.225], noseZ: 0.36, truckZ: 0.30, truckY: -0.037 };
const TAU = Math.PI * 2;
const DOWN = new THREE.Vector3(0, -1, 0), Z = new THREE.Vector3(0, 0, 1);
const IDENTITY = new THREE.Matrix4();
const textures = new Map();
/** Ghost spray shader bone palette size (ghosts.js declares `uniform mat4 bones[GHOST_PALETTE]`). */
export const GHOST_PALETTE = 32;
/** Selectable Tripo skater roster (extensible for future unlockable riders via `unlocked: false`). */
export const RIDERS = [
  { id: 'welder',  name: 'DRYDOCK WELDER',      tagline: 'Amber shipyard vest · full amber visor',    url: 'models/skater_welder.glb',  thumb: 'models/riders/welder.webp',  accent: '#f2b430', unlocked: true },
  { id: 'magrail', name: 'MAG-RAIL ENGINEER',   tagline: 'White tech parka · twin-fin cyan visor',    url: 'models/skater_magrail.glb', thumb: 'models/riders/magrail.webp', accent: '#24c8f0', unlocked: true },
  { id: 'foundry', name: 'FOUNDRY SLAG-RUNNER', tagline: 'Coral foundry helmet · quilted heat-shield', url: 'models/skater_foundry.glb', thumb: 'models/riders/foundry.webp', accent: '#f06438', unlocked: true },
  { id: 'signal',  name: 'SKYWAY SIGNAL-TECH',  tagline: 'Avionics screen visor · slate/lime bomber',  url: 'models/skater_signal.glb',  thumb: 'models/riders/signal.webp',  accent: '#b6f04a', unlocked: true },
];
export const DEFAULT_RIDER_ID = 'welder';
const RIDER_MAP = new Map(RIDERS.map(r => [r.id, r]));
function initialRiderId() {
  if (typeof window === 'undefined') return DEFAULT_RIDER_ID;
  const q = new URLSearchParams(window.location.search).get('rider');
  if (q === 'tripo') return 'welder';
  return RIDER_MAP.has(q) ? q : DEFAULT_RIDER_ID;
}
let activeRiderId = initialRiderId();
export function getRiderId() { return activeRiderId; }
export function getRiderMeta(id = activeRiderId) { return RIDER_MAP.get(id) ?? RIDER_MAP.get(DEFAULT_RIDER_ID); }
export const RIDER_URL = getRiderMeta(activeRiderId).url;

function texture(kind) {
  if (textures.has(kind)) return textures.get(kind);
  // Pose checks can run without a browser; the live game always uses the canvas version.
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 128; c.height = kind === 'deck' || kind === 'grip' ? 256 : 128;
  const g = c.getContext('2d');
  let seed = 1257;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  g.fillStyle = kind === 'grip' ? '#1c1f28' : kind === 'deck' ? '#2b303b' : kind === 'band' ? '#181c26' : '#eef0f4';
  g.fillRect(0, 0, c.width, c.height);
  if (kind === 'deck') {
    // Direction G stock deck: charcoal ply, white transit chevrons, safety-coral band + wordmark.
    g.fillStyle = '#ff6a52'; g.fillRect(0, 96, 128, 46);
    g.fillStyle = '#eef1f5';
    for (const y of [26, 50, 182, 206]) { g.beginPath(); g.moveTo(14, y + 16); g.lineTo(64, y); g.lineTo(114, y + 16); g.lineTo(114, y + 26); g.lineTo(64, y + 10); g.lineTo(14, y + 26); g.fill(); }
    g.fillStyle = '#1b1e25'; g.fillRect(0, 92, 128, 4); g.fillRect(0, 142, 128, 4);
    g.save(); g.translate(64, 119); g.fillStyle = '#1b1e25'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center';
    g.fillText('GRINDWORKS', 0, 5); g.restore();
    g.strokeStyle = 'rgba(238,241,245,.55)'; g.lineWidth = 2; g.strokeRect(9, 9, 110, c.height - 18);
  } else if (kind === 'band') {
    g.fillStyle = '#ff6a52';
    g.save(); g.translate(64, 55); g.rotate(-0.13);
    g.fillRect(-38, -7, 76, 14); g.rotate(Math.PI / 2); g.fillRect(-38, -7, 76, 14); g.restore();
    g.strokeStyle = '#eef1f5'; g.lineWidth = 3; g.strokeRect(17, 19, 94, c.height - 38);
    g.fillStyle = '#fff9ee'; g.font = 'bold 14px sans-serif'; g.textAlign = 'center';
    g.fillText('NO SHIFT', 64, 109);
  }
  for (let i = 0; i < 1300; i++) {
    const v = Math.floor(90 + rand() * 140);
    g.fillStyle = kind === 'grip' ? `rgba(${v},${v},${v},0.16)` : `rgba(${v},${v},${v},0.06)`;
    g.fillRect(rand() * c.width, rand() * c.height, 1, kind === 'fabric' ? 3 : 1);
  }
  if (kind === 'fabric') {
    g.strokeStyle = 'rgba(24,28,38,.08)'; g.lineWidth = 1;
    for (let x = 0; x < 128; x += 4) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  } else {
    g.strokeStyle = kind === 'grip' ? 'rgba(195,205,220,.20)' : 'rgba(255,250,230,.38)';
    for (let i = 0; i < 44; i++) { const x = rand() * 128, y = rand() * c.height; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rand() * 12 - 6, y + rand() * 38); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  textures.set(kind, t); return t;
}

const DECKS = new Set(['stock', 'hazard', 'zine', 'rust', 'gold', 'cyan', 'ember', 'chrome']);
function deckTexture(id) {
  if (id === 'stock') return texture('deck');
  const key = `deck:${id}`;
  if (textures.has(key)) return textures.get(key);
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const g = c.getContext('2d'); let seed = 183;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  g.fillStyle = { hazard: '#ffb81c', zine: '#1d2230', rust: '#b8532a', gold: '#f0c43c', cyan: '#24c8f0', ember: '#f06438', chrome: '#dce7f2' }[id]; g.fillRect(0, 0, 128, 256);
  if (id === 'hazard') {
    g.fillStyle = '#1b1f29';
    for (let y = -160; y < 280; y += 42) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y + 100); g.lineTo(128, y + 122); g.lineTo(0, y + 22); g.fill(); }
  } else if (id === 'zine') {
    for (let i = 0; i < 16; i++) {
      g.save(); g.translate(rnd() * 110, rnd() * 235); g.rotate((rnd() - .5) * .7);
      g.fillStyle = i % 4 ? '#f4f2e8' : '#ff3b5c'; g.beginPath(); g.moveTo(-8, -8); g.lineTo(50, -6); g.lineTo(46, 36); g.lineTo(-12, 29); g.fill();
      g.fillStyle = '#1b1f29'; g.font = 'bold 11px monospace'; g.fillText(['NO', 'SHIFT', 'DIY', 'SK8'][i % 4], 0, 7);
      for (let j = 0; j < 4; j++) g.fillRect(0, 14 + j * 4, 25 + rnd() * 13, 1); g.restore();
    }
  } else if (id === 'rust') {
    for (let i = 0; i < 65; i++) { g.fillStyle = i % 2 ? '#e07a32' : '#5e3c28'; g.beginPath(); g.arc(rnd() * 128, rnd() * 256, 3 + rnd() * 16, 0, Math.PI * 2); g.fill(); }
    for (const x of [11, 117]) for (const y of [12, 244]) { g.fillStyle = '#d4dae6'; g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  } else if (id === 'cyan') {
    // Drydock Cyan: harbor-blue hull, white waterline bands, rivet grid
    const grad = g.createLinearGradient(0, 0, 0, 256); grad.addColorStop(0, '#5ee0ff'); grad.addColorStop(1, '#0f8fb8');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 256);
    g.fillStyle = '#f4fbff'; for (const y of [34, 46, 204, 216]) g.fillRect(0, y, 128, 6);
    g.fillStyle = 'rgba(8,40,58,.55)'; for (let y = 64; y < 196; y += 16) for (let x = 12; x < 128; x += 26) { g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
  } else if (id === 'ember') {
    // Foundry Ember: molten pour fading into a cinder base
    const grad = g.createLinearGradient(0, 0, 0, 256); grad.addColorStop(0, '#ffd24a'); grad.addColorStop(0.45, '#f06438'); grad.addColorStop(1, '#3a1410');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 70; i++) { g.fillStyle = i % 3 ? 'rgba(255,214,90,.75)' : 'rgba(255,120,40,.85)'; g.beginPath(); g.arc(rnd() * 128, 120 + rnd() * 136, 0.8 + rnd() * 2.4, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(255,236,170,.55)'; g.lineWidth = 3; g.beginPath(); g.moveTo(64, 0); for (let y = 0; y <= 140; y += 10) g.lineTo(64 + Math.sin(y * 0.09) * 10, y); g.stroke();
  } else if (id === 'chrome') {
    // Skyway Chrome: brushed steel with a cyan skyline glint
    const grad = g.createLinearGradient(0, 0, 128, 256); grad.addColorStop(0, '#f4f8fc'); grad.addColorStop(0.5, '#9aa8b8'); grad.addColorStop(1, '#e6edf4');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 256);
    for (let y = 0; y < 256; y += 2) { g.fillStyle = `rgba(${rnd() > .5 ? '255,255,255' : '40,52,66'},${0.04 + rnd() * 0.06})`; g.fillRect(0, y, 128, 1); }
    g.fillStyle = '#24c8f0'; let x = 0;
    while (x < 128) { const w = 8 + rnd() * 12, h = 14 + rnd() * 36; g.fillRect(x, 196 - h, w - 2, h); x += w; }
    g.fillRect(0, 196, 128, 3);
    g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.moveTo(0, 60); g.lineTo(128, 20); g.lineTo(128, 32); g.lineTo(0, 72); g.fill();
  } else {
    for (let i = 0; i < 100; i++) { g.fillStyle = i % 3 ? '#ffe066' : '#c99c28'; g.fillRect(rnd() * 128, rnd() * 256, 8 + rnd() * 20, 5 + rnd() * 14); }
  }
  g.save(); g.translate(64, 128); g.rotate(-Math.PI / 2); g.fillStyle = id === 'gold' || id === 'chrome' ? '#181c26' : '#fff8e8';
  g.font = 'bold 21px monospace'; g.textAlign = 'center'; g.fillText(id === 'rust' ? 'GW / 04' : 'GRINDWORKS', 0, 7); g.restore();
  for (let i = 0; i < 140; i++) { g.strokeStyle = rnd() > .5 ? 'rgba(21,23,28,.22)' : 'rgba(255,248,225,.30)'; const x = rnd() * 128, y = rnd() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 9 - 4, y + rnd() * 35); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  textures.set(key, t); return t;
}

/** Vite base URL (same resolution the rider GLBs use), so public/ assets load under any deploy prefix. */
const assetBase = () => ((typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || './');
/** Illustrated deck art (public/textures/decks/<id>.webp, 384×576, 2:3). */
export const deckArtUrl = id => `${assetBase()}textures/decks/${DECKS.has(id) ? id : 'stock'}.webp`;
// The art is 2:3 but the deck footprint is ~0.32×1.08 (≈1:3.4): show the centre 60% of the width (a mild cover crop,
// close to the Skate Shop's 1:2.2 preview) and let the length stretch the remaining ~1.35×.
const DECK_ART_CROP_X = 0.6;
const deckArt = new Map();       // id -> loaded THREE.Texture (instant re-equip)
const deckArtLoads = new Map();  // id -> Promise<THREE.Texture | null>
let deckLoader = null;
/** Load (once) and cache a deck's illustrated WebP. Resolves null off-DOM or on failure (placeholder stays). */
export function loadDeckArt(id) {
  id = DECKS.has(id) ? id : 'stock';
  if (deckArt.has(id)) return Promise.resolve(deckArt.get(id));
  if (deckArtLoads.has(id)) return deckArtLoads.get(id);
  if (typeof document === 'undefined') return Promise.resolve(null);
  deckLoader ??= new THREE.TextureLoader();
  const p = deckLoader.loadAsync(deckArtUrl(id)).then(tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    // deckBottom UVs: u = (x + 0.16) / 0.32, v = (z + 0.54) / 1.08 with +z = nose, and the underside seen from below
    // (nose up) has +x on the right. flipY = true puts the image's top row at v = 1 → artwork upright, nose-first, unmirrored.
    tex.flipY = true;
    tex.repeat.set(DECK_ART_CROP_X, 1);
    tex.offset.set((1 - DECK_ART_CROP_X) / 2, 0);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    deckArt.set(id, tex);
    return tex;
  }).catch(err => {
    deckArtLoads.delete(id);
    console.warn(`[skater] deck art "${id}" unavailable, keeping procedural graphic:`, err?.message ?? err);
    return null;
  });
  deckArtLoads.set(id, p);
  return p;
}
/** Warm every deck's art (Skate Shop open) so switching graphics is instant. */
export const preloadDeckArt = () => Promise.all([...DECKS].map(loadDeckArt));

// One material per deck id: starts on the synchronous procedural canvas, then swaps to the illustrated WebP in place.
const deckMats = new Map();
function deckMaterial(id) {
  id = DECKS.has(id) ? id : 'stock';
  let mat = deckMats.get(id);
  if (mat) return mat;
  const art = deckArt.get(id);
  mat = toon(0xffffff, { map: art || deckTexture(id), wear: 0.04, roughness: 0.88, grime: 0.12, noCache: true });
  deckMats.set(id, mat);
  if (!art) loadDeckArt(id).then(tex => { if (tex && mat.map !== tex) { mat.map = tex; mat.needsUpdate = true; } });
  return mat;
}
/** Glowing cyan wraparound comms visor (own primitive in the GLB so it can emit). */
const visorMaterial = () => toon(LOOK.lens, { emissive: LOOK.lens, emissiveIntensity: 0.55, wear: 0, grime: 0, roughness: 0.3 });

/** Change only the live rider's underside material; ghost ink remains untouched. */
export function setDeckGraphic(model, id) {
  if (!model || model.ghost || !model.deckBottom) return model?.deckGraphic ?? 'stock';
  id = DECKS.has(id) ? id : 'stock';
  if (model.deckGraphic === id && model.deckBottom.material) return id;
  model.deckBottom.material = deckMaterial(id);
  model.deckGraphic = id;
  return id;
}
/** Alias kept for callers that use the "look" naming. */
export const setDeckLook = setDeckGraphic;

const itemGeos = {
  ore: new THREE.OctahedronGeometry(0.085), copper: new THREE.DodecahedronGeometry(0.08, 0),
  scrap: mergeGeometries([new THREE.BoxGeometry(0.15, 0.035, 0.06), new THREE.BoxGeometry(0.035, 0.13, 0.06).translate(-0.055, 0.045, 0)]),
  ingot: new THREE.BoxGeometry(0.16, 0.07, 0.09), plate: new THREE.BoxGeometry(0.15, 0.025, 0.13),
  gear: new THREE.TorusGeometry(0.06, 0.024, 5, 10), steel: new THREE.BoxGeometry(0.17, 0.065, 0.075),
  wire: new THREE.TorusGeometry(0.06, 0.019, 7, 12), bearing: new THREE.TorusGeometry(0.06, 0.023, 8, 12),
  motor: new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8).rotateX(Math.PI / 2),
  truck: mergeGeometries([new THREE.BoxGeometry(0.18, 0.035, 0.05), new THREE.BoxGeometry(0.07, 0.065, 0.09).translate(0, 0.02, 0)]),
};

export function itemMesh(it, ghostMat = null) {
  const color = ITEMS[it]?.color ?? 0x827963;
  let mat;
  if (ghostMat) {
    const cache = ghostMat.userData.itemMats ?? (ghostMat.userData.itemMats = new Map());
    if (!cache.has(it)) { const m = ghostMat.clone(); m.color?.set(color).lerp(ghostMat.color, 0.25); cache.set(it, m); }
    mat = cache.get(it);
  } else mat = toon(color, { wear: 0.04, grime: 0.12, metalness: it === 'ore' || it === 'copper' ? 0.1 : 0.5, roughness: 0.6 });
  return new THREE.Mesh(itemGeos[it] ?? itemGeos.scrap, mat);
}

// ---------------------------------------------------------------------------------------------- driver rig
function buildRig() {
  const at = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const root = new THREE.Group(), board = new THREE.Group(), body = new THREE.Group();
  root.add(board, body); board.position.y = RIG.board;
  // 6-bone board: deck + nose/tail kick flex + centre sag + two steering trucks.
  const boardNose = at(board, 0, 0, RIG.noseZ), boardTail = at(board, 0, 0, -RIG.noseZ), boardFlex = at(board);
  const truckF = at(board, 0, RIG.truckY, RIG.truckZ), truckB = at(board, 0, RIG.truckY, -RIG.truckZ);
  const hips = at(body, 0, RIG.hip, 0); hips.rotation.y = -RIG.stance;
  const limb = (parent, x, y, upper, lower) => {
    const joint = at(parent, x, y, 0), knee = at(joint, 0, -upper, 0), tip = at(knee, 0, -lower, 0);
    return { joint, knee, tip, upper, lower };
  };
  const legs = [limb(hips, -RIG.hipX, 0, RIG.thigh, RIG.shin), limb(hips, RIG.hipX, 0, RIG.thigh, RIG.shin)];
  const torso = at(hips);
  const arms = [limb(torso, -RIG.shoulderX, RIG.shoulderY, RIG.upperArm, RIG.forearm), limb(torso, RIG.shoulderX, RIG.shoulderY, RIG.upperArm, RIG.forearm)];
  const head = at(torso, 0, RIG.headY, 0); head.rotation.y = 1.02;
  const hood = at(torso, ...RIG.hood);
  // Magnetic rack on the lumbar tech-pack (its outer face): carried cargo chips snap onto it.
  const rack = at(torso, ...RIG.rack), cargo = at(rack);
  return { root, board, body, hips, torso, head, hood, rack, cargo, legs, arms, boardNose, boardTail, boardFlex, truckF, truckB };
}

/** Skin joint order (matches the GLB joint names; GLB order is remapped by name at load). */
const SKIN_BONES = ['hips', 'torso', 'head', 'hood', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R',
  'upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R', 'board', 'nose', 'tail', 'flex', 'truck_F', 'truck_B', 'rack'];
const driversOf = P => [P.hips, P.torso, P.head, P.hood,
  P.legs[0].joint, P.legs[0].knee, P.legs[0].tip, P.legs[1].joint, P.legs[1].knee, P.legs[1].tip,
  P.arms[0].joint, P.arms[0].knee, P.arms[0].tip, P.arms[1].joint, P.arms[1].knee, P.arms[1].tip,
  P.board, P.boardNose, P.boardTail, P.boardFlex, P.truckF, P.truckB, P.rack];

function poseBind(P) {
  P.root.position.set(0, 0, 0); P.root.rotation.set(0, 0, 0);
  P.body.position.set(0, 0, 0); P.body.rotation.set(0, 0, 0);
  for (const g of [P.hips, P.torso, P.head, P.hood, P.rack, P.board, P.boardNose, P.boardTail, P.boardFlex, P.truckF, P.truckB]) g.rotation.set(0, 0, 0);
  P.board.position.set(0, RIG.board, 0); P.boardFlex.position.set(0, 0, 0);
  for (const l of P.legs) { l.joint.quaternion.identity(); l.knee.quaternion.identity(); l.tip.quaternion.identity(); }
  P.arms.forEach((l, i) => { l.joint.quaternion.setFromAxisAngle(Z, (i ? 1 : -1) * RIG.armA); l.knee.quaternion.identity(); l.tip.quaternion.identity(); });
  P.root.updateMatrixWorld(true);
}

let bindInv = null;
function bindInverses() {
  if (bindInv) return bindInv;
  const R = buildRig(); poseBind(R);
  return (bindInv = driversOf(R).map(g => g.matrixWorld.clone().invert()));
}

// ---------------------------------------------------------------------------------------------- authored GLB
let riderAsset = null, riderLoad = null;
const ZONE_KEYS = [null, 'jacket', 'pants', 'skin', 'hair', 'deck'];
const ZONE_DEFAULT = { jacket: LOOK.jacket, pants: LOOK.pants, skin: LOOK.skin, hair: LOOK.hair, deck: LOOK.deck };

function buildRiderAsset(gltf) {
  gltf.scene.updateMatrixWorld(true);
  const prims = [], v = new THREE.Vector3(), c = new THREE.Color(), nm = new THREE.Matrix3();
  const rest = new THREE.Matrix4(), blend = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  gltf.scene.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry, n = g.attributes.position.count, kind = o.material?.name || 'Body';
    const remap = o.skeleton.bones.map(b => SKIN_BONES.indexOf(b.name));
    if (remap.some(i => i < 0)) throw new Error(`skater.glb: unknown joint in ${o.skeleton.bones.map(b => b.name)}`);
    // Evaluate three's own rest-pose skinning once, so quantization/dequantization (baked into the inverse
    // bind matrices by glTF-Transform for skinned meshes) and any node transforms land in float bind space.
    const joint = o.skeleton.bones.map((b, j) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, o.skeleton.boneInverses[j]));
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), zone = new Uint8Array(n), ao = new Float32Array(n);
    const A = g.attributes;
    for (let i = 0; i < n; i++) {
      blend.elements.fill(0);
      for (let k = 0; k < 4; k++) {
        const w = A.skinWeight.getComponent(i, k);
        if (w) { const e = tmp.copy(joint[A.skinIndex.getComponent(i, k)]).elements; for (let q = 0; q < 16; q++) blend.elements[q] += e[q] * w; }
      }
      rest.multiplyMatrices(o.matrixWorld, o.bindMatrixInverse).multiply(blend).multiply(o.bindMatrix);
      v.fromBufferAttribute(A.position, i).applyMatrix4(rest).toArray(pos, i * 3);
      v.fromBufferAttribute(A.normal, i).applyMatrix3(nm.getNormalMatrix(rest)).normalize().toArray(nor, i * 3);
      if (A.color) c.fromBufferAttribute(A.color, i); else c.setRGB(1, 1, 1);
      c.toArray(col, i * 3);
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        si[i * 4 + k] = remap[A.skinIndex.getComponent(i, k)];
        sum += (sw[i * 4 + k] = A.skinWeight.getComponent(i, k));
      }
      for (let k = 0; k < 4; k++) sw[i * 4 + k] /= sum || 1;
      zone[i] = A._zone ? Math.round(A._zone.getX(i)) : 0;
      ao[i] = A.color?.itemSize === 4 ? A.color.getW(i) : 1;  // baked crevice AO rides in COLOR_0.a (already in rgb)
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (kind === 'Grip' || kind === 'DeckBottom') {  // same UV convention as the procedural deck's canvas textures
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { uv[i * 2] = (pos[i * 3] + 0.16) / 0.32; uv[i * 2 + 1] = (pos[i * 3 + 2] + 0.54) / 1.08; }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    } else if (A.uv && o.material?.map) {
      geo.setAttribute('uv', A.uv.clone());
    }
    const map = o.material?.map || null;
    if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; }
    geo.setIndex(g.index ? Array.from(g.index.array) : null);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.7);
    prims.push({ kind, geo, zone, ao, map, tris: (g.index ? g.index.count : n) / 3 });
  });
  if (!prims.length) throw new Error('skater.glb: no skinned meshes');
  prims.sort((a, b) => (a.kind === 'Body' ? -1 : 1) - (b.kind === 'Body' ? -1 : 1));
  // Ghost body: every primitive merged, skin weights exposed as plain attributes for the spray shader.
  const ghostGeometry = mergeGeometries(prims.map(p => {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', p.geo.attributes.position); q.setAttribute('normal', p.geo.attributes.normal);
    q.setAttribute('ghostJoint', new THREE.BufferAttribute(Float32Array.from(p.geo.attributes.skinIndex.array), 4));
    q.setAttribute('ghostWeight', p.geo.attributes.skinWeight); q.setIndex(p.geo.index);
    return q;
  }));
  ghostGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.7);
  return { prims, ghostGeometry, recolored: new Map(),
    stats: { tris: prims.reduce((s, p) => s + p.tris, 0), bones: SKIN_BONES.length, primitives: prims.length } };
}

const riderAssets = new Map();
const riderLoads = new Map();
/** Load (id / url / ArrayBuffer) an authored rider once; every skater upgrades lazily on its next pose. */
export function loadRiderAsset(srcOrId = activeRiderId) {
  const meta = typeof srcOrId === 'string' && RIDER_MAP.has(srcOrId) ? RIDER_MAP.get(srcOrId) : null;
  const key = meta ? meta.id : (typeof srcOrId === 'string' ? srcOrId : '__buf__');
  if (riderAssets.has(key)) {
    const asset = riderAssets.get(key);
    if (!meta || meta.id === activeRiderId) riderAsset = asset;
    return Promise.resolve(asset);
  }
  if (riderLoads.has(key)) return riderLoads.get(key);
  const url = meta
    ? ((typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/') + meta.url
    : (typeof srcOrId === 'string' ? srcOrId : null);
  const p = (async () => {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = url ? await loader.loadAsync(url) : await loader.parseAsync(srcOrId, '');
    const asset = buildRiderAsset(gltf);
    asset.riderId = meta ? meta.id : activeRiderId;
    riderAssets.set(key, asset);
    if (!meta || meta.id === activeRiderId) riderAsset = asset;
    return asset;
  })().catch(err => {
    riderLoads.delete(key);
    console.warn('[skater] GLB unavailable, keeping procedural rider:', err?.message ?? err);
    return null;
  });
  riderLoads.set(key, p);
  return p;
}
/** Switch the active skater model by roster id (hot-swaps live on the next pose frame). */
export function setRiderId(id) {
  const next = RIDER_MAP.has(id) ? id : DEFAULT_RIDER_ID;
  activeRiderId = next;
  if (riderAssets.has(next)) {
    riderAsset = riderAssets.get(next);
    return Promise.resolve(riderAsset);
  }
  return loadRiderAsset(next);
}
export const riderAssetInfo = () => riderAsset?.stats ?? null;

// ---------------------------------------------------------------------------------------------- authored clips
// scripts/build_skater_anims.py -> public/models/skater_anims.glb: 7 Blender NLA clips on a mesh-less armature whose
// rest pose is the driver bind pose. Each clip is baked once at load (30 Hz) into driver-space pose vectors:
//   R_driver = (W_anim * inverse(W_rest)) * R_bind   (Blender bone orientation never matters)
// plus joint positions re-expressed as IK goals (hand/foot targets, elbow/knee hints) and wrist/shoe rotations.
// applyPose samples them by deterministic phase (time for loops, p1 / pose-entry time for one-shots), cross-blends
// with dt, then layers foot IK on the deck, carve/landing overlays and the 6-bone board on top. Ghosts replay the
// same 9-float frames through the same path, so they animate identically with no format change.
export const ANIMS_URL = 'models/skater_anims.glb';
const CLIP_SPEC = {   // feet: pin = soles locked to the deck sockets, offset = socket + authored lift, free = root space
  roll: { dur: 1.6, loop: true, feet: 'pin' }, push: { dur: 0.85, loop: true, feet: 'offset' },
  charge: { dur: 0.5, loop: false, feet: 'pin' }, air: { dur: 0.7, loop: false, feet: 'offset' },
  grind: { dur: 1.2, loop: true, feet: 'pin' }, manual: { dur: 1.2, loop: true, feet: 'pin' },
  bail: { dur: 0.9, loop: false, feet: 'free' },
};
const CLIP_OF_POSE = { [POSE.roll]: 'roll', [POSE.push]: 'push', [POSE.charge]: 'charge', [POSE.air]: 'air',
  [POSE.flip]: 'air', [POSE.grind]: 'grind', [POSE.manual]: 'manual', [POSE.bail]: 'bail' };
const CLIP_BONES = ['hips', 'torso', 'head', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R',
  'upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R'];
// Pose vector: hips pos (root) + hips/torso/head local quats; arm i (+10): hand target & elbow hint (torso space),
// wrist quat; leg i (+12): ankle target (root), knee hint (hips space), shoe quat (root), offset weight, free weight.
const CV = { hp: 0, hq: 3, tq: 7, dq: 11, arm: 15, leg: 35, stride: 59 };
const CLIP_HZ = 30;
const QUAT_SLOTS = [CV.hq, CV.tq, CV.dq, CV.arm + 6, CV.arm + 16, CV.leg + 6, CV.leg + 18];
const IS_QUAT = new Uint8Array(CV.stride);
for (const q of QUAT_SLOTS) IS_QUAT.fill(1, q, q + 4);
const SOCKETS = [new THREE.Vector3(0, RIG.board + 0.09, -0.27), new THREE.Vector3(0, RIG.board + 0.09, 0.27)];
const SHOULDERS = [new THREE.Vector3(-RIG.shoulderX, RIG.shoulderY, 0), new THREE.Vector3(RIG.shoulderX, RIG.shoulderY, 0)];

/** out = lerp(a, b, t) over a pose vector; quaternion slots are hemisphere-aligned and renormalised. Safe if out === a. */
function blendPose(out, a, ao, b, bo, t) {
  for (const q of QUAT_SLOTS) {
    let d = 0;
    for (let k = 0; k < 4; k++) d += a[ao + q + k] * b[bo + q + k];
    const sg = d < 0 ? -1 : 1;
    let l = 0;
    for (let k = 0; k < 4; k++) { const v = a[ao + q + k] + (sg * b[bo + q + k] - a[ao + q + k]) * t; out[q + k] = v; l += v * v; }
    l = 1 / (Math.sqrt(l) || 1);
    for (let k = 0; k < 4; k++) out[q + k] *= l;
  }
  for (let s = 0; s < CV.stride; s++) if (!IS_QUAT[s]) out[s] = a[ao + s] + (b[bo + s] - a[ao + s]) * t;
  return out;
}

function sampleClip(clip, phase, out) {
  const n = clip.n, S = CV.stride;
  const f = clip.loop ? (phase - Math.floor(phase)) * n : Math.min(1, Math.max(0, phase)) * (n - 1);
  const i = Math.min(n - 1, Math.floor(f)), j = clip.loop ? (i + 1) % n : Math.min(n - 1, i + 1);
  return blendPose(out, clip.data, i * S, clip.data, j * S, f - i);
}

function buildClipAsset(gltf) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const bind = buildRig(); poseBind(bind);
  const bindDrivers = driversOf(bind);
  const node = {}, restInv = {}, bindQ = {}, q = {}, p = {};
  for (const n of CLIP_BONES) {
    const o = scene.getObjectByName(n);
    if (!o) throw new Error(`skater_anims.glb: missing joint ${n}`);
    node[n] = o; q[n] = new THREE.Quaternion(); p[n] = new THREE.Vector3();
    restInv[n] = o.getWorldQuaternion(new THREE.Quaternion()).invert();
    bindQ[n] = bindDrivers[SKIN_BONES.indexOf(n)].getWorldQuaternion(new THREE.Quaternion());
  }
  const mixer = new THREE.AnimationMixer(scene), clips = {}, info = {};
  const iq = new THREE.Quaternion(), tq = new THREE.Quaternion(), v = new THREE.Vector3();
  for (const [name, spec] of Object.entries(CLIP_SPEC)) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, name);
    if (!clip) { console.warn(`[skater] skater_anims.glb has no "${name}" clip; that pose stays procedural`); continue; }
    const n = Math.round(spec.dur * CLIP_HZ) + (spec.loop ? 0 : 1), S = CV.stride, data = new Float32Array(n * S);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true;
    for (let f = 0; f < n; f++) {
      action.reset().play();
      mixer.setTime(spec.loop ? (f / n) * spec.dur : (f / (n - 1)) * spec.dur);
      scene.updateMatrixWorld(true);
      for (const b of CLIP_BONES) {
        node[b].getWorldQuaternion(q[b]).multiply(restInv[b]).multiply(bindQ[b]);
        node[b].getWorldPosition(p[b]);
      }
      const o = f * S;
      p.hips.toArray(data, o + CV.hp);
      q.hips.toArray(data, o + CV.hq);
      tq.copy(q.hips).invert().multiply(q.torso).toArray(data, o + CV.tq);
      tq.copy(q.torso).invert().multiply(q.head).toArray(data, o + CV.dq);
      const torsoInv = iq.copy(q.torso).invert();
      ['L', 'R'].forEach((t, i) => {
        const a = o + CV.arm + i * 10;
        v.copy(p['hand_' + t]).sub(p.torso).applyQuaternion(torsoInv).toArray(data, a);
        v.copy(p['forearm_' + t]).sub(p.torso).applyQuaternion(torsoInv).sub(SHOULDERS[i]).toArray(data, a + 3);
        tq.copy(q['forearm_' + t]).invert().multiply(q['hand_' + t]).toArray(data, a + 6);
      });
      const hipsInv = iq.copy(q.hips).invert();
      ['L', 'R'].forEach((t, i) => {
        const l = o + CV.leg + i * 12;
        p['foot_' + t].toArray(data, l);
        v.copy(p['shin_' + t]).sub(p['thigh_' + t]).applyQuaternion(hipsInv).toArray(data, l + 3);
        q['foot_' + t].toArray(data, l + 6);
        data[l + 10] = spec.feet === 'pin' ? 0 : 1;
        data[l + 11] = spec.feet === 'free' ? 1 : 0;
      });
      if (f) for (const s of QUAT_SLOTS) {   // hemisphere-continuous frames
        let d = 0;
        for (let k = 0; k < 4; k++) d += data[o + s + k] * data[o - S + s + k];
        if (d < 0) for (let k = 0; k < 4; k++) data[o + s + k] *= -1;
      }
    }
    action.stop(); mixer.uncacheAction(clip);
    clips[name] = { ...spec, n, data, blend: name === 'air' ? 22 : name === 'bail' ? 16 : 12 };
    info[name] = { duration: spec.dur, loop: spec.loop, samples: n, tracks: clip.tracks.length };
  }
  return { clips, info };
}

let clipAsset = null, clipLoad = null;
/** Load (url) or parse (ArrayBuffer) the authored clips once; poses stay procedural until (and unless) they arrive. */
export function loadSkaterAnims(src = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL || '/') + ANIMS_URL) {
  if (clipAsset) return Promise.resolve(clipAsset);
  return clipLoad ??= (async () => {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const gltf = typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, '');
    return (clipAsset = buildClipAsset(gltf));
  })().catch(err => { clipLoad = null; console.warn('[skater] clips unavailable, keeping procedural poses:', err?.message ?? err); return null; });
}
export const skaterAnimsInfo = () => clipAsset?.info ?? null;
if (typeof window !== 'undefined' && typeof document !== 'undefined') { loadRiderAsset(); loadSkaterAnims(); }

function bodyGeometryFor(prim, look) {
  const key = ZONE_KEYS.map(k => (k ? look[k] : '')).join(',');
  if (prim.kind !== 'Body' || ZONE_KEYS.every(k => !k || look[k] === ZONE_DEFAULT[k])) return prim.geo;
  const cache = riderAsset.recolored;
  if (!cache.has(key)) {
    const geo = prim.geo.clone(), col = geo.attributes.color, c = new THREE.Color();
    for (let i = 0; i < col.count; i++) {
      const z = ZONE_KEYS[prim.zone[i]];
      if (z) { c.set(look[z]).multiplyScalar(prim.ao[i]); col.setXYZ(i, c.r, c.g, c.b); }
    }
    cache.set(key, geo);
  }
  return cache.get(key);
}

function dropProcedural(P) {
  for (const m of P.procMeshes) { m.removeFromParent(); m.geometry?.dispose(); }
  P.procMeshes.length = 0;
}

function upgradeToSkinned(P) {
  if (P.skinned?.meshes) {
    for (const m of P.skinned.meshes) m.removeFromParent();
  }
  const bones = SKIN_BONES.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
  const skeleton = new THREE.Skeleton(bones, SKIN_BONES.map(() => new THREE.Matrix4()));
  const meshes = riderAsset.prims.map(prim => {
    const mat = prim.kind === 'Grip' ? toon(0xffffff, { map: texture('grip'), roughness: 1 })
      : prim.kind === 'DeckBottom' ? deckMaterial(P.deckGraphic)
        : prim.kind === 'Visor' ? visorMaterial()
          : prim.map ? toon(0xffffff, { map: prim.map, roughness: 0.85, grime: 0.03, wear: 0.02 })
            : toon(0xffffff, { vertexColors: true, roughness: 0.82, grime: 0.04, wear: 0.04 });
    const m = new THREE.SkinnedMesh(bodyGeometryFor(prim, P.look), mat);
    m.bindMode = THREE.DetachedBindMode; m.bind(skeleton, IDENTITY);
    m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.raycast = () => {};
    m.name = `skater:${prim.kind}`; P.root.add(m);
    if (prim.kind === 'DeckBottom') P.deckBottom = m;
    return m;
  });
  dropProcedural(P);
  P.skinned = { bones, skeleton, meshes, riderId: riderAsset.riderId ?? activeRiderId };
  syncSkin(P);
}

const rootInv = new THREE.Matrix4();
function syncSkin(P) {
  P.root.updateMatrixWorld(true);
  rootInv.copy(P.root.matrixWorld).invert();
  const inv = bindInverses(), bones = P.skinned.bones;
  for (let i = 0; i < bones.length; i++) bones[i].matrixWorld.multiplyMatrices(rootInv, P.drivers[i].matrixWorld).multiply(inv[i]);
}

// ---------------------------------------------------------------------------------------------- procedural look
// Phase-0 Direction G rider from primitives: same silhouette and palette as the GLB, shown until it is
// parsed (and forever in headless checks).
function dressProcedural(P, { jacket, pants, skin, deck, ghost }) {
  const M = (color, opts = {}) => ghost ?? toon(color, { roughness: 0.82, grime: 0.04, wear: 0.04, ...opts });
  const cloth = color => M(color, { map: texture('fabric') });
  const mesh = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); parent.add(m); P.procMeshes.push(m); return m;
  };
  const box = (parent, w, h, d, mat, x, y, z) => mesh(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const rbox = (parent, w, h, d, r, mat, x, y, z) => mesh(parent, new RoundedBoxGeometry(w, h, d, 2, r), mat, x, y, z);
  const cyl = (parent, r0, r1, h, seg, mat, x, y, z, open = false) => mesh(parent, new THREE.CylinderGeometry(r0, r1, h, seg, 1, open), mat, x, y, z);
  const ball = (parent, r, mat, x, y, z, sx = 1, sy = 1, sz = 1, ws = 12, hs = 8) => {
    const m = mesh(parent, new THREE.SphereGeometry(r, ws, hs), mat, x, y, z); m.scale.set(sx, sy, sz); return m;
  };
  const lathe = (parent, pts, mat, seg = 14, phi0 = 0, phiLen = TAU, dr = 0) =>
    mesh(parent, new THREE.LatheGeometry(pts.map(([y, r]) => new THREE.Vector2(r + dr, y)), seg, phi0, phiLen), mat);
  const metal = M(LOOK.metal, { wear: 0.02, metalness: 0.8, roughness: 0.28 });
  const coral = M(LOOK.coral, { wear: 0, grime: 0 }), char = M(LOOK.char), char2 = M(LOOK.char2);
  const white = M(LOOK.white, { wear: 0.02, grime: 0.02 }), skinMat = M(skin, { wear: 0, grime: 0.02 });

  // board: charcoal/coral deck, aluminium trucks, cream wheels with coral cores
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-0.155, -0.40); deckShape.quadraticCurveTo(-0.15, -0.54, 0, -0.54);
  deckShape.quadraticCurveTo(0.15, -0.54, 0.155, -0.40); deckShape.lineTo(0.155, 0.40);
  deckShape.quadraticCurveTo(0.15, 0.54, 0, 0.54); deckShape.quadraticCurveTo(-0.15, 0.54, -0.155, 0.40); deckShape.closePath();
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, { depth: 0.026, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.005, bevelSegments: 1, steps: 1, curveSegments: 8 });
  deckGeo.rotateX(Math.PI / 2); deckGeo.translate(0, 0.013, 0);
  mesh(P.board, deckGeo, M(deck, { wear: 0.03 }));
  const mapUV = geo => { const pos = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + 0.16) / 0.32, (pos.getZ(i) + 0.54) / 1.08); uv.needsUpdate = true; return geo; };
  mesh(P.board, mapUV(new THREE.ShapeGeometry(deckShape, 8).rotateX(-Math.PI / 2)), M(0xffffff, { map: texture('grip'), roughness: 1 }), 0, 0.021);
  P.deckBottom = mesh(P.board, mapUV(new THREE.ShapeGeometry(deckShape, 8).rotateX(Math.PI / 2)), ghost ?? deckMaterial('stock'), 0, -0.021);
  const wheelMat = M(LOOK.wheel, { wear: 0.03, roughness: 0.55 });
  for (const truck of [P.truckF, P.truckB]) {
    box(truck, 0.104, 0.016, 0.096, char, 0, 0.024, 0);
    rbox(truck, 0.26, 0.04, 0.044, 0.014, metal, 0, -0.028, 0);
    cyl(truck, 0.008, 0.008, 0.35, 6, metal, 0, -0.045, 0).rotation.z = Math.PI / 2;
    for (const x of [-0.148, 0.148]) {
      cyl(truck, 0.058, 0.058, 0.048, 12, wheelMat, x, -0.045, 0).rotation.z = Math.PI / 2;
      cyl(truck, 0.027, 0.027, 0.052, 8, coral, x, -0.045, 0).rotation.z = Math.PI / 2;
    }
  }

  // articulated slate cargo pants + chunky white/coral high-tops
  const pantsMat = cloth(pants), kneeMat = cloth(LOOK.knee), pocketMat = cloth(LOOK.pocket);
  cyl(P.hips, 0.198, 0.13, 0.2, 12, pantsMat, 0, -0.08, 0).scale.z = 0.72;
  cyl(P.hips, 0.208, 0.208, 0.034, 16, char2, 0, -0.016, 0).scale.z = 0.73;
  P.legs.forEach((leg, i) => {
    const s = i ? 1 : -1;
    cyl(leg.joint, 0.136, 0.126, RIG.thigh, 12, pantsMat, 0, -RIG.thigh / 2 - 0.02, 0);
    rbox(leg.joint, 0.04, 0.15, 0.15, 0.016, pocketMat, s * 0.14, -0.255, 0.006);
    box(leg.joint, 0.046, 0.026, 0.16, char2, s * 0.146, -0.172, 0.006);
    ball(leg.knee, 0.128, pantsMat, 0, 0, 0.006);
    rbox(leg.knee, 0.15, 0.13, 0.05, 0.02, kneeMat, 0, 0, 0.1);
    cyl(leg.knee, 0.124, 0.096, 0.32, 12, pantsMat, 0, -0.16, 0);
    cyl(leg.knee, 0.094, 0.088, 0.055, 14, char2, 0, -0.355, 0);
    const shoe = new THREE.Group(); shoe.rotation.y = -RIG.stance; shoe.position.y = 0.007; leg.tip.add(shoe);
    rbox(shoe, 0.172, 0.014, 0.354, 0.006, M(LOOK.tread), 0, -0.076, 0.058);
    rbox(shoe, 0.168, 0.036, 0.35, 0.014, white, 0, -0.056, 0.058);
    rbox(shoe, 0.17, 0.01, 0.352, 0.005, coral, 0, -0.06, 0.058);
    rbox(shoe, 0.146, 0.09, 0.3, 0.04, white, 0, -0.006, 0.048);
    rbox(shoe, 0.15, 0.04, 0.09, 0.018, M(LOOK.grey), 0, -0.028, 0.16);
    rbox(shoe, 0.152, 0.08, 0.04, 0.016, coral, 0, -0.008, -0.098);
    for (const x of [-0.077, 0.077]) rbox(shoe, 0.012, 0.034, 0.15, 0.005, coral, x, -0.018, 0.01);
    cyl(shoe, 0.072, 0.076, 0.05, 12, coral, 0, 0.055, -0.02);
    rbox(shoe, 0.08, 0.11, 0.035, 0.015, white, 0, 0.06, 0.05).rotation.x = -0.4;
  });

  // cropped charcoal/white technical shell + safety-coral harness + lumbar tech-pack with magnetic rack
  const TORSO = [[-0.012, 0], [-0.01, 0.198], [0.06, 0.194], [0.15, 0.204], [0.24, 0.226], [0.33, 0.244],
    [0.40, 0.246], [0.455, 0.205], [0.495, 0.13], [0.522, 0.08], [0.53, 0]];
  const ZS = 0.64;
  lathe(P.torso, TORSO, cloth(jacket)).scale.z = ZS;
  const yoke = TORSO.slice(3, 9);
  lathe(P.torso, yoke, white, 10, -1.25, 2.5, 0.006).scale.z = ZS;          // white chest/shoulder panel
  lathe(P.torso, yoke.slice(2), white, 10, Math.PI - 1.25, 2.5, 0.006).scale.z = ZS;  // white upper-back yoke
  cyl(P.torso, 0.214, 0.21, 0.04, 20, char2, 0, 0.022, 0).scale.z = 0.69;   // ribbed hem
  const strap = (x, y, z, h, rz = 0, w = 0.044) => { box(P.torso, w, h, 0.012, coral, x, y, z).rotation.z = rz; };
  for (const s of [-1, 1]) {
    strap(s * 0.095, 0.21, 0.165, 0.30, s * 0.1);                          // front shoulder straps
    strap(s * 0.105, 0.39, 0.14, 0.12, -s * 0.06);
    strap(s * 0.12, 0.2, -0.16, 0.40, -s * 0.08);                          // back H straps
    box(P.torso, 0.03, 0.03, 0.2, coral, s * 0.106, 0.49, -0.005);         // over the shoulder
  }
  box(P.torso, 0.33, 0.032, 0.012, coral, 0, 0.29, 0.172);                 // chest strap + buckle
  box(P.torso, 0.064, 0.05, 0.022, char, 0, 0.293, 0.178);
  box(P.torso, 0.3, 0.03, 0.012, coral, 0, 0.35, -0.162);
  box(P.torso, 0.012, 0.42, 0.01, char2, 0, 0.25, 0.17);                   // zip seam
  rbox(P.torso, 0.25, 0.145, 0.062, 0.018, char, 0, 0.1275, -0.19);        // lumbar tech-pack
  box(P.torso, 0.3, 0.022, 0.016, coral, 0, 0.175, -0.217);
  box(P.rack, 0.21, 0.084, 0.008, coral, 0, 0, 0.0);                       // magnetic rack frame + plate
  box(P.rack, 0.184, 0.064, 0.008, char2, 0, 0, -0.004);
  lathe(P.torso, [[0.48, 0.064], [0.48, 0.094], [0.54, 0.088], [0.578, 0.078], [0.578, 0.066]], cloth(jacket), 16).scale.z = 0.92;
  cyl(P.torso, 0.05, 0.05, 0.2, 10, skinMat, 0, 0.53, 0);

  // athletic sleeves: crisp elbows, ribbed white cuffs, charcoal gloves with coral wrist straps
  P.arms.forEach((arm) => {
    cyl(arm.joint, 0.099, 0.089, 0.3, 10, cloth(jacket), 0, -0.15, 0);
    ball(arm.joint, 0.099, cloth(jacket), 0, 0, 0, 1, 1, 1, 10, 8);
    ball(arm.knee, 0.085, cloth(jacket), 0, 0, 0, 1, 1, 1, 10, 8);
    cyl(arm.knee, 0.088, 0.08, 0.24, 10, cloth(jacket), 0, -0.12, 0);
    cyl(arm.knee, 0.078, 0.074, 0.065, 14, M(LOOK.cuff), 0, -0.262, 0);
    cyl(arm.tip, 0.044, 0.044, 0.03, 10, coral, 0, -0.02, 0).scale.z = 1.3;
    ball(arm.tip, 1, char, 0, -0.08, 0.006, 0.041, 0.074, 0.058, 10, 8);
    ball(arm.tip, 1, char, 0, -0.08, 0.05, 0.024, 0.04, 0.022, 8, 6).rotation.x = 0.5;
  });

  // compact head + low-profile comms helmet: glowing cyan visor, charcoal crest and ear pods, mic boom
  const H = P.head;
  ball(H, 0.14, char, 0, 0.012, 0.004, 1.02, 1.12, 1.08, 12, 10);                     // charcoal core + chin guard
  mesh(H, new THREE.SphereGeometry(0.152, 16, 8, 0, TAU, 0, Math.PI * 0.56), M(LOOK.shell, { wear: 0.02, grime: 0.02 }), 0, 0.03, -0.006).scale.set(0.98, 1.08, 1.06);
  rbox(H, 0.05, 0.03, 0.3, 0.012, char, 0, 0.18, -0.01);
  mesh(H, new THREE.CylinderGeometry(0.152, 0.16, 0.074, 18, 1, true, -1.42, 2.84),
    ghost ?? visorMaterial(), 0, 0.034, 0.004);
  for (const s of [-1, 1]) {
    cyl(H, 0.058, 0.06, 0.05, 14, char, s * 0.15, 0.018, -0.012).rotation.z = Math.PI / 2;
    cyl(H, 0.034, 0.034, 0.008, 12, coral, s * 0.177, 0.018, -0.012).rotation.z = Math.PI / 2;
  }
}

/** Synchronous: returns the full driver rig with the procedural look; upgrades to the GLB once loaded. */
export function createSkater({ jacket = LOOK.jacket, pants = LOOK.pants, skin = LOOK.skin, hair = LOOK.hair, deck = LOOK.deck, ghost = null } = {}) {
  const P = buildRig();
  Object.assign(P, { deckBottom: null, deckGraphic: 'stock', ghost: !!ghost, ghostMaterial: ghost, bagKey: '', skinned: null,
    procMeshes: [], look: { jacket, pants, skin, hair, deck },
    legL: P.legs[0].joint, legR: P.legs[1].joint, armL: P.arms[0].joint, armR: P.arms[1].joint });
  P.drivers = driversOf(P);
  dressProcedural(P, { jacket, pants, skin, deck, ghost });
  if (!ghost) addOutlines(P.root, 0.018);
  for (const m of P.procMeshes) { m.castShadow = !ghost; m.receiveShadow = !ghost; }
  P.root.userData.parts = P;
  if (riderAsset && !ghost) upgradeToSkinned(P);  // ghosts upgrade inside batchGhostModel / updateGhostModel
  return P;
}

// ---------------------------------------------------------------------------------------------- ghosts
// Ghost bodies are a single Mesh: rigid-skinned procedural parts until the GLB arrives, then the shared
// 4-weight skinned GLB geometry. Both use the same spray shader attributes (ghostJoint / ghostWeight).
let ghostBodyGeometry = null;
const boneInverse = new THREE.Matrix4(), boneLocal = new THREE.Matrix4();
export function batchGhostModel(P, material) {
  P.ghostMaterial = material;
  P.ghostMatrices = Array.from({ length: GHOST_PALETTE }, () => new THREE.Matrix4());
  material.uniforms.bones = { value: P.ghostMatrices };
  material.defines = { ...material.defines, GHOST_BONES: GHOST_PALETTE };
  if (riderAsset) { dropProcedural(P); upgradeGhost(P); return; }
  P.root.updateMatrixWorld(true);
  const meshes = [], bones = [], index = new Map();
  P.root.traverse(o => {
    if (!o.isMesh) return;
    let bone = o.parent;
    while (!bone.isGroup) bone = bone.parent;
    if (!index.has(bone)) { index.set(bone, bones.length); bones.push(bone); }
    meshes.push([o, index.get(bone)]);
  });
  if (bones.length > GHOST_PALETTE) throw new Error(`ghost rig has ${bones.length} parts (max ${GHOST_PALETTE})`);
  if (!ghostBodyGeometry) {
    const geos = [];
    for (const [mesh, part] of meshes) {
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
      boneInverse.copy(bones[part].matrixWorld).invert();
      geo.applyMatrix4(boneLocal.multiplyMatrices(boneInverse, mesh.matrixWorld));
      const n = geo.attributes.position.count, joint = new Float32Array(n * 4), weight = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { joint[i * 4] = part; weight[i * 4] = 1; }
      geo.setAttribute('ghostJoint', new THREE.BufferAttribute(joint, 4));
      geo.setAttribute('ghostWeight', new THREE.BufferAttribute(weight, 4));
      geos.push(geo);
    }
    ghostBodyGeometry = mergeGeometries(geos); geos.forEach(g => g.dispose());
  }
  dropProcedural(P);
  P.ghostBones = bones;
  setGhostMesh(P, ghostBodyGeometry);
  updateGhostModel(P);
}

function setGhostMesh(P, geometry) {
  P.ghostMesh?.removeFromParent();
  P.ghostMesh = new THREE.Mesh(geometry, P.ghostMaterial);
  P.ghostMesh.frustumCulled = false; P.ghostMesh.renderOrder = 3; P.ghostMesh.raycast = () => {};
  P.root.add(P.ghostMesh);
}

function upgradeGhost(P) {
  setGhostMesh(P, riderAsset.ghostGeometry);
  P.skinned = { ghost: true };
  for (const m of P.ghostMatrices) m.identity();
  updateGhostModel(P);
}

export function updateGhostModel(P) {
  if (riderAsset && !P.skinned && P.ghostMaterial) upgradeGhost(P);
  P.root.updateMatrixWorld(true);
  boneInverse.copy(P.root.matrixWorld).invert();
  if (P.skinned) {
    const inv = bindInverses();
    for (let i = 0; i < P.drivers.length; i++) P.ghostMatrices[i].multiplyMatrices(boneInverse, P.drivers[i].matrixWorld).multiply(inv[i]);
  } else {
    for (let i = 0; i < P.ghostBones.length; i++) P.ghostMatrices[i].multiplyMatrices(boneInverse, P.ghostBones[i].matrixWorld);
  }
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrapAngle = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const pulse = (f, a, b) => (f > a && f < b ? Math.sin(((f - a) / (b - a)) * Math.PI) : 0);
const isAirPose = (pose) => pose === POSE.air || pose === POSE.flip || pose === POSE.grab || pose === POSE.specialFlip || pose === POSE.specialGrab;
const isWalkPose = (pose) => pose === WALK_POSE.walk || pose === WALK_POSE.idleWalk;
const isGroundPose = (pose) => isWalkPose(pose) || pose === POSE.roll || pose === POSE.push || pose === POSE.charge || pose === POSE.manual || pose === POSE.revert;
const isGrindPose = (pose) => pose === POSE.grind || pose === POSE.specialGrind || pose === POSE.lip;

// Fast energetic spin through 0..0.82, snappy deceleration/catch onto feet from 0.82..1.0.
function flipSpinEase(f) {
  f = clamp(f, 0, 1);
  if (f <= 0.82) {
    const u = f / 0.82;
    return 0.93 * u * (1.35 - 0.35 * u);
  }
  const v = (f - 0.82) / 0.18;
  return 0.93 + 0.07 * (1 - (1 - v) * (1 - v));
}

// Per-grab expressive presets: 0 Indy, 1 Nosegrab, 2 Tailgrab, 3 Melon, 4 Method.
const GRAB_PROFILES = [
  // 0: Indy — back hand grabs toe-side middle edge, knees tucked tight, front arm thrown up
  { crouch: 0.62, arm: 0.25, lean: 0.48, lift: 0.22, pitch: -0.06, roll: -0.10, yaw: 0, shiftX: 0, shiftZ: 0,
    side: 0.04, hipYaw: 0, bodyRoll: 0, hand: 0, goal: [-0.155, 0.025, 0.02], freeArm: [0.54, 0.68, 0.08],
    foot0: [0, 0.09, -0.26], foot1: [0, 0.09, 0.26] },
  // 1: Nosegrab — front hand reaches to nose, board pitched nose-up, rear leg tweaked
  { crouch: 0.56, arm: 0.30, lean: 0.42, lift: 0.20, pitch: -0.44, roll: -0.08, yaw: 0, shiftX: 0, shiftZ: 0.04,
    side: -0.22, hipYaw: 0.14, bodyRoll: 0, hand: 1, goal: [-0.04, 0.03, 0.46], freeArm: [-0.56, 0.52, -0.10],
    foot0: [0.05, 0.09, -0.34], foot1: [0, 0.09, 0.26] },
  // 2: Tailgrab — back hand grabs tail, board pitched nose-down, front knee tweaked forward
  { crouch: 0.56, arm: 0.30, lean: 0.40, lift: 0.20, pitch: 0.44, roll: -0.08, yaw: 0, shiftX: 0, shiftZ: -0.04,
    side: 0.24, hipYaw: -0.14, bodyRoll: 0, hand: 0, goal: [-0.04, 0.03, -0.46], freeArm: [0.55, 0.56, 0.14],
    foot0: [0, 0.09, -0.26], foot1: [-0.04, 0.09, 0.34] },
  // 3: Melon — front hand reaches across to heel-side edge, board rolled away, legs boned out
  { crouch: 0.50, arm: 0.30, lean: 0.36, lift: 0.28, pitch: 0.16, roll: 0.62, yaw: -0.08, shiftX: 0.08, shiftZ: 0,
    side: -0.12, hipYaw: -0.18, bodyRoll: -0.08, hand: 1, goal: [0.155, 0.025, 0.02], freeArm: [-0.54, 0.64, -0.06],
    foot0: [0, 0.09, -0.25], foot1: [0.02, 0.09, 0.34] },
  // 4: Method — front hand grabs heel-side, legs kicked back/sideways, high board tweak & chest arch
  { crouch: 0.36, arm: 0.35, lean: -0.28, lift: 0.48, pitch: -0.32, roll: 1.08, yaw: -0.34, shiftX: 0.28, shiftZ: -0.04,
    side: -0.22, hipYaw: 0.26, bodyRoll: 0.06, hand: 1, goal: [0.155, 0.025, 0.06], freeArm: [-0.58, 0.78, -0.14],
    foot0: [0, 0.09, -0.26], foot1: [0, 0.09, 0.26] },
];

const tmpTarget = new THREE.Vector3(), tmpDir = new THREE.Vector3(), tmpBend = new THREE.Vector3(), tmpKnee = new THREE.Vector3(), tmpLower = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion(), tmpOrient = new THREE.Quaternion(), tmpShoe = new THREE.Quaternion(), tmpRootQuat = new THREE.Quaternion();
const posePoint = new THREE.Vector3(), poseFloor = new THREE.Vector3(), poseGoal = new THREE.Vector3(), poseCatch = new THREE.Vector3(), tmpLegBend = new THREE.Vector3();
const armBends = [new THREE.Vector3(-0.4, 0, 1), new THREE.Vector3(0.4, 0, 1)];
const clipSample = new Float32Array(CV.stride), clipQ = new THREE.Quaternion(), clipQ2 = new THREE.Quaternion(), clipQ3 = new THREE.Quaternion();
const clipV = new THREE.Vector3(), clipFoot = new THREE.Vector3(), clipEuler = new THREE.Euler(), clipShoe = new THREE.Quaternion();
const clipKnee = new THREE.Vector3(), clipHand = new THREE.Vector3(), Y_AXIS = new THREE.Vector3(0, 1, 0);
function reach(limb, target, bend = Z, orientation = null) {
  tmpTarget.copy(target).sub(limb.joint.position);
  const d = Math.max(0.03, Math.min(limb.upper + limb.lower - 0.0001, tmpTarget.length()));
  tmpDir.copy(tmpTarget).normalize();
  tmpBend.copy(bend).addScaledVector(tmpDir, -bend.dot(tmpDir));
  if (tmpBend.lengthSq() < 1e-5) tmpBend.set(1, 0, 0).addScaledVector(tmpDir, -tmpDir.x);
  tmpBend.normalize();
  const along = (limb.upper ** 2 - limb.lower ** 2 + d ** 2) / (2 * d);
  tmpKnee.copy(tmpDir).multiplyScalar(along).addScaledVector(tmpBend, Math.sqrt(Math.max(0, limb.upper ** 2 - along ** 2)));
  limb.joint.quaternion.setFromUnitVectors(DOWN, tmpLower.copy(tmpKnee).normalize());
  tmpLower.copy(tmpDir).multiplyScalar(d).sub(tmpKnee).normalize();
  tmpQuat.copy(limb.joint.quaternion).invert(); tmpLower.applyQuaternion(tmpQuat);
  limb.knee.quaternion.setFromUnitVectors(DOWN, tmpLower);
  if (orientation) {
    limb.joint.updateWorldMatrix(true, true);
    limb.knee.getWorldQuaternion(tmpQuat).invert();
    limb.tip.quaternion.copy(tmpQuat.multiply(orientation));
  } else limb.tip.quaternion.identity();
}

// Athletic skate stance, torso-local (+X = lead/nose shoulder, +Z = chest/toe-side, shoulders at y 0.44).
// i = 0 trail arm (tail side), i = 1 lead arm (nose side). Never hands-on-hips and never tucked behind the back:
// with the shoulders opened toward the nose, both the front-3/4 hero camera and the rear chase camera look
// across the torso along ~(0.68, 0, -0.73), so every hand keeps a large projection on that axis
// (|0.68x - 0.73z| >= ~0.45 vs the torso's ~0.28 half-width) -> open negative space between arm and body.
// Lead hand reaches forward-out and up toward the line; trail hand sweeps down-back-out as the counterweight.
const STANCE_TWIST = 0.3;
const STANCE_ARMS = {
  //            trail hand               lead hand
  roll:   [[-0.66, 0.10, 0.10], [0.64, 0.34, -0.04]],
  push:   [[-0.63, 0.06, 0.12], [0.61, 0.28, -0.02]],
  windup: [[-0.64, 0.36, 0.06], [0.62, 0.10, 0.02]],    // charge: low hips, lead hand out over the front knee, trail swept up-back-out
  manual: [[-0.74, 0.42, -0.02], [0.74, 0.38, 0.02]],
  grind:  [[-0.76, 0.50, -0.02], [0.74, 0.48, 0.04]],
};
// Elbow hints: elbows relax down-and-OUT (away from the ribs, never flared like hands-on-hips nor tucked behind).
const stanceBends = [new THREE.Vector3(-0.7, -0.8, 0.15), new THREE.Vector3(0.7, -0.8, -0.2)];
const tmpArmBend = new THREE.Vector3(), tmpHandA = new THREE.Vector3(), tmpHandB = new THREE.Vector3();
function stanceHandTargets(pose, p1, t, cur, landPos, popK, dt) {
  const k = dt > 0 && dt < 0.5 ? Math.min(1, dt * 11) : 1;   // eased toward the pose's hand layout; snaps after a cut
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    let base = STANCE_ARMS.roll[i];
    if (pose === POSE.push) base = STANCE_ARMS.push[i];
    else if (pose === POSE.manual) base = STANCE_ARMS.manual[i];
    else if (pose === POSE.grind) base = STANCE_ARMS.grind[i];
    const h = tmpHandA.set(base[0], base[1], base[2]);
    if (pose === POSE.charge) h.lerp(tmpHandB.set(...STANCE_ARMS.windup[i]), clamp(0.35 + p1 * 0.65, 0, 1));
    if (pose === POSE.roll) { h.y += Math.sin(t * 2 + i * 1.7) * 0.012; h.z += Math.sin(t * 1.3 + i) * 0.01; }
    if (pose === POSE.push) { const sw = Math.sin(t * 9) * 0.07; h.x -= sw * 0.73; h.z -= sw * 0.68; }   // arms counter-swing fore/aft along the line with the kick
    if (pose === POSE.grind) h.y += Math.sin(t * 5 + i * 2.1) * 0.03;
    // Carve: arms and shoulders swing into the turn (lean side), inside hand drops, outside hand rises.
    h.z -= cur.carve * 0.16;
    h.y += s * cur.carve * 0.07;
    h.x += s * Math.abs(cur.carve) * 0.04;
    // Landing absorbs (hands drop & widen), speed tucks them in, pop throws them up.
    h.y += -landPos * 0.4 - cur.speedTuck * 0.35 + popK * 0.18;
    h.x += s * (landPos * 0.12 - cur.speedTuck * 0.4);
    cur.stanceHands[i].lerp(h, k);
  }
}

/** Existing packed pose API, shared by the player and replay, with optional live physics extras. */
export function applyPose(P, pose, p1, p2, boardYaw, t, dt = 1 / 60, extra = null) {
  if (riderAsset && !P.ghost && (!P.skinned || P.skinned.riderId !== riderAsset.riderId)) upgradeToSkinned(P);
  const k = Math.min(1, dt * 14);
  const safeDt = Math.min(0.05, Math.max(0, dt));
  const cur = P._s ?? (P._s = {
    crouch: 0, arm: 0.25, lean: 0, grab: 0, bail: 0, pitch: 0, side: 0, lift: 0,
    wallRoll: 0, wallLean: 0, wallOffset: 0, variant: 0, fakie: 0,
    grabRoll: 0, grabYaw: 0, grabShiftX: 0, grabShiftZ: 0, grabHipYaw: 0, grabBodyRoll: 0,
    wasAir: isAirPose(pose), wasGroundOrGrind: isGroundPose(pose) || isGrindPose(pose),
    landCompress: 0, landVel: 0, popExt: 0,
    carve: 0, speedTuck: 0, legacyFlip: false, stance: 0, walkPhase: 0, walkAmp: 0,
    stanceHands: [new THREE.Vector3(-0.6, 0.2, -0.2), new THREE.Vector3(0.5, 0.1, 0.24)],
    prevYaw: P.root.rotation.y, prevX: P.root.position.x, prevZ: P.root.position.z,
    cv: new Float32Array(CV.stride), cw: 0, cvLive: false, clipKey: null, clipT0: t,
  });

  // Track airborne <-> grounded transitions for spring-damped landing compression and pop extension.
  const nowAir = isAirPose(pose);
  const nowGround = isGroundPose(pose);
  const nowGrind = isGrindPose(pose);
  if (dt < 0.5) {
    if (cur.wasAir && nowGround) {
      const imp = clamp(extra?.landImpact ?? 0.55, 0.15, 1.5);
      cur.landVel += imp * 10.8;
      cur.landCompress = Math.max(cur.landCompress, imp * 0.04);
      cur.popExt = 0;
    } else if (cur.wasGroundOrGrind && (pose === POSE.air || pose === POSE.flip)) {
      cur.popExt = 0.12;
      cur.landCompress *= 0.2;
      cur.landVel = 0;
    }
  }
  if (pose === POSE.bail) {
    cur.landCompress = 0; cur.landVel = 0; cur.popExt = 0;
  } else if (safeDt > 0 && dt < 0.5) {
    // Substepped spring-damper for unconditional stability across frame rates.
    const steps = safeDt > 0.025 ? 2 : 1, h = safeDt / steps;
    for (let s = 0; s < steps; s++) {
      const acc = -144 * cur.landCompress - 18 * cur.landVel;
      cur.landVel += acc * h;
      cur.landCompress += cur.landVel * h;
    }
    cur.landCompress = clamp(cur.landCompress, -0.05, 0.42);
    if (Math.abs(cur.landCompress) < 1e-4 && Math.abs(cur.landVel) < 1e-4) cur.landCompress = cur.landVel = 0;
    cur.popExt = Math.max(0, cur.popExt - safeDt);
  }
  const popK = cur.popExt > 0 ? Math.sin((cur.popExt / 0.12) * Math.PI * 0.5) : 0;

  // Authored clip for this pose, sampled by deterministic phase and cross-blended into cur.cv.
  const clipName = clipAsset ? CLIP_OF_POSE[pose] : undefined;
  const clip = clipName ? clipAsset.clips[clipName] : null;
  const snap = !(dt < 0.5);
  if (clip) {
    if (cur.clipKey !== clipName) { cur.clipKey = clipName; cur.clipT0 = t; }
    const phase = clip.loop ? t / clip.dur : pose === POSE.charge ? clamp(p1, 0, 1) : (t - cur.clipT0) / clip.dur;
    sampleClip(clip, phase, clipSample);
    if (snap || !cur.cvLive) { cur.cv.set(clipSample); cur.cvLive = true; }
    else blendPose(cur.cv, cur.cv, 0, clipSample, 0, 1 - Math.exp(-safeDt * clip.blend));
  } else cur.clipKey = null;
  cur.cw = snap ? (clip ? 1 : 0) : lerp(cur.cw, clip ? 1 : 0, 1 - Math.exp(-safeDt * 10));
  if (!clip && cur.cw < 1e-3) cur.cw = 0;
  const walking = isWalkPose(pose);
  const cw = cur.cvLive && !walking ? cur.cw : 0;

  // Infer carve steer & speed from root transforms when extra is omitted (e.g. Ghosts).
  const dYaw = wrapAngle(P.root.rotation.y - cur.prevYaw);
  const inferredSteer = dt > 1e-4 && dt < 0.25 && Math.abs(dYaw) < 1.2 ? clamp(dYaw / (dt * 2.6), -1, 1) : 0;
  const rawSteer = extra?.steer != null ? clamp(extra.steer, -1, 1) : inferredSteer;
  const carveWeight = (pose === POSE.roll || pose === POSE.push || pose === POSE.charge || pose === POSE.manual) ? 1
    : pose === POSE.revert ? 0.35 : 0;
  cur.carve = lerp(cur.carve, rawSteer * carveWeight, Math.min(1, dt * 11));

  const moveDist = Math.hypot(P.root.position.x - cur.prevX, P.root.position.z - cur.prevZ);
  const inferredSpeed = dt > 1e-4 && dt < 0.25 && moveDist < 3.0 ? moveDist / dt : 0;
  const speedNorm = clamp((extra?.speed ?? inferredSpeed) / 18, 0, 1);
  const targetTuck = (pose === POSE.roll || pose === POSE.push) ? speedNorm * 0.08 : 0;
  cur.speedTuck = lerp(cur.speedTuck, targetTuck, Math.min(1, dt * 6));

  let crouch = 0.06, arm = 0.25, lean = 0, grab = 0, bail = 0, pitch = 0, side = 0, lift = 0;
  let wallRoll = 0, wallLean = 0, wallOffset = 0;
  let grabRoll = 0, grabYaw = 0, grabShiftX = 0, grabShiftZ = 0, grabHipYaw = 0, grabBodyRoll = 0;
  const grabIdx = pose === POSE.grab ? clamp(Math.round(p1), 0, GRAB_PROFILES.length - 1) : cur.variant;
  const gp = GRAB_PROFILES[grabIdx] ?? GRAB_PROFILES[0];

  switch (pose) {
    case POSE.roll: crouch = 0.22 + Math.sin(t * 2) * 0.012; break;
    case POSE.charge: crouch = 0.24 + p1 * 0.28; arm = 0.45 + p1 * 0.35; lean = p1 * 0.14; break;
    case POSE.push: crouch = 0.28; arm = 0.35; lean = 0.08; break;
    case POSE.air: crouch = 0.32; arm = 0.7; break;
    case POSE.flip: crouch = 0.44; arm = 0.85; break;
    case POSE.specialFlip: crouch = 0.42; arm = 1; break;
    case POSE.specialGrab: crouch = p1 === 0 ? 0.14 : 0.55; arm = p1 === 0 ? 1.4 : 0.9; grab = p1 === 0 ? 0 : 1; lean = p1 === 0 ? -0.1 : 0.4; lift = p1 === 0 ? 0.1 : 0.2; break;
    case POSE.specialGrind: crouch = p1 === 2 ? 0.46 : 0.3; arm = 1.2; side = -p2 * 0.3; wallRoll = p1 === 0 ? Math.PI : 0; lean = p1 === 2 ? 0.35 : 0; break;
    case POSE.grab:
      crouch = gp.crouch; arm = gp.arm; grab = 1; lean = gp.lean; lift = gp.lift;
      pitch = gp.pitch; side = gp.side;
      grabRoll = gp.roll; grabYaw = gp.yaw; grabShiftX = gp.shiftX; grabShiftZ = gp.shiftZ;
      grabHipYaw = gp.hipYaw; grabBodyRoll = gp.bodyRoll;
      break;
    case POSE.grind: crouch = 0.27; arm = 1.05; lean = Math.sin(t * 5) * 0.04; side = -p2 * 0.3; break;
    case POSE.manual: crouch = 0.16; arm = 0.95; lean = -0.17 + p2 * 0.2; pitch = -0.29 + p2 * 0.12; break;
    case POSE.wallride: crouch = 0.32; arm = 1.05; wallRoll = p1 * p2; wallLean = p1 * 0.34; wallOffset = -p1 * 0.18; lean = -0.10; break;
    case POSE.plant: crouch = 0.45; arm = 0.85; pitch = -0.9; wallLean = p2 * 0.18; wallOffset = -p2 * 0.1; break;
    case POSE.revert: crouch = 0.26 + Math.sin(p1 * Math.PI) * 0.10; arm = 0.8; pitch = Math.sin(p1 * Math.PI) * 0.12; side = Math.sin(p1 * Math.PI) * 0.14; break;
    case POSE.lip: crouch = p1 === 1 ? 0.27 : 0.22; arm = 1.05; lean = -p2 * 0.25; pitch = (p1 === 1 ? 0 : p1 === 2 ? -0.3 : 0.25) + p2 * 0.15; break;
    case POSE.bail: bail = 1; break;
    case WALK_POSE.walk: crouch = 0.08 + clamp(p1, 0, 1) * 0.06; arm = 0.3; break;
    case WALK_POSE.idleWalk: crouch = 0.02 + Math.sin(t * 1.6) * 0.006; arm = 0.25; break;
  }
  // Walk cycle: stride frequency and swing scale with the packed speed norm (p1), phase accumulates per frame.
  const walkTarget = pose === WALK_POSE.walk ? clamp(p1, 0.25, 1) : 0;
  cur.walkAmp = lerp(cur.walkAmp, walkTarget, Math.min(1, dt * 12));
  if (walking && dt > 0 && dt < 0.5) cur.walkPhase += dt * (5 + cur.walkAmp * 8);   // run cadence
  const wp = cur.walkPhase, wa = cur.walkAmp;

  // Athletic skate stance (deep knees, opened shoulders, lead arm reaching / trail arm counterbalancing)
  // for every rolling pose; air, grab, wall and bail poses keep their own arm logic.
  const stanceTarget = (pose === POSE.roll || pose === POSE.push || pose === POSE.charge || pose === POSE.manual || pose === POSE.grind) ? 1 : 0;
  cur.stance = lerp(cur.stance, stanceTarget, Math.min(1, dt * 9));
  cur.crouch = lerp(cur.crouch, crouch, k); cur.arm = lerp(cur.arm, arm, k);
  cur.lean = lerp(cur.lean, lean, k); cur.grab = lerp(cur.grab, grab, k); cur.bail = lerp(cur.bail, bail, k);
  cur.pitch = lerp(cur.pitch, pitch, k); cur.side = lerp(cur.side, side, k); cur.lift = lerp(cur.lift, lift, k);
  cur.wallRoll = lerp(cur.wallRoll, wallRoll, k); cur.wallLean = lerp(cur.wallLean, wallLean, k); cur.wallOffset = lerp(cur.wallOffset, wallOffset, k);
  cur.grabRoll = lerp(cur.grabRoll, grabRoll, k); cur.grabYaw = lerp(cur.grabYaw, grabYaw, k);
  cur.grabShiftX = lerp(cur.grabShiftX, grabShiftX, k); cur.grabShiftZ = lerp(cur.grabShiftZ, grabShiftZ, k);
  cur.grabHipYaw = lerp(cur.grabHipYaw, grabHipYaw, k); cur.grabBodyRoll = lerp(cur.grabBodyRoll, grabBodyRoll, k);

  if (pose === POSE.grab) cur.variant = grabIdx;
  if (pose === POSE.specialGrab) cur.variant = p1 === 1 ? 2 : 0;

  // Per-trick flip rotation, board lift, and catch-snap timing.
  let flipPitch = 0, flipYaw = 0, flipRoll = 0, flipLift = 0, flipShiftZ = 0;
  let flipF = 0, flipKind = 0, flipCatch = 0;
  if (pose === POSE.flip) {
    if (Math.abs(p1) > 1.05 || p1 < -0.05 || (p1 === 0 && p2 === 0 && Math.abs(boardYaw) > 0.05)) cur.legacyFlip = true;
    if (cur.legacyFlip) {
      flipRoll = p1;
      flipF = clamp(Math.abs(p1) / TAU, 0, 1);
      flipLift = Math.sin(flipF * Math.PI) * 0.12;
      flipCatch = flipF > 0.85 ? (flipF - 0.85) / 0.15 : 0;
    } else {
      flipF = clamp(p1, 0, 1);
      flipKind = clamp(Math.round(p2), 0, 4);
      const mult = extra?.doubleFlip ? 2 : 1;
      const spin = flipSpinEase(flipF) * mult;
      const arc = Math.sin(flipF * Math.PI);
      const popArc = Math.sin(Math.pow(flipF, 0.72) * Math.PI);
      flipLift = Math.sin(Math.min(1, flipF / 0.88) * Math.PI) * 0.15;
      flipCatch = flipF > 0.82 ? clamp((flipF - 0.82) / 0.14, 0, 1) : 0;
      if (flipKind === 0) {
        // 0: Kickflip (+2pi roll + slight nose-up pitch)
        flipRoll = TAU * spin;
        flipPitch = -0.25 * popArc;
      } else if (flipKind === 1) {
        // 1: Heelflip (-2pi roll + slight nose-up pitch)
        flipRoll = -TAU * spin;
        flipPitch = -0.20 * popArc;
      } else if (flipKind === 2) {
        // 2: Pop Shove-It (+pi yaw + slight tail pop pitch dip)
        flipYaw = Math.PI * spin;
        flipPitch = -0.26 * Math.sin(Math.min(1, flipF * 1.35) * Math.PI);
        flipRoll = 0.10 * arc;
      } else if (flipKind === 3) {
        // 3: Varial Kickflip (+pi yaw + +2pi roll simultaneously)
        flipYaw = Math.PI * spin;
        flipRoll = TAU * spin;
        flipPitch = -0.22 * popArc;
      } else {
        // 4: Impossible (+2pi pitch wrap around back foot)
        flipPitch = TAU * spin;
        flipRoll = 0.14 * arc;
        flipShiftZ = -0.14 * arc;
        flipLift = Math.sin(Math.min(1, flipF / 0.88) * Math.PI) * 0.18;
      }
    }
  } else {
    cur.legacyFlip = false;
  }

  // Combine base pose with landing spring, pop extension, carve lean, and speed tuck.
  cur.fakie = lerp(cur.fakie ?? 0, extra?.fakie && !walking && cur.bail < 0.2 ? 1 : 0, Math.min(1, safeDt * 12));
  const landPos = Math.max(0, cur.landCompress);
  const totalCrouch = clamp(cur.crouch + cur.landCompress + cur.speedTuck - popK * 0.24, -0.02, 0.70);
  const carveRoll = -cur.carve * 0.22;
  const boardCarveRoll = -cur.carve * 0.16;
  const popBoardPitch = pose === POSE.air ? -0.24 * popK : 0;

  P.body.position.set(cur.bail * 0.5 + cur.wallOffset + cur.carve * 0.055, -totalCrouch, 0);
  P.body.rotation.z = cur.bail * 1.35 + cur.wallLean + carveRoll + cur.grabBodyRoll;
  P.hips.position.set(0, RIG.hip, 0);
  P.hips.rotation.set(0, -1.12 + cur.carve * 0.16 + cur.grabHipYaw, 0);
  if (walking) P.hips.rotation.set(0, Math.sin(wp) * 0.14 * wa, 0);   // chest faces forward, hips counter-rotate with the stride
  // Shoulders open ~30° toward whichever nose is leading (regular or switch), twisting further into carves.
  const dirSign = 1 - 2 * cur.fakie;
  const twist = cur.stance * (STANCE_TWIST * dirSign + cur.carve * 0.12);
  const torsoPitch = cur.crouch * 0.65 + cur.lean + landPos * 0.85 + cur.speedTuck * 1.4 - popK * 0.12 + cur.stance * 0.1;
  P.torso.rotation.set(torsoPitch, cur.carve * 0.14 + twist, cur.side);
  P.head.rotation.y = lerp(1.02, -1.55, cur.fakie) - cur.carve * 0.18 - cur.grabHipYaw * 0.65 - twist * 0.85;
  if (walking) { P.torso.rotation.set(0.06 + cur.crouch * 0.4 + wa * 0.3, -Math.sin(wp) * 0.26 * wa, Math.sin(wp) * 0.04 * wa); P.head.rotation.set(-0.06 - wa * 0.22, Math.sin(wp) * 0.05 * wa, 0); P.body.position.y = -totalCrouch + Math.abs(Math.sin(wp)) * 0.075 * wa; P.body.rotation.z = 0; }
  P.head.rotation.x = -cur.stance * clamp(torsoPitch, 0, 0.6) * 0.6;   // eyes up the line, not at the deck
  P.head.rotation.z = cur.stance * (0.09 + cur.carve * 0.08);           // subtle cocked tilt, leaning into carves
  if (cw > 0) {
    // Clip body: hips/torso/head from the authored pose, then additive overlays — carve lean & shoulder swing
    // (steer), landing squash / speed tuck (spring state), grind & manual balance (p2). The air clip authors the
    // ollie pop itself, so the procedural pop impulse only drives the deck here.
    const c = cur.cv;
    P.body.position.lerp(clipV.set(cur.carve * 0.055, -(cur.landCompress + cur.speedTuck), 0), cw);
    P.body.rotation.z = lerp(P.body.rotation.z, carveRoll, cw);
    P.hips.position.lerp(clipV.fromArray(c, CV.hp), cw);
    clipQ.fromArray(c, CV.hq).premultiply(clipQ2.setFromAxisAngle(Y_AXIS, cur.carve * 0.16));
    P.hips.quaternion.slerp(clipQ, cw);
    const balance = pose === POSE.manual ? p2 * 0.2 : 0;
    clipQ.fromArray(c, CV.tq).multiply(clipQ2.setFromEuler(clipEuler.set(
      landPos * 0.85 + cur.speedTuck * 1.4 + balance, cur.carve * 0.26 - 0.55 * cur.fakie, cur.side)));
    P.torso.quaternion.slerp(clipQ, cw);
    clipQ.fromArray(c, CV.dq).multiply(clipQ2.setFromEuler(clipEuler.set(0, -cur.carve * 0.18 - 2.45 * cur.fakie, cur.carve * 0.08)));
    P.head.quaternion.slerp(clipQ, cw);
  }

  const extRoll = (pose === POSE.manual && extra?.manualRoll ? extra.manualRoll : 0) + (pose === POSE.grind && extra?.grindFlip ? Math.PI : 0);
  P.board.position.set(-cur.wallOffset + cur.grabShiftX, RIG.board + cur.lift + flipLift, cur.grabShiftZ + flipShiftZ);
  P.board.rotation.set(
    cur.pitch + flipPitch + popBoardPitch,
    boardYaw + flipYaw + cur.grabYaw,
    flipRoll + cur.wallRoll + boardCarveRoll + cur.grabRoll + extRoll,
    'YXZ',
  );
  if (pose === POSE.specialFlip) {
    if (p2 === 0) P.board.rotation.z = (p1 < 0.6 ? p1 / 0.6 : (1 - p1) / 0.4) * TAU;
    else if (p2 === 1) { P.board.rotation.x = Math.sin(p1 * Math.PI) * Math.PI; P.board.rotation.z = Math.max(0, p1 - 0.45) / 0.55 * TAU; }
    else { P.board.rotation.z = Math.sin(p1 * Math.PI) * Math.PI; P.board.rotation.y += p1 * TAU; }
  }
  const christ = pose === POSE.specialGrab && p1 === 0;
  if (christ) {
    const held = P.torso.localToWorld(posePoint.set(-0.68, 0.49, 0));
    P.root.worldToLocal(held); P.board.position.copy(held); P.board.rotation.z = 0.65;
  }
  if (walking) {
    // Caveman: deck carried by the trucks in the trail hand, hanging on its side at the hip, nose forward.
    P.root.updateMatrixWorld(true);
    const held = P.torso.localToWorld(posePoint.set(-0.42, -0.04 + Math.sin(wp * 2) * 0.025 * wa, 0.05 + Math.sin(wp + 0.6) * 0.06 * wa));
    P.root.worldToLocal(held);
    P.board.position.copy(held);
    P.board.rotation.set(0.12 - wa * 0.05, 0, -Math.PI / 2 + Math.sin(wp) * 0.05 * wa, 'YXZ');
  }
  if (cur.bail > 0.05) P.board.rotation.z = cur.bail * 2.6;
  P.root.updateMatrixWorld(true);
  P.board.getWorldQuaternion(tmpOrient);
  P.root.getWorldQuaternion(tmpRootQuat);

  const activeGrab = pose === POSE.grab ? gp : null;
  for (let i = 0; i < 2; i++) {
    const gf = activeGrab ? (i === 0 ? activeGrab.foot0 : activeGrab.foot1) : null;
    const foot = posePoint.set(gf ? gf[0] : 0, gf ? gf[1] : 0.09, gf ? gf[2] : (i === 0 ? -0.27 : 0.27));
    const loose = pose === POSE.flip || pose === POSE.specialFlip || christ || walking;
    let shoeOrientation = tmpOrient;
    if (loose) {
      let fx = i ? -0.02 : 0.02, fy = RIG.board + 0.14, fz = i ? 0.27 : -0.27;
      if (pose === POSE.flip && !cur.legacyFlip) {
        const arc = Math.sin(flipF * Math.PI);
        const flick = pulse(flipF, 0.15, 0.55);
        const scoop = pulse(flipF, 0.05, 0.38);
        fy = RIG.board + 0.13 + arc * 0.09;
        if (flipKind === 0) {
          // Kickflip: front foot flicks forward & toe-side
          if (i === 1) { fx -= 0.14 * flick; fy += 0.08 * flick; fz += 0.20 * flick; }
          else { fy += 0.05 * arc; fz -= 0.04 * arc; }
        } else if (flipKind === 1) {
          // Heelflip: front foot kicks out heel-side & forward
          if (i === 1) { fx += 0.18 * flick; fy += 0.08 * flick; fz += 0.16 * flick; }
          else { fy += 0.05 * arc; fz -= 0.04 * arc; }
        } else if (flipKind === 2) {
          // Pop Shove-It: back foot scoops tail back & toe-side
          if (i === 0) { fx -= 0.10 * scoop; fy -= 0.02 * scoop; fz -= 0.10 * scoop; }
          else { fy += 0.06 * arc; }
        } else if (flipKind === 3) {
          // Varial Kickflip: front flick + back scoop
          if (i === 1) { fx -= 0.13 * flick; fy += 0.08 * flick; fz += 0.18 * flick; }
          else { fx -= 0.08 * scoop; fz -= 0.08 * scoop; }
        } else {
          // Impossible: front foot lifts clear while board wraps around back foot
          if (i === 1) { fx += 0.05 * arc; fy += 0.14 * arc; fz += 0.14 * arc; }
          else { fy += 0.04 * arc; fz -= 0.03 * arc; }
        }
      }
      if (walking) {
        const ph = wp + (i ? Math.PI : 0), swing = Math.sin(ph) * 0.3 * wa;
        fx = i ? 0.11 : -0.11; fz = Math.sin(ph) * 0.46 * wa; fy = 0.061 + Math.max(0, Math.cos(ph)) * 0.3 * wa;
      }
      foot.set(fx, fy, fz);
      P.root.localToWorld(foot);
      if (pose === POSE.flip && flipCatch > 0) {
        poseCatch.set(0, 0.09, i === 0 ? -0.27 : 0.27);
        P.board.localToWorld(poseCatch);
        foot.lerp(poseCatch, flipCatch);
        shoeOrientation = tmpShoe.copy(tmpRootQuat).slerp(tmpOrient, flipCatch);
      } else {
        shoeOrientation = tmpRootQuat;
      }
    } else {
      if (pose === POSE.air && popK > 0.01) {
        foot.y += (i === 0 ? -0.05 : 0.04) * popK;
        foot.z += (i === 0 ? -0.04 : 0.05) * popK;
      }
      P.board.localToWorld(foot);
    }
    if (pose === POSE.specialGrind && p1 === 0) {
      foot.set(0, -0.09, i === 0 ? -0.27 : 0.27); P.board.localToWorld(foot);
      shoeOrientation = tmpRootQuat;
    }
    if ((pose === POSE.specialGrab && p1 > 0 && i === 1) || (pose === POSE.specialGrind && p1 === 2 && i === 0)) {
      foot.set(p1 === 2 ? 0.5 : -0.1, 0.24, i ? 0.62 : -0.64); P.root.localToWorld(foot);
    }
    if (pose === POSE.push && i === 0) {
      const push = Math.max(0, Math.sin(t * 9));
      const floor = P.root.localToWorld(poseFloor.set(0.25, 0.061, -0.27 - Math.cos(t * 9) * 0.16));
      foot.lerp(floor, push);
    }
    let legBend = (pose === POSE.grab && grabIdx === 2 && i === 1) ? tmpLegBend.set(0.35, 0, 1)
      : (pose === POSE.grab && grabIdx === 1 && i === 0) ? tmpLegBend.set(-0.35, 0, 1) : Z;
    const footW = loose ? 0 : cw;
    if (footW > 0) {
      // Foot IK on the clip: soles pinned to the deck sockets (grip tape), plus the authored lift for
      // push/air (relative to the socket) or the free root-space foot for bails. Shoes follow the deck.
      const c = cur.cv, l = CV.leg + i * 12, off = c[l + 10], free = c[l + 11];
      P.board.localToWorld(clipFoot.set(0, 0.09, i === 0 ? -0.27 : 0.27));
      clipFoot.add(clipV.fromArray(c, l).sub(SOCKETS[i]).multiplyScalar(off).applyQuaternion(tmpRootQuat));
      if (free > 0) clipFoot.lerp(P.root.localToWorld(clipV.fromArray(c, l)), free);
      foot.lerp(clipFoot, footW);
      clipQ.fromArray(c, l + 6);
      clipShoe.copy(tmpOrient).slerp(clipQ2.copy(tmpOrient).multiply(clipQ), off);
      if (free > 0) clipShoe.slerp(clipQ3.copy(tmpRootQuat).multiply(clipQ), free);
      shoeOrientation = clipShoe.copy(clipQ3.copy(shoeOrientation).slerp(clipShoe, footW));
      legBend = clipKnee.copy(legBend).lerp(clipV.fromArray(c, l + 3).normalize(), footW);
    }
    P.hips.worldToLocal(foot);
    reach(P.legs[i], foot, legBend, shoeOrientation);
  }
  P.root.updateMatrixWorld(true);

  const curProfile = GRAB_PROFILES[cur.variant] ?? GRAB_PROFILES[0];
  const grabbingHand = pose === POSE.specialGrab ? (cur.variant === 2 ? 0 : 1) : curProfile.hand;
  const effArm = Math.max(0.05, cur.arm - cur.speedTuck * 0.9 + popK * 0.22);
  stanceHandTargets(pose, p1, t, cur, landPos, popK, dt);
  for (let i = 0; i < 2; i++) {
    const carveArmY = (i === 0 ? 1 : -1) * cur.carve * 0.09;
    const carveArmZ = (i === 0 ? -1 : 1) * cur.carve * 0.06;
    const hand = posePoint.set(
      (i ? 1 : -1) * (0.27 + effArm * 0.32 + landPos * 0.16),
      0.04 + effArm * 0.22 - landPos * 0.40 + carveArmY,
      0.08 + carveArmZ,
    );
    let bend = armBends[i];
    if (walking) {
      cur.stance = 0;
      if (i === 0) hand.set(-0.40, -0.02 + Math.sin(wp * 2) * 0.025 * wa, 0.05 + Math.sin(wp + 0.6) * 0.06 * wa);       // gripping the board
      else hand.set(0.30, 0.02 + Math.max(0, Math.sin(wp)) * 0.1 * wa, Math.sin(wp) * 0.42 * wa);   // energetic arm pump                                  // free arm swings with the stride
    } else if (cur.stance > 0.001) {
      hand.lerp(cur.stanceHands[i], cur.stance);
      bend = tmpArmBend.copy(armBends[i]).lerp(stanceBends[i], cur.stance);
    }
    if (cw > 0) {
      // Clip arms: authored hand goal + elbow hint (torso space), with the same carve / landing / tuck / pop overlay.
      const a = CV.arm + i * 10, s = i ? 1 : -1;
      clipHand.fromArray(cur.cv, a);
      clipHand.z -= cur.carve * 0.16;
      clipHand.y += s * cur.carve * 0.07 - landPos * 0.4 - cur.speedTuck * 0.35;
      clipHand.x += s * (Math.abs(cur.carve) * 0.04 + landPos * 0.12 - cur.speedTuck * 0.4);
      hand.lerp(clipHand, cw);
      bend = tmpArmBend.copy(bend).lerp(clipV.fromArray(cur.cv, a + 3).normalize(), cw);
    }
    if (christ) {
      hand.set(i ? 0.74 : -0.68, 0.49, 0);
      if (i === 0) { const goal = P.board.localToWorld(poseGoal.set(0, 0, 0)); P.torso.worldToLocal(goal); hand.copy(goal); }
    } else if (cur.grab > 0.001) {
      if (i === grabbingHand) {
        if (pose === POSE.specialGrab) {
          poseGoal.set(-0.16, 0.025, cur.variant === 2 ? -0.36 : 0.14);
        } else {
          poseGoal.set(curProfile.goal[0], curProfile.goal[1], curProfile.goal[2]);
        }
        P.board.localToWorld(poseGoal); P.torso.worldToLocal(poseGoal);
        hand.lerp(poseGoal, cur.grab);
      } else if (pose !== POSE.specialGrab) {
        poseGoal.set(curProfile.freeArm[0], curProfile.freeArm[1], curProfile.freeArm[2]);
        hand.lerp(poseGoal, cur.grab);
      }
    }
    reach(P.arms[i], hand, bend);
    if (cw > 0) P.arms[i].tip.quaternion.slerp(clipQ.fromArray(cur.cv, CV.arm + i * 10 + 6), cw);   // relaxed wrist
  }

  // Secondary motion: hood jiggle spring, deck flex on landings / pops, trucks steering with the carve.
  const rootY = P.root.position.y;
  const vy = dt > 1e-4 && dt < 0.25 && cur.prevY != null ? clamp((rootY - cur.prevY) / dt, -12, 12) : 0;
  const hoodTarget = clamp(-vy * 0.045, -0.22, 0.4) + speedNorm * 0.22 + totalCrouch * 0.35;
  if (safeDt > 0 && dt < 0.25 && cur.hoodA != null) {
    if (cur.wasAir && nowGround) cur.hoodV += clamp(extra?.landImpact ?? 0.55, 0.15, 1.5) * 3.5;
    const steps = safeDt > 0.025 ? 2 : 1, h = safeDt / steps;
    for (let s = 0; s < steps; s++) {
      cur.hoodV += (-90 * (cur.hoodA - hoodTarget) - 9 * cur.hoodV) * h;
      cur.hoodA += cur.hoodV * h;
    }
    cur.hoodA = clamp(cur.hoodA, -0.35, 0.7);
  } else { cur.hoodA = hoodTarget; cur.hoodV = 0; }
  cur.prevY = rootY;
  P.hood.rotation.x = cur.hoodA - cur.bail * 0.4;
  const bend = clamp(landPos * 1.6, 0, 0.12);
  P.boardNose.rotation.x = -bend + popK * 0.03;
  P.boardTail.rotation.x = bend + popK * 0.09;
  P.boardFlex.position.y = -bend * 0.22;
  P.truckF.rotation.y = -cur.carve * 0.2;
  P.truckB.rotation.y = cur.carve * 0.2;
  if (P.skinned && !P.ghost) syncSkin(P);

  cur.wasAir = nowAir;
  cur.wasGroundOrGrind = nowGround || nowGrind;
  cur.prevYaw = P.root.rotation.y;
  cur.prevX = P.root.position.x;
  cur.prevZ = P.root.position.z;
}

/** Cargo chips sit on the lumbar pack's magnetic rack (rack-local -Z points away from the back). */
const CARGO_SCALE = 0.58;
function cargoSlot(m, it, i) {
  const col = i % 3, row = Math.floor(i / 3) % 2, layer = Math.floor(i / 6);
  m.position.set((col - 1) * 0.085, -0.032 + row * 0.066, -(0.034 + layer * 0.058));
  m.rotation.set(it === 'plate' ? -0.3 : 0.1, i * 1.7, it === 'gear' || it === 'wire' || it === 'bearing' ? 0.25 : 0);
  m.scale.setScalar(CARGO_SCALE);
  return m;
}

/** Pack actual item silhouettes onto the rear rack; an empty bag leaves the silhouette clean. */
export function updateCargo(P, bag, t, ghostMat = null) {
  const previous = P.bagItems ?? (P.bagItems = []);
  P.cargo.visible = bag.length > 0;
  let changed = previous.length !== bag.length;
  for (let i = 0; !changed && i < bag.length; i++) changed = previous[i] !== bag[i];
  if (changed) {
    previous.length = bag.length;
    for (let i = 0; i < bag.length; i++) previous[i] = bag[i];
    if (P.ghost) {
      updateGhostCargo(P, bag, ghostMat);
      P.rack.rotation.x = Math.sin(t * 3) * 0.008;
      return;
    }
    const key = bag.join(',');
    P.bagKey = key;
    for (const child of [...P.cargo.children]) P.cargo.remove(child);
    bag.forEach((it, i) => P.cargo.add(cargoSlot(itemMesh(it, ghostMat), it, i)));
  }
  P.rack.rotation.x = Math.sin(t * 3) * 0.008;
  if (P.skinned && !P.ghost) syncSkin(P);
}

function updateGhostCargo(P, bag, material) {
  if (P.cargoMesh) { P.cargoMesh.removeFromParent(); P.cargoMesh.geometry.dispose(); P.cargoMesh = null; }
  if (!bag.length) return;
  const geos = [];
  for (let i = 0; i < bag.length; i++) {
    const it = bag[i], m = cargoSlot(itemMesh(it, material), it, i); m.updateMatrix();
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    geo.applyMatrix4(m.matrix);
    const colors = new Float32Array(geo.attributes.position.count * 3), c = m.material.color;
    for (let j = 0; j < colors.length; j += 3) { colors[j] = c.r; colors[j + 1] = c.g; colors[j + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3)); geos.push(geo);
  }
  P.cargoMaterial ??= new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });
  P.cargoMesh = new THREE.Mesh(mergeGeometries(geos), P.cargoMaterial); geos.forEach(g => g.dispose());
  P.cargoMesh.renderOrder = 3; P.cargo.add(P.cargoMesh);
}
