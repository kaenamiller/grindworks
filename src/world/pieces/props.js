import * as THREE from 'three';
import { CELL } from '../../config.js';
import { toon } from '../../render/toon.js';
import { material, poster, graffitiTag } from '../../render/textures.js';
import { ramp, Kit, nextInkId, chamferBox, tiers, sweep } from './geometry.js';
import { LANDMARK_PIECES } from './landmarks.js';

const path = (pts, kind = 'ledge') => ({ pts, kind });
const inBox = (u, v, w, d, inset = 0.1) => u > inset && u < w - inset && v > inset && v < d - inset;
const dockH = v => Math.min(1.2, Math.max(0, v / CELL * 1.2));
// Collision follows the nose line of the 0.1 m treads (a continuous 0.2 pitch, never above a tread) so the
// stair set rolls like a ramp: no 0.1 m risers to snag on, and no step pops that read as ramp launches.
const stairH = v => Math.min(1.6, Math.max(0, v) * 0.2);

// Direction G street-port palette: matte architectural white, warm-cream concrete, charcoal-navy
// structure and restrained safety coral / industrial amber / harbour cyan accents.
const INK = '#1b2038';
const paint = (color, o = {}) => toon(color, { roughness: 0.4, metalness: 0.2, wear: 0, grime: 0.05, ...o });

const texCache = new Map();
function canvasTex(key, w, h, draw, wrap = false) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(key, t); return t;
}
// Crisp diagonal stripes (dock edges, barriers).
const stripes = (a, b) => canvasTex(`stripe:${a}:${b}`, 128, 32, (g, w, h) => {
  g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b;
  for (let x = -32; x < w + 32; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); g.fill(); }
}, true);
// Transparent stencil lettering with an optional colour tab, for containers and columns.
const stencilDecal = (text, color, tab = null) => canvasTex(`stn:${text}:${color}:${tab}`, 256, 64, (g, w, h) => {
  if (tab) { g.fillStyle = tab; g.fillRect(0, 6, 22, h - 12); }
  g.font = 'italic 900 40px "Arial Narrow", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = INK; g.strokeText(text, w / 2 + 10, h / 2 + 2, w - 40);
  g.fillStyle = color; g.fillText(text, w / 2 + 10, h / 2 + 2, w - 40);
});
// Painted plate: solid colour with ink keylines and big lettering.
const plate = (text, bg, fg) => canvasTex(`plate:${text}:${bg}:${fg}`, 256, 64, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = INK; g.fillRect(0, 0, w, 5); g.fillRect(0, h - 5, w, 5);
  g.font = '900 38px "Arial Narrow", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 2, w - 24);
});

// Kit palette (sRGB hex) — packed per vertex onto the shared kit cel material.
const C = {
  white: '#f2f1ec', cream: '#efe2c8', slate: '#7488ad', slateD: '#4a5878', ink: INK, chrome: '#dce7f2',
  cyan: '#24c8f0', yellow: '#f2b430', coral: '#f06438', lime: '#8fbf4a', cobalt: '#34529a', tangerine: '#f58a3a',
  mint: '#2fbfa5', teal: '#2fb5c4', tealD: '#1f8a9c', coralD: '#c84a2c', cobaltD: '#252d40', grey: '#d8d4ca',
};
/** Merge a kit into the prop group (one draw, batched further with every static kit part). */
function kitDone(g, K) { const m = K.mesh(); if (m) g.add(m); return m; }
/** Kit drum: painted canister, white band, glowing ring, ink lid. */
function kdrum(K, x, y, z, k = 0) {
  const id = nextInkId();
  K.cyl(.28, .3, .72, x, y, z, { color: [C.cobalt, C.coral, C.yellow][k % 3], ink: id });
  K.cyl(.305, .305, .12, x, y + .08, z, { color: C.white });
  K.cyl(.31, .31, .05, x, y - .12, z, { color: C.cyan, glow: 1.5, ink: id });
  K.cyl(.31, .31, .06, x, y + .34, z, { color: C.ink });
}
/** Kit traffic cone on a square foot. */
function kcone(K, x, z) {
  K.box(.5, .06, .5, x, .03, z, { color: C.tangerine });
  K.cyl(.035, .2, .62, x, .36, z, { color: C.tangerine });
  K.cyl(.115, .15, .12, x, .37, z, { color: C.white });
}
/** Yellow street bollard with an ink cap band. */
function bollard(K, x, z, h = .9) {
  K.add(chamferBox(.24, h, .24, .07), { color: C.yellow, at: [x, h / 2, z] });
  K.box(.25, .08, .25, x, h - .14, z, { color: C.ink });
}

const M = {
  concrete: material('concrete', { seed: 3 }),
  white: paint(C.white), cream: paint(C.cream), slate: paint(C.slate), slateD: paint(C.slateD), ink: paint(INK),
  cyan: paint(C.cyan), yellow: paint(C.yellow), coral: paint(C.coral), lime: paint(C.lime),
  cobalt: paint(C.cobalt), tangerine: paint(C.tangerine), violet: paint('#6a72d8'), mint: paint(C.mint),
  teal: paint(C.teal), tealD: paint(C.tealD), coralD: paint(C.coralD), cobaltD: paint(C.cobaltD),
  coping: toon(0xdce7f2, { roughness: 0.22, metalness: 0.86, wear: 0.05, grime: 0.04 }),
  hazard: toon(0xffffff, { map: stripes(C.yellow, INK), roughness: 0.5, wear: 0, grime: 0 }),
  barrier: toon(0xffffff, { map: stripes(C.coral, C.white), roughness: 0.5, wear: 0, grime: 0 }),
  glow: toon(C.cyan, { emissive: '#28d8ff', emissiveIntensity: 0.85, wear: 0, grime: 0 }),
  rubber: toon(0x2a3040, { roughness: 0.92, metalness: 0.05, wear: 0.1 }),
  ply: material('plywood', { graffiti: false }),
};

function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}

function uvXZ(geo, s = 0.22) {
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) * s; uv[i * 2 + 1] = p.getZ(i) * s; }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

function pallet(g, x, y, z, ry = 0) {
  add(g, new THREE.BoxGeometry(1.05, 0.11, 0.85), M.ply, x, y, z, 0, ry, 0);
}

function decal(g, map, w, h, x, y, z, ry) {
  const m = add(g, new THREE.PlaneGeometry(w, h), toon(0xffffff, { map, transparent: true, roughness: 0.88, wear: 0, grime: 0 }), x, y, z, 0, ry, 0);
  m.castShadow = false; m.userData.noOutline = true;
}

const BASE_PROPS = {
  column: {
    name: 'Concrete Support', fw: 1, fd: 1, category: 'skate', static: true, wallride: true,
    height: (u, v) => inBox(u, v, CELL, CELL, CELL * 0.12) ? 6.5 : 0,
    grind: [],
    build() {
      // Chamfered pylon: plinth, colour bands, corbel capital, conduit riser and a junction box.
      const g = new THREE.Group(), s = CELL * 0.76, K = new Kit();
      K.add(chamferBox(s, 6.5, s, .16), { color: C.white, at: [0, 3.25, 0] });
      K.add(chamferBox(CELL * 0.92, 0.2, CELL * 0.92, .2), { color: C.slateD, at: [0, 0.1, 0] });
      K.add(chamferBox(CELL * 0.8, 0.5, CELL * 0.8, .18), { color: C.slate, trim: 'panel', scale: .5, at: [0, 0.45, 0] });
      for (const [y, h, col] of [[0.8, 0.18, C.cyan], [1.04, 0.1, C.coral], [5.6, 0.24, C.yellow]]) {
        K.add(chamferBox(CELL * 0.8, h, CELL * 0.8, .17), { color: col, at: [0, y, 0] });
      }
      // Corbels step the capital out under the cap.
      const corb = nextInkId();
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) K.box(x ? .16 : .7, .35, z ? .16 : .7, x * (s / 2 + .08), 5.95, z * (s / 2 + .08), { color: C.slate, ink: corb });
      K.add(chamferBox(CELL * 0.9, 0.3, CELL * 0.9, .2), { color: C.slate, at: [0, 6.36, 0] });
      K.add(chamferBox(CELL * 0.91, 0.08, CELL * 0.91, .2), { color: C.cyan, glow: 1, at: [0, 6.2, 0] });
      // Conduit riser on one corner face with a junction box.
      const f = s / 2;
      K.add(new THREE.CylinderGeometry(.07, .07, 4.6, 8), { color: C.slateD, at: [f + .07, 3.2, -.42] });
      K.add(chamferBox(.22, .5, .38, .05), { color: C.cream, at: [f + .11, 2.1, -.42] });
      K.box(.03, .2, .26, f + .23, 2.15, -.42, { color: C.cream, trim: 'louver', scale: .5 });
      kitDone(g, K);
      decal(g, plate('C-12', C.cobaltD, C.white), 1.1, 0.28, 0, 3.4, f + .012, 0);
      decal(g, poster(2), 0.9, 1.12, 0, 2.2, -f - .012, Math.PI);
      decal(g, poster(4), 0.9, 1.12, f + .012, 3.3, 0.1, Math.PI / 2);
      decal(g, stencilDecal('PLAZA 7', C.yellow, C.coral), 1.1, 0.28, -f - .012, 4.3, 0, -Math.PI / 2);
      return g;
    },
  },
  container: {
    name: 'Abandoned Container', fw: 2, fd: 5, category: 'skate', static: true, wallride: true,
    height: (u, v) => inBox(u, v, 2 * CELL, 5 * CELL) ? 2.6 : 0,
    grind: [0.12, 2 * CELL - 0.12].map(u => path([[u, 0.12, 2.6], [u, 5 * CELL - 0.12, 2.6]])),
    build() {
      // Teal box: corrugation from the trim sheet, six hero ribs, ISO corner castings,
      // lock-rod doors, graphic stripes and stencils.
      const g = new THREE.Group(), L = 5 * CELL, K = new Kit(), W = 2 * CELL - 0.2;
      K.box(W, 2.6, L - 0.2, 0, 1.3, 0, { color: C.teal, trim: 'ribs', scale: 2 });
      const ribs = nextInkId();
      for (let k = 0; k < 6; k++) for (const x of [-CELL + 0.07, CELL - 0.07]) K.box(0.12, 2.3, 0.14, x, 1.3, -L / 2 + 0.9 + k * (L - 1.8) / 5, { color: C.tealD, ink: ribs });
      for (const x of [-CELL + 0.06, CELL - 0.06]) {
        K.box(0.1, 0.34, L - 0.6, x, 1.75, 0, { color: C.yellow });
        K.box(0.1, 0.1, L - 0.6, x, 1.47, 0, { color: C.white });
      }
      for (const x of [-W / 2 + .12, W / 2 - .12]) for (const y of [.12, 2.48]) for (const z of [-L / 2 + .2, L / 2 - .2]) {
        K.add(chamferBox(.26, .24, .3, .05), { color: C.ink, at: [x, y, z] });
      }
      // Doors (coral) with chrome lock rods and handles.
      for (const x of [-0.5 * CELL, 0.5 * CELL]) {
        K.box(CELL - 0.14, 2.3, 0.08, x, 1.3, -L / 2 + 0.07, { color: C.coral, trim: 'ribs', scale: 1 });
        const rods = nextInkId();
        for (const dx of [-.28, .28]) {
          K.add(new THREE.CylinderGeometry(.045, .045, 2.2, 8), { color: C.chrome, ink: rods, at: [x + dx, 1.3, -L / 2 - .01] });
          K.box(.06, .3, .08, x + dx + .08, 1.1, -L / 2 - .04, { color: C.chrome, ink: rods });
        }
        K.box(CELL - 0.3, 0.14, 0.1, x, 2.2, -L / 2 + 0.05, { color: C.white });
      }
      // grindable top rails — polished coping
      for (const x of [-CELL + 0.12, CELL - 0.12]) K.box(0.12, 0.08, L - 0.3, x, 2.62, 0, { color: C.chrome });
      kdrum(K, -0.7, 0.36, 2.2, 0); kcone(K, 0.9, 1.7);
      kitDone(g, K);
      pallet(g, 0.55, 0.08, 2.35, 0.3);
      decal(g, poster(1), 1.3, 1.6, CELL + .01, 1.05, 0.6, Math.PI / 2);
      decal(g, stencilDecal('GW-07 CARGO', C.white, C.coral), 2.6, 0.65, CELL + .01, 0.85, -2.6, Math.PI / 2);
      decal(g, stencilDecal('GW-07 CARGO', C.white, C.yellow), 2.6, 0.65, -CELL - .01, 0.85, 1.2, -Math.PI / 2);
      decal(g, graffitiTag('GRINDWORKS', { color: C.yellow, seed: 4 }), 2.2, 0.9, 0, 1.7, L / 2 - 0.08, 0);
      return g;
    },
  },
  boiler: {
    name: 'Derelict Boiler', fw: 3, fd: 3, category: 'skate', static: true, yields: 'scrap', scrapCapacity: 5,
    height: (u, v) => Math.hypot(u - 1.5 * CELL, v - 1.5 * CELL) < 1.35 ? 2.5 : 0,
    grind: [path([[0.35, 0, 1.05], [0.35, 3 * CELL, 1.05]], 'pipe'), path([[3 * CELL - 0.35, 0, 0.85], [3 * CELL - 0.35, 3 * CELL, 0.85]], 'pipe')],
    build() {
      // Power transformer drum: white shell, cobalt bands, glowing cell ring, cooling fin banks,
      // insulator bushings and a vent stack — all one kit draw.
      const g = new THREE.Group(), K = new Kit();
      K.cyl(1.35, 1.35, 2.5, 0, 1.25, 0, { color: C.white, trim: 'panel', scale: 1, seg: 24 });
      for (const [y, col] of [[0.25, C.slateD], [1.8, C.cobalt], [2.4, C.cobalt]]) K.cyl(1.42, 1.42, 0.14, 0, y, 0, { color: col, seg: 24 });
      K.cyl(1.37, 1.37, 0.08, 0, 1.2, 0, { color: C.cyan, glow: 1.5, seg: 24 });
      K.cyl(1.1, 1.3, 0.1, 0, 2.55, 0, { color: C.slate, seg: 24 });
      // Cooling fin banks on the flanks.
      for (const a of [Math.PI / 2, -Math.PI / 2]) {
        const fins = nextInkId();
        for (let k = 0; k < 7; k++) K.add(new THREE.BoxGeometry(.5, 1.1, .1).translate(1.55, 0, (k - 3) * .22), { color: C.slate, ink: fins, at: [0, 1.05, 0], rot: [0, a, 0] });
      }
      // Insulator bushings + vent stack on top.
      for (const [x, z] of [[-.5, -.35], [0, -.55], [.5, -.35]]) K.add(tiers([[.16, .12], [.1, .08], [.14, .1], [.08, .08], [.12, .1], [.05, .25]], 10), { color: x ? C.cream : C.white, at: [x, 2.6, z] });
      K.cyl(0.23, 0.23, 1.7, 0.6, 3.1, 0.5, { color: C.chrome });
      K.cyl(0.29, 0.29, 0.16, 0.6, 3.95, 0.5, { color: C.coral });
      for (const x of [-1.5 * CELL + 0.35, 1.5 * CELL - 0.35]) for (const z of [-2.2, 2.2]) K.cyl(0.07, 0.07, 0.9, x, 0.45, z, { color: C.slateD, seg: 8 });
      // Control kiosk on the front face.
      K.add(chamferBox(0.85, 0.55, 0.45, .1), { color: C.coral, at: [0, 1.2, -1.45] });
      K.box(0.6, 0.12, 0.03, 0, 1.3, -1.69, { color: C.cyan, glow: 1.5 });
      K.box(0.87, 0.07, 0.47, 0, 1.5, -1.45, { color: C.ink });
      // grind pipes — chrome, slightly proud, with flange collars
      for (const [x, y] of [[-1.5 * CELL + 0.35, 1.05], [1.5 * CELL - 0.35, 0.85]]) {
        K.add(new THREE.CylinderGeometry(0.09, 0.09, 3 * CELL, 10), { color: C.chrome, at: [x, y, 0], rot: [Math.PI / 2, 0, 0] });
        for (const z of [-2.2, 2.2]) K.add(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 10), { color: C.cobalt, at: [x, y, z], rot: [Math.PI / 2, 0, 0] });
      }
      kdrum(K, 1.7, 0.36, 1.4, 1); kdrum(K, 2.05, 0.36, 0.7, 2); kcone(K, -1.8, 1.6);
      kitDone(g, K);
      decal(g, plate('HV-03', C.yellow, INK), 1.0, 0.25, 0, 2.1, 1.43, 0);
      return g;
    },
  },
  loadingDock: {
    name: 'Old Loading Dock', fw: 4, fd: 3, category: 'skate', static: true,
    height: (u, v) => dockH(v),
    grind: [path([[0.08, CELL, 1.2], [0.08, 3 * CELL, 1.2]]), path([[4 * CELL - 0.08, CELL, 1.2], [4 * CELL - 0.08, 3 * CELL, 1.2]]), path([[0.08, 3 * CELL, 1.2], [4 * CELL - 0.08, 3 * CELL, 1.2]])],
    build() {
      const g = new THREE.Group();
      const m = ramp(4 * CELL, 3 * CELL, dockH, 3, 0xffffff);
      uvXZ(m.geometry);
      m.material = M.concrete;
      g.add(m);
      add(g, new THREE.BoxGeometry(4 * CELL, 0.08, 0.12), M.coping, 0, 1.22, 1.5 * CELL);
      add(g, new THREE.BoxGeometry(0.1, 0.08, 2 * CELL), M.coping, -2 * CELL + 0.08, 1.22, CELL);
      add(g, new THREE.BoxGeometry(0.1, 0.08, 2 * CELL), M.coping, 2 * CELL - 0.08, 1.22, CELL);
      add(g, new THREE.BoxGeometry(4 * CELL + 0.02, 0.06, 0.04), M.cyan, 0, 1.12, 1.5 * CELL + 0.02);
      for (let x = -2 * CELL + 0.3; x < 2 * CELL; x += 0.7) add(g, new THREE.BoxGeometry(0.34, 0.12, 0.07), M.hazard, x, 1.02, 1.5 * CELL + 0.02);
      for (const x of [-2.8, 2.8]) {
        add(g, new THREE.BoxGeometry(0.3, 0.6, 0.13), M.ink, x, 0.5, 1.5 * CELL);
        add(g, new THREE.BoxGeometry(0.32, 0.08, 0.15), M.yellow, x, 0.62, 1.5 * CELL);
      }
      pallet(g, -2.4, 0.08, -1.4, 0.2);
      // Dock canopy on two posts over the back third, with an LED strip; bollards at the apron.
      const K = new Kit();
      for (const x of [-2 * CELL + .2, 2 * CELL - .2]) K.add(chamferBox(.22, 4.2, .22, .06), { color: C.cobaltD, at: [x, 3.3, 1.5 * CELL - .2] });
      K.add(chamferBox(4 * CELL + .3, .22, 1.9, .1), { color: C.white, at: [0, 5.45, 1.5 * CELL - .75] });
      K.box(4 * CELL + .32, .14, 1.92, 0, 5.3, 1.5 * CELL - .75, { color: C.coral });
      K.box(4 * CELL - .2, .06, 1.6, 0, 5.24, 1.5 * CELL - .75, { color: C.cream, trim: 'ribs', scale: .5 });
      K.box(4 * CELL - .4, .05, .12, 0, 5.22, 1.5 * CELL - 1.55, { color: C.cyan, glow: 1.5 });
      for (const x of [-2 * CELL + .25, 2 * CELL - .25]) bollard(K, x, -1.5 * CELL + .25);
      kdrum(K, 2.6, 0.36, -1.1, 2);
      kitDone(g, K);
      return g;
    },
  },
  stairs: {
    name: 'Factory Stairs', fw: 2, fd: 4, category: 'skate', static: true,
    height: (u, v) => stairH(v),
    grind: [0.25, 2 * CELL - 0.25].map(u => path([[u, 0, 0.7], [u, 4 * CELL, 2.3]], 'rail')),
    build() {
      const g = new THREE.Group(), step = CELL / 4;
      for (let k = 0; k < 16; k++) {
        add(g, new THREE.BoxGeometry(2 * CELL, (k + 1) * 0.1, step), M.concrete, 0, (k + 1) * 0.05, -2 * CELL + (k + 0.5) * step);
        // Painted nosing strip on every tread edge; colours step through the plaza palette.
        add(g, new THREE.BoxGeometry(2 * CELL - 0.6, 0.012, 0.08), k % 4 === 3 ? M.coral : M.yellow, 0, (k + 1) * 0.1 + 0.006, -2 * CELL + k * step + 0.05);
      }
      for (const x of [-CELL + 0.25, CELL - 0.25]) {
        for (const v of [0.2, 4, 7.8]) {
          const y = Math.min(1.6, Math.ceil(v / (CELL / 4)) * 0.1);   // visual tread top (posts stand on the treads)
          add(g, new THREE.CylinderGeometry(0.04, 0.04, 0.72, 8), M.cobaltD, x, y + 0.36, v - 2 * CELL);
        }
        const A = new THREE.Vector3(x, 0.7, -2 * CELL);
        const B = new THREE.Vector3(x, 2.3, 2 * CELL);
        const len = A.distanceTo(B);
        const geo = new THREE.CylinderGeometry(0.05, 0.05, len, 8);
        geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
        geo.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
        const rail = new THREE.Mesh(geo, M.coping);
        rail.castShadow = rail.receiveShadow = true;
        g.add(rail);
      }
      return g;
    },
  },
  scrapPile: {
    name: 'Scrap Heap', fw: 2, fd: 2, category: 'skate', static: true, yields: 'scrap', scrapCapacity: 3,
    height: (u, v) => inBox(u, v, 2 * CELL, 2 * CELL, 0.4) ? 0.45 : 0,
    grind: [path([[0.05, CELL, 0.8], [2 * CELL - 0.05, CELL, 0.8]], 'rail')],
    build() {
      // Recycling stack of painted panels behind a striped barrier rail.
      const g = new THREE.Group(), K = new Kit(), cols = [C.cobalt, C.white, C.coral, C.slate, C.yellow, C.mint];
      for (let k = 0; k < 12; k++) {
        K.add(new THREE.BoxGeometry(0.65 + k % 3 * 0.2, 0.2, 0.7), { color: cols[k % cols.length], trim: k % 4 === 0 ? 'panel' : 0, scale: .5,
          at: [((k * 13) % 7 - 3) * 0.38, 0.18 + k % 3 * 0.1, ((k * 17) % 7 - 3) * 0.38], rot: [k % 3 * 0.12, k * 1.7, k % 2 * 0.16] });
      }
      K.box(2 * CELL - 0.2, 0.12, 0.16, 0, 0.82, 0, { color: C.chrome });
      for (const x of [-1.5, 1.5]) {
        K.box(0.2, 0.7, 0.22, x, 0.35, 0, { color: C.coral, trim: 'hazard', scale: .5 });
        K.box(0.26, 0.06, 0.28, x, 0.03, 0, { color: C.ink });
      }
      kcone(K, 0.9, 0.7); kcone(K, -0.8, -0.6); kdrum(K, 0.2, 0.36, -1.1, 0);
      kitDone(g, K);
      return g;
    },
  },
  dumpster: {
    name: 'Rusty Dumpster', fw: 1, fd: 2, category: 'skate', static: true,
    height: (u, v) => inBox(u, v, CELL, 2 * CELL, 0.15) ? 1.1 : 0,
    grind: [0.15, CELL - 0.15].map(u => path([[u, 0.15, 1.1], [u, 2 * CELL - 0.15, 1.1]])),
    build() {
      // Harbour-blue street bin with a white racing stripe and slate lid.
      const g = new THREE.Group(), K = new Kit();
      K.add(chamferBox(CELL - 0.3, 1, 2 * CELL - 0.3, .1), { color: C.cobalt, trim: 'ribs', scale: .5, at: [0, 0.6, 0] });
      for (const x of [-CELL / 2 + 0.13, CELL / 2 - 0.13]) K.box(0.05, 0.14, 2 * CELL - 0.4, x, 0.86, 0, { color: C.white });
      // Hinged lid with a slanted front lip, chrome grind edges and fork pockets.
      K.add(chamferBox(CELL - 0.2, 0.08, 2 * CELL - 0.2, .06), { color: C.slateD, at: [0, 1.08, 0] });
      for (const x of [-CELL / 2 + 0.15, CELL / 2 - 0.15]) K.box(0.08, 0.06, 2 * CELL - 0.35, x, 1.12, 0, { color: C.chrome });
      for (const z of [-.8, .8]) K.box(CELL - 0.26, .16, .3, 0, .3, z, { color: C.ink });
      for (const z of [-1.5, 1.5]) for (const x of [-.3, .3]) K.add(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 12), { color: C.ink, at: [x, 0.14, z], rot: [0, 0, Math.PI / 2] });
      kitDone(g, K);
      decal(g, graffitiTag('EAT', { color: C.yellow, seed: 7 }), 1.1, 0.5, CELL / 2 - 0.14, 0.55, 0, Math.PI / 2);
      return g;
    },
  },
  // Retired from MAP.statics (looked like a collectible Scrap Heap). Kept registered so any stray reference still resolves.
  rubble: {
    name: 'Concrete Debris', fw: 2, fd: 2, category: 'skate', static: true,
    height: (u, v) => Math.max(0, 0.85 * (1 - Math.max(Math.abs(u - CELL), Math.abs(v - CELL)) / (CELL * 0.85))),
    grind: [],
    build() {
      // Plaza work-zone: clean concrete blocks, painted barriers and cones.
      const g = new THREE.Group(), K = new Kit();
      for (let k = 0; k < 7; k++) {
        const o = { at: [Math.sin(k * 5) * 0.85, 0.2 + (k === 0 ? 0.25 : 0), Math.cos(k * 5) * 0.85], rot: [0, k * 1.3, 0] };
        if (k % 3 === 1) K.add(chamferBox(0.8, 0.35 + k % 3 * 0.12, 0.8, .08), { ...o, color: C.coral, trim: 'hazard', scale: .5 });
        else K.add(chamferBox(0.8, 0.35 + k % 3 * 0.12, 0.8, .1), { ...o, color: k % 2 ? C.grey : C.cream, trim: 'tiles', scale: 1 });
      }
      K.add(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 8), { color: C.slateD, at: [0, 0.5, 0], rot: [Math.PI / 2, 0, 0] });
      K.add(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 8), { color: C.coral, at: [0.4, 0.35, 0.2], rot: [0.4, 0.6, 0] });
      kcone(K, 1.1, 0.3); bollard(K, -1.6, -1.6, .7); bollard(K, 1.6, -1.6, .7);
      kitDone(g, K);
      return g;
    },
  },
};

export const PROP_PIECES = { ...BASE_PROPS, ...LANDMARK_PIECES };
