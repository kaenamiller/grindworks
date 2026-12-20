import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon, neon } from '../../../render/toon.js';
import { Kit, chamferBox, sweep, lathe, bladeRing, iBeam } from '../geometry.js';

const W = 6 * CELL, D = 8 * CELL;
const white = '#f2f1ec', cream = '#efe2c8', navy = '#252d40', slate = '#7488ad';
const shadow = '#4a5878', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';
const steel = '#c8d7e2', ink = '#182335';

// Loft stations are [z, half-beam, deck elevation, keel elevation].
const frames = [
  [-4, .75, 2.95, 2.39], [-2.8, 1.3, 3.15, 1.91],
  [-1.4, 1.86, 3.36, 1.6], [.2, 1.86, 3.36, 1.6],
  [1.8, 1.86, 3.36, 1.6], [3.4, 1.8, 3.28, 1.63], [5.5, 1.48, 3.16, 1.83],
];
// Each sensor blister has a faceted hood over a continuous smoked-glass belt.
const bridgeX = .85;
const bridge = [[-2.72,.18,.09],[-2.22,.34,.42],[-1.4,.36,.49],[-.77,.36,.49],[-.47,.27,.18]];
const launch = [[-8, 0], [-6.9, .36], [-5.8, 1.02], [-4.8, 1.9], [-4, 2.95]];
const stages = [
  { inner: 4.5, outer: 5.57, rail: 5.5, deck: .86, hand: 1.4 },
  // Cantilever the upper handrail so the posts clear the lower ledge.
  { inner: 3.5, outer: 4.4, rail: 4.5, deck: 2.2, hand: 2.8 },
];
for (const stage of stages) {
  stage.profile = [[-7.5, 0], [-3.5, stage.deck], [3.5, stage.deck], [7.5, 0]];
}
function sample(rows, z, col = 1) {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (z <= b[0]) return THREE.MathUtils.lerp(a[col], b[col], (z - a[0]) / (b[0] - a[0]));
  }
  return rows.at(-1)[col];
}
const podX = 1.02, podY = 2.45;
// Axisymmetric stepped engine casing (12-sided with a vertex at twelve o'clock).
const nozzle = [[.42, 4.95], [.5, 5.18], [.5, 5.63], [.44, 5.76], [.44, 6.09], [.53, 6.18], [.53, 6.33]];
const podRadii = nozzle.map(([r, z]) => [z, r]);
function height(u, v) {
  const x = Math.abs(u - W / 2), z = v - D / 2;
  let h = 0;
  if (x <= .75 && z >= -8 && z <= -4) h = sample(launch, z);
  if (z >= -4 && z <= 5.5 && x <= sample(frames, z)) h = sample(frames, z, 2);
  if (z >= bridge[0][0] && z <= bridge.at(-1)[0]) {
    const w = sample(bridge,z), dx = Math.abs(x-bridgeX);
    if (dx <= w) h += sample(bridge,z,2) - Math.max(0,dx-w+.09);
  }
  if (z >= nozzle[0][1] && z <= nozzle.at(-1)[1]) {
    const r = sample(podRadii, z), dx = Math.abs(x - podX);
    if (dx <= r) {
      const contour = [[0, 1], [.5, Math.sqrt(.75)], [Math.sqrt(.75), .5], [1, 0]];
      h = Math.max(h, podY + r * sample(contour, dx / r));
    }
  }
  for (const stage of stages) {
    if (x >= stage.inner && x <= stage.outer && Math.abs(z) <= 7.5)
      h = Math.max(h, sample(stage.profile, z));
  }
  return h;
}

const grind = [];
function line(x, profile, kind) {
  grind.push({ kind, pts: profile.map(([z, y]) => [x + W / 2, z + D / 2, y]) });
}
for (const s of [-1, 1]) for (const stage of stages) {
  const deck = stage.profile;
  line(s * stage.rail, deck.map(([z, y]) => [z, y + stage.hand - stage.deck]), 'rail');
  line(s * stage.inner, deck.slice(1, 3), 'ledge');
}
line(0, frames.map(([z, , y]) => [z, y + .16]), 'rail');

function beam(k, a, b, w, d, color) {
  const axis = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
  const geo = new THREE.BoxGeometry(w, axis.length(), d);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
  k.add(geo, { color, at: a.map((n, i) => (n + b[i]) / 2) });
}
// Flat-shaded quads; orient explicitly since port and starboard use mirrored sections.
function face(k, a, b, c, d, normal, color, trim) {
  const verts = [a, b, c, a, c, d];
  const geo = new THREE.BufferGeometry();
  const ab = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const ac = new THREE.Vector3(...c).sub(new THREE.Vector3(...a));
  if (ab.cross(ac).dot(new THREE.Vector3(...normal)) < 0) verts.reverse();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts.flat(), 3));
  k.add(geo, { color, trim });
}
function section(row, side) {
  const [z, w, y, base] = row;
  return [[w, y], [w, y - .34], [.78 * w, base + .32], [.31 * w, base]].map(([x, h]) => [side * x, h, z]);
}
function buildHull(k) {
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i - 1], g = frames[i];
    for (const s of [-1, 1]) {
      const a = section(f, s), b = section(g, s);
      const open = s > 0 ? i === 3 || i === 4 : i === 5;
      face(k, [0, f[2], f[0]], a[0], b[0], [0, g[2], g[0]], [0, 1, 0],
        open ? shadow : white, open ? 'grille' : undefined);
      face(k, a[0], a[1], b[1], b[0], [s, 0, 0], i === 1 ? ink : open ? navy : white);
      const inset = p => [p[0] * (open ? .68 : 1), p[1], p[2]];
      face(k, inset(a[1]), inset(a[2]), inset(b[2]), inset(b[1]), [s, 0, 0],
        open ? ink : i === 2 ? coral : shadow, open ? 'louver' : undefined);
      face(k, inset(a[2]), a[3], b[3], inset(b[2]), [s, -1, 0], navy);
      if (open) {
        for (const elevation of [.22, .48]) {
          const cable = [a, b].map(p => [p[2][0] * .91, p[2][1] + elevation, p[2][2]]);
          k.add(sweep(cable, .047, 6), { color: elevation < .3 ? coral : steel });
        }
        for (const t of [0, .5, 1]) {
          const p = section(f.map((n, j) => THREE.MathUtils.lerp(n, g[j], t)), s);
          beam(k, p[1], p[2], .13, .12, slate);
          beam(k, p[2], p[3], .13, .12, shadow);
        }
      }
    }
    face(k, section(f, -1)[3], section(f, 1)[3], section(g, 1)[3], section(g, -1)[3], [0, -1, 0], navy);
    // A painted dorsal stripe frames the uninterrupted mounting strip for the keel rail.
    for (const s of [-1, 1]) {
      face(k, [s * .24, f[2]+.004, f[0]], [s * .36, f[2]+.004, f[0]],
        [s * .36, g[2]+.004, g[0]], [s * .24, g[2]+.004, g[0]], [0,1,0], coral);
    }
  }
  for (const f of [frames[0], frames.at(-1)]) {
    const a = section(f, -1), b = section(f, 1);
    for (let j = 0; j < 3; j++) face(k, a[j], b[j], b[j+1], a[j+1], [0,0,Math.sign(f[0])], j ? shadow : ink);
  }
  // The two bridge cheeks leave a clear slot for the rider along the centre rail.
  for (const s of [-1,1]) {
    const cx = s*bridgeX;
    for (let i = 1; i < bridge.length; i++) {
      const sectionAt = ([z,w,rise]) => {
        const base = sample(frames,z,2), top = base+rise;
        return [[-w,base],[-w,top-.09],[-w+.09,top],[w-.09,top],[w,top-.09],[w,base]]
          .map(([dx,y]) => [cx+dx,y,z]);
      };
      const a = sectionAt(bridge[i-1]), b = sectionAt(bridge[i]);
      for (let j = 0; j < 5; j++) {
        const n = [[-1,0,0],[-1,1,0],[0,1,0],[1,1,0],[1,0,0]][j];
        face(k,a[j],a[j+1],b[j+1],b[j],n,j === 2 ? white : j === 0 || j === 4 ? ink : slate);
      }
      if (i === 2 || i === 3) for (const j of [0,5]) {
        const strip = (p,dy) => [p[j][0]+(j ? .002 : -.002),p[j ? 4 : 1][1]-dy,p[j][2]];
        face(k,strip(a,.06),strip(b,.06),strip(b,.12),strip(a,.12),[j ? 1 : -1,0,0],cyan);
      }
      for (const [p,n] of [[a,-1],[b,1]]) {
        if ((i === 1 && n === -1) || (i === bridge.length-1 && n === 1)) {
          face(k,p[0],p[1],p[4],p[5],[0,0,n],ink);
          face(k,p[1],p[2],p[3],p[4],[0,0,n],shadow);
        }
      }
    }
    // Flush inspection hatches above each drive. Follow the sloping afterdeck.
    const hatch = (dx,z,lift=.006) => [s*(1.01+dx),sample(frames,z,2)+lift,z];
    face(k,hatch(-.36,3.59),hatch(.36,3.59),hatch(.36,4.95),hatch(-.36,4.95),[0,1,0],slate,'louver');
    for (const z of [3.64,4.82]) for (const dx of [-.31,.24])
      face(k,hatch(dx,z,.008),hatch(dx+.07,z,.008),hatch(dx+.07,z+.08,.008),hatch(dx,z+.08,.008),[0,1,0],amber);
  }
  // Paired recessed optics follow the prow's raked shoulders, visible above the launch slip.
  for (const s of [-1, 1]) {
    const optic = (t, drop) => {
      const z = -4 + t;
      return [s * (sample(frames, z) + .008), sample(frames, z, 2) - drop, z];
    };
    for (const t of [.13, .39, .65])
      face(k, optic(t,.12), optic(t+.2,.12), optic(t+.2,.22), optic(t,.22), [s,0,0], cyan);
  }
  for (const [z,,y] of frames) k.box(.14,.16,.16,0,y+.08,z,{color: navy});
}

function engines(k, group) {
  for (const s of [-1, 1]) {
    const x = s * podX, at = [x, podY, 0], rot = [Math.PI / 2, 0, 0];
    for (let i = 1; i < nozzle.length; i++)
      k.add(lathe(nozzle.slice(i-1,i+1),12), {at, rot, color: [white, white, shadow, navy, coral, white][i-1]});
    k.add(lathe([[.53,6.33],[.405,6.33],[.34,6.18],[.001,6.18]],12), {at, rot, color: ink});
    k.add(bladeRing(9,.08,.34,.075,.025,.5), {at:[x,podY,6.22], rot, color:steel});
    k.add(lathe([[.11,6.21],[.09,6.29],[.001,6.31]],12), {at, rot, color:coral});
    const halo = new THREE.Mesh(new THREE.RingGeometry(.36,.405,12), engineLight ??= neon(cyan,2));
    halo.position.set(x,podY,6.326); halo.userData.noOutline = true; group.add(halo);
  }
}
let engineLight, stencil;
function stencilMaterial() {
  if (stencil) return stencil;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = white; g.fillRect(0,0,1024,96);
  g.fillStyle = coral;
  for (const x of [10, 46, 82]) {
    g.beginPath(); g.moveTo(x,84); g.lineTo(x+23,84); g.lineTo(x+54,12); g.lineTo(x+31,12); g.fill();
  }
  g.fillStyle = navy; g.font = '900 82px monospace'; g.textBaseline = 'middle';
  g.fillText('HULL-07 // DRYDOCK',156,52,848);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  stencil = toon(0xffffff,{map,grime:0,wear:0});
  return stencil;
}

function cradle(k) {
  for (const z of [-1.12, 1.36, 3.62]) {
    const bottom = sample(frames,z,3);
    k.add(chamferBox(2.94,.32,.84,.14), {at:[0,.16,z],color:cream});
    k.add(chamferBox(1.12,bottom-.32,.62,.1), {at:[0,(bottom+.32)/2,z],color:shadow,trim:'ribs'});
    for (const s of [-1,1]) {
      beam(k,[s*1.32,.32,z],[s*.9,bottom+.22,z],.24,.42,navy);
      for (const dy of [.18,.48,.78]) {
        const x = THREE.MathUtils.lerp(1.32,.9,dy);
        k.box(.32,.09,.48,s*x,THREE.MathUtils.lerp(.32,bottom+.22,dy),z,{color:slate});
      }
      k.add(chamferBox(.49,.16,.56,.07),{at:[s*.86,bottom+.22,z],color:amber});
    }
  }
}
// Thin folded steel pans leave the supporting truss legible from the ground.
function platform(k, x, w, profile, color, trim) {
  for (let i = 1; i < profile.length; i++) {
    const [az, ay] = profile[i-1], [bz, by] = profile[i];
    const l = x-w/2, r = x+w/2, a = [l,ay,az], b = [r,ay,az], c = [r,by,bz], d = [l,by,bz];
    face(k,a,b,c,d,[0,1,0],color,trim);
    const under = ([px,h,pz]) => [px,Math.max(0,h-.12),pz];
    for (const [p,q,n] of [[a,d,[-1,0,0]],[b,c,[1,0,0]],[a,b,[0,0,-1]],[d,c,[0,0,1]]]) {
      if (p[1] || q[1]) face(k,p,q,under(q),under(p),n,navy);
    }
  }
}
const masts = [[-5.82,-2.55],[5.82,2.55]];
function dock(k) {
  platform(k,0,1.5,launch,slate,'tread');
  for (const s of [-1,1]) {
    for (let i = 1; i < launch.length; i++) {
      const [a,ha] = launch[i-1], [b,hb] = launch[i];
      face(k,[s*.6,ha+.004,a],[s*.7,ha+.004,a],[s*.7,hb+.004,b],[s*.6,hb+.004,b],[0,1,0],amber);
      if (ha > .12) k.box(.14,ha-.12,.15,s*.58,(ha-.12)/2,a,{color:navy});
    }
    for (const stage of stages) {
      const {inner,outer,rail,deck,hand,profile} = stage, x = s*(inner+outer)/2;
      const post = s*(outer-.07);
      function support(z, width, color) {
        const top = sample(profile,z)+hand-deck;
        k.box(width,top,width,post,top/2,z,{color});
        if (rail > outer) {
          k.box(rail-Math.abs(post),.08,.08,(post+s*rail)/2,top-.04,z,{color:amber});
        }
      }
      platform(k,x,outer-inner,profile,slate,'grate');
      k.box(.09,.1,7,post,deck-.05,0,{color:amber});
      k.add(iBeam(7,.2,.16,.045),{at:[x,deck-.19,0],color:shadow});
      for (const z of [-3.5,-1.75,0,1.75,3.5]) {
        support(z,.12,navy);
        k.box(.24,.14,.28,post,.07,z,{color:cream});
        k.box(.14,.095,.14,post,hand-.14,z,{color:amber});
        if (z < 3.5) {
          beam(k,[post,.16,z],[post,deck-.14,z+1.75],.07,.07,slate);
          beam(k,[post,deck-.14,z],[post,.16,z+1.75],.07,.07,shadow);
        }
      }
      for (const z of [-7.5,-5.5,5.5,7.5]) support(z,.085,shadow);
    }
  }
  for (const [x,z] of masts) {
    const s = Math.sign(x);
    k.box(.32,.38,.38,x,.19,z,{color:cream});
    k.box(.15,4.8,.15,x,2.4,z,{color:shadow});
    k.box(.18,.75,.18,x,.86,z,{color:coral,trim:'ribs'});
    const end = [x-s*.96,4.99,z];
    beam(k,[x,4.7,z],end,.12,.12,amber);
    beam(k,[x,4.24,z],end,.065,.07,shadow);
    k.add(chamferBox(.63,.24,.48,.08),{at:[end[0],4.99,z],color:navy});
    k.box(.52,.03,.37,end[0],4.86,z,{color:cream,glow:2});
  }
}
function build() {
  const group = new THREE.Group();
  group.name = 'Drydock Tug Hull';
  const hull = new Kit(), dockyard = new Kit();
  buildHull(hull); engines(hull,group);
  cradle(dockyard); dock(dockyard);
  for (const path of grind) {
    const pts = path.pts.map(([u,v,y]) => [u-W/2,y,v-D/2]);
    // Keep exact mitres at each elevation change. Ledges are the inboard deck edges.
    if (path.kind === 'ledge') continue;
    const spine = pts[0][0] === 0;
    for (let i = 1; i < pts.length; i++) {
      const kit = spine ? hull : dockyard;
      kit.add(sweep(pts.slice(i-1,i+1),spine ? .077 : .055,8),{color:spine ? steel : amber});
    }
  }
  for (const [kit,name] of [[hull,'Tug, frames and plating'],[dockyard,'Slipway, cradles and staging']]) {
    const mesh = kit.mesh(); mesh.name = name; group.add(mesh);
  }
  for (const s of [-1,1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(3.02,.28),stencilMaterial());
    plate.rotation.y = s*Math.PI/2; plate.position.set(s*1.863,3.19,.2);
    plate.userData.noOutline = true; group.add(plate);
  }
  return group;
}

export const DRYDOCK_HULL = {
  drydockHull: {
    name: 'Drydock Tug Hull', fw: 6, fd: 8, category: 'prop', static: true, color: '#34529a',
    blurb: 'Launch onto the unfinished tug’s spine or grind the split-level scaffold along either flank.',
    height, grind, build,
    solids: masts.flatMap(([x,z]) => {
      const u = x+W/2, v = z+D/2;
      return [
        {u0:u-.16,u1:u+.16,v0:v-.19,v1:v+.19,top:.38},
        {u0:u-.075,u1:u+.075,v0:v-.075,v1:v+.075,top:4.8},
        {u0:u-Math.sign(x)*.96-.315,u1:u-Math.sign(x)*.96+.315,v0:v-.24,v1:v+.24,bottom:4.845,top:5.11},
      ];
    }),
  },
};
