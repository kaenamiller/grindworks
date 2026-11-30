// Bright 2-tone cel kit (Jet Set Radio feel). Same exports as before so pieces/skater keep working.
//
// toon() returns a CelMaterial: a MeshLambertMaterial patched via onBeforeCompile with
//   * hard N·L terminator at CEL_THRESHOLD, antialiased with fwidth(N·L) * 0.5
//   * cool periwinkle, saturation-boosted shadows (never grey/brown)
//   * a thin sunlit rim accent so silhouettes pop
//   * optional, very subtle world-space surface variation (uGrime uniform)
// Every CelMaterial shares ONE program ('jsr-cel-v1'); per-material values are uniforms.
// Compatible with map, emissive, vertexColors/instanceColor, InstancedMesh, BatchedMesh,
// receiveShadow (PCF/basic/VSM sun + directional + spot + point) and fog.
import * as THREE from 'three';

const CEL_KEY = 'jsr-cel-v1';

/** Shared look uniforms — tweak `.value` at runtime and every cel material follows. */
export const celUniforms = {
  uCelThreshold: { value: 0.18 },
  uCelShadow: { value: new THREE.Vector3(0.608, 0.659, 0.847) }, // ≈ #9ba8d8 periwinkle
  uCelSat: { value: 1.15 },
  uCelRim: { value: 0.35 },
};

let gradientMap = null;
export function getGradientMap() {
  if (gradientMap) return gradientMap;
  const data = new Uint8Array([120, 120, 120, 255, 255, 255, 255, 255]);
  gradientMap = new THREE.DataTexture(data, 2, 1, THREE.RGBAFormat);
  gradientMap.minFilter = THREE.NearestFilter;
  gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

// Soft, light value noise — surface variation only, no dark blotches.
let grimeTex = null;
function getGrimeTex() {
  if (grimeTex) return grimeTex;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const d = img.data;
  let s = 90210;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < S * S; i++) {
    const v = 150 + (rnd() * 0.6 + rnd() * 0.4) * 105;
    const o = i * 4;
    d[o] = d[o + 1] = d[o + 2] = v;
    d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  grimeTex = new THREE.CanvasTexture(c);
  grimeTex.wrapS = grimeTex.wrapT = THREE.RepeatWrapping;
  grimeTex.colorSpace = THREE.NoColorSpace;
  return grimeTex;
}

const CEL_PARS = /* glsl */`
varying vec3 vViewPosition;
varying vec3 vCelWorld;
uniform float uCelThreshold;
uniform vec3 uCelShadow;
uniform float uCelSat;
uniform float uCelRim;
uniform float uGrime;
uniform sampler2D celGrimeMap;

struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};

// Unshadowed colour of the light currently being evaluated (set by the light loops),
// so the shadow factor can be recovered as a scalar and folded into the 2-tone band.
vec3 celRef = vec3( 0.0 );
float celLuma( const in vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
float celLit = 0.0;

void RE_Direct_Cel( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float NdotL = dot( geometryNormal, directLight.direction );
	float fw = max( fwidth( NdotL ) * 0.5, 1e-4 );
	float shadow = clamp( celLuma( directLight.color ) / max( celLuma( celRef ), 1e-5 ), 0.0, 1.0 );
	float lit = smoothstep( uCelThreshold - fw, uCelThreshold + fw, NdotL ) * shadow;
	celLit = max( celLit, lit );
	vec3 sunDiffuse = celRef * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directDiffuse += lit * sunDiffuse;
	// rim accent: thin crisp band on grazing, sun-facing edges
	float rimT = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
	float fr = max( fwidth( rimT ) * 0.5, 1e-4 );
	float rim = smoothstep( 0.68 - fr, 0.68 + fr, rimT ) * smoothstep( uCelThreshold, uCelThreshold + 0.35, NdotL );
	reflectedLight.directDiffuse += rim * lit * uCelRim * sunDiffuse;
}

void RE_IndirectDiffuse_Cel( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}

#define RE_Direct RE_Direct_Cel
#define RE_IndirectDiffuse RE_IndirectDiffuse_Cel
`;

const CEL_SHADOW_TINT = /* glsl */`
#include <lights_fragment_end>
{
	// Cool-tinted, saturation-boosted shadow side: whatever the sun doesn't reach.
	vec3 ind = reflectedLight.indirectDiffuse;
	vec3 tinted = ind * uCelShadow;
	tinted = max( mix( vec3( celLuma( tinted ) ), tinted, uCelSat ), 0.0 );
	reflectedLight.indirectDiffuse = mix( tinted, ind, celLit );
}
`;

const CEL_GRIME = /* glsl */`
#include <color_fragment>
{
	vec2 guv = vCelWorld.xz * 0.11 + vCelWorld.xy * 0.035;
	float gr = texture2D( celGrimeMap, guv ).r;
	diffuseColor.rgb *= 1.0 - uGrime * ( 1.0 - gr );
}
`;

const CEL_WORLD_VERTEX = /* glsl */`
#include <project_vertex>
{
	vec4 celWP = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		celWP = batchingMatrix * celWP;
	#endif
	#ifdef USE_INSTANCING
		celWP = instanceMatrix * celWP;
	#endif
	vCelWorld = ( modelMatrix * celWP ).xyz;
}
`;

let lightsBegin = null;
function celLightsBegin() {
  // Record each light's unshadowed colour right after its info is fetched.
  lightsBegin ??= THREE.ShaderChunk.lights_fragment_begin.replace(
    /(get\w+LightInfo\s*\([^;]*\);)/g,
    '$1\n\t\tcelRef = directLight.color;',
  );
  return lightsBegin;
}

// ---------------------------------------------------------------------------------------------
// Kit mode (GW_KIT): dense merged architecture/machine meshes in ONE draw. Everything the shader
// needs is packed into the `uv` attribute so it survives world/batching.js (which keeps only
// position/normal/uv and re-transforms normals):
//   uv.x = sRGB colour as a 24-bit integer (r·65536 + g·256 + b)
//   uv.y = inkId (0..2047) + 2048·glow (0..7) + 16384·trimTile (0..63) + 1048576·trimScale (0..3)
// The trim sheet is sampled triplanar in object space, so no real UVs are needed.
// ---------------------------------------------------------------------------------------------
const KIT_VERT_PARS = /* glsl */`
varying vec3 vKitCol;
varying vec4 vKitMeta;   // ink, glow, trim tile, tile size (m)
varying vec3 vKitP;
varying vec3 vKitN;
vec3 kitSRGB( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) ); }
`;
const KIT_VERT = /* glsl */`
{
	float kc = floor( uv.x + 0.5 ), km = floor( uv.y + 0.5 );
	vKitCol = kitSRGB( vec3( floor( kc / 65536.0 ), mod( floor( kc / 256.0 ), 256.0 ), mod( kc, 256.0 ) ) / 255.0 );
	float kScale = floor( km / 1048576.0 );
	km -= kScale * 1048576.0;
	float kTrim = floor( km / 16384.0 );
	km -= kTrim * 16384.0;
	float kGlow = floor( km / 2048.0 );
	vKitMeta = vec4( km - kGlow * 2048.0, kGlow * 0.5, kTrim, 0.5 * exp2( kScale ) );
	vKitP = position;
	vKitN = normal;
}
`;
const KIT_FRAG_PARS = /* glsl */`
varying vec3 vKitCol;
varying vec4 vKitMeta;
varying vec3 vKitP;
varying vec3 vKitN;
uniform sampler2D uTrimMap;
`;
const KIT_COLOR = /* glsl */`
{
	vec3 kitTex = vec3( 1.0 );
	if ( vKitMeta.z > 0.5 ) {
		vec3 an = abs( vKitN );
		vec2 tp = an.y > max( an.x, an.z ) ? vKitP.xz : ( an.x > an.z ? vKitP.zy : vKitP.xy );
		tp /= vKitMeta.w;
		vec2 f = fract( tp );
		float col = mod( vKitMeta.z, 8.0 ), row = floor( vKitMeta.z / 8.0 );
		vec2 tuv = vec2( col * 128.0 + 4.0 + f.x * 120.0, 1024.0 - row * 128.0 - 124.0 + f.y * 120.0 ) / 1024.0;
		float g = 120.0 / 1024.0;
		kitTex = textureGrad( uTrimMap, tuv, dFdx( tp ) * g, dFdy( tp ) * g ).rgb;
	}
	diffuseColor.rgb *= vKitCol * kitTex;
}
`;
const KIT_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
totalEmissiveRadiance = emissive * vKitCol * vKitMeta.y;
`;
// Surface-ID ink: opaque cel surfaces write their region id into the (otherwise unused) alpha
// of the HDR scene target. id 1 = legacy (depth + crease ink); ids >= 2 opt in to region ink.
const INK_WRITE = /* glsl */`
#include <dithering_fragment>
#ifdef OPAQUE
	#ifdef GW_KIT
		gl_FragColor.a = floor( vKitMeta.x + 0.5 );
	#else
		gl_FragColor.a = uInkId;
	#endif
#endif
`;

function patchCel(shader, mat) {
  Object.assign(shader.uniforms, celUniforms);
  shader.uniforms.uGrime = mat.celGrime;
  shader.uniforms.uInkId = mat.celInk;
  shader.uniforms.celGrimeMap = { value: getGrimeTex() };
  const kit = mat.celKit;
  if (kit) shader.uniforms.uTrimMap = mat.celTrim;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vCelWorld;${kit ? KIT_VERT_PARS : ''}`)
    .replace('#include <project_vertex>', CEL_WORLD_VERTEX + (kit ? KIT_VERT : ''));
  let frag = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform float uInkId;${kit ? KIT_FRAG_PARS : ''}`)
    .replace('#include <lights_lambert_pars_fragment>', CEL_PARS)
    .replace('#include <color_fragment>', (kit ? KIT_COLOR : '') + CEL_GRIME)
    .replace('#include <lights_fragment_begin>', celLightsBegin())
    .replace('#include <lights_fragment_end>', CEL_SHADOW_TINT)
    .replace('#include <dithering_fragment>', INK_WRITE);
  if (kit) frag = frag.replace('#include <emissivemap_fragment>', KIT_EMISSIVE);
  shader.fragmentShader = kit ? `#define GW_KIT\n${frag}` : frag;
}

/** Lambert + 2-tone cel patch. Subclass so clone()/copy() keep the shader patch and uGrime. */
export class CelMaterial extends THREE.MeshLambertMaterial {
  constructor(params) {
    super();
    this.isCelMaterial = true;
    this.celGrime = { value: 0.06 };
    this.celInk = { value: 1 };
    this.celTrim = { value: null };
    this.celKit = false;
    this.onBeforeCompile = (shader) => patchCel(shader, this);
    if (params) this.setValues(params);
  }
  get grime() { return this.celGrime.value; }
  set grime(v) { this.celGrime.value = v; }
  /** Surface-ID for the ink pass (1 = legacy depth/crease ink, 2..2047 = region ink). */
  get inkId() { return this.celInk.value; }
  set inkId(v) { this.celInk.value = v; }
  customProgramCacheKey() { return this.celKit ? `${CEL_KEY}-kit` : CEL_KEY; }
  copy(src) {
    super.copy(src);
    if (src.celGrime) this.celGrime.value = src.celGrime.value;
    if (src.celInk) this.celInk.value = src.celInk.value;
    if (src.celTrim) this.celTrim.value = src.celTrim.value;
    this.celKit = !!src.celKit;
    return this;
  }
}

const matCache = new Map();
/**
 * Bright cel material. Accepts the old PBR options (roughness, metalness, wear, …) for
 * compatibility; they no longer tint the colour. `grime` maps to a subtle uGrime uniform.
 */
export function toon(color, opts = {}) {
  const grime = (opts.grime ?? 0.12) * 0.35;
  const key = `${color}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? ''}|${opts.map ? opts.map.uuid : ''}|${opts.transparent ? opts.opacity : ''}|${opts.roughness ?? ''}|${opts.metalness ?? ''}|${grime}|${opts.wear ?? ''}|${opts.side ?? ''}|${opts.alphaTest ?? ''}|${opts.flatShading ? 1 : ''}|${opts.vertexColors ? 1 : ''}|${opts.inkId ?? ''}|${opts.kit ? (opts.trimMap?.uuid ?? 'kit') : ''}`;
  if (!opts.noCache && matCache.has(key)) return matCache.get(key);
  const m = new CelMaterial({
    color: new THREE.Color(color),
    map: opts.map ?? null,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? (opts.transparent ? false : true),
    side: opts.side ?? THREE.FrontSide,
    flatShading: !!opts.flatShading,
    vertexColors: !!opts.vertexColors,
    alphaTest: opts.alphaTest ?? 0,
    aoMap: opts.aoMap ?? null,
    normalMap: opts.normalMap ?? null,
  });
  m.celGrime.value = grime;
  if (opts.inkId !== undefined) m.celInk.value = opts.inkId;
  if (opts.kit) { m.celKit = true; m.celTrim.value = opts.trimMap ?? null; }
  if (!opts.noCache) matCache.set(key, m);
  return m;
}

const outlineMat = new THREE.MeshBasicMaterial({
  color: 0x1c1630,
  side: THREE.BackSide,
  transparent: true,
  opacity: 0.55,
});
export function getOutlineMaterial() { return outlineMat; }

/**
 * Formerly an inverted-hull outline. Ink lines now come from the screen-space pass in
 * postprocess.js (no duplicated geometry, no doubled draw calls), so this is a no-op.
 */
export function addOutlines(root) { return root; }

export function neon(color, intensity = 2.2) {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    toneMapped: false,
  });
}

/** Box helper: returns a shadowed toon box mesh. */
export function box(w, h, d, color, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), opts.material ?? toon(color, opts));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
