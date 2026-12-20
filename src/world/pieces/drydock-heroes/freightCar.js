import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox, prism } from '../geometry.js';

const hw = CELL, hd = 5 * CELL;
const roof = 3, shoulder = 1.75, run = 9.5, step = 1.1, sillRun = 9;
const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', ink = '#141d30';
const steel = '#c8d7e2', slate = '#7488ad', shadow = '#4a5878';
const coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';
const sides = [-1, 1];

function height(u, v) {
  const x = Math.abs(u - hw), z = Math.abs(v - hd);
  if (x <= shoulder && z <= run) return roof;
  return x <= hw && z <= sillRun ? step : 0;
}

function lane(x, halfLength, y, kind) {
  return { kind, pts: [[hw + x, hd - halfLength, y], [hw + x, hd + halfLength, y]] };
}
const grind = [
  ...sides.map(s => lane(s * 1.5, run, roof + .1, 'rail')),
  ...sides.map(s => lane(s * hw, sillRun, step, 'ledge')),
];

function shell(k, w, h, d, x, y, z, cut, color) {
  k.add(chamferBox(w, h, d, cut), { at: [x, y, z], color });
}

function runningGear(k) {
  shell(k, 3.36, .55, 18.9, 0, .805, 0, .37, navy);
  shell(k, 2.8, .26, 14, 0, .5, 0, .22, ink);
  for (const s of sides) {
    const x = s * 1.26;
    k.box(.46, .004, 20, x, .002, 0, { color: shadow });
    k.box(.23, .004, 20, x, .004, 0, { color: steel });
    for (const z of [-6, 6]) {
      shell(k, 1.13, .5, 3.38, x, .47, z, .27, ink);
      shell(k, 1.18, .12, 3.14, x, .23, z, .22, shadow);
      k.add(chamferBox(1.09, .06, 2.94, .2), { at: [x, .16, z], color: cyan, glow: 1.5 });
      // Split induction packs with exposed luminous windings and clamp shoes.
      for (const end of sides) {
        const center = z + end * .77;
        k.box(.14, .41, 1.42, s * 1.83, .49, center, { color: shadow });
        k.box(.08, .31, 1.28, s * 1.89, .49, center, { color: ink });
        for (let i = -3; i <= 3; i++) {
          k.box(.085, .23, .092, s * 1.92, .49, center + i * .164,
            { color: cyan, glow: 2, rot: [end * .24, 0, 0] });
        }
        k.box(.22, .5, .15, s * 1.83, .5, z + end * 1.5, { color: slate });
      }
      k.box(.24, .56, .21, s * 1.83, .51, z, { color: navy });
      k.box(.03, .19, .13, s * 1.95, .49, z, { color: amber });
    }
    for (let z = -8; z <= 8; z += 2) {
      k.box(.38, .28, .15, s * 1.76, .83, z, { color: shadow });
    }
    k.box(.34, .2, 18, s * 1.8, .92, 0, { color: navy });
    k.box(.035, .055, 18, s * 1.965, .939, 0, { color: amber });
    k.box(.36, .08, 2 * sillRun, s * (hw - .18), step - .04, 0, { color: steel, trim: 'tread' });
  }
}

function flank(k, s) {
  // The leaves slide behind the thicker, chamfered end armour.
  for (const e of sides) {
    shell(k, .32, 1.76, 5.24, s * 1.585, 1.96, e * 5.82, .11, cream);
    k.box(.04, .24, 5.02, s * 1.73, 1.27, e * 5.82, { color: coral });
    k.box(.04, .38, 3.48, s * 1.73, 2.36, e * 5.45, { color: navy });
    k.box(.04, .61, .78, s * 1.73, 2.28, e * 7.77, { color: shadow, trim: 'louver' });
    for (let i = 0; i < 5; i++) {
      k.box(.05, .48, .115, s * 1.725, 1.77, e * (3.95 + i * .66), { color: white });
    }
    k.box(.15, 1.71, 3.09, s * 1.595, 1.965, e * 1.59, { color: coral });
    k.box(.07, 1.81, .14, s * 1.69, 1.985, e * 3.15, { color: shadow });
    k.box(.055, 1.68, .075, s * 1.68, 1.96, e * .12, { color: navy });
    for (let i = 0; i < 4; i++) {
      k.box(.04, 1.36, .12, s * 1.67, 1.98, e * (1.83 + i * .34), { color: '#c44229' });
    }
    // Mirrored amber arrows point at the centre latch.
    k.box(.04, .84, 1.06, s * 1.67, 1.98, e * 1.03, { color: navy });
    for (const dir of sides) for (const offset of [.8, 1.18]) {
      k.box(.035, .42, .165, s * 1.697, 1.98 + dir * .165, e * offset,
        { color: amber, rot: [dir * e * .66, 0, 0] });
    }
    k.box(.08, .45, .09, s * 1.693, 1.95, e * .28, { color: steel });
    k.box(.05, .1, 2.59, s * 1.68, 1.23, e * 1.58, { color: amber, trim: 'hazard' });
  }
  k.box(.1, .115, 6.4, s * 1.68, 2.79, 0, { color: steel });
}

// Wrap the cab bands around quarter-circle corners. Pull back the top of
// the windscreen while keeping the joint against the freight body fixed.
function cabBand(k, y, h, w, front, color, rake = 0) {
  const r = .91, shape = new THREE.Shape();
  shape.moveTo(-w, -8.37);
  shape.lineTo(w, -8.37);
  for (const s of [1, -1]) for (let i = 0; i <= 5; i++) {
    const a = (s === 1 ? i : 5 - i) * Math.PI / 10;
    shape.lineTo(s * (w - r + r * Math.cos(a)), -front + r * (1 - Math.sin(a)));
  }
  const geo = prism(shape, h);
  if (rake) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0 && p.getZ(i) > 8.4) p.setZ(i, p.getZ(i) - rake);
    }
    geo.computeVertexNormals();
  }
  k.add(geo, { color, at: [0, y + h / 2, 0] });
}

function ends(k) {
  cabBand(k, .78, .37, 1.69, 9.84, navy);
  cabBand(k, 1.15, .69, 1.74, 9.94, cream);
  cabBand(k, 1.84, .12, 1.75, 9.95, coral);
  cabBand(k, 1.96, .58, 1.72, 9.92, ink, .38);
  cabBand(k, 2.54, .32, 1.74, 9.56, white);
  for (const s of sides) {
    k.box(.72, .38, .025, s * .402, 2.25, 9.735, { color: '#35516b', rot: [-.58, 0, 0] });
    k.box(.78, .29, .06, s * .45, 1.55, 9.955, { color: navy });
    k.box(.61, .115, .03, s * .44, 1.56, 9.985, { color: '#fff1bf', glow: 2.5 });
    k.box(.075, .115, .03, s * .785, 1.56, 9.985, { color: amber, glow: 2 });
  }
  shell(k, 3.46, 1.79, 1.12, 0, 1.975, -8.91, .17, cream);
  k.box(2.45, 1.25, .08, 0, 2, -9.45, { color: shadow, trim: 'grille' });
  shell(k, 3.36, .47, .59, 0, .99, -9.42, .14, navy);
  for (const s of sides) {
    k.box(.81, .24, .08, s * 1.03, 1.01, -9.73, { color: amber, trim: 'hazard' });
    k.box(.18, .54, .08, s * 1.39, 2.28, -9.47, { color: coral, glow: 1.5 });
  }
  k.box(.56, .46, .32, 0, .91, -9.76, { color: ink });
  shell(k, .88, .32, .23, 0, .91, -9.885, .08, slate);
  k.box(.47, .18, .04, 0, .91, -9.98, { color: ink });
}

function deck(k) {
  k.box(2 * shoulder, .1, 2 * run, 0, roof - .11, 0, { color: white });
  for (const s of sides) {
    k.box(.46, .06, 2 * run, s * 1.52, roof - .03, 0, { color: white });
  }
  // Write absolute panel edges so neighbouring strips share identical float32 vertices.
  function strip(start, end, options) {
    const panel = new THREE.BoxGeometry(2.58, .06, 1);
    const p = panel.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) < 0 ? start : end);
    k.add(panel, { ...options, at: [0, roof - .03, 0] });
  }
  let start = -run;
  for (let i = -4; i <= 4; i++) {
    const end = i === 4 ? run : (i + .5) * 2.1 - .01;
    strip(start, end, { color: steel, trim: 'corrugated', scale: 2 });
    if (end < run) strip(end, end + .02, { color: shadow });
    start = end + .02;
  }
  for (const { kind, pts } of grind) {
    if (kind !== 'rail') continue;
    const [[u, v, y], [, end]] = pts, x = u - hw;
    k.box(.23, .04, end - v, x, roof + .02, 0, { color: navy });
    k.cyl(.08, .08, end - v, x, y, 0, { color: steel, rot: [Math.PI / 2, 0, 0], seg: 12 });
  }
}

let lettering;
function stencil() {
  if (lettering) return lettering;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = white; ctx.fillRect(0, 0, 1024, 96);
  ctx.fillStyle = navy; ctx.font = 'bold 72px monospace'; ctx.textBaseline = 'middle';
  ctx.textAlign = 'center'; ctx.fillText('DRYDOCK FREIGHT // CAR 01', 512, 51, 980);
  ctx.fillStyle = white; ctx.fillRect(0, 48, 1024, 3);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  lettering = toon(0xffffff, { map, grime: 0, wear: 0 });
  return lettering;
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'Mag-Freight Car';
  runningGear(k);
  k.box(3.12, 1.78, 16.82, 0, 1.96, 0, { color: ink });
  for (const s of sides) flank(k, s);
  ends(k);
  deck(k);
  // Geometry-only consumers can build the same batches without canvas textures.
  const headless = typeof document === 'undefined';
  group.add(k.mesh(headless ? toon(0xffffff, { kit: true }) : undefined));
  const plates = [];
  for (const s of sides) for (const e of sides) {
    plates.push(new THREE.PlaneGeometry(3.36, .31)
      .rotateY(s * Math.PI / 2).translate(s * 1.753, 2.36, e * 5.45));
  }
  const signs = new THREE.Mesh(mergeGeometries(plates), headless ? toon(white) : stencil());
  plates.forEach(p => p.dispose());
  signs.userData.noOutline = true;
  group.add(signs);
  return group;
}

export const FREIGHT_CAR = {
  freightCar: {
    name: 'Mag-Freight Car', fw: 2, fd: 10, category: 'prop', static: true, color: cream,
    blurb: 'Stationary futuristic mag-freight train car with twin 19 m roof running-board grinds and lower platform side sills.',
    height, grind, build,
  },
};
