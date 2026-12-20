import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, extrude } from '../geometry.js';

const W = 8 * CELL, D = 3 * CELL, pier = 1.25;
const lip = 3.5, rise = 3, sill = 4, crest = 4.5, crown = 5.8;
const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const shadow = '#4a5878', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';
const steel = '#c8d7e2', rubber = '#192332';
// The transition and the exposed arc of the coping meet at a common tangent.
// Their centres (0, radius) and (lip, rise - pipe) are radius + pipe apart.
const pipe = .065, radius = (lip ** 2 + rise ** 2) / (2 * rise) - pipe;
const angle = Math.asin(lip / (radius + pipe));
const tangent = radius * Math.sin(angle);
function transition(v) {
  if (v <= tangent) return radius - Math.sqrt(radius ** 2 - v ** 2);
  if (v >= lip) return rise;
  return rise - pipe + Math.sqrt(pipe ** 2 - (lip - v) ** 2);
}
const tilt = Math.atan((crest - sill) / (5.2 - rise));
const wallV = y => sill + (y - rise) * Math.tan(tilt);
const grind = [
  { kind: 'coping', pts: [[1.5, lip, rise], [W - 1.5, lip, rise]] },
  { kind: 'rail', pts: [[1.5, crest, 5.4], [W - 1.5, crest, 5.4]] },
];

// Vertical lock assembly, bottom to top. Each row gives top elevation, radius and finish.
const gland = [
  [1.18, .48, navy], [1.31, .45, steel], [2.75, .38, coral], [2.83, .42, navy],
  [2.92, .43, steel], [3.08, .35, shadow], [3.14, .34, cyan], [4.55, .205, steel],
  [4.66, .31, navy], [4.94, .34, coral], [5.04, .32, steel],
];
const pistonV = 2.62, baseH = .96;
const anchors = [pier/2, W-pier/2].map(u => ({
  u0: u-.24, u1: u+.24, v0: pistonV, v1: 3.12, bottom: 4.66, top: 4.94,
}));
const beacon = [[5.86, .26, navy], [5.92, .22, steel], [6.12, .18, amber], [6.16, .19, navy]];
// CylinderGeometry has its first vertex on +Z. Use its polygon for collision, including the flange shoulders.
function inDrum(x, z, radius) {
  const sector = Math.PI / 16;
  const angle = ((Math.atan2(x, z) % (2 * sector)) + 2 * sector) % (2 * sector);
  return Math.hypot(x, z) * Math.cos(angle - sector) <= radius * Math.cos(sector);
}
function stackHeight(x, z, rows, floor) {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (inDrum(x, z, rows[i][1])) return rows[i][0];
  }
  return floor;
}
function height(u, v) {
  if (u < 0 || v < 0 || u > W || v > D) return 0;
  if (u < pier || u > W - pier) {
    const x = Math.min(u, W - u) - pier / 2;
    if (v >= 3.12) return stackHeight(x, v - 3.78, beacon, crown);
    if (v >= 1.94) return stackHeight(x, v - pistonV, gland, baseH);
    return 0;
  }
  if (v <= lip) return transition(v);
  if (v <= sill) return rise;
  if (v <= crest) return rise + (5.2 - rise) * (v - sill) / (crest - sill);
  return v < 5.15 ? 5.2 : crown;
}

// Build in piece-contract coordinates (u, elevation, v), then center the merged structure once.
function section(k, u0, u1, stations, color) {
  const shape = new THREE.Shape();
  shape.moveTo(stations[0][0], 0);
  for (const [v, y] of stations) shape.lineTo(v, y);
  shape.lineTo(stations.at(-1)[0], 0);
  shape.closePath();
  k.add(extrude(shape, u1 - u0), { at: [(u0 + u1) / 2, 0, 0], rot: [0, -Math.PI / 2, 0], color });
}

function apron(k) {
  // Equal angle steps concentrate samples near vert. Tile the paint into the
  // surface itself so even the steepest stripes share the slab's exact depth.
  const curve = Array.from({ length: 33 }, (_, i) => radius * Math.sin(angle * i / 32));
  const coping = Array.from({ length: 9 }, (_, i) => lip - pipe * Math.sin(angle * (1 - i / 8)));
  coping[0] = tangent;
  function strip(left, right, stations, color) {
    const pos = [];
    for (let i = 1; i < stations.length; i++) {
      const v = stations[i-1], w = stations[i], a = transition(v), b = transition(w);
      pos.push(left,a,v, left,b,w, right,a,v, right,a,v, left,b,w, right,b,w);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    k.add(g, { color });
  }
  let left = pier;
  for (const [u, width, color] of [[1.65,.10,coral],[1.82,.04,white],[4.7,.018,shadow],
    [8,.018,shadow],[11.3,.018,shadow],[14.18,.04,white],[14.35,.10,coral]]) {
    strip(left, u-width/2, curve, cream);
    strip(u-width/2, u+width/2, curve, color);
    left = u+width/2;
  }
  strip(left, W-pier, curve, cream);
  strip(pier, W-pier, coping, steel);
  strip(pier, W-pier, [lip, sill], cream);

  // Close the ends without duplicating any of the riding surface.
  for (const sign of [-1, 1]) {
    const side = new THREE.Shape();
    for (const v of [...curve, ...coping.slice(1)]) side.lineTo(-sign*v, transition(v));
    side.lineTo(-sign*sill, rise); side.lineTo(-sign*sill, 0); side.closePath();
    const u = sign < 0 ? pier : W-pier;
    k.add(new THREE.ShapeGeometry(side), { at: [u,0,0], rot: [0,sign*Math.PI/2,0], color: cream });
  }
}

function bulkhead(k) {
  section(k, pier, W-pier, [[sill,rise],[crest,5.2],[5.15,5.2],[5.15,crown],[D,crown],[D,5.12],[D-.12,5.12],[D-.12,.30],[D,.30]], shadow);
  // Plates are parallel to the battered wall. Their long edges are the gate's compression ribs.
  function plate(u, y, w, h, d, color, trim, glow = 0) {
    k.add(new THREE.BoxGeometry(w,h,d), {
      at: [u,y,wallV(y)-d/2], rot: [tilt,0,0], color, trim, glow,
    });
  }
  const bay = (W-2*pier)/8;
  for (let i = 0; i < 8; i++) {
    const u = pier + (i+.5)*bay;
    plate(u,4.10,bay-.10,2.12,.014,i%2 ? slate : shadow,'panel');
    plate(u,3.42,bay-.22,.53,.024,navy,'corrugated');
    plate(u,4.98,bay-.18,.19,.024,white);
    const seam = pier + i*bay + .065;
    plate(seam,4.10,.13,2.14,.048,rubber);
    plate(seam,4.10,.056,2.11,.065,steel);
    plate(seam,4.77,.033,.36,.079,cyan,undefined,2);
    // Recessed inspection covers and stiffening on the harbor side.
    k.box(bay-.13,3.85,.022,u,2.81,D-.108,{color:i%2 ? slate : shadow,trim:'rivets'});
    k.box(.12,4.65,.074,seam,2.65,D-.073,{color:navy});
    k.box(bay-.27,.48,.03,u,4.34,D-.091,{color:navy,trim:'louver'});
    k.box(bay-.12,.035,.54,u,5.185,4.82,{color:steel,trim:'grate'});
    k.box(bay-.12,.10,.04,u,5.52,5.14,{color:i%2 ? cream : coral});
  }
  plate(8,4.26,5.16,.64,.09,navy);
  const [[start,v,y],[end]] = grind[1].pts;
  k.cyl(.057,.057,end-start,W/2,y-.057,v,{seg:12, rot:[0,0,Math.PI/2], color:amber});
  for (let i = 0; i <= 8; i++) {
    const u = THREE.MathUtils.clamp(pier+i*bay,start+.05,end-.05);
    k.box(.065,.15,.075,u,5.262,crest,{color:navy});
  }
}

function tower(k, u) {
  // Keep both boundary lines of the transition clear of the tower caps.
  k.box(pier-.004,crown,D-3.12,u,crown/2,(D+3.12)/2,{color:cream});
  k.box(pier-.004,baseH,1.18,u,baseH/2,2.53,{color:shadow,trim:'panel'});
  k.box(1.18,.19,.03,u,.73,1.947,{color:amber,trim:'hazard'});
  k.box(1.14,3.95,.05,u,3.02,3.104,{color:navy,trim:'louver'});
  k.box(1.2,.49,.055,u,5.47,3.102,{color:white});
  function stack(rows, v, bottom) {
    for (const [top,r,color] of rows) {
      k.cyl(r,r,top-bottom,u,(top+bottom)/2,v,{
        color, seg:16, glow:color === cyan || color === amber ? 2 : 0,
      });
      bottom = top;
    }
  }
  stack(gland,pistonV,baseH);
  stack(beacon,3.78,crown);
  const anchor = anchors.find(a => u > a.u0 && u < a.u1);
  k.box(anchor.u1-anchor.u0,anchor.top-anchor.bottom,anchor.v1-anchor.v0,
    u,(anchor.top+anchor.bottom)/2,(anchor.v0+anchor.v1)/2,{color:shadow});
  k.cyl(.13,.13,.73,u,4.8,pistonV,{seg:12,rot:[0,0,Math.PI/2],color:steel});
  // Pressure dial on the front of the ram barrel, with a luminous arc and needle.
  for (const [r,v,color] of [[.245,2.272,navy],[.197,2.235,steel],[.166,2.208,rubber]]) {
    k.cyl(r,r,.05,u,2.14,v,{seg:20,rot:[Math.PI/2,0,0],color});
  }
  const arc = new THREE.TorusGeometry(.126,.013,5,16,Math.PI*1.5);
  k.add(arc,{at:[u,2.14,2.177],rot:[0,0,-Math.PI/4],color:cyan,glow:2});
  k.add(new THREE.BoxGeometry(.021,.125,.017),{at:[u+.03,2.18,2.168],rot:[0,0,-.63],color:white});
  // Survey staff beside the lock ram: long marks every half metre.
  const side = u < W/2 ? -1 : 1;
  for (let i = 0; i < 17; i++) {
    const length = i%2 ? .17 : .35;
    k.box(length,.035,.024,u+side*(pier/2-.03-length/2),1+i*.25,3.068,{color:i%4 ? white : coral});
  }
}

let stencil;
function stencilMaterial() {
  if (stencil) return stencil;
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 112;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = cream; ctx.fillRect(0,0,1024,112);
  ctx.fillStyle = coral; ctx.fillRect(0,0,44,112);
  ctx.fillStyle = navy; ctx.font = 'bold 78px monospace'; ctx.textBaseline = 'middle';
  ctx.fillText('CAISSON 01 // FLOODGATE',64,59,937);
  // Knock narrow stencil bridges out of the letterforms.
  ctx.fillStyle = cream; ctx.fillRect(62,56,943,2);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return stencil = toon(white,{map,grime:0,wear:0});
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  apron(k); bulkhead(k); tower(k,pier/2); tower(k,W-pier/2);
  const body = k.mesh();
  body.geometry.translate(-W/2,0,-D/2);
  body.name = 'Caisson leaf, approach and lock towers';
  group.add(body);
  const face = new THREE.PlaneGeometry(5.02,.54).rotateY(Math.PI).rotateX(tilt);
  const sign = new THREE.Mesh(face,stencilMaterial());
  sign.position.set(0,4.26,wallV(4.26)-.108-D/2);
  sign.userData.noOutline = true;
  group.add(sign);
  return group;
}

export const CAISSON_GATE = {
  caissonGate: {
    name: 'Drydock Caisson Gate', fw: 8, fd: 3, category: 'prop', static: true,
    ramp: true, vert: true, wallride: true, color: shadow,
    blurb: 'Launch off the floodgate quarter, catch the steel lip, or transfer to the amber crest rail.',
    height, grind, build, solids: anchors,
  },
};
