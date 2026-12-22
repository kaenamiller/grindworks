// In-world half of the building guidance (Option A layer of the approved B+A design). Always on in skate mode
// whenever the bag-driven resolver (game/guide.js) has a primary target:
//   - glow pulse on the target hall via the World's `p.guideHighlight` hook (world.js applies it)
//   - SKY BEACON: a ~65 m opaque HDR core (ink-outlined against the sky, dark fresnel rim, bright bands rising up
//     it) inside a soft additive halo sheath, plus three crisp pulse rings that climb the shaft and shrink
//   - ROOFTOP MARKER: a faceted downward diamond pin + two stacked billboarded down-chevrons, bobbing and
//     spinning over the roof (>= 18 m for halls, >= 28 m for Dispatch so it clears the pier portal arch + gantry girder, ~7 m for ground seams / nodes / output bays)
//   - crisp ground ring around the target footprint
//   - three ground chevrons on the approach lane whose V-tips POINT AT the target and scroll toward it
//   - SKATER TRAIL: three chevrons scrolling 4-12 m ahead of the rider toward the target, only while the target
//     is > 22 m away; they shrink away during air / grind / live combos (actor.mult > 1)
//
// Ground pieces are opaque cut-outs (not blended): the post pipeline's transparent pass washes flat
// decals out, while opaque geometry reads cleanly and picks up the cel ink outline. Everything is built
// once and reused; update() only moves/recolours objects (no per-frame allocation).
import * as THREE from 'three';
import { ITEMS, CELL } from '../config.js';

const _box = new THREE.Box3();

const CHEV_N = 3;
const CHEV_SPAN = 11;      // metres of approach lane the chevrons travel along
const CHEV_SPEED = 0.85;   // lane cycles per second
const CHEV_SCALE = 2.4;
const RING_W = 0.5;
const BEACON_TOP = 68;     // metres above the target deck the sky beacon reaches
const PULSE_N = 3;         // pulse rings climbing the beacon
const TRAIL_N = 3;         // skater-side chevrons
const TRAIL_NEAR = 4, TRAIL_FAR = 12; // metres ahead of the rider
const TRAIL_SCALE = 2.0;
const TRAIL_SPEED = 0.55;  // cycles per second
const TRAIL_MIN = 22, TRAIL_FULL = 32; // fade in between these target distances

// Destination palette: [core, accent]. Drops / pickups / ships read by role, raw sources by their item.
const PALETTE = {
  ship: ['#3ee8ff', '#ffc83a'],     // Dispatch: cyan + gold
  drop: ['#ff6a3d', '#ffb02e'],     // machine intake (Smelter etc.): coral + amber
  pickup: ['#4dffb4', '#e9fff4'],   // Output Bay: mint + white
  energy: ['#ff9a3c', '#ffe08a'],   // feed heat: copper-orange + pale gold
};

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

/** Downward map-pin diamond (bottom tip at local y = 0), flat-shaded with a baked light/shade per facet. */
function pinGeometry() {
  const g = new THREE.OctahedronGeometry(1, 0); // already non-indexed (flat facets)
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y < 0 ? y * 2.1 : y * 0.95); }
  g.translate(0, 2.1, 0);
  g.computeVertexNormals();
  const col = new Float32Array(p.count * 3), n = g.attributes.normal, L = new THREE.Vector3(-0.5, 0.65, 0.55).normalize();
  for (let i = 0; i < p.count; i++) {
    const d = n.getX(i) * L.x + n.getY(i) * L.y + n.getZ(i) * L.z;
    const s = d > 0.15 ? 1.0 : d > -0.3 ? 0.72 : 0.5; // three cel bands
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** Thick down-pointing chevron in the XY plane (tip at local y = 0), extruded 0.35 m in Z. */
function downChevronGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(1.35, 1.15); s.lineTo(1.35, 1.85); s.lineTo(0, 0.7); s.lineTo(-1.35, 1.85); s.lineTo(-1.35, 1.15); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: false });
  g.translate(0, 0, -0.175);
  return g;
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
    this._accent = new THREE.Color();
    this._hdr = new THREE.Color();
    this._colKey = '';
    this._roofPiece = null;      // piece whose roof height is cached in _roofTop
    this._roofTop = 0;
    this._trailK = 0;            // 0..1 trick-suppression envelope for the skater trail

    // ---- sky beacon ----
    // core: OPAQUE (alpha 1 -> the post pipeline's depth ink outlines it crisply against the sky), dark fresnel rim,
    // HDR body with bright bands rising up it.
    this.coreMat = new THREE.ShaderMaterial({
      toneMapped: false,
      uniforms: { uCol: { value: new THREE.Color() }, uAcc: { value: new THREE.Color() }, uRim: { value: new THREE.Color('#1b2038') }, uT: { value: 0 }, uH: { value: 60 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol; uniform vec3 uAcc; uniform vec3 uRim; uniform float uT; uniform float uH; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){
          float f = abs(dot(normalize(vN), normalize(vV)));
          float y = vUv.y * uH;                                   // metres up the shaft
          float band = step(0.72, fract(y / 4.5 - uT * 1.6));     // crisp 1.2 m bands climbing at ~7 m/s
          vec3 c = mix(uCol, uAcc * 1.25, band);
          c *= 1.0 + 0.25 * sin(uT * 7.5);
          c = mix(uRim, c, smoothstep(0.18, 0.42, f));            // dark ink rim on the silhouette
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.core = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 1, 20, 1, false).translate(0, 0.5, 0), this.coreMat);
    // inverted-hull ink sleeve: a guaranteed dark silhouette around the core, even past the post pipeline's ink fade
    this.inkMat = new THREE.MeshBasicMaterial({ color: 0x1b2038, side: THREE.BackSide, toneMapped: false });
    this.coreInk = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.84, 1, 20, 1, false).translate(0, 0.5, 0), this.inkMat);
    // sheath: soft additive halo that pulses (bloom glow around the crisp core)
    this.shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uCol: { value: new THREE.Color() }, uT: { value: 0 }, uK: { value: 0.55 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uCol; uniform float uT; uniform float uK; varying vec2 vUv;
        void main(){ float a = pow(max(0.0, 1.0 - vUv.y), 1.2) * (0.6 + 0.4 * sin(uT * 7.5));
          float band = smoothstep(0.0, 0.1, fract(vUv.y * 9.0 - uT * 1.1)) * 0.45 + 0.55;
          gl_FragColor = vec4(uCol * band, a * 0.42 * uK); }`,
    });
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.3, 1, 24, 1, true).translate(0, 0.5, 0), this.shaftMat);
    // pulse rings: opaque HDR tori that climb the beacon and shrink (ink-outlined, bloom-lit)
    this.pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const torus = new THREE.TorusGeometry(1.7, 0.2, 6, 28).rotateX(Math.PI / 2);
    this.pulses = [];
    for (let k = 0; k < PULSE_N; k++) this.pulses.push(new THREE.Mesh(torus, this.pulseMat));

    // ---- rooftop marker: diamond pin + two stacked down-chevrons ----
    this.marker = new THREE.Group();
    this.pinMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, toneMapped: false });
    this.pin = new THREE.Mesh(pinGeometry(), this.pinMat);
    this.pin.scale.setScalar(1.7);
    this.pinInk = new THREE.Mesh(this.pin.geometry, this.inkMat);
    this.pinInk.scale.setScalar(1.12);
    this.pinInk.position.y = -2.1 * 0.12; // hull scales about the tip: re-centre it on the equator
    this.pin.add(this.pinInk);
    this.markChevMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const dchev = downChevronGeometry();
    this.markChevs = [new THREE.Mesh(dchev, this.markChevMat), new THREE.Mesh(dchev, this.markChevMat)];
    this.marker.add(this.pin, ...this.markChevs);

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
    // skater-side trail: same chevron cut-out, its own material (accent-tinted core colour)
    this.trailMat = groundMat();
    this.inkFlatMat = new THREE.MeshBasicMaterial({ color: 0x1b2038, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.trail = [];
    // ink underlay: the same cut-out 22% larger in dark ink just under each chevron (flat ground decals get no
    // depth-edge ink from the post pass, so the outline is baked in geometry)
    for (let k = 0; k < TRAIL_N; k++) {
      const c = new THREE.Mesh(chevGeo, this.trailMat), ink = new THREE.Mesh(chevGeo, this.inkFlatMat);
      ink.scale.setScalar(1.22); ink.position.set(0, -0.02, -0.08);
      c.add(ink);
      this.trail.push(c);
    }

    this.destGroup = new THREE.Group();
    this.destGroup.add(this.core, this.coreInk, this.shaft, ...this.pulses, this.marker, this.ring, ...this.chevrons);
    this.root.add(this.destGroup, ...this.trail);
    this.root.traverse((o) => { if (o.isMesh) { o.renderOrder = 10; o.castShadow = o.receiveShadow = false; o.frustumCulled = false; } });
    this.root.visible = false;
  }

  _setColor(P) {
    const key = `${P.kind}|${P.item}`;
    if (key === this._colKey) return;
    this._colKey = key;
    const pal = PALETTE[P.kind];
    const css = pal ? pal[0] : ITEMS[P.item]?.css ?? '#36e2ff';
    this._base.set(css);
    if (!pal) this._base.lerp(this._hdr.set(0xffffff), 0.28); // lift the muted item swatches so they glow
    this._accent.set(pal ? pal[1] : '#ffffff');
    this._hl.color = `#${this._base.getHexString()}`;
    this.shaftMat.uniforms.uCol.value.copy(this._base).multiplyScalar(1.6);
    // keep the body near 1.0 so it stays saturated against the sky; accents run hot for the bloom
    this.coreMat.uniforms.uCol.value.copy(this._base).multiplyScalar(1.05);
    this.coreMat.uniforms.uAcc.value.copy(this._accent).multiplyScalar(1.6);
    this.pinMat.color.copy(this._base).multiplyScalar(1.15);
    this.markChevMat.color.copy(this._accent).multiplyScalar(1.5);
    this.pulseMat.color.copy(this._accent).multiplyScalar(1.8);
    this.trailMat.color.copy(this._base).multiplyScalar(1.25);
  }

  _clearHighlight() {
    if (this._lit) { this._lit.guideHighlight = null; this._lit = null; }
  }

  /** Cached world-space roof top of the target hall (one Box3 pass per target change). */
  _roof(piece) {
    if (piece !== this._roofPiece) {
      this._roofPiece = piece;
      this._roofTop = (piece.y0 ?? 0) + 6;
      if (piece.mesh) { _box.setFromObject(piece.mesh); if (Number.isFinite(_box.max.y)) this._roofTop = _box.max.y; }
    }
    return this._roofTop;
  }

  _updateTrail(dt, sk, gx, gz, world, skater, actor, minDist, fullDist) {
    let dx = gx - sk.x, dz = gz - sk.z;
    const L = Math.hypot(dx, dz);
    if (L > 1e-3) { dx /= L; dz /= L; } else { dx = 0; dz = 1; }
    const yaw = Math.atan2(dx, dz); // local +Z (the V-tip) -> (dx, dz): pointing AT the target
    const tricking = skater.mode === 'air' || skater.mode === 'grind' || skater.mode === 'bail' || (actor?.mult ?? 1) > 1;
    this._trailK += ((tricking ? 0 : 1) - this._trailK) * Math.min(1, dt * (tricking ? 10 : 3));
    const far = Math.min(1, Math.max(0, (L - minDist) / Math.max(0.5, fullDist - minDist)));
    const tk = this._trailK * far * far * (3 - 2 * far);
    for (let k = 0; k < TRAIL_N; k++) {
      const c = this.trail[k];
      const ph = (this.t * TRAIL_SPEED + k / TRAIL_N) % 1;        // scrolls away from the rider, toward the target
      const s = TRAIL_SCALE * tk * Math.min(1, Math.sin(ph * Math.PI) * 1.8);
      if (s < 0.05) { c.visible = false; continue; }
      const d = TRAIL_NEAR + (TRAIL_FAR - TRAIL_NEAR) * ph;
      const x = sk.x + dx * d, z = sk.z + dz * d;
      c.visible = true;
      c.position.set(x, world.baseHeightAt(x, z) + 0.1, z);
      c.rotation.y = yaw;
      c.scale.setScalar(s);
    }
    return { dx, dz, L, yaw };
  }

  /**
   * @param {number} dt
   * @param {object} st  guide state from game/guide.js
   * @param {object} game  { world, skater, actor, camera, mode, tutorial }
   */
  update(dt, st, game) {
    this.t += dt;
    const world = game.world, skater = game.skater, sk = skater?.pos;

    // Tutorial steps with a world target: show the skater-side animated ground chevron trail leading toward it
    // (the tutorial marker itself handles the destination indicator). On Ghost recording steps ('ghost' / 'crew'),
    // only show the trail once the player actually starts recording a Ghost so it never misleads them while watching.
    if (st?.mode === 'tutorial' && game.mode !== 'build' && world && sk) {
      const tutStep = game.tutorial?.current?.();
      const recStep = tutStep?.id === 'ghost' || tutStep?.id === 'crew';
      const showTutTrail = !recStep || !!game.recorder?.active;
      const tutPos = showTutTrail ? game.tutorial?.worldTarget?.(game) : null;
      if (tutPos) {
        const tgt = tutStep?.target;
        const pal = tgt === 'dispatch' ? { kind: 'ship', item: '' }
          : tgt === 'smelter' ? { kind: 'drop', item: '' }
          : tgt === 'smelterBay' ? { kind: 'pickup', item: '' }
          : { kind: 'mine', item: 'ore' };
        this.root.visible = true;
        this.destGroup.visible = false;
        this._clearHighlight();
        this._setColor(pal);
        this._updateTrail(dt, sk, tutPos.x, tutPos.z, world, skater, game.actor, 7, 13);
        return;
      }
    }

    const P = st?.primary;
    const on = !!P?.active && st.mode === 'skate' && game.mode !== 'build';
    if (!on) { this.root.visible = false; this._clearHighlight(); this._trailK = 0; return; }
    this.root.visible = true;
    this.destGroup.visible = true;
    this._setColor(P);
    const t = this.t, pulse = 0.5 + 0.5 * Math.sin(t * 7.5);

    // building glow pulse via the World hook (cleared on the previous target when it changes)
    const piece = P.piece;
    if (piece !== this._lit) { this._clearHighlight(); if (piece) { this._lit = piece; } }
    if (piece) { this._hl.boost = 0.45 + 0.35 * Math.sin(t * 7.5); piece.guideHighlight = this._hl; }

    // footprint radius (seams use a fixed small ring)
    const fw = piece?.def?.fw ?? 2, fd = piece?.def?.fd ?? 2;
    // Pickups ring the side Output Bay pad; drops ring the front intake mouth; everything else the footprint.
    const local = piece?.def?.outputZone && (P.kind === 'pickup' || P.kind === 'drop');
    const R = local ? (P.kind === 'pickup' ? 2.3 : 2.6) : piece ? Math.hypot(fw, fd) * CELL * 0.5 + 0.8 : P.ringR ?? 2.2;
    const gx = P.x, gz = P.z;
    const gy = piece ? Math.max(piece.y0 ?? 0, world.baseHeightAt(gx, gz)) : world.baseHeightAt(gx, gz);

    // ---- rooftop marker + sky beacon ----
    // Halls / Dispatch: float well above the roof line (and any portal arch / gantry); ground targets: ~7 m up.
    const overRoof = piece && P.kind !== 'pickup';
    const y0 = piece?.y0 ?? gy;
    const markY = overRoof ? Math.max(this._roof(piece) + 4.5, y0 + (P.kind === 'ship' ? 28 : 18)) : gy + 7;
    const bob = Math.sin(t * 2.2) * 0.55;
    this.marker.position.set(gx, markY + bob, gz);
    this.pin.position.y = 0;
    this.pin.rotation.y = t * 1.6;
    // chevrons stacked under the pin, billboarded to the camera, stepping downward ("drop here")
    const cam = game.camera?.position;
    const yawCam = cam ? Math.atan2(cam.x - gx, cam.z - gz) : 0;
    for (let k = 0; k < 2; k++) {
      const c = this.markChevs[k], ph = (t * 0.9 + k * 0.5) % 1;
      c.position.y = -2.0 - ph * 3.2;
      c.rotation.y = yawCam;
      c.scale.setScalar(Math.max(0.01, Math.sin(ph * Math.PI)) * 1.35);
    }
    const coreY = markY + 5.2 + bob, top = gy + BEACON_TOP, H = Math.max(10, top - coreY);
    this.core.position.set(gx, coreY, gz);
    this.core.scale.set(1, H, 1);
    this.coreInk.position.copy(this.core.position);
    this.coreInk.scale.set(1, H, 1);
    this.coreMat.uniforms.uT.value = t;
    this.coreMat.uniforms.uH.value = H;
    this.shaft.position.set(gx, overRoof ? this._roof(piece) - 2 : gy + 2, gz);
    this.shaft.scale.set(1, top - this.shaft.position.y, 1);
    this.shaftMat.uniforms.uT.value = t;
    for (let k = 0; k < PULSE_N; k++) {
      const ph = (t * 0.42 + k / PULSE_N) % 1, p = this.pulses[k];
      p.position.set(gx, coreY + ph * H * 0.9, gz);
      p.scale.setScalar(Math.max(0.01, (1.25 - ph * 0.85) * Math.min(1, ph * 8)));
    }

    // ---- destination ring ----
    this.ring.position.set(gx, gy + 0.08, gz);
    if (Math.abs(R - this._ringR) > 0.01) {
      this._ringR = R;
      this.ring.geometry.dispose();
      this.ring.geometry = new THREE.RingGeometry(R - RING_W / 2, R + RING_W / 2, 72, 1).rotateX(-Math.PI / 2);
    }
    this.ringMat.color.copy(this._base).multiplyScalar(1.2 + 1.0 * pulse);

    // Skater-side chevron trail is tutorial-only; after the tutorial, keep the beacon/ring/approach chevrons clean.
    for (const c of this.trail) c.visible = false;
    this._trailK = 0;
    let dx = gx - sk.x, dz = gz - sk.z;
    const L = Math.hypot(dx, dz);
    if (L > 1e-3) { dx /= L; dz /= L; } else { dx = 0; dz = 1; }
    const yaw = Math.atan2(dx, dz);

    // ---- approach chevrons: on the lane from the player to the target, tips toward the target, scrolling inward ----
    const lane = Math.min(CHEV_SPAN, L - R - 1.5);
    if (lane < 2) { for (const c of this.chevrons) c.visible = false; return; }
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
