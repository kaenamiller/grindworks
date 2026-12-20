// Vertical Skyway Drydock • harbor traffic annunciator. Build coordinates use centred X and footprint V.
import * as THREE from 'three';
import { Kit, chamferBox, iBeam } from '../geometry.js';

const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const shadow = '#4a5878', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';
const width = 10, depth = 4, sill = .85, crest = 4.6;
const sillV = 1.5, crestV = 2, backV = 2.6;
const tilt = Math.atan2(crestV - sillV, crest - sill);
const faceV = y => sillV + (y - sill) * Math.tan(tilt);

function height(u, v) {
  if (u < 0 || u > width || v < 0 || v > backV) return 0;
  if (v <= sillV) return sill * v / sillV;
  if (v < crestV) return sill + (crest - sill) * (v - sillV) / (crestV - sillV);
  return crest;
}

const grind = [
  { kind: 'coping', pts: [[.4, sillV, sill], [9.6, sillV, sill]] },
  { kind: 'coping', pts: [[.4, 1.75, 4.65], [9.6, 1.75, 4.65]] },
];

// Extrude the actual ride profile across the width, keeping each break a hard planar edge.
function slab(k, profile, color) {
  const outline = new THREE.Shape(profile.map(([v, y]) => new THREE.Vector2(-v, y)));
  const geo = new THREE.ExtrudeGeometry(outline, { depth: width, bevelEnabled: false });
  k.add(geo.rotateY(Math.PI / 2).translate(-width / 2, 0, 0), { color });
}

function beam(k, a, b, w, d, color) {
  const start = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(start);
  const geo = new THREE.BoxGeometry(w, dir.length(), d);
  const mid = start.addScaledVector(dir, .5);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  k.add(geo.translate(mid.x, mid.y, mid.z), { color });
}

function armature(k) {
  // Splayed legs nest under the cantilever. Each pair pins into a double shear head.
  for (const x of [-2.65, 2.65]) {
    for (const side of [-1, 1]) {
      const foot = x + side * .92;
      k.add(chamferBox(.94, .32, .74, .15), { at: [foot, .16, 3.58], color: cream });
      k.box(.65, .09, .5, foot, .365, 3.58, { color: shadow });
      beam(k, [foot, .4, 3.58], [x + side * .13, 3.48, 2.97], .36, .35, navy);
      beam(k, [foot, .4, 3.66], [x + side * .62, 1.49, 3.46], .41, .37, cream);
      for (const dx of [-.34, .34]) k.cyl(.055, .055, .06, foot + dx, .35, 3.79, { color: slate, seg: 6 });
    }
    k.box(1.34, .18, .3, x, 1.43, 3.38, { color: coral });
    k.cyl(.23, .23, .65, x, 3.46, 3.04, { rot: [Math.PI / 2, 0, 0], color: slate, seg: 12 });
    k.cyl(.12, .12, .05, x, 3.46, 3.39, { rot: [Math.PI / 2, 0, 0], color: amber, seg: 8 });
  }
  for (const [y, v] of [[3.45, 3.02], [4.44, 2.69]]) {
    k.add(iBeam(9.76, .2, .2, .045).rotateY(Math.PI / 2), { at: [0, y, v], color: navy });
  }
  for (let i = 0; i < 8; i++) {
    const x = -4.8 + i * 1.2;
    beam(k, [x, 3.45, 3.02], [x + .6, 4.44, 2.69], .10, .10, slate);
    beam(k, [x + .6, 4.44, 2.69], [x + 1.2, 3.45, 3.02], .10, .10, white);
    beam(k, [x, 3.45, 3.02], [x, 4.44, 2.5], .10, .10, shadow);
    k.box(1.12, 1.76, .035, x + .6, 2.34, backV + .018, { color: shadow, trim: 'panel' });
    k.box(.81, .24, .045, x + .6, 2.96, backV + .045, { color: navy, trim: 'louver' });
  }

  // Open steel grate with paired stringers, an amber toe board and a two-course guardrail.
  for (const v of [2.76, 3.07, 3.39, 3.70]) k.box(9.6, .11, .056, 0, 1.32, v, { color: navy });
  for (let i = 0; i < 60; i++) k.box(.056, .052, .99, -4.72 + .16*i, 1.4, 3.23, { color: slate });
  k.box(9.6, .12, .04, 0, 1.46, 3.72, { color: amber });
  for (let x = -4.8; x <= 4.81; x += 1.6) {
    k.box(.056, .89, .056, x, 1.85, 3.72, { color: shadow });
    beam(k, [x, .78, 2.57], [x, 1.32, 3.7], .09, .09, navy);
  }
  for (const y of [1.88, 2.31]) k.box(9.66, .052, .052, 0, y, 3.72, { color: y > 2 ? amber : slate });
}

function trim(k) {
  function bezel(x, y, w, h, color, glow = 0) {
    k.box(w, h, .036, x, y, faceV(y) - (color === coral ? .027 : .02), { color, glow, rot: [tilt, 0, 0] });
  }
  for (const side of [-1, 1]) {
    bezel(side * 4.83, 2.72, .32, 3.73, white);
    bezel(side * 4.63, 2.72, .046, 3.48, cyan, 2);
    for (const y of [1.24, 4.19]) bezel(side * 4.83, y, .32, .18, coral);
  }
  for (const y of [1.01, 4.45]) bezel(0, y, 9.22, .045, cyan, 2);
  const bankAngle = Math.atan2(sill, sillV);
  for (const x of [-4.73, -2.45, 0, 2.45, 4.73]) {
    const edge = Math.abs(x) > 4;
    k.box(edge ? .065 : .013, .004, Math.hypot(sill, sillV) - .10,
      x, sill/2 + .003, sillV/2, { color: edge ? shadow : slate, rot: [-bankAngle, 0, 0] });
  }
  for (const { pts: [[u, v, y], [end]] } of grind) {
    k.cyl(.055, .055, end-u, 0, y, v, { seg: 12, rot: [0, 0, Math.PI/2], color: white });
  }
  for (const x of [-4.4, -2.2, 0, 2.2, 4.4]) {
    k.box(.1, .08, .44, x, 4.59, 1.96, { color: slate });
  }
  for (const x of [-3.75, -1.25, 1.25, 3.75]) {
    beam(k, [x, 4.49, 2.65], [x, 5.14, 2.28], .10, .10, shadow);
    beam(k, [x, 5.14, 2.28], [x, 5.14, 1.68], .12, .12, navy);
    k.box(.71, .22, .34, x, 5.07, 1.65, { color: white, rot: [-.42, 0, 0] });
    k.box(.60, .15, .03, x, 5.015, 1.48, { color: navy, rot: [-.42, 0, 0] });
    for (const dx of [-.145, .145]) k.box(.25, .08, .02, x+dx, 5.006, 1.46, { color: amber, glow: 1.5, rot: [-.42, 0, 0] });
  }
}

let screenMaterial;
function display() {
  if (screenMaterial) return screenMaterial;
  const canvas = document.createElement('canvas');
  canvas.width = 1536; canvas.height = 560;
  const g = canvas.getContext('2d');
  function rect(x, y, w, h, color) {
    g.fillStyle = color; g.fillRect(x, y, w, h);
  }
  function polygon(points, color) {
    g.fillStyle = color; g.beginPath();
    g.moveTo(...points[0]);
    for (const p of points.slice(1)) g.lineTo(...p);
    g.closePath(); g.fill();
  }
  function label(str, x, y, size, color, max, font = 'Arial Black, sans-serif') {
    g.font = '900 ' + size + 'px ' + font; g.fillStyle = color; g.fillText(str, x, y, max);
  }
  rect(0, 0, 1536, 560, navy);
  for (let y = 0; y < 560; y += 12) rect(0, y, 1536, 2, '#2a3449');
  polygon([[0,0],[550,0],[406,560],[0,560]], cyan);
  polygon([[0,0],[530,0],[386,560],[0,560]], '#144f65');
  for (let i = 0; i < 12; i++) rect(25, 40 + i*40, 12 + (i%3 === 0 ? 12 : 0), 3, cyan);
  // Backlit portal crane, travelling trolley, suspended spreader and stacked quay chevrons.
  g.fillStyle = amber; g.beginPath(); g.arc(257,227,144,0,Math.PI*2); g.fill();
  polygon([[86,343],[145,193],[165,193],[116,343]], navy);
  polygon([[225,343],[172,191],[196,191],[257,343]], navy);
  rect(111,275,110,12,navy);
  polygon([[93,172],[188,120],[409,153],[402,172],[185,144],[128,172]], navy);
  rect(84,171,320,19,navy); rect(141,156,59,48,white); rect(151,165,38,16,navy);
  rect(314,187,9,74,navy); rect(303,253,31,12,navy);
  polygon([[279,286],[303,262],[332,262],[357,286],[348,290],[327,272],[309,272],[288,291]], navy);
  rect(274,288,90,33,coral);
  for (const y of [350,376]) polygon([[79,y],[200,y+19],[353,y],[347,y+12],[199,y+34],[75,y+13]], white);
  label('PORT  /  07', 68, 497, 39, cyan, 310, 'monospace');

  label('SKYWAY   /   HARBOR CONTROL', 568, 67, 32, cyan, 750, 'monospace');
  for (let i = 0; i < 7; i++) {
    const x = 1312 + i*26;
    polygon([[x,42],[x+17,42],[x+5,70],[x-12,70]], amber);
  }
  rect(550,94,932,3,slate);
  label('DRYDOCK', 524, 266, 190, white, 954);
  label('SECTOR', 497, 412, 164, cyan, 695);
  label('// 07', 1220, 405, 88, amber, 257, 'monospace');
  polygon([[492,445],[1481,445],[1463,521],[473,521]], amber);
  rect(515,469,27,27,navy);
  label('MAG-RAIL LIVE', 567, 503, 54, navy, 840, 'monospace');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  screenMaterial = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  return screenMaterial;
}

function build() {
  const k = new Kit(), group = new THREE.Group();
  slab(k, [[0,0],[sillV,sill],[sillV,0]], cream);
  slab(k, [[sillV,0],[sillV,sill],[crestV,crest],[backV,crest],[backV,0]], navy);
  armature(k); trim(k);
  const body = k.mesh();
  body.name = 'Portal frames, launch bank and emitter housing';
  body.geometry.translate(0, 0, -depth/2);
  group.add(body);
  const panel = new THREE.PlaneGeometry(9.16, 3.40).rotateY(Math.PI).rotateX(tilt);
  const face = new THREE.Mesh(panel, display());
  face.name = 'Sector 07 harbor traffic display';
  face.position.set(0, 2.73, faceV(2.73) - depth/2 - .009);
  face.userData.noOutline = true;
  group.add(face);
  return group;
}

export const HOLO_BILLBOARD = {
  holoBillboard: {
    name: 'Holo-Billboard Wallride', fw: 5, fd: 2, category: 'prop', static: true,
    wallride: true, color: cyan, blurb: 'Bank into the live harbor display and transfer from sill to crest.',
    height, grind, build,
    // The heightfield fills the sloping face. Overlapping solids stay at or below it.
    solids: [
      { u0: 0, u1: width, v0: sillV, v1: backV, top: sill },
      { u0: 0, u1: width, v0: crestV, v1: backV, top: crest },
    ],
  },
};
