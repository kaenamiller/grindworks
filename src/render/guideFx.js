// In-world half of the building guidance (Option A layer of the approved B+A design):
//   - glow pulse on the target hall via the World's `p.guideHighlight` hook (world.js applies it)
//   - faint item-coloured light shaft over the target
//   - crisp ground ring around the target footprint
//   - three ground chevrons on the approach lane whose V-tips POINT AT the target and scroll toward it
//
// Ground pieces are opaque cut-outs (not blended): the post pipeline's transparent pass washes flat
// decals out, while opaque geometry reads cleanly and picks up the cel ink outline. Everything is built
// once and reused; update() only moves/recolours objects (no per-frame allocation).
import * as THREE from 'three';
import { ITEMS, CELL } from '../config.js';

const CHEV_N = 3;
const CHEV_SPAN = 11;      // metres of approach lane the chevrons travel along
const CHEV_SPEED = 0.85;   // lane cycles per second
const CHEV_SCALE = 2.4;
const RING_W = 0.5;

/**
 * Chevron footprint in the XZ plane with its V-tip on local +Z.
 * After `rotation.y = atan2(dirX, dirZ)` the tip points along (dirX, dirZ), i.e. at the target.
 * Built directly in XZ (normal +Y) instead of rotating a Shape, so the winding/handedness can't flip it.
 */
function chevronGeometry() {
  // outline (x, z): tail corners at -Z, tip at +Z
  const o = [[-1.1, -0.95], [0, -0.05], [1.1, -0.95], [1.1, -0.35], [0, 0.55], [-1.1, -0.35]];
  // two quads: left arm (0,1,4,5) and right arm (1,2,3,4); CCW seen from +Y
  const pos = new Float32Array([
    ...o[0], ...o[1], ...o[4], ...o[0], ...o[4], ...o[5],
    ...o[1], ...o[2], ...o[3], ...o[1], ...o[3], ...o[4],
  ].flatMap((v, i) => (i % 2 ? [v] : [v, 0])));
  // pos is (x, 0, z) triplets; ensure faces point up (+Y)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) flipWinding(g); // the triangles above wind clockwise from +Y
  return g;
}
function flipWinding(g) {
  const p = g.attributes.position.array;
  for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
  g.attributes.position.needsUpdate = true;
  g.computeVertexNormals();
}

export class GuideFx {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.name = 'guideFx';
    scene.add(this.root);
    this.t = 0;
    this._lit = null;            // piece currently carrying guideHighlight
    this._hl = { boost: 0, color: '#e07aa8' };
    this._base = new THREE.Color();
    this._hdr = new THREE.Color();
    this._colKey = '';

    // light shaft: additive, depth-tested, fades with height
    this.shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uCol: { value: new THREE.Color() }, uT: { value: 0 }, uK: { value: 0.55 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uCol; uniform float uT; uniform float uK; varying vec2 vUv;
        void main(){ float a = pow(1.0 - vUv.y, 1.6) * (0.55 + 0.45 * sin(uT * 7.5));
          float band = smoothstep(0.0, 0.08, fract(vUv.y * 6.0 - uT * 0.6)) * 0.35 + 0.65;
          gl_FragColor = vec4(uCol * band, a * 0.5 * uK); }`,
    });
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.5, 30, 24, 1, true).translate(0, 15, 0), this.shaftMat);
    this.shaft.frustumCulled = false;

    // ground ring + chevrons: opaque, HDR colour so the bloom picks them up
    const groundMat = () => new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.ringMat = groundMat();
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1 - RING_W / 2, 1 + RING_W / 2, 72, 1).rotateX(-Math.PI / 2), this.ringMat);
    this._ringR = 1; // ring geometry is rebuilt only when the target footprint radius changes (keeps a constant band width)
    this.chevMat = groundMat();
    const chevGeo = chevronGeometry();
    this.chevrons = [];
    for (let k = 0; k < CHEV_N; k++) {
      const c = new THREE.Mesh(chevGeo, this.chevMat);
      c.scale.setScalar(CHEV_SCALE);
      this.chevrons.push(c);
    }
    this.root.add(this.shaft, this.ring, ...this.chevrons);
    this.root.traverse((o) => { if (o.isMesh) { o.renderOrder = 10; o.castShadow = o.receiveShadow = false; } });
    this.root.visible = false;
  }

  _setColor(item) {
    if (item === this._colKey) return;
    this._colKey = item;
    const css = ITEMS[item]?.css ?? '#36e2ff';
    this._base.set(css).lerp(this._hdr.set(0xffffff), 0.28); // lift the muted item swatches so they glow
    this._hl.color = `#${this._base.getHexString()}`;
    this.shaftMat.uniforms.uCol.value.copy(this._base).multiplyScalar(1.6);
  }

  _clearHighlight() {
    if (this._lit) { this._lit.guideHighlight = null; this._lit = null; }
  }

  /**
   * @param {number} dt
   * @param {object} st  guide state from game/guide.js
   * @param {object} game  { world, skater, mode }
   */
  update(dt, st, game) {
    this.t += dt;
    const P = st?.primary;
    const on = !!P?.active && st.mode === 'skate' && game.mode !== 'build';
    if (!on) { this.root.visible = false; this._clearHighlight(); return; }
    this.root.visible = true;
    this._setColor(P.kind === 'ship' ? 'plate' : P.kind === 'energy' ? 'copper' : P.item);
    const t = this.t, pulse = 0.5 + 0.5 * Math.sin(t * 7.5);
    const world = game.world, sk = game.skater.pos;

    // building glow pulse via the World hook (cleared on the previous target when it changes)
    const piece = P.piece;
    if (piece !== this._lit) { this._clearHighlight(); if (piece) { this._lit = piece; } }
    if (piece) { this._hl.boost = 0.45 + 0.35 * Math.sin(t * 7.5); piece.guideHighlight = this._hl; }

    // footprint radius (seams use a fixed small ring)
    const fw = piece?.def?.fw ?? 2, fd = piece?.def?.fd ?? 2;
    const R = piece ? Math.hypot(fw, fd) * CELL * 0.5 + 0.8 : 2.2;
    const gx = P.x, gz = P.z;
    const gy = piece ? Math.max(piece.y0 ?? 0, world.baseHeightAt(gx, gz)) : world.baseHeightAt(gx, gz);

    this.shaft.visible = !!piece;
    this.shaft.position.set(gx, piece?.y0 ?? gy, gz);
    this.shaftMat.uniforms.uT.value = t;

    this.ring.position.set(gx, gy + 0.08, gz);
    if (Math.abs(R - this._ringR) > 0.01) {
      this._ringR = R;
      this.ring.geometry.dispose();
      this.ring.geometry = new THREE.RingGeometry(R - RING_W / 2, R + RING_W / 2, 72, 1).rotateX(-Math.PI / 2);
    }
    this.ringMat.color.copy(this._base).multiplyScalar(1.2 + 1.0 * pulse);

    // chevrons: on the lane from the player to the target, tips toward the target, scrolling inward
    let dx = gx - sk.x, dz = gz - sk.z;
    const L = Math.hypot(dx, dz);
    const lane = Math.min(CHEV_SPAN, L - R - 1.5);
    if (lane < 2) { for (const c of this.chevrons) c.visible = false; return; }
    dx /= L; dz /= L;
    const yaw = Math.atan2(dx, dz); // local +Z (the V-tip) -> (dx, dz): pointing AT the target
    this.chevMat.color.copy(this._base).multiplyScalar(2.6);
    for (let k = 0; k < CHEV_N; k++) {
      const ph = (t * CHEV_SPEED + k / CHEV_N) % 1;     // 0 -> 1 over one cycle
      const d = R + 0.6 + lane * (1 - ph);               // distance from target: shrinks -> moves toward it
      const x = gx - dx * d, z = gz - dz * d;
      const c = this.chevrons[k];
      c.visible = true;
      c.position.set(x, world.baseHeightAt(x, z) + 0.12, z);
      c.rotation.y = yaw;
      c.scale.setScalar(CHEV_SCALE * Math.min(1, Math.sin(ph * Math.PI) * 1.8)); // grow in, shrink out at the intake
    }
  }

  dispose() {
    this._clearHighlight();
    this.root.removeFromParent();
  }
}
