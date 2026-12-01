import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getTerrain } from '../world/terrain.js';
import { CELL } from '../config.js';
import { buildPieceMesh } from '../world/pieces.js';
import { FACTORY_PIECES } from '../world/pieces/factory.js';
import { buildEnvironment, applyRenderSettings, loadHarborKit } from '../render/environment.js';
import { PostComposer } from '../render/postprocess.js';
import { toon, neon } from '../render/toon.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot') === '1';
const names = ['Powered grind line', 'Portal brackets', 'Portal brackets + work light'];
let option = [1, 2, 3].includes(Number(params.get('opt'))) ? Number(params.get('opt')) : 1;
let view = params.get('cam') === 'overlook' ? 'overlook' : 'street';
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, 1, .12, 2600);
const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('canvas'), antialias: false });
renderer.setPixelRatio(shot ? 1 : Math.min(devicePixelRatio, 1.5));
const post = new PostComposer(renderer, scene, camera);
applyRenderSettings(renderer, post.bloom);
const environment = buildEnvironment(scene);
environment.setWeather('clear');
const yard = new THREE.Group();
scene.add(yard);
// Use the level Upper Foundry Terrace so all five assets sit above the same slab.
yard.position.set(8, getTerrain().heightAt(8, -114) + .08, -114);
environment.sun.target.position.copy(yard.position);
environment.sun.position.set(-90, 72, 48).normalize().multiplyScalar(170).add(yard.position);
const deck = toon('#e3dece', { roughness: .95, grime: .035 });
const housing = toon('#202d41', { roughness: .62 });
function box(parent, size, position, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.receiveShadow = !material.isMeshBasicMaterial;
  parent.add(mesh);
  return mesh;
}
box(yard, [53, 3.2, 41], [0, -1.61, 0], deck);
const joint = toon('#c5c2b9', { grime: 0 });
for (let x = -24; x <= 24; x += 6) box(yard, [.025, .008, 41], [x, -.009, 0], joint);
for (let z = -18; z <= 18; z += 6) box(yard, [53, .008, .025], [0, -.009, z], joint);

function place(type, x, z, yaw = 0) {
  const root = buildPieceMesh(type);
  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  yard.add(root);
  return root;
}
place('quarter', -14, 5, Math.PI * .8);
place('funbox', 13, 5, Math.PI * .48);
place('kicker', -8.5, 11, Math.PI * .9);
place('container', -17, -6, Math.PI / 2);
place('column', 17, -9);
for (let x = 7; x <= 11; x += CELL) place('rail', x, 11, Math.PI / 2);

// Anchors are in the same centered, metre-scale frame as the production meshes.
// Portal tuple: half span, lens height, distance from centre to outer beam face.
const layouts = [
  { type:'smelter', x:-6, z:1, hue:'#ff781b', rail:0, portal:[3.7, 5.83, 3.76] },
  { type:'press', x:6, z:0, hue:'#ffbb39', rail:0, portal:[3.8, 6.39, 4.25] },
  { type:'ledge', x:1, z:-14, hue:'#20deff', rail:1, portal:[3.8, 8.46, 4.94] },
  { type:'stash', x:-12, z:-11, hue:'#36ffc2', rail:0, portal:[2.9, 5.72, 3.64] },
  { type:'railBooster', x:-1, z:9, hue:'#23dfff', rail:0 },
];
const machines = [];
function group(parent) {
  const g = new THREE.Group();
  parent.add(g);
  return g;
}
function poweredLine(parent, def, spec, lens) {
  const [a, b] = def.grind[spec.rail].pts;
  const start = new THREE.Vector3(a[0]-def.fw*CELL/2, a[2]-.16, a[1]-def.fd*CELL/2);
  const end = new THREE.Vector3(b[0]-def.fw*CELL/2, b[2]-.16, b[1]-def.fd*CELL/2);
  // Stash's deposit lip and Dispatch's recessed conveyor need a side-facing lens.
  if (spec.type === 'stash') { start.x += .10; end.x += .10; }
  if (spec.type === 'ledge') { start.y += .13; end.y += .13; start.x += .15; end.x += .15; }
  const direction = end.clone().sub(start);
  const segments = Math.ceil(direction.length() / 1.3);
  for (let i = 0; i < segments; i++) {
    const at = start.clone().lerp(end,(i+.5)/segments);
    const socket = box(parent,[.27,.23,direction.length()/segments-.035],at.toArray(),housing);
    socket.rotation.y = Math.atan2(direction.x, direction.z);
    box(socket,[.30,.18,direction.length()/segments-.14],[0,.045,0],lens);
  }
}
function brackets(parent, spec, lens) {
  const low = !spec.portal;
  const [edge, y, depth] = spec.portal ?? [2.94, .16, .9];
  const arm = low ? .8 : 1.42;
  const drop = low ? .6 : 1.0;
  for (const side of [-1,1]) for (const face of [-1,1]) {
    const corner = group(parent);
    corner.position.set(side*edge,y,face*depth);
    // On the booster, fold the complete bracket onto the horizontal plate.
    if (low) corner.rotation.x = face*Math.PI/2;
    const bar = (w,h,x,dy) => {
      box(corner,[w+.1,h+.1,.24],[x,dy,0],housing);
      box(corner,[w,h,.31],[x,dy,face*.04],lens);
    };
    bar(arm,.22,-side*arm/2,0);
    bar(.22,drop,-side*.11,-drop/2);
  }
}
function workLight(parent, root, type, lens) {
  if (type === 'smelter') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.06,.18,8,40),lens);
    ring.position.set(0,8.95,.12);
    parent.add(ring);
    // Heat visible below the upper induction coil from either approach.
    for (const face of [-1,1]) box(parent,[1.5,.42,.16],[-2.8,3.63,face*3.86],lens);
  } else if (type === 'press') {
    for (let i=0;i<3;i++) {
      const lamp = box(root.getObjectByName('pressRam'+i),[2.3,.28,1.42],[0,-3.0,0],lens);
      parent.userData.attached.push(lamp);
    }
  } else if (type === 'ledge') {
    for (const face of [-1,1]) box(parent,[1.25,.26,.3],[0,.91,face*5.65],lens);
  } else if (type === 'stash') {
    for (const face of [-1,1]) box(parent,[1.47,.32,.12],[-2.2,.72,face*2.97],lens);
  } else {
    // Luminous contact arrows on the motor bed, following the production decal.
    for (let x=-2;x<2.5;x+=1) for (const sign of [-1,1]) {
      const bar = box(parent,[.42,.04,.11],[x,.102,-.32+sign*.11],lens);
      bar.rotation.y = sign*.57;
    }
  }
}
for (const spec of layouts) {
  const def = FACTORY_PIECES[spec.type];
  const root = place(spec.type,spec.x,spec.z);
  def.updateContents?.(root,Array.from({length:17},(_,i)=>['ore','plate','wire'][i%3]));
  const moving = [];
  root.traverse(o => { if (o.userData.machineMotion) moving.push(o); });
  const line = group(root), portal = group(root), work = group(root);
  work.userData.attached = [];
  const railLamp = neon(spec.hue, 3), portalLamp = neon('#ffb333', 2), taskLamp = neon(spec.hue,4);
  poweredLine(line,def,spec,railLamp);
  brackets(portal,spec,portalLamp);
  workLight(work,root,spec.type,taskLamp);
  machines.push({spec,root,moving,line,portal,work,railLamp,portalLamp,taskLamp});
}

const orbit = new OrbitControls(camera,renderer.domElement);
orbit.enabled = !shot;
orbit.minDistance = 4; orbit.maxDistance = 95;
orbit.maxPolarAngle = Math.PI*.49;
function pose() {
  const street = view === 'street';
  const eye = street ? [1.2,2.35,27] : [-18,25,32];
  const aim = street ? [-1,4.85,0] : [-1,3,-4];
  camera.position.set(...eye).add(yard.position);
  orbit.target.set(...aim).add(yard.position);
  orbit.update();
}
const nav = document.querySelector('nav'), caption = document.querySelector('output');
const buttons = [];
function button(groupIndex,label,selected,click) {
  const el = document.createElement('button');
  el.textContent = label;
  el.onclick = () => { click(); sync(); };
  nav.children[groupIndex].append(el);
  buttons.push([el,selected]);
}
names.forEach((name,i) => button(0,'Option '+(i+1),()=>option===i+1,()=>{option=i+1;}));
for (const cam of ['street','overlook']) button(1,cam[0].toUpperCase()+cam.slice(1),()=>view===cam,()=>{view=cam;pose();});
function sync() {
  for (const m of machines) {
    m.line.visible = option === 1;
    m.portal.visible = option !== 1;
    m.work.visible = option === 3;
    for (const lamp of m.work.userData.attached) lamp.visible = m.work.visible;
  }
  for (const [el,selected] of buttons) el.setAttribute('aria-pressed',String(selected()));
  caption.textContent = ('Option '+option+' · '+names[option-1]+' — '+view).toUpperCase();
  const url = new URL(location.href);
  url.searchParams.set('opt',option); url.searchParams.set('cam',view);
  history.replaceState(null,'',url);
}
nav.hidden = shot; caption.hidden = !shot;
pose(); sync();
function resize() {
  renderer.setSize(innerWidth,innerHeight,false);
  post.setSize(innerWidth,innerHeight);
  camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix();
}
resize();
addEventListener('resize',resize);
const matrix = new THREE.Matrix4(), rot = new THREE.Matrix4();
function animate(t) {
  for (const [i,m] of machines.entries()) {
    const cycle = t+i*.21, pulse = .5+.5*Math.sin(cycle*3);
    for (const part of m.moving) {
      const motion = part.userData.machineMotion;
      if (motion.kind==='stroke') part.position[motion.axis] = motion.base+motion.travel*(.5+.5*Math.sin(cycle*motion.speed));
      if (motion.kind==='rotate') part.rotation[motion.axis] = cycle*motion.speed;
      if (motion.kind==='glow') part.material.emissiveIntensity = .67+.25*pulse;
      if (motion.kind==='rollers') {
        rot.makeRotationX(cycle*motion.speed);
        motion.positions.forEach((p,k)=>part.setMatrixAt(k,matrix.makeTranslation(...p).multiply(rot)));
        part.instanceMatrix.needsUpdate = true;
      }
    }
    m.railLamp.color.set(m.spec.hue).multiplyScalar(3.2+pulse);
    m.portalLamp.color.set('#ffb333').multiplyScalar(option===2 ? 2.2+.65*pulse : 2.2);
    const workPulse = m.spec.type==='press' ? .5+.5*Math.sin(cycle*4.5) : pulse;
    m.taskLamp.color.set(m.spec.hue).multiplyScalar(2.6+2.8*workPulse);
    const arrows = m.root.getObjectByName('boostChevrons');
    if (arrows) arrows.material.map.offset.x = -t*.8;
  }
}
await Promise.all([document.fonts.ready, loadHarborKit()]);
let frames = 0;
const start = performance.now();
function frame(now) {
  animate(1.15+(shot ? 0 : (now-start)/1000));
  post.render();
  if (++frames >= 3 && !post._renderFailures) document.documentElement.dataset.ready = 'true';
  if (!shot || frames < 4) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
