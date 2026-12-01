import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, GRID_W, GRID_H, HALF_W, HALF_H } from '../config.js';
import { toon } from '../render/toon.js';

// Locked-wing barricades in Direction G's industrial kit: chamfered matte-white pylons, safety-coral
// bands, charcoal-navy beams + sign boards, translucent cyan holo curtain. Every sign is built from
// separate front/back quads so the lettering reads left-to-right from both sides.
const INK = '#283044', YELLOW = '#f2b830', CYAN = '#22d0e4', AMBER = '#f2b830', CORAL = '#f06438';

function canvasTexture(draw, w = 256, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}

/** Chevron run, used on the board trims and the holo panel foot. */
function chevrons(g, x0, x1, y, h, step, color) {
  g.fillStyle = color;
  for (let x = x0; x < x1; x += step) {
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + step * .45, y); g.lineTo(x + step * .45 + h * .6, y + h / 2);
    g.lineTo(x + step * .45, y + h); g.lineTo(x, y + h); g.lineTo(x + h * .6, y + h / 2); g.closePath(); g.fill();
  }
}

function holoMesh() {
  return canvasTexture((g, w, h) => {
    g.clearRect(0, 0, w, h);
    // faint cyan fill so the panel reads as a light curtain, not empty air
    const fill = g.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, 'rgba(24,216,255,.34)'); fill.addColorStop(.5, 'rgba(24,216,255,.12)'); fill.addColorStop(1, 'rgba(24,216,255,.3)');
    g.fillStyle = fill; g.fillRect(0, 0, w, h);
    // hex-ish diamond lattice
    g.strokeStyle = 'rgba(150,240,255,.85)'; g.lineWidth = 2;
    for (let k = -h; k < w + h; k += 32) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.moveTo(k, 0); g.lineTo(k - h, h); g.stroke();
    }
    // scanlines
    g.fillStyle = 'rgba(255,255,255,.18)';
    for (let y = 0; y < h; y += 6) g.fillRect(0, y, w, 1);
    // bright top + bottom emitters
    g.fillStyle = 'rgba(24,216,255,.95)'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 26, w, 8);
    g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, 3, w, 3);
    // amber warning chevrons along the foot
    chevrons(g, 4, w, h - 16, 14, 26, 'rgba(255,178,26,.95)');
    // centre glyph band
    g.fillStyle = 'rgba(255,178,26,.75)'; g.fillRect(0, h * .42, w, 3);
    g.font = '900 20px Impact, "Arial Black", sans-serif'; g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText('// NO ENTRY //', w / 2, h * .42 - 8);
  });
}

function lockedBoard() {
  return canvasTexture((g, w, h) => {
    g.fillStyle = INK; g.fillRect(0, 0, w, h);
    // coral chevron trims top and bottom
    g.fillStyle = CORAL; g.fillRect(0, 0, w, 40); g.fillRect(0, h - 40, w, 40);
    chevrons(g, -10, w + 20, 6, 28, 46, INK);
    chevrons(g, -10, w + 20, h - 34, 28, 46, INK);
    // cyan inner frame
    g.strokeStyle = CYAN; g.lineWidth = 5; g.strokeRect(14, 52, w - 28, h - 104);
    // lock icon
    const lx = 66, ly = h / 2 + 4;
    g.strokeStyle = YELLOW; g.lineWidth = 9; g.beginPath(); g.arc(lx, ly - 14, 17, Math.PI, 0); g.stroke();
    g.fillStyle = YELLOW; g.fillRect(lx - 26, ly - 14, 52, 40);
    g.fillStyle = INK; g.fillRect(lx - 4, ly - 2, 8, 16);
    // bold label with a coral offset shadow
    g.textAlign = 'left'; g.lineJoin = 'round';
    g.font = 'italic 900 52px Impact, "Arial Black", sans-serif';
    g.fillStyle = CORAL; g.fillText('SECTOR', 120, h / 2 - 2 + 4);
    g.fillStyle = '#ffffff'; g.fillText('SECTOR', 116, h / 2 - 2);
    g.font = 'italic 900 46px Impact, "Arial Black", sans-serif';
    g.fillStyle = CORAL; g.fillText('LOCKED', 124, h / 2 + 46 + 4);
    g.fillStyle = YELLOW; g.fillText('LOCKED', 120, h / 2 + 46);
    // corner bolts
    for (const x of [24, w - 24]) for (const y of [62, h - 62]) { g.fillStyle = CYAN; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = AMBER; g.font = '700 16px "Arial Black", sans-serif'; g.textAlign = 'right';
    g.fillText('ACCESS ▲ PENDING', w - 30, 78);
  }, 512, 256);
}

function floorHatch(locked) {
  const tex = canvasTexture((g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = locked ? 'rgba(90,106,144,.55)' : 'rgba(244,241,234,.4)'; g.fillRect(0, 0, w, h);
    if (locked) {
      // diagonal restricted-area hatch (tileable: 45deg stripes on a 256 period)
      g.fillStyle = 'rgba(27,18,48,.4)';
      for (let k = -w; k < w * 2; k += 64) {
        g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 24, 0); g.lineTo(k + 24 + h, h); g.lineTo(k + h, h); g.closePath(); g.fill();
      }
    }
    g.strokeStyle = locked ? 'rgba(24,216,255,.7)' : 'rgba(24,216,255,.45)'; g.lineWidth = 2;
    g.strokeRect(1, 1, w - 2, h - 2);
    g.fillStyle = locked ? 'rgba(255,214,36,.8)' : 'rgba(24,216,255,.5)';
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) g.fillRect(x - 10, y - 10, 20, 20);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(4, 4);
  return tex;
}

/** Keep this module's art even if a caller reassigns map/color (world.js still does). */
function pinLook(mat) {
  const map = mat.map;
  Object.defineProperty(mat, 'map', { get: () => map, set: () => {}, configurable: true });
  mat.color.set = function () { return this; };
  return mat;
}

let zoneMats = null;
export function zoneMaterials() {
  if (zoneMats) return zoneMats;
  const chain = new THREE.MeshBasicMaterial({
    map: holoMesh(), color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: .9,
    depthWrite: false, alphaTest: .02, toneMapped: false,
  });
  const board = toon(0xffffff, { map: lockedBoard(), grime: 0, wear: 0 });
  const lockedTex = floorHatch(true), openTex = floorHatch(false);
  zoneMats = {
    chain: pinLook(chain),
    board: pinLook(board),
    locked: new THREE.MeshBasicMaterial({ map: lockedTex, color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false }),
    open: new THREE.MeshBasicMaterial({ map: openTex, color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }),
  };
  return zoneMats;
}

const FENCE_H = 2.8, FENCE_BASE = .15;
const frameMaterial = toon(0xf2f0ea, { grime: 0.02, wear: 0 });

/** Two single-sided quads back to back: both faces show upright, unmirrored artwork. */
function twoSidedPlane(w, h, gap = 0.02) {
  const front = new THREE.PlaneGeometry(w, h); front.translate(0, 0, gap);
  const back = new THREE.PlaneGeometry(w, h); back.rotateY(Math.PI); back.translate(0, 0, -gap);
  const g = mergeGeometries([front, back]); front.dispose(); back.dispose();
  return g;
}

/** Vertical prism with chamfered corners (w along X, d along Z, base at y = 0). */
function chamferBox(w, h, d, c = 0.14) {
  const x = w / 2, z = d / 2, sh = new THREE.Shape();
  sh.moveTo(-x + c, -z); sh.lineTo(x - c, -z); sh.lineTo(x, -z + c); sh.lineTo(x, z - c);
  sh.lineTo(x - c, z); sh.lineTo(-x + c, z); sh.lineTo(-x, z - c); sh.lineTo(-x, -z + c); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);   // extrude along +Y; shape Y becomes -Z, symmetric so footprint is unchanged
  return g;
}

/** Cell spans make shared locked boundaries deduplicate, including during an unlock. */
export function fenceSpans(zones) {
  const spans = new Map();
  const mark = (axis, line, a, b) => {
    const key = `${axis}:${line}`;
    if (!spans.has(key)) spans.set(key, new Set());
    for (let k = a; k <= b; k++) spans.get(key).add(k);
  };
  for (const z of zones) if (!z.unlocked) {
    const [i0, j0, i1, j1] = z.rect;
    mark('x', i0, j0, j1); mark('x', i1 + 1, j0, j1);
    mark('z', j0, i0, i1); mark('z', j1 + 1, i0, i1);
  }
  return spans;
}

export function fencePanels(spans) {
  const panels = []; let index = 0;
  for (const [key, cells] of spans) {
    const [axis, rawLine] = key.split(':'), line = Number(rawLine), sorted = [...cells].sort((a, b) => a - b);
    for (let k = 0; k < sorted.length;) {
      const start = sorted[k++]; let end = start;
      while (k < sorted.length && sorted[k] === end + 1 && end - start < 1) end = sorted[k++];
      panels.push({ axis, line, start, end, len: (end - start + 1) * CELL, board: index++ % 5 === 0,
        x: -HALF_W + (axis === 'x' ? line : (start + end + 1) / 2) * CELL,
        z: -HALF_H + (axis === 'z' ? line : (start + end + 1) / 2) * CELL });
    }
  }
  return panels;
}

// Panel geometry is local to a ground-level hinge, +Z is the direction it falls.
export function fenceGeometry(len) {
  const chain = new THREE.PlaneGeometry(len, FENCE_H); chain.translate(0, FENCE_BASE + FENCE_H / 2, 0);
  const parts = [];
  for (const x of [-len / 2, len / 2]) { const g = new THREE.CylinderGeometry(.045, .055, 3.1, 6); g.translate(x, 1.55, 0); parts.push(g); }
  for (const y of [.2, 2.95]) { const g = new THREE.BoxGeometry(len, .055, .055); g.translate(0, y, 0); parts.push(g); }
  const flat = parts.map(g => g.toNonIndexed()), frame = mergeGeometries(flat); [...parts, ...flat].forEach(g => g.dispose());
  const board = twoSidedPlane(Math.min(len * .85, 2.8), 1.4, .025); board.translate(0, 1.45, 0);
  return { chain, frame, board };
}

// ---------- choke-point gates + low boundary barriers (open-air world) ----------
const GATE_H = 3.4;
const SIGN_H = 2.4, SIGN_Y = GATE_H + 1.2 + 0.3 + 0.35 + SIGN_H / 2;   // clear of the crossbeam + curtain
const inkMaterial = toon(0x283044, { grime: 0, wear: 0 });
const sillMaterial = toon(0x22d0e4, { emissive: 0x22d0e4, emissiveIntensity: 0.9, grime: 0, wear: 0 });
const barrierMaterial = toon(0xf2f0ea, { grime: 0.05, wear: 0.05 });
const stripeMaterial = toon(0xf06438, { grime: 0, wear: 0 });
const deckMaterial = toon(0x4a5672, { grime: 0.05, wear: 0.05 });
const signFrameMaterial = toon(0x283044, { grime: 0, wear: 0 });
const labelCache = new Map();

function gateLabel(text) {
  if (labelCache.has(text)) return labelCache.get(text);
  const tex = canvasTexture((g, w, h) => {
    g.fillStyle = INK; g.fillRect(0, 0, w, h);
    g.fillStyle = CORAL; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14);
    chevrons(g, -10, w + 20, 2, 10, 30, INK); chevrons(g, -10, w + 20, h - 12, 10, 30, INK);
    g.strokeStyle = CYAN; g.lineWidth = 3; g.strokeRect(10, 22, w - 20, h - 44);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'italic 900 58px Impact, "Arial Black", sans-serif';
    g.fillStyle = CORAL; g.fillText(text, w / 2 + 4, h / 2 + 4, w - 60);
    g.fillStyle = '#ffffff'; g.fillText(text, w / 2, h / 2, w - 60);
    g.font = '700 15px "Arial Black", sans-serif'; g.fillStyle = AMBER;
    g.fillText('SECTOR LOCKED ▲ COMPLETE CONTRACTS TO OPEN', w / 2, h - 34, w - 40);
  }, 512, 160);
  const mat = toon(0xffffff, { map: tex, grime: 0, wear: 0, emissive: 0x222222 });
  labelCache.set(text, mat);
  return mat;
}

/** Terrain height to stand a gate on: the higher of the two sides, so it's never buried. */
function gateBase(world, g) {
  const s = (dx, dz) => world ? world.baseHeightAt(g.x + dx, g.z + dz) : 0;
  return g.axis === 'x' ? Math.max(s(0, -0.6), s(0, 0.6)) : Math.max(s(-0.6, 0), s(0.6, 0));
}

/** One architectural gate (local frame: line along +X, centred, ground at y = 0). */
export function gateObject(g, materials) {
  const root = new THREE.Group(); root.name = `gate:${g.name}`;
  const w = g.w, px = w / 2 + 0.45, PH = GATE_H + 1.9;
  const parts = { pylons: [], curtain: null, beam: null, leaf: null, sill: null, sign: null, signFrame: null };
  for (const sx of [-1, 1]) {
    // chamfered matte-white pylon with a safety-coral band and a charcoal-navy cap + plinth
    const pylon = new THREE.Mesh(chamferBox(0.9, PH, 0.9, 0.14), frameMaterial);
    pylon.position.set(sx * px, -0.3, 0); pylon.castShadow = true;
    const band = new THREE.Mesh(chamferBox(0.94, 0.32, 0.94, 0.15), stripeMaterial); band.position.set(sx * px, 1.0, 0);
    const cap = new THREE.Mesh(chamferBox(1.1, 0.3, 1.1, 0.16), inkMaterial); cap.position.set(sx * px, GATE_H + 1.6, 0);
    const foot = new THREE.Mesh(chamferBox(1.3, 0.4, 1.3, 0.18), inkMaterial); foot.position.set(sx * px, -0.3, 0);
    root.add(pylon, band, cap, foot); parts.pylons.push(pylon, band, cap, foot);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 1.8, 0.55, 0.6), inkMaterial);
  beam.position.y = GATE_H + 1.2; beam.castShadow = true; root.add(beam); parts.beam = beam;
  // sign board: charcoal frame with coral sills, raised clear above the beam, art on separate front/back quads
  const sw = Math.min(w + 1.6, 8.4);
  const frame = new THREE.Mesh(mergeGeometries([
    new THREE.BoxGeometry(sw + 0.3, SIGN_H + 0.3, 0.22).toNonIndexed(),
    new THREE.BoxGeometry(0.18, 0.62, 0.18).translate(-sw / 3, -SIGN_H / 2 - 0.46, 0).toNonIndexed(),
    new THREE.BoxGeometry(0.18, 0.62, 0.18).translate(sw / 3, -SIGN_H / 2 - 0.46, 0).toNonIndexed(),
  ]), signFrameMaterial);
  frame.position.y = SIGN_Y; frame.castShadow = true; root.add(frame); parts.signFrame = frame;
  const sign = new THREE.Mesh(twoSidedPlane(sw, SIGN_H, 0.115), gateLabel(g.name));
  sign.position.y = SIGN_Y; root.add(sign); parts.sign = sign;
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(w, GATE_H), materials.chain);
  curtain.position.y = GATE_H / 2 + 0.05; curtain.userData.noOutline = true; root.add(curtain); parts.curtain = curtain;
  const sill = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, 0.5), sillMaterial);
  sill.position.y = 0.05; sill.userData.noOutline = true; root.add(sill); parts.sill = sill;
  if (g.kind === 'bridge') {
    // raised bascule leaf on the locked side, hinged at the gate line
    const hinge = new THREE.Group(); hinge.name = 'leaf'; hinge.userData.noBatch = true;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, 0.45, 12), deckMaterial);
    leaf.position.set(0, -0.22, -6); leaf.castShadow = true;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, 0.3), stripeMaterial); rail.position.set(0, 0.06, -11.6);
    hinge.add(leaf, rail); hinge.rotation.x = -1.15; hinge.position.z = -0.4;
    root.add(hinge); parts.leaf = hinge;
  }
  root.userData.parts = parts;
  return root;
}

function placeGate(obj, g, world, lockedSide) {
  obj.position.set(g.x, gateBase(world, g), g.z);
  // local -Z points into the locked zone (where a bridge leaf stands)
  if (g.axis === 'x') obj.rotation.y = lockedSide < 0 ? 0 : Math.PI;
  else obj.rotation.y = lockedSide < 0 ? Math.PI / 2 : -Math.PI / 2;
}

/** Which side (−1 / +1 along the gate normal) belongs to the gate's zone. */
function lockedSideOf(world, g) {
  if (!world) return -1;
  const [dx, dz] = g.axis === 'x' ? [0, -1] : [-1, 0];
  const c = world.cellOf(g.x + dx, g.z + dz);
  return world.zoneAtCell(c.i, c.j)?.id === g.zone ? -1 : 1;
}

export function activeGates(zones, gates) {
  const locked = new Set(zones.filter(z => !z.unlocked).map(z => z.id));
  return (gates ?? []).filter(g => locked.has(g.zone));
}

const BARRIER_MAX_SLOPE = 0.45, BERM_KIND = 6;
/**
 * True where the ground on one side of a boundary edge is not level enough for a knee-high barrier:
 * the berm embankments, quarter / hip banks and ramps steeper than BARRIER_MAX_SLOPE. Slope is measured
 * on that side only (along the edge, and stepping away from it) so a sheer retaining-wall drop between the
 * two sides doesn't count — those level-topped drops keep their barrier.
 */
function steepAt(world, x, z, ex, ez, axis, h) {
  if (world.terrain?.kindAt?.(x, z) === BERM_KIND) return true;
  const s = 0.9;
  const [ax, az] = axis === 'x' ? [s, 0] : [0, s];                 // along the edge line
  const ox = Math.sign(x - ex) * (axis === 'z' ? s : 0), oz = Math.sign(z - ez) * (axis === 'x' ? s : 0);   // away from it
  const g = (dx, dz) => Math.abs(world.baseHeightAt(x + dx, z + dz) - h) / s;
  return Math.max(g(ax, az), g(-ax, -az), g(ox, oz)) > BARRIER_MAX_SLOPE;
}

/** Cell edges that need a low barrier: an unlocked zone touching a locked one at similar height or a drop. */
export function barrierEdges(world, gates) {
  if (!world) return [];
  const edges = [];
  const W = GRID_W, Hh = GRID_H;
  const covered = (x, z, axis) => gates.some(g => g.axis === axis && Math.abs((axis === 'x' ? g.z : g.x) - (axis === 'x' ? z : x)) < 0.6
    && Math.abs((axis === 'x' ? g.x : g.z) - (axis === 'x' ? x : z)) < g.w / 2 + 0.6);
  const zoneOf = (i, j) => world.zoneAtCell(i, j);
  const test = (zA, zB, xA, zA_, xB, zB_, ex, ez, axis) => {
    if (!zA || !zB || zA === zB || zA.unlocked === zB.unlocked) return;
    const [ux, uz, lx, lz] = zA.unlocked ? [xA, zA_, xB, zB_] : [xB, zB_, xA, zA_];
    const hU = world.baseHeightAt(ux, uz), hL = world.baseHeightAt(lx, lz);
    if (world.isWaterAt?.(ux, uz)) return;
    if (hL - hU > 1.2) return;                 // the locked side is a wall already
    const rideableSeam = Math.abs(hL - hU) <= 0.6 && world.terrain?.kindAt?.(ux, uz) !== BERM_KIND;
    if (!rideableSeam && (steepAt(world, ux, uz, ex, ez, axis, hU) || steepAt(world, lx, lz, ex, ez, axis, hL))) return;  // embankments / banks
    if (covered(ex, ez, axis)) return;
    edges.push({ x: ex, z: ez, y: hU, axis });
  };
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const a = zoneOf(i, j), c = world.cellCenter(i, j);
    if (i + 1 < W) test(a, zoneOf(i + 1, j), c.x + 0.6, c.z, c.x + 1.4, c.z, c.x + 1, c.z, 'z');
    if (j + 1 < Hh) test(a, zoneOf(i, j + 1), c.x, c.z + 0.6, c.x, c.z + 1.4, c.x, c.z + 1, 'x');
  }
  return edges;
}

function barrierMesh(edges, materials) {
  const root = new THREE.Group(); root.name = 'boundaryBarriers';
  if (!edges.length) return root;
  const body = [], stripe = [], holo = [];
  for (const e of edges) {
    const ry = e.axis === 'x' ? 0 : Math.PI / 2;
    const add = (arr, geo, y) => { geo.rotateY(ry); geo.translate(e.x, e.y + y, e.z); arr.push(geo); };
    add(body, new THREE.BoxGeometry(CELL - 0.08, 0.8, 0.55), 0.4);
    add(stripe, new THREE.BoxGeometry(CELL - 0.06, 0.16, 0.6), 0.62);
    add(holo, new THREE.PlaneGeometry(CELL, 0.9), 1.3);
  }
  const mk = (geos, mat, shadow) => {
    const g = mergeGeometries(geos.map(x => x.index ? x.toNonIndexed() : x)); geos.forEach(x => x.dispose());
    const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = shadow; return m;
  };
  const h = mk(holo, materials.chain, false); h.userData.noOutline = true;
  root.add(mk(body, barrierMaterial, true), mk(stripe, stripeMaterial, false), h);
  return root;
}

/**
 * Locked districts are fenced only at their real passages (gates) plus knee-high barriers where
 * a boundary crosses level ground — cliffs, water and berms do the rest.
 */
export function buildZones(zones, materials, world = null, gates = []) {
  const root = new THREE.Group();
  const live = activeGates(zones, gates);
  for (const g of live) {
    const obj = gateObject(g, materials);
    placeGate(obj, g, world, lockedSideOf(world, g));
    root.add(obj);
  }
  root.add(barrierMesh(barrierEdges(world, live), materials));
  return root;
}

/** Unlock animation: curtains drop into the sill, signs fade, drawbridge leaves swing down. */
export function gateOpenEffect(gates, materials, world) {
  const root = new THREE.Group(); root.name = 'Opening district gates';
  const owned = [];
  const fade = m => { const c = m.clone(); c.transparent = true; c.depthWrite = false; owned.push(c); return c; };
  const own = mesh => { mesh.material = fade(mesh.material); mesh.userData.ownedMaterial = true; };
  const items = gates.map(g => {
    const obj = gateObject(g, materials);
    placeGate(obj, g, world, lockedSideOf(world, g));
    const parts = obj.userData.parts;
    own(parts.curtain); own(parts.sign); own(parts.signFrame); own(parts.beam);
    for (const p of parts.pylons) own(p);
    root.add(obj);
    return { obj, parts, base: obj.position.y };
  });
  const DUR = 1.5;
  const effect = {
    root, t: 0, duration: DUR,
    update(dt) {
      this.t = Math.min(DUR, this.t + dt);
      const f = this.t / DUR, e = f * f * (3 - 2 * f);
      for (const it of items) {
        const { parts } = it;
        parts.curtain.scale.y = Math.max(0.001, 1 - Math.min(1, f * 1.6));
        parts.curtain.position.y = (GATE_H / 2 + 0.05) * parts.curtain.scale.y;
        parts.curtain.material.opacity = 0.9 * (1 - Math.min(1, f * 1.4));
        parts.sign.position.y = parts.signFrame.position.y = SIGN_Y + e * 2.5;
        parts.sign.material.opacity = parts.signFrame.material.opacity = 1 - e;
        parts.beam.material.opacity = 1 - e;
        for (const p of parts.pylons) { p.material.opacity = 1 - Math.max(0, (f - 0.5) / 0.5); }
        if (parts.leaf) parts.leaf.rotation.x = -1.15 * (1 - e);
        it.obj.position.y = it.base - Math.max(0, f - 0.55) * 2.2;
      }
      return f >= 1;
    },
  };
  effect.update(0);
  return effect;
}

export { frameMaterial };
