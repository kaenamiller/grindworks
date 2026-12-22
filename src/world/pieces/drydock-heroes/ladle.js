import * as THREE from 'three';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox, extrude } from '../geometry.js';

const W = 16, D = 20, deck = 1.6, rise = 3.1, flat = 2.5;
const lip = W / 2 - deck, run = lip - flat, pipe = .065;
// Tangent circles like the Caisson. The steel crown ends exactly at deck height.
const R = (run ** 2 + rise ** 2) / (2 * rise) - pipe;
const angle = Math.asin(run / (R + pipe)), tangent = R * Math.sin(angle);
const sides = [-1, 1];
const navy = '#25314a', edge = '#50617d', dark = '#121e31', gold = '#ffb524';
const cream = '#ebd8b5', steel = '#bdd1df', amber = '#ff7819';

export function ladleH(u, v) {
  const t = Math.abs(u - W / 2) - flat;
  if (t <= 0) return 0;
  if (t >= run) return rise;
  if (t > tangent) return rise - pipe + Math.sqrt(pipe ** 2 - (run - t) ** 2);
  return R - Math.sqrt(R ** 2 - t ** 2);
}

// Sample by angle for uniform chord error even at the steepest part of the wall.
const arc = Array.from({ length: 65 }, (_, i) => flat + R * Math.sin(i * angle / 64));
const crown = Array.from({ length: 13 }, (_, i) => lip - pipe * Math.sin((12 - i) * angle / 12));
export function ridingSurface() {
  const pos = [], uv = [], indices = [], normals = [];
  const half = [...arc, ...crown.slice(1), W / 2];
  const xs = [...half.slice().reverse().map(x => -x), ...half];
  let distance = 0, lastY = rise;
  for (const [i, x] of xs.entries()) {
    const y = ladleH(x + W / 2);
    if (i) distance += Math.hypot(x - xs[i - 1], y - lastY);
    lastY = y;
    const t = Math.abs(x) - flat;
    const a = t <= tangent + 1e-8 ? Math.asin(t / R) : Math.asin(Math.max(0, (lip - Math.abs(x)) / pipe));
    for (const s of sides) {
      pos.push(x, Math.max(.004, y), s * D / 2);
      normals.push(-Math.sign(x) * Math.sin(a), Math.cos(a), 0);
      uv.push(distance, (1 + s) / 2);
    }
    const n = 2 * i;
    if (i) indices.push(n - 2, n - 1, n, n, n - 1, n + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv.map((v, i) => i % 2 ? v : v / distance), 2));
  geo.setIndex(indices);
  return geo;
}

function canvas(w, h, draw) {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  draw(el.getContext('2d'), w, h);
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// Paint in developed surface coordinates so the guide chevrons wrap around the bends.
function paint(c, w, h) {
  const half = deck + angle * (R + pipe) + flat;
  c.translate(w / 2, 0);
  c.scale(w / (2 * half), h / D);
  c.fillStyle = '#f3e2bf';
  c.fillRect(-half, 0, half * 2, D);
  const end = half - deck;
  for (const s of sides) {
    c.save();
    c.scale(s, 1);
    c.fillStyle = '#d45a39';
    for (const v of [.24, .45, 19.48, 19.69]) c.fillRect(0, v, end, .07);
    for (const v of [5, 15]) {
      c.fillStyle = '#ed704c';
      c.fillRect(0, v - .5, end, 1);
      for (const d of [-1, 1]) c.fillRect(0, v + d * .66 - .06, end, .12);
      c.fillStyle = '#e89d2c';
      c.fillRect(2.5, v - .5, 2.25, 1);
      for (const x of [2.3, 4.6, 5.1, 5.6]) {
        c.beginPath();
        c.moveTo(x - .35, v - .51); c.lineTo(x, v); c.lineTo(x - .35, v + .51);
        c.lineWidth = .14; c.strokeStyle = '#f6e6ca'; c.stroke();
      }
    }
    c.fillStyle = '#83685355';
    for (let z = 2; z < D; z += 2) c.fillRect(0, z, half, .013);
    for (const x of [flat, 5.15, end + .22]) c.fillRect(x, 0, .012, D);
    c.fillStyle = '#edab2a'; c.fillRect(half - .32, 0, .1, D);
    // A polished reveal continues the round steel crown into the deck.
    c.fillStyle = edge; c.fillRect(end, 0, .08, D);
    c.fillStyle = steel; c.fillRect(end, 0, .054, D);
    const width = pipe * angle;
    const shine = c.createLinearGradient(end - width, 0, end, 0);
    for (const [i, color] of [[0, dark], [.32, edge], [.58, '#ffffff'], [.87, steel], [1, navy]]) shine.addColorStop(i, color);
    c.fillStyle = shine; c.fillRect(end - width, 0, width, D);
    c.restore();
  }
}

function lettering(c, w, h) {
  c.fillStyle = '#19243a'; c.fillRect(0, 0, w, h);
  c.strokeStyle = '#efb34e'; c.lineWidth = 6; c.strokeRect(12, 12, w - 24, h - 24);
  c.fillStyle = '#fff1cb';
  c.font = '900 200px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('THE LADLE // BAY 07', w / 2, h * .54, w - 120);
}

function beam(k, a, b, width, depth, color = navy) {
  const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const geo = new THREE.BoxGeometry(width, dir.length(), depth);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  k.add(geo, { at: a.map((n, i) => (n + b[i]) / 2), color });
}

const ribs = [-9.55, -4.8, 0, 4.8, 9.55];
const tower = 9.65, spread = 4.8, base = .85, bridge = 11;
const legZ = y => spread - (spread - .77) * (y - base) / (bridge - base);
const railRuns = [[-9.95, 6.65], [7.55, 9.95]];
function collisions() {
  const boxes = [];
  function box(x, z, w, d, top, bottom = 0) {
    const u = x + W / 2, v = z + D / 2;
    boxes.push({ u0: u - w / 2, u1: u + w / 2, v0: v - d / 2, v1: v + d / 2, top, bottom });
  }
  for (const s of sides) {
    for (const [a, b] of railRuns) box(s * 7.91, (a + b) / 2, .12, b - a, rise + .96, rise);
    box(s * 8.13, 7.1, .37, .98, rise + .96);
    for (const d of sides) {
      box(s * tower, d * spread, 1.65, 1.65, base);
      for (let i = 0; i < 10; i++) {
        const y = base + (bridge - base) * i / 10, top = y + (bridge - base) / 10;
        box(s * tower, d * legZ((y + top) / 2), .72, .72 + legZ(y) - legZ(top), top, y);
      }
    }
  }
  return boxes;
}

function railing(k, x, y, a, b) {
  const n = Math.ceil((b - a) / 1.85);
  for (let i = 0; i <= n; i++) {
    const z = a + i * (b - a) / n;
    k.box(.13, .14, .14, x, y + .07, z, { color: navy });
    k.box(.065, .94, .065, x, y + .47, z, { color: gold });
  }
  for (const h of [.46, .93]) k.box(.07, .065, b - a + .07, x, y + h, (a + b) / 2, { color: gold });
}

function cradle(k, s) {
  // The hollow shell meets grade where the outside arc intersects the floor.
  const outer = R + .31;
  const point = (r, a) => [s * (flat + r * Math.sin(a)), R - r * Math.cos(a)];
  const band = (r, lo, hi, n) => Array.from({ length: n + 1 }, (_, i) => point(r, lo + (hi - lo) * i / n));
  function section(points, depth, z, style, openTop = false) {
    const shape = new THREE.Shape(points.map(p => new THREE.Vector2(...p)));
    const geo = extrude(shape, depth);
    if (openTop) {
      // Keep the end caps and underside. The riding surface supplies the only top faces.
      const normal = geo.attributes.normal, indices = [];
      for (let i = 0; i < normal.count; i += 3) {
        if (normal.getY(i) <= 0) indices.push(i, i + 1, i + 2);
      }
      geo.setIndex(indices);
    }
    k.add(geo, { ...style, at: [0, 0, z] });
  }
  const underside = rise - .28;
  const low = r => Math.acos(R / r), high = r => Math.acos((R - underside) / r);
  const inner = [...arc, ...crown.slice(1)].map(x => [x * s, Math.max(.004, ladleH(x + 8))]);
  section([...inner, [8 * s, rise], [8 * s, underside], ...band(outer, high(outer), low(outer), 32)], D, 0, { color: cream }, true);
  k.box(1.34, .13, D, s * 7.3, underside - .065, 0, { color: navy });
  for (const d of sides) {
    k.cyl(pipe, pipe, .016, s * lip, rise - pipe, d * 10, { color: steel, rot: [Math.PI / 2, 0, 0] });
  }
  for (const z of ribs) {
    function arch(r0, r1, depth, color) {
      section([...band(r0, low(r0), high(r0), 16), ...band(r1, high(r1), low(r1), 16)], depth, z, { color });
    }
    arch(outer - .025, outer + .06, .68, navy);
    arch(outer + .05, outer + .5, .46, edge);
    arch(outer + .49, outer + .57, .7, navy);
    for (const d of sides) for (let i = 0; i < 3; i++) {
      const a = .62 + i * .19;
      for (const lit of [false, true]) {
        const r = outer + .275, t = lit ? .046 : .09, pad = lit ? .023 : 0;
        section([...band(r - t, a + pad, a + .165 - pad, 4), ...band(r + t, a + .165 - pad, a + pad, 4)],
          .036, z + d * (lit ? .272 : .24), { color: lit ? amber : dark, glow: lit ? 1.8 : 0 });
      }
    }
    // Vent slots on the outward-facing flange, visible from the service lane.
    for (const a of [.78, .98, 1.19]) {
      const [x, y] = point(outer + .575, a);
      k.box(.037, .56, .2, x, y, z, { color: amber, glow: 1.6, rot: [0, 0, s * (a - Math.PI / 2)] });
    }
    const x = s * 6.55;
    k.add(chamferBox(1.44, .44, .9, .095), { at: [x, .22, z], color: cream });
    k.box(.055, .32, .72, s * 7.27, .215, z, { color: gold, trim: 'hazard' });
    for (const d of sides) k.box(1.22, .3, .035, x, .215, z + d * .45, { color: gold, trim: 'hazard' });
    k.box(.83, .1, .71, x, .49, z, { color: navy });
    beam(k, [x, .5, z], [s * 6.4, 1.45, z], .44, .42);
    if (z < 9) {
      k.box(.17, .26, 2.46, s * 7.63, 2.57, z + 2.38, { color: dark });
      for (let i = -6; i <= 6; i++) k.box(.04, .16, .1, s * 7.72, 2.57, z + 2.38 + i * .175, { color: amber, glow: 1.8 });
    }
  }
  for (const [a, b] of railRuns) railing(k, s * 7.91, rise, a, b);
  for (const d of sides) {
    const z = 7.1 + d * .45;
    k.box(.08, rise + .93, .08, s * 8.25, (rise + .93) / 2, z, { color: gold });
    for (const y of [rise - .13, rise + .93]) k.box(.4, .08, .08, s * 8.09, y, z, { color: gold });
  }
  for (let i = 1; i <= 10; i++) k.box(.06, .06, .9, s * 8.25, i * .3, 7.1, { color: navy });
}

function frame(k, s) {
  const x = s * tower;
  for (const d of sides) {
    const z = d * spread;
    k.add(chamferBox(1.65, base, 1.65, .23), { color: cream, at: [x, base / 2, z] });
    k.box(1.02, .15, 1.1, x, base + .075, z, { color: dark });
    for (const f of sides) {
      beam(k, [x + f * .31, base, z], [x + f * .31, bridge, d * .77], .11, .74);
    }
    beam(k, [x, base, z], [x, bridge, d * .77], .53, .44, edge);
    for (const f of sides) {
      k.cyl(.071, .071, .09, x + f * .41, base + .17, z + d * .43, { color: steel, seg: 6 });
    }
  }
  const levels = [4.6, 8.1, 10.84];
  for (const [i, y] of levels.entries()) {
    k.box(.46, .26, legZ(y) * 2, x, y, 0, { color: navy });
    if (!i) continue;
    const lo = levels[i - 1];
    for (const d of sides) beam(k, [x + d * .1, lo, d * legZ(lo)], [x + d * .1, y, -d * legZ(y)], .19, .19, edge);
    const crossY = lo + (y - lo) * legZ(lo) / (legZ(lo) + legZ(y));
    k.cyl(.33, .33, .53, x, crossY, 0, { color: navy, seg: 8, rot: [0, 0, Math.PI / 2] });
  }
  k.box(1.15, .48, 2.46, x, bridge - .23, 0, { color: navy, trim: 'panel' });
}

function machinery(k, s) {
  const x = s * 7, y = 13.16;
  k.box(3.85, .22, 1.52, x, 12.58, 0, { color: edge });
  function drum(offset, radius, length, color, glow = 0) {
    k.cyl(radius, radius, length, x + offset, y, 0, { color, glow, rot: [0, 0, Math.PI / 2], seg: 20 });
  }
  drum(0, .56, 2.7, dark);
  for (let i = -5; i <= 5; i++) drum(i * .215, .584, .143, '#27ddef', 1.3);
  for (const d of sides) {
    drum(d * 1.28, .79, .19, navy);
    drum(d * 1.41, .68, .09, edge);
    drum(d * 1.6, .33, .48, steel);
    k.box(.29, .62, .87, x + d * 1.64, 12.96, 0, { color: navy });
  }
  const hook = s * 4.05;
  for (const d of sides) k.box(.048, 1.22, .048, hook + d * .19, 10.41, 0, { color: dark });
  k.add(chamferBox(.68, .74, .46, .1), { at: [hook, 9.62, 0], color: navy });
  for (const d of sides) k.box(.48, .56, .05, hook, 9.62, d * .24, { color: gold, trim: 'hazard' });
  k.box(.12, .32, .12, hook, 9.14, 0, { color: dark });
  k.add(new THREE.TorusGeometry(.18, .058, 6, 14, Math.PI * 1.55), { color: navy, at: [hook, 8.91, 0], rot: [0, 0, Math.PI / 2] });
  const bx = s * 4.28;
  k.box(.34, .18, 2.74, bx, 13.82, 0, { color: edge });
  k.cyl(.23, .29, 1.55, bx, 13.245, 0, { color: dark });
  k.cyl(.14, .2, .43, bx, 14.23, 0, { color: amber, glow: 2 });
  k.cyl(.14, .18, .06, bx, 14.47, 0, { color: gold });
}

function gantry(k) {
  k.box(21.2, 1.29, 2.16, 0, 11.73, 0, { color: edge, trim: 'panel' });
  for (const y of [11.09, 12.39]) k.box(21.4, .18, 2.62, 0, y, 0, { color: navy });
  for (const d of sides) k.box(.17, 1.24, 2.3, d * 10.44, 11.74, 0, { color: navy });
  for (const s of sides) {
    frame(k, s);
    machinery(k, s);
    for (let i = 0; i < 20; i++) {
      const x = (i - 10) * 1.05;
      beam(k, [x, i % 2 ? 12.32 : 11.17, s * 1.14], [x + 1.05, i % 2 ? 11.17 : 12.32, s * 1.14], .13, .15);
    }
    for (const y of [12.86, 13.24]) k.box(21.1, .058, .058, 0, y, s * 1.18, { color: gold });
    for (let i = -8; i <= 8; i++) k.box(.063, .8, .063, 1.31 * i, 12.86, s * 1.18, { color: gold });
    k.box(8.84, 1.7, .22, 0, 13.04, s * 1.37, { color: dark });
    for (const d of sides) {
      k.box(.13, 1.74, .27, d * 4.39, 13.04, s * 1.37, { color: edge });
      k.box(.16, 1.4, .38, d * 3.94, 13.1, s * 1.12, { color: navy });
    }
  }
}

let concrete, sign;
function buildLadle() {
  const g = new THREE.Group(), k = new Kit();
  concrete ??= toon(0xffffff, { map: canvas(2048, 2048, paint), grime: .1 });
  const skin = new THREE.Mesh(ridingSurface(), concrete);
  skin.name = 'Ladle smooth interior';
  skin.userData.ladleInterior = true;
  skin.receiveShadow = true;
  g.add(skin);
  sign ??= new THREE.MeshBasicMaterial({ map: canvas(1536, 256, lettering) });
  for (const s of sides) {
    cradle(k, s);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.58), sign);
    face.position.set(0, 13.04, s * 1.49);
    if (s < 0) face.rotation.y = Math.PI;
    g.add(face);
  }
  gantry(k);
  g.add(k.mesh());
  return g;
}

export const ladle = {
  name: 'The Ladle', fw: 8, fd: 10, category: 'skate', static: true,
  vert: true, ramp: true, wallride: true, vertLip: rise,
  blurb: 'Foundry half-pipe with twin steel lips under the Bay 07 crane.',
  height: ladleH,
  grind: [deck, W - deck].map(u => ({ kind: 'coping', pts: [[u, 0, rise], [u, D, rise]] })),
  solids: collisions(),
  build: buildLadle,
};
