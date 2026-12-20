// Screen-space ink outlines + dual-filter (Kawase) bloom for the cel look.
//
//   1. scene  -> sceneRT (HalfFloat HDR colour + sampleable depth)
//   2. bloom: threshold + Kawase downsample x4 (1/2 .. 1/16 res), Kawase upsample x3
//   3. ink mask -> inkRT, 4. composite -> screen: depth/normal + Surface-ID ink outline (distance-attenuated, with a
//      sky-silhouette floor so far skylines keep a crisp edge), + bloom,
//      Direction G dark-indigo (#1B2038) graphic-novel ink. Anti-buzz guards for flat ground:
//        * single-pixel depth holes (T-junction cracks / sub-pixel seams between floor quads) are
//          detected against a 2-texel plane extrapolation and repaired before any edge test
//        * grazing-angle compensation: depth threshold *= 1 + (1 - |N·V|) * k
//        * stricter crease threshold on near-coplanar / grazing faces, faster interior-crease fade
//        * sharper crease threshold on non-floor faces (risers, wall corners, ramp lips, bevels)
//        * thin far geometry (28 m -> 85 m, 1-3 px wide) gets smoothly softened ink alpha
//      The ink mask is rendered to its own 8-bit target, then the composite runs an FXAA-style
//      directional smoothing on that mask only (no colour blur), ramped in with distance so
//      diagonal stay-cables / crane lattice lose their stair-steps while close-range character,
//      machine, ramp and riser lines stay crisp and bold.
//      renderer tone mapping + sRGB output (via ShaderMaterial tonemapping/colorspace chunks)
//
// Surface-ID: opaque cel materials write an integer region id into sceneRT's alpha (exact in
// HalfFloat up to 2048). id <= 1 = legacy surfaces (depth + crease ink, as before); ids >= 2 get
// ink where the id changes plus only strong (> ~68°) creases, so dense merged kit geometry stays
// clean. Transparent materials are switched to alpha-preserving blending so they never smear ids.
//
// The returned `composer` exposes render() / setSize(w, h) like EffectComposer so main.js
// and world/perf.js can drive it unchanged; `bloom.strength` / `bloom.threshold` /
// `bloom.radius` mirror UnrealBloomPass so applyRenderSettings() keeps working.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const MAX_BLOOM_LEVELS = 5;
// Graphics quality → bloom chain: levels deep and how far the first level is downsampled (1 = half res).
const BLOOM_QUALITY = { low: { levels: 3, start: 2 }, high: { levels: 4, start: 1 }, ultra: { levels: 5, start: 1 } };

const FS_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

// Dual-filter downsample: centre x4 + 4 diagonal bilinear taps, /8. First level also thresholds.
const DOWN_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;

vec3 pick( vec2 uv ) {
	vec3 c = texture2D( tSrc, uv ).rgb;
	#ifdef PREFILTER
		// Keep a non-finite HDR sample from spreading through the bloom pyramid.
		if ( any( isnan( c ) ) || any( isinf( c ) ) ) return vec3( 0.0 );
		float br = max( c.r, max( c.g, c.b ) );
		float soft = clamp( br - uThreshold + uKnee, 0.0, 2.0 * uKnee );
		soft = soft * soft / ( 4.0 * uKnee + 1e-4 );
		float w = max( soft, br - uThreshold ) / max( br, 1e-4 );
		c *= w;
		c /= 1.0 + max( c.r, max( c.g, c.b ) ) * 0.25; // tame fireflies
	#endif
	return c;
}

void main() {
	vec2 o = uSrcTexel;
	vec3 s = pick( vUv ) * 4.0;
	s += pick( vUv + vec2( -o.x, -o.y ) );
	s += pick( vUv + vec2(  o.x, -o.y ) );
	s += pick( vUv + vec2( -o.x,  o.y ) );
	s += pick( vUv + vec2(  o.x,  o.y ) );
	gl_FragColor = vec4( s * 0.125, 1.0 );
}
`;

// Dual-filter upsample (8 taps, tent) from the lower level + this level's downsample.
const UP_FRAG = /* glsl */`
uniform sampler2D tLow;
uniform sampler2D tCur;
uniform vec2 uLowTexel;
uniform float uSpread;
varying vec2 vUv;
void main() {
	vec2 h = uLowTexel * 0.5 * uSpread;
	vec3 s = texture2D( tLow, vUv + vec2( -h.x * 2.0, 0.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( -h.x, h.y ) ).rgb * 2.0;
	s += texture2D( tLow, vUv + vec2( 0.0, h.y * 2.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( h.x, h.y ) ).rgb * 2.0;
	s += texture2D( tLow, vUv + vec2( h.x * 2.0, 0.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( h.x, -h.y ) ).rgb * 2.0;
	s += texture2D( tLow, vUv + vec2( 0.0, -h.y * 2.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( -h.x, -h.y ) ).rgb * 2.0;
	gl_FragColor = vec4( s / 12.0 + texture2D( tCur, vUv ).rgb, 1.0 );
}
`;

const INK_FRAG = /* glsl */`
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform vec4 uProj;          // P00, P11, P20, P21
uniform vec3 uInk;
uniform float uInkStrength;
uniform float uThickness;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uDepthSens;
uniform float uNormalSens;
uniform float uIdStrength;
uniform float uKitCrease;
uniform float uSkyFloor;
uniform float uGrazeK;
uniform vec3 uUpView;        // world up in view space
uniform float uCreaseFadeNear;
uniform float uCreaseFadeFar;
uniform float uWallCrease;     // crease-threshold scale on non-floor faces (|N.y| < 0.92)
uniform vec2 uThinFar;         // far-plane thin-geometry ink softening: start/end distance (m)
uniform float uThinSoft;       // max alpha reduction on thin far geometry
uniform vec2 uAARange;         // distance (m) over which mask smoothing ramps from uAANear to 1
uniform float uAANear;         // mask-smoothing amount at close range (keeps near ink bold)
varying vec2 vUv;

float viewZ( float d ) { return perspectiveDepthToViewZ( d, uNear, uFar ); }
vec3 viewPos( vec2 uv, float z ) {
	vec2 ndc = uv * 2.0 - 1.0;
	return vec3( ( ndc + uProj.zw ) * ( -z ) / uProj.xy, z );
}

float inkIdOf( vec2 uv ) { return floor( texture2D( tColor, uv ).a + 0.5 ); }
// 1 where the neighbour is another opted-in region with a lower id (one-sided -> 1px line).
float idStep( float idC, float idN, float dN ) { return ( dN < 1.0 && idN > 1.5 && idN < idC - 0.5 ) ? 1.0 : 0.0; }

// Repair a 1-pixel depth outlier: if neighbour N (one texel out) sits behind the plane through the
// centre but the pixel two texels out (N2) lands back on that plane, N is a crack/seam hole.
// wO is the opposite neighbour (plane slope), all values are reciprocal depth (affine on planes).
float holeFix( float wC, float wN, float wN2, float wO, out float hole ) {
	float slope = wC - wO;                   // step per texel toward N
	float expN = wC + slope, expN2 = wC + 2.0 * slope;
	float tol = 0.004 * wC + abs( slope ) * 0.35;
	hole = ( wN < expN - tol && abs( wN2 - expN2 ) < tol ) ? 1.0 : 0.0;
	return mix( wN, expN, hole );
}

void main() {
	vec4 cC = texture2D( tColor, vUv );
	float idC = floor( cC.a + 0.5 );
	vec2 o = uTexel * uThickness;
	vec2 uvL = vUv - vec2( o.x, 0.0 ), uvR = vUv + vec2( o.x, 0.0 );
	vec2 uvD = vUv - vec2( 0.0, o.y ), uvU = vUv + vec2( 0.0, o.y );
	float dC = texture2D( tDepth, vUv ).x;
	float dL = texture2D( tDepth, uvL ).x, dR = texture2D( tDepth, uvR ).x;
	float dD = texture2D( tDepth, uvD ).x, dU = texture2D( tDepth, uvU ).x;

	float ink = 0.0, aa = 1.0;
	if ( dC < 1.0 ) {
		// Reciprocal depth is affine in screen space on planes: its Laplacian is ~0 on flat
		// surfaces (even at grazing angles) and spikes at silhouettes.
		float wC = -1.0 / viewZ( dC );
		float wL = -1.0 / viewZ( dL ), wR = -1.0 / viewZ( dR ), wD = -1.0 / viewZ( dD ), wU = -1.0 / viewZ( dU );
		// Single-pixel hole repair (kills the isolated ink dots along floor seams / tile corners).
		float wL2 = -1.0 / viewZ( texture2D( tDepth, vUv - vec2( 2.0 * o.x, 0.0 ) ).x );
		float wR2 = -1.0 / viewZ( texture2D( tDepth, vUv + vec2( 2.0 * o.x, 0.0 ) ).x );
		float wD2 = -1.0 / viewZ( texture2D( tDepth, vUv - vec2( 0.0, 2.0 * o.y ) ).x );
		float wU2 = -1.0 / viewZ( texture2D( tDepth, vUv + vec2( 0.0, 2.0 * o.y ) ).x );
		float hL, hR, hD, hU;
		float wLf = holeFix( wC, wL, wL2, wR, hL ), wRf = holeFix( wC, wR, wR2, wL, hR );
		float wDf = holeFix( wC, wD, wD2, wU, hD ), wUf = holeFix( wC, wU, wU2, wD, hU );
		wL = wLf; wR = wRf; wD = wDf; wU = wUf;
		float zC = -1.0 / wC, zL = -1.0 / wL, zR = -1.0 / wR, zD = -1.0 / wD, zU = -1.0 / wU;

		// Surface orientation from the derivative normal (dFdx/dFdy of view position).
		vec3 pC = viewPos( vUv, zC );
		vec3 nDeriv = normalize( cross( dFdx( pC ), dFdy( pC ) ) );
		float facing = abs( dot( nDeriv, normalize( -pC ) ) );
		float graze = 1.0 - facing;
		// Ground-likeness: compensation targets floors / decks, not the rims of upright objects
		// (so skater, rail and ramp silhouettes against the nearby floor keep their ink).
		float ground = smoothstep( 0.55, 0.85, dot( nDeriv, uUpView ) );

		float lapX = wL + wR - 2.0 * wC;
		float lapY = wD + wU - 2.0 * wC;
		// near side only (centre in front of its neighbours) so ink sits on the object
		float nearSide = max( -lapX, -lapY ) / wC;
		float anySide = max( abs( lapX ), abs( lapY ) ) / wC;
		// Grazing-angle compensation: flat ground seen edge-on never sparks false depth edges.
		float dSens = uDepthSens * ( 1.0 + graze * uGrazeK * ground );
		float depthEdge = smoothstep( dSens, dSens * 2.5, nearSide );

		// Normal discontinuities: four quadrant normals around the pixel from reconstructed
		// view-space positions; on a plane they agree, across a crease they don't.
		vec3 pL = viewPos( uvL, zL ) - pC, pR = viewPos( uvR, zR ) - pC;
		vec3 pD = viewPos( uvD, zD ) - pC, pU = viewPos( uvU, zU ) - pC;
		vec3 nA = normalize( cross( pR, pU ) );
		vec3 nB = normalize( cross( pU, pL ) );
		vec3 nC = normalize( cross( pL, pD ) );
		vec3 nD = normalize( cross( pD, pR ) );
		float crease = max( 1.0 - dot( nA, nC ), 1.0 - dot( nB, nD ) );
		crease = max( crease, max( 1.0 - dot( nA, nB ), 1.0 - dot( nC, nD ) ) );
		float continuous = 1.0 - smoothstep( dSens * 0.6, dSens * 1.2, anySide );
		bool kitC = idC > 1.5;
		// Near-coplanar jitter (terrain / floor quads) needs a bigger crease to count, more so at
		// grazing angles where reconstructed normals get noisy.
		float nSens = ( kitC ? uKitCrease : uNormalSens ) * ( 1.0 + graze * ( 0.35 + 0.9 * ground ) );
		// Architectural faces (stair risers, retaining-wall corners, ramp lips, bevels) take a
		// sharper crease threshold; floors (|N.y| >= 0.92) keep the strict anti-buzz threshold
		// so tile seams / corner dots stay clean.
		float wall = 1.0 - smoothstep( 0.88, 0.94, abs( dot( nDeriv, uUpView ) ) );
		nSens *= mix( 1.0, kitC ? mix( 1.0, uWallCrease, 0.5 ) : uWallCrease, wall );
		float normalEdge = smoothstep( nSens, nSens * 1.8, crease ) * continuous * smoothstep( 0.08, 0.24, facing );

		float idEdge = 0.0;
		if ( kitC ) {
			idEdge = max( max( idStep( idC, inkIdOf( uvL ), dL ), idStep( idC, inkIdOf( uvR ), dR ) ),
				max( idStep( idC, inkIdOf( uvD ), dD ), idStep( idC, inkIdOf( uvU ), dU ) ) ) * uIdStrength;
		}

		float fade = 1.0 - smoothstep( uFadeNear, uFadeFar, -zC );
		// Interior creases / region lines fade sooner than silhouettes (no far-field shimmer).
		float creaseFade = 1.0 - smoothstep( uCreaseFadeNear, uCreaseFadeFar, -zC );
		// Silhouettes against the sky keep a minimum ink weight so distant skylines stay crisp
		// (repaired holes never count as sky).
		float skyN = max( max( step( 1.0, dL ) * ( 1.0 - hL ), step( 1.0, dR ) * ( 1.0 - hR ) ),
			max( step( 1.0, dD ) * ( 1.0 - hD ), step( 1.0, dU ) * ( 1.0 - hU ) ) );
		float depthFade = max( fade, skyN * uSkyFloor );
		// Thin far geometry (crane struts, cables, rails 1-3 px wide: the centre sits in front of
		// BOTH opposite neighbours) would otherwise turn solid ink and staircase; soften its alpha.
		// Diagonal checks too, so 45-degree stay-cables / lattice struts register as thin.
		float thinX = smoothstep( 0.02, 0.1, ( wC - max( wL, wR ) ) / wC );
		float thinY = smoothstep( 0.02, 0.1, ( wC - max( wD, wU ) ) / wC );
		float wNE = -1.0 / viewZ( texture2D( tDepth, vUv + o ).x ), wSW = -1.0 / viewZ( texture2D( tDepth, vUv - o ).x );
		float wNW = -1.0 / viewZ( texture2D( tDepth, vUv + vec2( -o.x, o.y ) ).x ), wSE = -1.0 / viewZ( texture2D( tDepth, vUv + vec2( o.x, -o.y ) ).x );
		float thinD = smoothstep( 0.02, 0.1, ( wC - max( wNE, wSW ) ) / wC );
		thinD = max( thinD, smoothstep( 0.02, 0.1, ( wC - max( wNW, wSE ) ) / wC ) );
		float distRamp = smoothstep( uThinFar.x, uThinFar.y, -zC );
		float thinFar = max( max( thinX, thinY ), thinD ) * distRamp * uThinSoft;
		ink = max( depthEdge * depthFade * ( 1.0 - thinFar ), max( normalEdge, idEdge ) * creaseFade ) * uInkStrength;
		aa = mix( uAANear, 1.0, smoothstep( uAARange.x, uAARange.y, -zC ) );
	}
	gl_FragColor = vec4( clamp( ink, 0.0, 1.0 ), aa, 0.0, 1.0 );
}
`;

// Final composite: FXAA-style directional smoothing of the ink MASK (r = ink, g = smoothing
// amount), so diagonal lines get sub-pixel coverage without blurring scene colour, then bloom,
// tone mapping and sRGB output.
const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D tColor;
uniform sampler2D tInk;
uniform sampler2D tBloom;
uniform vec2 uTexel;
uniform vec3 uInk;
uniform float uBloom;
uniform float uInkOn;
varying vec2 vUv;

float inkAt( vec2 uv ) { return texture2D( tInk, uv ).r; }

void main() {
	vec3 col = texture2D( tColor, vUv ).rgb;
	if ( uInkOn > 0.5 ) {
		vec2 m = texture2D( tInk, vUv ).rg;
		float ink = m.r;
		float nw = inkAt( vUv + vec2( -uTexel.x, uTexel.y ) ), ne = inkAt( vUv + uTexel );
		float sw = inkAt( vUv - uTexel ), se = inkAt( vUv + vec2( uTexel.x, -uTexel.y ) );
		float lo = min( ink, min( min( nw, ne ), min( sw, se ) ) );
		float hi = max( ink, max( max( nw, ne ), max( sw, se ) ) );
		if ( hi - lo > 0.05 ) {
			// Edge tangent from the 4-corner gradient; sample along it (never across it).
			vec2 dir = vec2( ( nw + ne ) - ( sw + se ), ( nw + sw ) - ( ne + se ) );
			float reduce = max( ( nw + ne + sw + se ) * 0.03125, 1.0 / 128.0 );
			dir = clamp( dir / ( min( abs( dir.x ), abs( dir.y ) ) + reduce ), -4.0, 4.0 ) * uTexel;
			float a = 0.5 * ( inkAt( vUv - dir * ( 1.0 / 6.0 ) ) + inkAt( vUv + dir * ( 1.0 / 6.0 ) ) );
			float b = a * 0.5 + 0.25 * ( inkAt( vUv - dir * 0.5 ) + inkAt( vUv + dir * 0.5 ) );
			float smoothInk = ( b < lo || b > hi ) ? a : b;
			// smoothstep alpha ramp keeps the AA'd coverage from going grey/mushy mid-line
			smoothInk = mix( smoothInk, smoothstep( 0.0, 1.0, smoothInk ), 0.35 );
			ink = mix( ink, smoothInk, m.g );
		}
		col = mix( col, uInk, clamp( ink, 0.0, 1.0 ) );
	}
	col += texture2D( tBloom, vUv ).rgb * uBloom;
	gl_FragColor = vec4( col, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}
`;

function makeTarget(w, h, extra = {}) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    generateMipmaps: false,
    ...extra,
  });
  rt.texture.generateMipmaps = false;
  return rt;
}

export class PostComposer {
  constructor(renderer, scene, camera, opts = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = true;
    this.passes = [];

    const size = renderer.getSize(new THREE.Vector2());
    this.width = size.x;
    this.height = size.y;
    const pr = renderer.getPixelRatio();
    const W = Math.max(1, Math.floor(size.x * pr)), H = Math.max(1, Math.floor(size.y * pr));
    // Multisampling a float colour target with an attached depth texture forces a full-size
    // colour/depth resolve before every post pass. Some drivers stall on that resolve when a
    // new transparent FX material enters the scene. The final ink pass already supplies AA.
    const samples = 0;

    const depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedInt248Type);
    depthTexture.format = THREE.DepthStencilFormat;
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
    this.sceneRT = makeTarget(W, H, { depthBuffer: true, stencilBuffer: true, depthTexture, samples });
    this.sceneRT.texture.name = 'GW.scene';
    // 8-bit ink mask (r = ink alpha, g = smoothing amount), bilinear for sub-pixel FXAA taps.
    this.inkRT = new THREE.WebGLRenderTarget(W, H, {
      type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false, generateMipmaps: false,
    });
    this.inkRT.texture.name = 'GW.inkMask';

    this.down = [];
    this.up = [];
    for (let i = 0; i < MAX_BLOOM_LEVELS; i++) this.down.push(makeTarget(1, 1));
    for (let i = 0; i < MAX_BLOOM_LEVELS - 1; i++) this.up.push(makeTarget(1, 1));
    this.bloomLevels = BLOOM_QUALITY.high.levels;
    this.bloomStart = BLOOM_QUALITY.high.start;

    const downUniforms = () => ({
      tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() },
      uThreshold: { value: 1 }, uKnee: { value: 0.25 },
    });
    this.prefilterMat = new THREE.ShaderMaterial({
      name: 'GW.BloomPrefilter', defines: { PREFILTER: 1 }, uniforms: downUniforms(),
      vertexShader: FS_VERT, fragmentShader: DOWN_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.downMat = new THREE.ShaderMaterial({
      name: 'GW.KawaseDown', uniforms: downUniforms(),
      vertexShader: FS_VERT, fragmentShader: DOWN_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.upMat = new THREE.ShaderMaterial({
      name: 'GW.KawaseUp',
      uniforms: { tLow: { value: null }, tCur: { value: null }, uLowTexel: { value: new THREE.Vector2() }, uSpread: { value: 1 } },
      vertexShader: FS_VERT, fragmentShader: UP_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.inkMat = new THREE.ShaderMaterial({
      name: 'GW.InkMask',
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        tDepth: { value: depthTexture },
        uTexel: { value: new THREE.Vector2(1 / W, 1 / H) },
        uNear: { value: 0.25 },
        uFar: { value: 2000 },
        uProj: { value: new THREE.Vector4(1, 1, 0, 0) },
        uInk: { value: new THREE.Color(0x1b2038) },
        uInkStrength: { value: 0.95 },
        uThickness: { value: 1 },
        uFadeNear: { value: 45 },
        uFadeFar: { value: 170 },
        uDepthSens: { value: 0.035 },
        uNormalSens: { value: 0.34 },
        uIdStrength: { value: 1 },
        uKitCrease: { value: 0.62 },
        uSkyFloor: { value: 0.4 },
        uGrazeK: { value: 2.6 },
        uUpView: { value: new THREE.Vector3(0, 1, 0) },
        uCreaseFadeNear: { value: 32 },
        uCreaseFadeFar: { value: 120 },
        uWallCrease: { value: 0.7 },
        uThinFar: { value: new THREE.Vector2(28, 85) },
        uThinSoft: { value: 0.6 },
        uAARange: { value: new THREE.Vector2(10, 28) },
        uAANear: { value: 0.25 },
      },
      vertexShader: FS_VERT, fragmentShader: INK_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.compositeMat = new THREE.ShaderMaterial({
      name: 'GW.InkComposite',
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        tInk: { value: this.inkRT.texture },
        tBloom: { value: null },
        uTexel: { value: new THREE.Vector2(1 / W, 1 / H) },
        uInk: { value: null },
        uBloom: { value: 0 },
        uInkOn: { value: 1 },
      },
      vertexShader: FS_VERT, fragmentShader: COMPOSITE_FRAG, depthTest: false, depthWrite: false,
    });
    // one shared ink colour: outline.color edits reach the composite
    this.compositeMat.uniforms.uInk = this.inkMat.uniforms.uInk;
    this.quad = new FullScreenQuad(null);
    this._black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this._black.needsUpdate = true;

    const self = this;
    this.bloom = {
      enabled: true,
      strength: 0.35,
      threshold: 1.0,
      radius: 0.45,
      knee: 0.25,
      get pass() { return self; },
    };
    const cu = this.inkMat.uniforms;
    this.outline = {
      enabled: true,
      strength: 0.95,
      get color() { return cu.uInk.value; },
      get thickness() { return cu.uThickness.value; }, set thickness(v) { cu.uThickness.value = v; },
      get fadeNear() { return cu.uFadeNear.value; }, set fadeNear(v) { cu.uFadeNear.value = v; },
      get fadeFar() { return cu.uFadeFar.value; }, set fadeFar(v) { cu.uFadeFar.value = v; },
      get depthSensitivity() { return cu.uDepthSens.value; }, set depthSensitivity(v) { cu.uDepthSens.value = v; },
      get normalSensitivity() { return cu.uNormalSens.value; }, set normalSensitivity(v) { cu.uNormalSens.value = v; },
      get idStrength() { return cu.uIdStrength.value; }, set idStrength(v) { cu.uIdStrength.value = v; },
      get kitCrease() { return cu.uKitCrease.value; }, set kitCrease(v) { cu.uKitCrease.value = v; },
      get skyFloor() { return cu.uSkyFloor.value; }, set skyFloor(v) { cu.uSkyFloor.value = v; },
      get grazeK() { return cu.uGrazeK.value; }, set grazeK(v) { cu.uGrazeK.value = v; },
      get creaseFadeNear() { return cu.uCreaseFadeNear.value; }, set creaseFadeNear(v) { cu.uCreaseFadeNear.value = v; },
      get creaseFadeFar() { return cu.uCreaseFadeFar.value; }, set creaseFadeFar(v) { cu.uCreaseFadeFar.value = v; },
      get wallCrease() { return cu.uWallCrease.value; }, set wallCrease(v) { cu.uWallCrease.value = v; },
      get thinSoft() { return cu.uThinSoft.value; }, set thinSoft(v) { cu.uThinSoft.value = v; },
      get thinFar() { return cu.uThinFar.value; },
      get aaRange() { return cu.uAARange.value; },
      get aaNear() { return cu.uAANear.value; }, set aaNear(v) { cu.uAANear.value = v; },
    };
    this._alphaSafe = new WeakSet();
    this._frame = 0;
    this._renderFailures = 0;
    this._needsFramebufferCheck = true;
    this.setSize(this.width, this.height);
  }

  setSize(w, h) {
    this.width = w;
    this.height = h;
    const pr = this.renderer.getPixelRatio();
    const W = Math.max(1, Math.floor(w * pr)), H = Math.max(1, Math.floor(h * pr));
    this.sceneRT.setSize(W, H);
    this._needsFramebufferCheck = true;
    this.inkRT.setSize(W, H);
    this.inkMat.uniforms.uTexel.value.set(1 / W, 1 / H);
    this.compositeMat.uniforms.uTexel.value.set(1 / W, 1 / H);
    // 1px ink at 1080p, proportionally thicker on taller (hi-dpi / 4K) framebuffers
    this.inkMat.uniforms.uThickness.value = Math.max(1, Math.round(H / 1080));
    let bw = Math.max(1, W >> (this.bloomStart - 1)), bh = Math.max(1, H >> (this.bloomStart - 1));
    for (let i = 0; i < MAX_BLOOM_LEVELS; i++) {
      // unused deeper levels shrink to 1x1 so they hold no GPU memory
      const on = i < this.bloomLevels;
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
      this.down[i].setSize(on ? bw : 1, on ? bh : 1);
      if (i < MAX_BLOOM_LEVELS - 1) this.up[i].setSize(on ? bw : 1, on ? bh : 1);
    }
  }

  /** 'off' | 'low' (3 levels from 1/4 res) | 'high' (4 levels from 1/2) | 'ultra' (5 levels: wider, smoother glow). */
  setBloomQuality(q) {
    this.bloom.enabled = q !== 'off';
    const cfg = BLOOM_QUALITY[q];
    if (!cfg || (cfg.levels === this.bloomLevels && cfg.start === this.bloomStart)) return;
    this.bloomLevels = cfg.levels;
    this.bloomStart = cfg.start;
    this.setSize(this.width, this.height);
  }

  setPixelRatio() { this.setSize(this.width, this.height); }

  _blit(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  /**
   * Transparent passes must not touch the Surface-ID alpha. Swap plain Normal/Additive blending for
   * the identical colour equation with alpha factors (0, 1). Rechecked every 30 frames for new objects.
   */
  _protectIds() {
    const done = this._alphaSafe;
    const fix = (m) => {
      if (!m || !m.transparent || done.has(m)) return;
      done.add(m);
      if (m.premultipliedAlpha) return;
      if (m.blending !== THREE.NormalBlending && m.blending !== THREE.AdditiveBlending) return;
      m.blendDst = m.blending === THREE.AdditiveBlending ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendEquation = THREE.AddEquation;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
      m.blendEquationAlpha = THREE.AddEquation;
      m.blending = THREE.CustomBlending;
    };
    this.scene.traverse((o) => {
      if (!o.material) return;
      if (Array.isArray(o.material)) o.material.forEach(fix); else fix(o.material);
    });
  }

  _renderBloom() {
    const b = this.bloom;
    // first downsample (full -> 1/2) with threshold
    const pf = this.prefilterMat.uniforms;
    pf.tSrc.value = this.sceneRT.texture;
    pf.uSrcTexel.value.set(1 / this.sceneRT.width, 1 / this.sceneRT.height);
    pf.uThreshold.value = b.threshold;
    pf.uKnee.value = Math.max(1e-3, b.knee * Math.max(b.threshold, 0.05));
    this._blit(this.prefilterMat, this.down[0]);
    const du = this.downMat.uniforms;
    const L = this.bloomLevels;
    for (let i = 1; i < L; i++) {
      const src = this.down[i - 1];
      du.tSrc.value = src.texture;
      du.uSrcTexel.value.set(1 / src.width, 1 / src.height);
      this._blit(this.downMat, this.down[i]);
    }
    const uu = this.upMat.uniforms;
    uu.uSpread.value = 1 + b.radius;
    let low = this.down[L - 1];
    for (let i = L - 2; i >= 0; i--) {
      uu.tLow.value = low.texture;
      uu.tCur.value = this.down[i].texture;
      uu.uLowTexel.value.set(1 / low.width, 1 / low.height);
      this._blit(this.upMat, this.up[i]);
      low = this.up[i];
    }
    return this.up[0].texture;
  }

  render() {
    const r = this.renderer, cam = this.camera;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    try {
      r.autoClear = true;

      // 1. scene -> HDR target with depth (alpha = Surface-ID)
      if (this._frame++ % 30 === 0) this._protectIds();
      r.setRenderTarget(this.sceneRT);
      // Check completeness on first use and after a resize, without a per-frame GPU sync.
      if (this._needsFramebufferCheck) {
        const gl = r.getContext();
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`GW scene framebuffer incomplete: 0x${status.toString(16)}`);
        const error = gl.getError();
        if (error !== gl.NO_ERROR) throw new Error(`GW scene framebuffer GL error: 0x${error.toString(16)}`);
        this._needsFramebufferCheck = false;
      }
      r.render(this.scene, cam);

      // 2. bloom
      const b = this.bloom;
      const bloomOn = b.enabled !== false && b.strength > 0.0001;
      const cu = this.compositeMat.uniforms;
      cu.tBloom.value = bloomOn ? this._renderBloom() : this._black;
      cu.uBloom.value = bloomOn ? b.strength / this.bloomLevels : 0;

      // 3. ink mask (skipped entirely when outlines are off)
      const iu = this.inkMat.uniforms;
      const inkOn = this.outline.enabled && cam.isPerspectiveCamera && this.outline.strength > 0;
      if (inkOn) {
        const p = cam.projectionMatrix.elements;
        iu.uProj.value.set(p[0], p[5], p[8], p[9]);
        iu.uUpView.value.set(0, 1, 0).transformDirection(cam.matrixWorldInverse);
        iu.uNear.value = cam.near ?? 0.25;
        iu.uFar.value = cam.far ?? 2000;
        iu.uInkStrength.value = this.outline.strength;
        this._blit(this.inkMat, this.inkRT);
      }
      cu.tInk.value = inkOn ? this.inkRT.texture : this._black;
      cu.uInkOn.value = inkOn ? 1 : 0;

      // 4. AA'd ink + bloom composite + tone map / sRGB to screen
      this._blit(this.compositeMat, null);
      this._renderFailures = 0;
    } catch (error) {
      if (++this._renderFailures <= 3 || this._renderFailures % 120 === 0) console.error('[GW render] postprocess failed; drawing scene directly', error);
      // A post-pass failure must still present a current frame to the canvas.
      r.setRenderTarget(null);
      r.clear();
      r.render(this.scene, cam);
    } finally {
      r.autoClear = prevAutoClear;
      r.setRenderTarget(prevTarget);
    }
  }

  dispose() {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.inkRT.dispose();
    for (const rt of this.down) rt.dispose();
    for (const rt of this.up) rt.dispose();
    this.prefilterMat.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.inkMat.dispose();
    this.compositeMat.dispose();
    this._black.dispose();
    this.quad.dispose();
  }
}

/**
 * Build the cel post pipeline.
 * @returns {{ composer: PostComposer, bloom: object, outline: object, render(): void, setSize(w:number,h:number): void, dispose(): void }}
 */
export function createPostPipeline(renderer, scene, camera, opts = {}) {
  const composer = new PostComposer(renderer, scene, camera, opts);
  return {
    composer,
    bloom: composer.bloom,
    outline: composer.outline,
    render: () => composer.render(),
    setSize: (w, h) => composer.setSize(w, h),
    dispose: () => composer.dispose(),
  };
}
