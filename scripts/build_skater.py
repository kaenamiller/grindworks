# GRINDWORKS skater generator: 100% original, code-authored stylised rider + flexing board.
#
#   blender --background --factory-startup --python scripts/build_skater.py -- public/models/skater.glb
#
# Direction G "industrial transit-skater": athletic ~6-head proportions, integrated full-face aero comms
# helmet (white shell, charcoal chin guard, flush recessed cyan wraparound visor), cropped charcoal/white technical shell with a safety-coral chest harness,
# articulated slate cargo pants, chunky white/coral high-tops and a snug lumbar tech-pack whose magnetic
# rack (the `rack` bone) carries cargo chips. No crate, no floating gear.
#
# Everything is modelled in three.js coordinates (Y up, rider faces +Z) in the *bind pose* of the
# procedural driver rig in src/render/skaterModel.js (hips yaw 0, limbs straight, arms A-posed by
# ARM_A). The runtime skins with  boneMatrix = rootInv * driverWorld * inverse(driverBind),  so only
# the joint POSITIONS below must match RIG / BIND in skaterModel.js; Blender bone orientation is
# irrelevant. Weights are authored per cage ring/part and smoothed by Catmull-Clark subdivision.
#
# Garment overlays (panels, harness straps, pockets, pack) are *conformed*: they are built after the
# surface they sit on has been subdivided, snapped onto it with a BVH and offset along its normal, and
# they inherit the same weight function, so they ride the skin exactly and never tear or float.
# Crevice AO is ray-cast per vertex, multiplied into the colours and also stored in COLOR_0.a so
# runtime zone recolouring keeps the shading.
#
# Output: one skinned mesh, 4 primitives (Body = vertex colours with AO in alpha, Grip, DeckBottom, Visor),
# custom attribute _ZONE (0 fixed, 1 jacket, 2 pants, 3 skin, 4 hair, 5 deck), meshopt.
import bpy, bmesh, math, sys, os
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'public/models/skater.glb')

# ---------------------------------------------------------------- rig spec (keep in sync with skaterModel.js)
HIP_Y, HIP_X, THIGH, SHIN = 1.09, 0.14, 0.445, 0.445
SHOULDER_X, SHOULDER_Y, UPPER, FORE, ARM_A = 0.245, 0.44, 0.305, 0.305, 0.22
HEAD_Y, HOOD = 0.68, (0.0, 0.475, -0.105)
BOARD_Y, NOSE_Z, TRUCK_Z, TRUCK_Y = 0.16, 0.36, 0.30, -0.037
RACK = (0.0, 0.115, -0.225)
STANCE = 1.12  # hips yaw; shoes point toe-side along the hips' facing in board space

def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def norm(a):
    l = math.sqrt(dot(a, a)) or 1.0
    return (a[0] / l, a[1] / l, a[2] / l)
def dist(a, b): return math.sqrt(dot(sub(a, b), sub(a, b)))
def lerp(a, b, t): return a + (b - a) * t
def lerp3(a, b, t): return (lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t))
def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)

HIPS = (0.0, HIP_Y, 0.0)
def leg_joints(side):
    hip = (side * HIP_X, HIP_Y, 0.0)
    knee = (hip[0], HIP_Y - THIGH, 0.0)
    return hip, knee, (hip[0], HIP_Y - THIGH - SHIN, 0.0)
def arm_joints(side):
    sh = (side * SHOULDER_X, HIP_Y + SHOULDER_Y, 0.0)
    d = (side * math.sin(ARM_A), -math.cos(ARM_A), 0.0)
    el = add(sh, mul(d, UPPER))
    return sh, el, add(el, mul(d, FORE)), d
HEAD = (0.0, HIP_Y + HEAD_Y, 0.0)
HOOD_W = add(HIPS, HOOD)
RACK_W = add(HIPS, RACK)
TOE = (-math.sin(STANCE), 0.0, math.cos(STANCE))   # shoe forward (toe-side of the deck)
TOE_SIDE = (TOE[2], 0.0, -TOE[0])

def srgb(h):
    def c(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c((h >> 16) & 255), c((h >> 8) & 255), c(h & 255))

# Direction G palette (keep LOOK in skaterModel.js in sync for the zone colours).
# Mid-value slates (not near-black) so the 2-tone cel shader keeps distinct lit / shadow bands.
PAL = dict(
    jacket=0x3d485e, pants=0x465672, skin=0xc99272, hair=0x1a1d26, deck=0xf26438,
    white=0xf3f1ea, shell=0xf4f6f9, coral=0xf26438, coral_dk=0xd8512c, char=0x323a4a, char2=0x2a3140,
    tread=0x262a33, lens=0x36e2ff, metal=0xc8d0db, wheel=0xf2ead8, cuff=0xe8e6de, knee=0x354259,
    pocket=0x354259, mouth=0x7d4640, grey=0xc9ced8, sock=0x2a3140,
)
ZONE = dict(jacket=1, pants=2, skin=3, hair=4, deck=5)
# AO groups: 0 no AO & never occludes (board, tiny trim), 1 core, 2 arm L, 3 arm R, 4 leg L, 5 leg R,
# 6 straps/trim (darken the fine jacket around them), 7 broad flat panels (coarse: only body-scale AO)
AO_OCCLUDERS = {1: (1, 4, 5, 6, 7), 2: (2, 1), 3: (3, 1), 4: (4, 1), 5: (5, 1), 6: (1, 6, 7), 7: (1, 4, 5)}
MAT_BODY, MAT_GRIP, MAT_BOTTOM, MAT_VISOR = 0, 1, 2, 3

# ---------------------------------------------------------------- part builder
class Part:
    def __init__(self, name, color, subsurf=1, hard=False, mat=0, zone=None, normals='closed', ao=1, build=None):
        self.name, self.subsurf, self.hard, self.mat, self.normals, self.ao = name, subsurf, hard, mat, normals, ao
        self.color = srgb(PAL[color]) if isinstance(color, str) else color
        self.zone = ZONE.get(color, 0) if zone is None else zone
        self.build = build   # deferred builder: called with the part once earlier surfaces exist
        self.v, self.w, self.f, self.fm = [], [], [], []
        self.drop = set()   # faces deleted after normals are fixed (hidden undersides of overlays)
    def vert(self, p, w):
        tot = sum(w.values()) or 1.0
        self.v.append(p); self.w.append({k: x / tot for k, x in w.items() if x > 1e-4}); return len(self.v) - 1
    def face(self, idx, mat=None):
        self.f.append(list(idx)); self.fm.append(self.mat if mat is None else mat)

PARTS = []
def part(*a, **k):
    p = Part(*a, **k); PARTS.append(p); return p

def frame(d):
    d = norm(d)
    ref = (0.0, 0.0, 1.0) if abs(d[2]) < 0.9 else (1.0, 0.0, 0.0)
    u = norm(cross(ref, d)); return u, norm(cross(d, u))

def se(c, s, p):  # superellipse coordinate
    return math.copysign(abs(c) ** (2.0 / p), c), math.copysign(abs(s) ** (2.0 / p), s)

def loft(P, rings, caps=(True, True), closed=False, drop_edge=None):
    """rings: list of (points, weights). Closed loops of equal length, quads between them."""
    ids = [[P.vert(p, w) for p in pts] for pts, w in rings]
    n = len(ids[0])
    pairs = list(zip(ids, ids[1:])) + ([(ids[-1], ids[0])] if closed else [])
    for a, b in pairs:
        for i in range(n):
            j = (i + 1) % n
            if i == drop_edge: P.drop.add(len(P.f))
            P.face((a[i], a[j], b[j], b[i]))
    if not closed:
        if caps[0]: P.face(list(reversed(ids[0])))
        if caps[1]: P.face(ids[-1])
    return ids

def hring(c, rx, rz, n, p=2.0, phase=0.0, dz=0.0, wobble=None):
    out = []
    for i in range(n):
        a = phase + 2 * math.pi * i / n
        x, z = se(math.cos(a), math.sin(a), p)
        k = 1.0 + (wobble(a) if wobble else 0.0)
        out.append((c[0] + rx * x * k, c[1], c[2] + (rz * z + dz * max(0.0, z)) * k))
    return out

def tring(c, d, r1, r2, n, p=2.0, spin=None, shape=None):
    u, w = frame(d) if spin is None else spin
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        x, z = se(math.cos(a), math.sin(a), p)
        k = shape(a, x, z) if shape else 1.0
        out.append(add(c, add(mul(u, r1 * x * k), mul(w, r2 * z * k))))
    return out

def sweep(P, path, radius, n, weights, caps=True, p=2.0):
    """Tube along a polyline. radius(t) and weights(t) take t in [0,1]."""
    rings, L = [], len(path)
    for i, c in enumerate(path):
        t = i / (L - 1)
        d = sub(path[min(i + 1, L - 1)], path[max(i - 1, 0)])
        r = radius(t); r1, r2 = (r if isinstance(r, tuple) else (r, r))
        rings.append((tring(c, d, r1, r2, n, p), weights(t)))
    return loft(P, rings, (caps, caps))

def lathe(P, center, profile, n, weights, axis='y', p=2.0, rz_scale=1.0, deform=None, closed=False):
    """Surface of revolution; profile = [(r, h)] from bottom to top; r == 0 ends become poles.
    closed=True joins the last profile ring back to the first (a torus-like band with thickness)."""
    rings, poles = [], [None, None]
    for k, (r, h) in enumerate(profile):
        if r <= 1e-6:
            poles[0 if k == 0 else 1] = (h, k); continue
        pts = []
        for i in range(n):
            a = 2 * math.pi * i / n
            x, z = se(math.cos(a), math.sin(a), p)
            q = (r * x, h, r * z * rz_scale) if axis == 'y' else (h, r * x, r * z * rz_scale)
            q = add(center, q)
            pts.append(deform(q) if deform else q)
        rings.append((pts, weights(h)))
    ids = loft(P, rings, (poles[0] is None, poles[1] is None), closed=closed)
    for slot, ring, flip in ((0, ids[0], True), (1, ids[-1], False)):
        if poles[slot] is None: continue
        h = poles[slot][0]
        q = add(center, (0.0, h, 0.0) if axis == 'y' else (h, 0.0, 0.0))
        c = P.vert(deform(q) if deform else q, weights(h))
        for i in range(n):
            j = (i + 1) % n
            P.face((ring[j], ring[i], c) if flip else (ring[i], ring[j], c))
    return ids

def box(P, segs, fn, weights, skip_inner=False):
    """Lattice cube surface on [-1,1]^3 with segs=(a,b,c); fn(u,v,w)->point; weights(u,v,w)->dict."""
    a, b, c = segs
    idx = {}
    def vid(i, j, k):
        key = (i, j, k)
        if key not in idx:
            u, v, w = -1 + 2 * i / a, -1 + 2 * j / b, -1 + 2 * k / c
            idx[key] = P.vert(fn(u, v, w), weights(u, v, w))
        return idx[key]
    def grid(n1, n2, mk):
        for s in range(n1):
            for t in range(n2):
                q = [mk(s, t), mk(s + 1, t), mk(s + 1, t + 1), mk(s, t + 1)]
                P.face([vid(*x) for x in q])
    grid(b, c, lambda s, t: (0, s, t)); grid(b, c, lambda s, t: (a, s, t))
    grid(a, c, lambda s, t: (s, 0, t)); grid(a, c, lambda s, t: (s, b, t))
    first = len(P.f)
    grid(a, b, lambda s, t: (s, t, 0))
    if skip_inner: P.drop.update(range(first, len(P.f)))
    grid(a, b, lambda s, t: (s, t, c))

def ellipsoid_fn(c, r, squash=None):
    def fn(u, v, w):
        l = math.sqrt(u * u + v * v + w * w) or 1.0
        q = (u / l, v / l, w / l)
        if squash: q = squash(q)
        return add(c, (q[0] * r[0], q[1] * r[1], q[2] * r[2]))
    return fn

def basis_fn(origin, ax, ay, az, shape):
    """shape(u,v,w)->(x,y,z) in local axes; returned in world via basis."""
    def fn(u, v, w):
        x, y, z = shape(u, v, w)
        return add(origin, add(mul(ax, x), add(mul(ay, y), mul(az, z))))
    return fn

W = lambda **k: k

# ---------------------------------------------------------------- conforming (BVH snap onto built surfaces)
SURF = {}   # part name -> BVHTree in three.js coordinates (filled while objects are created)
def snap(target, p):
    loc, nrm, _, _ = SURF[target].find_nearest(Vector(p))
    return (loc.x, loc.y, loc.z), norm((nrm.x, nrm.y, nrm.z))

def conform_box(P, target, segs, approx, off, weights):
    """Box lattice whose (u,v) face is projected onto `target`; w in [-1,1] -> normal offset off(u,v,w)."""
    cache = {}
    def fn(u, v, w):
        key = (round(u, 6), round(v, 6))
        if key not in cache: cache[key] = snap(target, approx(u, v))
        s, n = cache[key]
        return add(s, mul(n, off(u, v, w)))
    box(P, segs, fn, lambda u, v, w: weights(cache[(round(u, 6), round(v, 6))][0]), skip_inner=True)

def ribbon(P, target, path, width, base, thick, weights, closed=False, res=0.034, lay=None):
    """Flat strap of `width` lying on `target` along an approximate polyline (snapped), offset base..base+thick."""
    pts = []
    segs = list(zip(path, path[1:] + ([path[0]] if closed else [])))
    for a, b in segs:
        n = max(1, int(math.ceil(dist(a, b) / res)))
        for k in range(n): pts.append(lerp3(a, b, k / n))
    if not closed: pts.append(path[-1])
    S = [snap(target, p) for p in pts]
    L, rings = len(S), []
    for i, (s, nm) in enumerate(S):
        prv = S[(i - 1) % L][0] if (closed or i > 0) else s
        nxt = S[(i + 1) % L][0] if (closed or i < L - 1) else s
        side = norm(cross(nm, norm(sub(nxt, prv))))
        hi = thick * (lay(i) if lay else 1.0)
        ring = []
        for sgn, up in ((-1, 0.0), (1, 0.0), (1, 1.0), (-1, 1.0)):
            q, qn = snap(target, add(s, mul(side, sgn * width / 2)))
            ring.append(add(q, mul(qn, base + hi * up)))
        rings.append((ring, weights(s)))
    loft(P, rings, closed=closed, drop_edge=0)

# ================================================================ HEAD: integrated full-face aero comms helmet
# One envelope drives every helmet layer so they nest exactly:
#   core (charcoal, closed, off -0.022) < visor (off -0.010..-0.003) < shell / chin guard (off -0.015..+0.005)
# The shell's thick lower lip and the chin guard's upper lip both swallow the visor edges, so the cyan lens
# sits flush and recessed in a window between the matte-white upper shell and the charcoal chin/cheek frame.
# The face is fully enclosed, so no skull/face geometry is modelled (skin zone survives on the neck).
HC = add(HEAD, (0.0, 0.03, 0.0))
def head_w(*a): return W(head=1)
HELM_TOP = 0.172
HELM_PROFILE = [  # y (rel. HC), rx, rz front, rz back   (bottom -> crown)
    (-0.168, 0.052, 0.074, 0.050), (-0.148, 0.090, 0.116, 0.082), (-0.112, 0.122, 0.140, 0.120),
    (-0.07, 0.142, 0.152, 0.152), (-0.02, 0.152, 0.159, 0.172), (0.03, 0.154, 0.160, 0.178),
    (0.075, 0.146, 0.151, 0.172), (0.12, 0.118, 0.122, 0.140), (0.152, 0.076, 0.078, 0.088), (HELM_TOP, 0.0, 0.0, 0.0)]
def helm_env(a, y, off=0.0):
    """Helmet envelope at angle a (0 = face / +Z), height y (rel. HC), pushed outward along the ring by off."""
    P_ = HELM_PROFILE
    y = max(P_[0][0], min(P_[-1][0], y))
    for (y0, rx0, rf0, rb0), (y1, rx1, rf1, rb1) in zip(P_, P_[1:]):
        if y <= y1:
            t = (y - y0) / (y1 - y0); t = t * t * (3 - 2 * t) * 0.5 + t * 0.5; break
    rx, rf, rb = lerp(rx0, rx1, t), lerp(rf0, rf1, t), lerp(rb0, rb1, t)
    c = math.cos(a)
    rz = lerp(rb, rf, smooth(-0.35, 0.35, c))
    return (HC[0] + (rx + off) * math.sin(a), HC[1] + y, HC[2] + (rz + off) * c)
def brow(a):   # angular V brow cutout: the shell dips to a point over the nose bridge, rising to the temples
    return 0.047 + 0.035 * min(1.0, abs(a) / 0.66)
def visor_top(a): return brow(a) + 0.011
def visor_bot(a): return -0.073 + 0.066 * (abs(a) / 1.45) ** 2  # taller lens, sweeping up toward the cheeks
def shell_rim(a):   # brow line over the visor, angular cheek drop, swept nape
    x = abs(a)
    return brow(a) - 0.174 * smooth(0.98, 1.44, x) - 0.032 * smooth(2.0, 3.0, x) + 0.01 * smooth(1.44, 1.9, x)

# charcoal core: closed inner helmet (visible only through the lens edges / from below)
core = part('helmet_core', 'char2', subsurf=0, ao=0)
NC = 14
cys = [-0.165, -0.13, -0.08, -0.03, 0.02, 0.07, 0.115, 0.15]
cids = loft(core, [([helm_env(2 * math.pi * i / NC, y, -0.022) for i in range(NC)], W(head=1)) for y in cys], caps=(False, False))
for ring, y, flip in ((cids[0], -0.17, True), (cids[-1], HELM_TOP - 0.012, False)):
    c = core.vert(add(HC, (0.0, y, 0.0)), W(head=1))
    for i in range(NC):
        j = (i + 1) % NC
        core.face((ring[j], ring[i], c) if flip else (ring[i], ring[j], c))

# matte-white upper shell with a thick lower lip
helmet = part('helmet', 'shell', subsurf=1)
NA = 18
def shell_pt(a, s, off):
    r = shell_rim(a)
    return helm_env(a, r + (HELM_TOP - r) * s ** 0.95, off)
rings = []
for s_, off in ((0.0, -0.015), (0.0, 0.004), (0.06, 0.005), (0.24, 0.005), (0.46, 0.005), (0.66, 0.005), (0.84, 0.005)):
    rings.append(([shell_pt(2 * math.pi * i / NA - math.pi, s_, off) for i in range(NA)], W(head=1)))
ids = loft(helmet, rings, caps=(False, False))
crown = helmet.vert(add(HC, (0.0, HELM_TOP + 0.005, 0.0)), W(head=1))
for i in range(NA):
    helmet.face((ids[-1][i], ids[-1][(i + 1) % NA], crown))

# contoured charcoal chin guard / cheek frame (aero jaw ridge), lip swallowing the visor's lower edge
chin = part('chin_guard', 'char', subsurf=1)
CH_A = 1.78
def chin_top(a):
    x = abs(a)
    return lerp(visor_bot(a) + 0.012, shell_rim(a) + 0.014, smooth(1.3, 1.5, x))
def chin_bot(a): return -0.168 + 0.05 * smooth(0.7, 1.78, abs(a))
def chin_fn(u, v, w):
    a = u * CH_A
    y = lerp(chin_bot(a), chin_top(a), (v + 1) / 2)
    jaw = 0.012 * max(0.0, math.cos(a)) ** 3 * math.sin(math.pi * (v + 1) / 2) ** 0.7
    return helm_env(a, y, lerp(-0.015, 0.0045 + jaw, (w + 1) / 2))
box(chin, (10, 2, 1), chin_fn, head_w)
# coral chin vent slats
vent = part('chin_vent', 'coral', subsurf=0, hard=True, ao=0)
for k in (-1, 0, 1):
    box(vent, (1, 1, 1), lambda u, v, w, k=k: helm_env(k * 0.2 + u * 0.06, -0.112 + v * 0.007, 0.012 + 0.004 * (w + 1) / 2 + 0.006), head_w)

# glowing wraparound visor (own material -> emissive), recessed inside the window frame
visor = part('visor', 'lens', subsurf=1, mat=MAT_VISOR)
VA = 1.45
def visor_fn(u, v, w):
    a = u * VA
    y = lerp(visor_bot(a) - 0.004, visor_top(a) + 0.006, (v + 1) / 2)
    return helm_env(a, y, lerp(-0.010, -0.003, (w + 1) / 2) + 0.003 * (1 - v * v))
box(visor, (10, 1, 1), visor_fn, head_w)

# charcoal aero crest running brow -> nape
crest = part('helmet_crest', 'char', subsurf=1)
cpath = [shell_pt(0.0, s_, 0.008) for s_ in (0.16, 0.45, 0.75)] + [add(HC, (0.0, HELM_TOP + 0.008, 0.0))] + \
        [shell_pt(math.pi, s_, 0.008) for s_ in (0.75, 0.45, 0.2, 0.03)]
crings = []
for i, c in enumerate(cpath):
    nrm = norm(sub(c, HC)); t = i / (len(cpath) - 1)
    wdt = 0.03 * (0.7 + 0.5 * math.sin(t * math.pi))
    crings.append(([add(c, add(mul((1, 0, 0), wdt * x), mul(nrm, 0.012 * z))) for x, z in
                    ((-1, -0.6), (1, -0.6), (0.75, 1), (-0.75, 1))], W(head=1)))
loft(crest, crings)
# coral rear tab
tab = part('helmet_tab', 'coral', subsurf=1)
box(tab, (1, 1, 1), lambda u, v, w: shell_pt(math.pi + u * 0.3, 0.1 + 0.1 * (v + 1), 0.008 + 0.004 * (w + 1)), head_w)
# beveled ear pods + coral rings: they cover the shell / chin-guard junction on each cheek
for s in (-1, 1):
    pc = add(HC, (s * 0.148, -0.03, -0.012))
    pod = part('ear_pod', 'char', subsurf=0, hard=True)
    lathe(pod, pc, [(0.0, -0.02 * s), (0.056, -0.02 * s), (0.06, 0.0), (0.056, 0.016 * s), (0.042, 0.028 * s), (0.0, 0.03 * s)],
          16, head_w, axis='x')
    ring_ = part('ear_ring', 'coral', subsurf=0, hard=True)
    lathe(ring_, pc, [(0.0, 0.029 * s), (0.031, 0.0295 * s), (0.033, 0.034 * s), (0.0, 0.035 * s)], 12, head_w, axis='x')

# ---------------------------------------------------------------- neck
neck = part('neck', 'skin', subsurf=1)
sweep(neck, [(0, 1.53, -0.008), (0, 1.62, -0.004), (0, 1.71, 0.006)], lambda t: (0.05, 0.048), 8,
      lambda t: W(torso=1 - smooth(0.25, 0.9, t), head=smooth(0.25, 0.9, t)), caps=False)

# ================================================================ JACKET: cropped technical shell
def torso_w(y):
    h = smooth(1.20, 1.04, y)
    return W(hips=h, torso=1 - h)
tw = lambda p: torso_w(p[1])
TORSO = [  # y, rx, rz, front bulge   (athletic V: broad shoulders, tapered waist)
    (1.08, 0.198, 0.148, 0.0), (1.15, 0.194, 0.145, 0.0), (1.24, 0.204, 0.148, 0.008), (1.33, 0.226, 0.156, 0.016),
    (1.42, 0.244, 0.158, 0.016), (1.49, 0.246, 0.150, 0.006), (1.545, 0.205, 0.130, 0.0), (1.585, 0.13, 0.098, 0.0),
    (1.612, 0.08, 0.072, 0.0)]
def torso_at(a, y, out=0.0):
    """Approximate torso surface point (a = 0 front / +Z); exact placement comes from snap()."""
    for (y0, rx0, rz0, d0), (y1, rx1, rz1, d1) in zip(TORSO, TORSO[1:]):
        if y <= y1 or (y1, rx1) == TORSO[-1][:2]:
            t = max(0.0, min(1.0, (y - y0) / (y1 - y0))); break
    rx, rz, dz = lerp(rx0, rx1, t), lerp(rz0, rz1, t), lerp(d0, d1, t)
    z = math.cos(a)
    return ((rx + out) * math.sin(a), y, -0.005 + (rz + out) * z + dz * max(0.0, z))
jacket = part('jacket', 'jacket', subsurf=1)
loft(jacket, [(hring((0, y, -0.005), rx, rz, 14, p=2.35, phase=math.pi / 14, dz=dz), torso_w(y)) for y, rx, rz, dz in TORSO],
     caps=(True, False))
SNAP_TARGETS = {'jacket'}

def jacket_overlays(_):
    # white chest panel (chevron lower edge) + white upper-back yoke
    p = part('chest_panel', 'white', subsurf=0, hard=True, ao=7)
    conform_box(p, 'jacket', (10, 7, 1),
                lambda u, v: torso_at(u * 1.3, lerp(1.25 + 0.09 * abs(u) ** 1.2, 1.585 - 0.01 * abs(u), (v + 1) / 2)),
                lambda u, v, w: 0.0015 + 0.005 * (w + 1) / 2, tw)
    p = part('back_yoke', 'white', subsurf=0, hard=True, ao=7)
    conform_box(p, 'jacket', (10, 5, 1),
                lambda u, v: torso_at(math.pi + u * 1.3, lerp(1.40 - 0.05 * (1 - u * u), 1.585 - 0.01 * abs(u), (v + 1) / 2)),
                lambda u, v, w: 0.0015 + 0.005 * (w + 1) / 2, tw)
    # centre-front zip seam
    p = part('zip', 'char2', subsurf=0, hard=True, ao=6)
    ribbon(p, 'jacket', [(0, 1.10, 0.3), (0, 1.30, 0.3), (0, 1.58, 0.2)], 0.012, 0.0, 0.0085, tw)
    # ribbed white cropped hem band (coral straps anchor over it; charcoal belt below = crisp edge vs slate pants)
    p = part('hem', 'white', subsurf=0, hard=True, zone=0, ao=6)
    ribbon(p, 'jacket', [torso_at(2 * math.pi * i / 28, 1.112, 0.05) for i in range(28)], 0.036, 0.0, 0.016, tw,
           closed=True, res=0.022, lay=lambda i: 1.0 if i % 2 else 0.9)
    # safety-coral harness: shoulder straps cross as an X on the back, chest strap + buckle on the front
    for s, base in ((-1, 0.0068), (1, 0.0068)):
        p = part('harness', 'coral', subsurf=0, hard=True, ao=6)
        path = [torso_at(s * 0.62, 1.122, 0.1), (s * 0.085, 1.38, 0.35), (s * 0.098, 1.50, 0.3), (s * 0.106, 1.64, -0.005),
                (s * 0.10, 1.50, -0.3), (s * 0.13, 1.36, -0.35), torso_at(math.pi - s * 0.98, 1.122, 0.1)]
        ribbon(p, 'jacket', path, 0.044, base, 0.007, tw, res=0.04)
    p = part('chest_strap', 'coral', subsurf=0, hard=True, ao=6)
    ribbon(p, 'jacket', [torso_at(-0.95, 1.38, 0.1), (0, 1.385, 0.35), torso_at(0.95, 1.38, 0.1)], 0.032, 0.0095, 0.006, tw)
    p = part('buckle', 'char', subsurf=0, hard=True, ao=6)
    conform_box(p, 'jacket', (2, 1, 1), lambda u, v: (u * 0.032, 1.383 + v * 0.026, 0.3),
                lambda u, v, w: 0.014 + 0.012 * (w + 1) / 2 * (1 - 0.3 * u * u), tw)
    p = part('buckle_pin', 'metal', subsurf=0, hard=True, ao=0)
    conform_box(p, 'jacket', (1, 1, 1), lambda u, v: (u * 0.012, 1.383 + v * 0.012, 0.3),
                lambda u, v, w: 0.024 + 0.006 * (w + 1) / 2, tw)
    p = part('back_strap', 'coral', subsurf=0, hard=True, ao=6)
    ribbon(p, 'jacket', [torso_at(math.pi + 0.75, 1.44, 0.1), (0, 1.44, -0.35), torso_at(math.pi - 0.75, 1.44, 0.1)], 0.03, 0.0095, 0.006, tw)
    p = part('back_plate', 'char', subsurf=0, hard=True, ao=6)
    conform_box(p, 'jacket', (2, 1, 1), lambda u, v: (u * 0.04, 1.44 + v * 0.026, -0.3),
                lambda u, v, w: 0.013 + 0.01 * (w + 1) / 2, tw)
    for s in (-1, 1):  # strap anchor clips at the hem
        for a in (s * 0.62, math.pi - s * 0.98):
            p = part('strap_clip', 'char', subsurf=0, hard=True, ao=6)
            c = torso_at(a, 1.14, 0.1)
            conform_box(p, 'jacket', (1, 1, 1), lambda u, v, c=c, a=a: add(c, (u * 0.026 * math.cos(a), v * 0.016, -u * 0.026 * math.sin(a))),
                        lambda u, v, w: 0.012 + 0.01 * (w + 1) / 2, tw)
    # lumbar tech-pack snug on the lower back (rack bone = its magnetic plate)
    p = part('pack', 'char', subsurf=0, hard=True)
    conform_box(p, 'jacket', (4, 2, 1), lambda u, v: torso_at(math.pi + u * 0.62, 1.2175 + v * 0.07, 0.1),
                lambda u, v, w: 0.003 + 0.056 * (w + 1) / 2 * (1 - 0.22 * u ** 4) * (1 - 0.15 * v * v), tw)
    SNAP_TARGETS.add('pack')
    part('pack_details', 'white', build=pack_details)   # queued after the pack so it can snap onto it

def pack_details(_):
    p = part('pack_strap', 'coral', subsurf=0, hard=True, ao=6)   # tucked compression strap
    ribbon(p, 'pack', [(-0.16, 1.265, -0.4), (0.0, 1.265, -0.5), (0.16, 1.265, -0.4)], 0.022, 0.0, 0.006, tw)
    p = part('rack_frame', 'coral', subsurf=0, hard=True, ao=6)  # magnetic rack: coral frame + dark plate
    conform_box(p, 'pack', (2, 1, 1), lambda u, v: (u * 0.105, 1.205 + v * 0.042, -0.5),
                lambda u, v, w: 0.0 + 0.006 * (w + 1) / 2, lambda q: W(rack=1))
    p = part('rack_plate', 'char2', subsurf=0, hard=True, ao=0)
    conform_box(p, 'pack', (2, 1, 1), lambda u, v: (u * 0.092, 1.205 + v * 0.032, -0.5),
                lambda u, v, w: 0.004 + 0.006 * (w + 1) / 2, lambda q: W(rack=1))
    for s in (-1, 1):  # magnet studs
        p = part('rack_stud', 'metal', subsurf=0, hard=True, ao=0)
        conform_box(p, 'pack', (1, 1, 1), lambda u, v, s=s: (s * 0.072 + u * 0.01, 1.205 + v * 0.01, -0.5),
                    lambda u, v, w: 0.009 + 0.005 * (w + 1) / 2, lambda q: W(rack=1))
part('jacket_overlays', 'white', build=jacket_overlays)  # deferred: runs once the subdivided jacket exists

# collar stand + stowed hood roll (hood bone: subtle jiggle)
collar = part('collar', 'jacket', subsurf=0)
lathe(collar, (0, 0, -0.006), [(0.064, 1.575), (0.094, 1.57), (0.088, 1.632), (0.078, 1.668), (0.066, 1.664), (0.06, 1.62)],
      18, lambda h: W(torso=1), rz_scale=0.92, closed=True)
roll = part('hood_roll', 'jacket', subsurf=0)
sweep(roll, [(math.sin(a) * 0.088, 1.585 + 0.01 * math.cos(a), math.cos(a) * 0.082 - 0.012) for a in
             [math.radians(120 + 120 * i / 6) for i in range(7)]], lambda t: 0.022 * math.sin(0.25 + t * 2.64) + 0.008, 8,
      lambda t: W(torso=0.7, hood=0.3))

# ---------------------------------------------------------------- sleeves, cuffs, gloves (no twig arms)
for side, tag in ((-1, 'L'), (1, 'R')):
    sh, el, wr, d = arm_joints(side)
    up, fo, ha = 'upperarm_' + tag, 'forearm_' + tag, 'hand_' + tag
    aog = 2 if side < 0 else 3
    def arm_w(t, up=up, fo=fo):
        f = smooth(0.25, 0.36, t); tor = smooth(0.05, -0.06, t) * 0.6
        return {'torso': tor, up: (1 - f) * (1 - tor), fo: f * (1 - tor)}
    spin = (norm(cross((0, 0, 1), d)), (0, 0, 1))
    def elbow(a, x, z):   # inner (+Z) crease pinched, elbow point pushed back
        return 1.0 - 0.13 * max(0.0, z) ** 2 + 0.06 * max(0.0, -z) ** 2
    def folds(a, x, z): return 1.0 + 0.045 * math.sin(3 * a + 0.6)
    sleeve = part('sleeve', 'jacket', subsurf=1, ao=aog)
    rings = []
    for t, r, sh_ in ((-0.08, 0.084, None), (0.0, 0.099, None), (0.1, 0.095, None), (0.22, 0.088, folds), (0.305, 0.083, elbow),
                      (0.39, 0.089, folds), (0.545, 0.079, None)):
        rings.append((tring(add(sh, mul(d, t)), d, r, r * 0.94, 9, spin=spin, shape=sh_), arm_w(t)))
    loft(sleeve, rings, caps=(True, True))
    # ribbed white cuff
    cuffp = part('cuff', 'cuff', subsurf=0, hard=True, ao=aog)
    rib = lambda a, x, z: 1.0 + 0.06 * (math.cos(a * 9) > 0)
    loft(cuffp, [(tring(add(sh, mul(d, t)), d, r, r * 0.94, 18, spin=spin, shape=rib if 0.53 < t < 0.6 else None), {fo: 1})
                 for t, r in ((0.52, 0.064), (0.53, 0.079), (0.595, 0.074), (0.61, 0.058))])
    gu = spin[0]; gw = (0, 0, 1)
    glove = part('glove', 'char', subsurf=1, ao=aog)
    box(glove, (1, 2, 2), basis_fn(add(wr, mul(d, 0.08)), gu, d, gw, lambda u, v, w: (
        u * 0.041 * (1 - 0.18 * v * v), v * 0.074, w * 0.058 * (1 - 0.12 * v) + 0.006)),
        lambda u, v, w, ha=ha, fo=fo: {ha: smooth(-1.2, -0.5, v), fo: 1 - smooth(-1.2, -0.5, v)})
    knuck = part('knuckle', 'grey', subsurf=1, ao=aog)
    box(knuck, (1, 1, 1), basis_fn(add(wr, mul(d, 0.1)), gu, d, gw, lambda u, v, w: (
        u * 0.012 + side * 0.034, v * 0.03, w * 0.045)), lambda *a, ha=ha: {ha: 1})
    thumb = part('thumb', 'char', subsurf=1, ao=aog)
    tb = add(wr, add(mul(d, 0.05), (0, 0, 0.05)))
    box(thumb, (1, 1, 1), basis_fn(add(tb, add(mul(d, 0.03), (0, 0, 0.02))), gu, norm(add(d, (0, 0, 0.6))), gw,
        lambda u, v, w: (u * 0.024, v * 0.04, w * 0.022)), lambda *a, ha=ha: {ha: 1})
    wrap = part('wrist_strap', 'coral', subsurf=0, hard=True, ao=aog)
    loft(wrap, [(tring(add(wr, mul(d, t)), d, r, r * 1.3, 10, spin=(gu, gw)), {ha: 0.5, fo: 0.5}) for t, r in
                ((0.012, 0.038), (0.018, 0.047), (0.042, 0.047), (0.048, 0.04))])

# ================================================================ PANTS: articulated slate cargo
pelvis = part('pelvis', 'pants', subsurf=1)
loft(pelvis, [(hring((0, y, -0.002), rx, rz, 12, p=2.4, phase=math.pi / 12), W(hips=1)) for y, rx, rz in
              ((0.92, 0.10, 0.08), (0.965, 0.198, 0.142), (1.02, 0.212, 0.152), (1.075, 0.198, 0.144), (1.16, 0.178, 0.128))],
     caps=(True, True))
LEG_RINGS = [  # t from hip, radius, front bulge, fold amplitude
    (0.03, 0.098, 0.0, 0.0), (0.09, 0.128, 0.004, 0.0), (0.18, 0.138, 0.01, 0.0), (0.30, 0.134, 0.006, 0.03),
    (0.445, 0.13, 0.024, 0.0), (0.60, 0.122, 0.0, 0.045),
    (0.69, 0.114, 0.0, 0.05), (0.765, 0.104, 0.0, 0.035), (0.80, 0.09, 0.0, 0.0)]
for side, tag in ((-1, 'L'), (1, 'R')):
    hip, knee, ank = leg_joints(side)
    th, sh_, ft = 'thigh_' + tag, 'shin_' + tag, 'foot_' + tag
    aog = 4 if side < 0 else 5
    def leg_w(t, th=th, sh_=sh_):
        h = smooth(0.12, -0.02, t) * 0.6; f = smooth(0.39, 0.50, t)
        return {'hips': h, th: (1 - f) * (1 - h), sh_: f * (1 - h)}
    name = 'pant_leg_' + tag
    leg = part(name, 'pants', subsurf=1, ao=aog)
    rings = []
    for k, (t, r, bulge, fold) in enumerate(LEG_RINGS):
        c = (hip[0], HIP_Y - t, 0.0)
        wob = (lambda a, fold=fold, k=k: fold * math.sin(4 * a + k * 1.3)) if fold else None
        rings.append((hring(c, r, r * 0.97, 10, phase=math.pi / 10, dz=bulge, wobble=wob), leg_w(t)))
    loft(leg, rings, caps=(True, True))
    SNAP_TARGETS.add(name)
    # gathered ankle cuff (sits over the shoe collar)
    cuff = part('pant_cuff', 'char2', subsurf=0, hard=True, zone=0, ao=aog)
    rib = lambda a: 0.07 * (math.cos(a * 8) > 0)
    loft(cuff, [(hring((hip[0], HIP_Y - t, 0.0), r, r * 0.97, 24, phase=math.pi / 24, wobble=rib if 0.79 < t < 0.83 else None), {sh_: 1})
                for t, r in ((0.775, 0.086), (0.785, 0.094), (0.83, 0.088), (0.842, 0.07))], caps=(False, False))
    def overlays(_, name=name, side=side, hip=hip, th=th, sh_=sh_, aog=aog, leg_w=leg_w):
        lw = lambda q: leg_w(HIP_Y - q[1])
        out = lambda a, y, r=0.2: (hip[0] + side * r * math.sin(a), y, r * math.cos(a))
        # cargo thigh pocket + flap on the outer side
        p = part('cargo_pocket', 'pocket', subsurf=0, ao=aog)
        conform_box(p, name, (2, 2, 1), lambda u, v: out(math.pi / 2 + u * 0.55, HIP_Y - 0.255 + v * 0.075),
                    lambda u, v, w: 0.0005 + 0.024 * (w + 1) / 2 * (1 - 0.35 * u * u) * (1 - 0.3 * max(0.0, -v)), lw)
        p = part('cargo_flap', 'char2', subsurf=0, hard=True, ao=0)
        conform_box(p, name, (2, 1, 1), lambda u, v: out(math.pi / 2 + u * 0.6, HIP_Y - 0.17 + v * 0.022),
                    lambda u, v, w: 0.018 + 0.012 * (w + 1) / 2, lw)
        # knee articulation panel + pleats
        p = part('knee_panel', 'knee', subsurf=0, ao=aog)
        conform_box(p, name, (2, 2, 1), lambda u, v: out(u * 0.75, HIP_Y - 0.445 + v * 0.065),
                    lambda u, v, w: 0.0005 + 0.009 * (w + 1) / 2 * (1 - 0.3 * v * v), lw)
        for dy in (-0.085, 0.085):
            p = part('knee_pleat', 'knee', subsurf=0, hard=True, ao=0)
            ribbon(p, name, [out(-0.85, HIP_Y - 0.445 + dy), out(0.0, HIP_Y - 0.445 + dy * 1.1), out(0.85, HIP_Y - 0.445 + dy)],
                   0.012, 0.0, 0.007, lw, res=0.05)
    part('leg_overlays', 'white', build=overlays)

# belt line under the jacket hem
belt = part('belt', 'char2', subsurf=0, hard=True, zone=0)
loft(belt, [(hring((0, y, -0.002), rx, rz, 20, p=2.4, phase=math.pi / 20), W(hips=1)) for y, rx, rz in
            ((1.055, 0.2, 0.146), (1.06, 0.208, 0.152), (1.088, 0.204, 0.149), (1.094, 0.196, 0.143))], caps=(False, False))

# angled safety-coral utility hip-strap loop: clipped to the belt on the trail (-X) hip, swinging out and
# back over the thigh pocket (hips-rigid, held clear of the pant leg so thigh swing never pierces it)
hstrap = part('hip_strap', 'coral', subsurf=0, ao=6)
sweep(hstrap, [(-0.17, 1.072, 0.09), (-0.245, 1.02, 0.07), (-0.305, 0.955, 0.025), (-0.325, 0.915, -0.045),
               (-0.31, 0.93, -0.11), (-0.265, 0.99, -0.15), (-0.2, 1.06, -0.135), (-0.16, 1.074, -0.112)],
      lambda t: (0.019, 0.0075), 8, lambda t: W(hips=1), p=3.0)
hclip = part('hip_clip', 'char', subsurf=0, hard=True, ao=6)
for c_, d_ in (((-0.178, 1.07, 0.092), (-0.55, -0.2, 0.8)), ((-0.165, 1.072, -0.112), (-0.6, -0.1, -0.78))):
    u_ = norm(d_)
    box(hclip, (1, 1, 1), basis_fn(c_, u_, (0, 1, 0), norm(cross(u_, (0, 1, 0))),
        lambda u, v, w: (u * 0.012 + 0.004, v * 0.02, w * 0.026)), lambda *a: W(hips=1))

# ================================================================ SHOES: chunky white/coral high-tops
for side, tag in ((-1, 'L'), (1, 'R')):
    _, _, ank = leg_joints(side)
    ft = 'foot_' + tag
    aog = 4 if side < 0 else 5
    fw = lambda *a, ft=ft: {ft: 1}
    shoe_fn = lambda shape, ank=ank: basis_fn(add(ank, (0, 0.007, 0)), TOE, (0, 1, 0), TOE_SIDE, shape)  # soles clear the concave
    def sole_shape(y0, y1, grow=0.0):
        def fn(u, v, w):
            x = -0.118 + (u + 1) * 0.5 * 0.35
            width = (0.086 + grow) * (0.82 + 0.18 * math.sin((u + 1) * 0.5 * math.pi * 0.9 + 0.3))
            y = y0 + (v + 1) * 0.5 * (y1 - y0) + 0.03 * max(0.0, u - 0.55) ** 2
            return (x * (1 + grow), y, w * width)
        return fn
    tread = part('tread', 'tread', subsurf=0, ao=aog)            # charcoal rubber outsole (flat)
    box(tread, (4, 1, 2), shoe_fn(sole_shape(-0.083, -0.071, 0.002)), fw)
    mid = part('midsole', 'white', subsurf=1, ao=aog)           # thick white cupsole
    box(mid, (3, 1, 2), shoe_fn(sole_shape(-0.074, -0.04)), fw)
    sstripe = part('sole_stripe', 'coral', subsurf=0, normals='axis', ao=aog)
    loft(sstripe, [([shoe_fn(sole_shape(-0.074, -0.04))(math.cos(a) * 0.99, v, math.sin(a) * 1.04) for a in
                     [2 * math.pi * i / 22 for i in range(22)]], {ft: 1}) for v in (-0.05, 0.3)], caps=(False, False))
    def upper_shape(u, v, w):
        x = -0.108 + (u + 1) * 0.5 * 0.31
        top = 0.078 - 0.088 * smooth(-0.3, 1.0, u)
        y = -0.048 + (v + 1) * 0.5 * (top + 0.05)
        return (x, y, w * (0.073 + 0.006 * (1 - u * u)))
    upper = part('upper', 'white', subsurf=1, ao=aog)
    box(upper, (3, 2, 2), shoe_fn(upper_shape), fw)
    toecap = part('toecap', 'grey', subsurf=1, ao=aog)
    box(toecap, (1, 1, 2), shoe_fn(lambda u, v, w: (0.15 + u * 0.05, -0.03 + v * 0.016 - 0.01 * u, w * 0.076 * (1 - 0.15 * max(0, u)))), fw)
    heel = part('heel_counter', 'coral', subsurf=1, ao=aog)
    box(heel, (1, 1, 2), shoe_fn(lambda u, v, w: (-0.098 + u * 0.022, -0.008 + v * 0.045, w * 0.076)), fw)
    for s in (-1, 1):
        panel = part('shoe_panel', 'coral', subsurf=0, hard=True, ao=aog)
        box(panel, (2, 1, 1), shoe_fn(lambda u, v, w, s=s: (0.01 + u * 0.075, -0.018 + v * 0.016 + 0.014 * u, s * (0.077 + w * 0.005))), fw)
    collarp = part('shoe_collar', 'coral', subsurf=0, ao=aog)
    loft(collarp, [(tring(add(ank, add(mul(TOE, -0.02), (0, y, 0))), (0, 1, 0), r, r * 0.92, 12, spin=(TOE, TOE_SIDE)), {ft: 1})
                   for y, r in ((0.03, 0.07), (0.05, 0.078), (0.072, 0.076), (0.082, 0.062))], caps=(False, True))
    tongue = part('tongue', 'white', subsurf=1, ao=aog)
    box(tongue, (1, 2, 1), shoe_fn(lambda u, v, w: (0.045 + u * 0.03 - 0.025 * v, 0.045 + v * 0.058, w * 0.042)), fw)
    ttab = part('tongue_tab', 'coral', subsurf=0, hard=True, ao=aog)
    box(ttab, (1, 1, 1), shoe_fn(lambda u, v, w: (0.022 + u * 0.008, 0.088 + v * 0.016, w * 0.03)), fw)
    laces = part('laces', 'char', subsurf=0, hard=True, ao=aog)
    for k in range(3):
        x = 0.035 + k * 0.045
        y = 0.028 - 0.088 * smooth(-0.3, 1.0, (x + 0.108) / 0.31 * 2 - 1) + 0.006
        box(laces, (1, 1, 1), shoe_fn(lambda u, v, w, x=x, y=y: (x + u * 0.008, y + v * 0.006, w * 0.044)), fw)

# ================================================================ concave deck with kicks (6-bone board)
BOARD = (0.0, BOARD_Y, 0.0)
def deck_half_width(z):
    a = abs(z)
    if a <= 0.40: return 0.155
    k = min(1.0, (a - 0.40) / 0.14)
    return max(0.035, 0.155 * math.sqrt(max(0.0, 1 - k ** 2.2)))
def deck_top(x, z, hw):
    a = abs(z)
    kick = 0.105 * (max(0.0, a - 0.36) / 0.18) ** 1.6
    return 0.021 + kick + 0.009 * (x / hw) ** 2 - 0.004 * (1 - (a / 0.54) ** 2)
def deck_w(z):
    nose = smooth(0.29, 0.39, z); tail = smooth(-0.29, -0.39, z)
    flex = max(0.0, 1 - abs(z) / 0.28) ** 2 * 0.7
    rest = max(0.0, 1 - nose - tail)
    return W(board=rest * (1 - flex), flex=rest * flex, nose=nose, tail=tail)
deck = part('deck', 'deck', subsurf=0, hard=True, ao=0)
NZ, NX, TH = 22, 5, 0.024
zs = [-0.54 + 1.08 * (0.5 - 0.5 * math.cos(math.pi * i / NZ)) for i in range(NZ + 1)]
top, bot = [], []
for z in zs:
    hw = deck_half_width(z)
    rt, rb = [], []
    for j in range(NX + 1):
        x = -hw + 2 * hw * j / NX
        y = deck_top(x, z, hw)
        rt.append(deck.vert(add(BOARD, (x, y, z)), deck_w(z)))
        rb.append(deck.vert(add(BOARD, (x * 0.985, y - TH, z * 0.997)), deck_w(z)))
    top.append(rt); bot.append(rb)
for i in range(NZ):
    for j in range(NX):
        deck.face((top[i][j], top[i][j + 1], top[i + 1][j + 1], top[i + 1][j]), MAT_GRIP)
        deck.face((bot[i][j], bot[i + 1][j], bot[i + 1][j + 1], bot[i][j + 1]), MAT_BOTTOM)
outline_t = [r[0] for r in top] + [top[-1][j] for j in range(1, NX)] + [r[-1] for r in reversed(top)] + [top[0][j] for j in range(NX - 1, 0, -1)]
outline_b = [r[0] for r in bot] + [bot[-1][j] for j in range(1, NX)] + [r[-1] for r in reversed(bot)] + [bot[0][j] for j in range(NX - 1, 0, -1)]
for k in range(len(outline_t)):
    a, b = k, (k + 1) % len(outline_t)
    deck.face((outline_t[a], outline_b[a], outline_b[b], outline_t[b]), MAT_BODY)

for tz, bone in ((TRUCK_Z, 'truck_F'), (-TRUCK_Z, 'truck_B')):
    tb = add(BOARD, (0.0, TRUCK_Y, tz))
    twt = lambda *a, bone=bone: {bone: 1}
    base = part('baseplate', 'char', subsurf=0, hard=True, ao=0)
    box(base, (1, 1, 1), lambda u, v, w, tb=tb: add(tb, (u * 0.052, 0.024 + v * 0.008, w * 0.048)), twt)
    metal = part('truck', 'metal', subsurf=0, hard=True, ao=0)
    box(metal, (2, 1, 1), lambda u, v, w, tb=tb: add(tb, (u * 0.13 * (1 - 0.25 * (v + 1) / 2), -0.028 + v * 0.02 - 0.012 * u * u, w * 0.022)), twt)
    box(metal, (1, 1, 1), lambda u, v, w, tb=tb: add(tb, (u * 0.016, 0.0 + v * 0.02, w * 0.016)), twt)
    bush = part('bushing', 'coral', subsurf=0, hard=True, ao=0)
    lathe(bush, add(tb, (0, -0.002, 0)), [(0.0, -0.008), (0.017, -0.008), (0.017, 0.008), (0.0, 0.008)], 8, lambda h, bone=bone: {bone: 1})
    axle = part('axle', 'metal', subsurf=0, hard=True, ao=0)
    sweep(axle, [add(tb, (-0.175, -0.045, 0)), add(tb, (0.175, -0.045, 0))], lambda t: 0.008, 6, twt)
    for s in (-1, 1):
        wheel = part('wheel', 'wheel', subsurf=0, hard=True, ao=0)
        lathe(wheel, add(tb, (s * 0.148, -0.045, 0.0)), [(0.0, -0.024), (0.04, -0.025), (0.055, -0.019), (0.059, -0.006),
              (0.059, 0.006), (0.055, 0.019), (0.04, 0.025), (0.0, 0.024)], 10, lambda h, bone=bone: {bone: 1}, axis='x')
        hub = part('hub', 'coral', subsurf=0, hard=True, ao=0)
        lathe(hub, add(tb, (s * 0.148, -0.045, 0.0)), [(0.0, -0.026 * s), (0.026, -0.026 * s), (0.026, 0.026 * s), (0.0, 0.026 * s)],
              8, lambda h, bone=bone: {bone: 1}, axis='x')

# ---------------------------------------------------------------- bones
BONES = []
def bone(name, head, tail, parent=None): BONES.append((name, head, tail, parent))
bone('hips', HIPS, add(HIPS, (0, 0.14, 0)))
bone('torso', add(HIPS, (0, 0.001, 0)), add(HIPS, (0, SHOULDER_Y, 0)), 'hips')
bone('head', HEAD, add(HEAD, (0, 0.2, 0)), 'torso')
bone('hood', HOOD_W, add(HOOD_W, (0, -0.06, -0.06)), 'torso')
for side, tag in ((-1, 'L'), (1, 'R')):
    hip, knee, ank = leg_joints(side)
    bone('thigh_' + tag, hip, knee, 'hips'); bone('shin_' + tag, knee, ank, 'thigh_' + tag)
    bone('foot_' + tag, ank, add(ank, mul(TOE, 0.16)), 'shin_' + tag)
    sh, el, wr, d = arm_joints(side)
    bone('upperarm_' + tag, sh, el, 'torso'); bone('forearm_' + tag, el, wr, 'upperarm_' + tag)
    bone('hand_' + tag, wr, add(wr, mul(d, 0.1)), 'forearm_' + tag)
bone('board', BOARD, add(BOARD, (0, 0, 0.2)))
bone('nose', add(BOARD, (0, 0, NOSE_Z)), add(BOARD, (0, 0.04, 0.54)), 'board')
bone('tail', add(BOARD, (0, 0, -NOSE_Z)), add(BOARD, (0, 0.04, -0.54)), 'board')
bone('flex', add(BOARD, (0, 0.001, 0)), add(BOARD, (0, -0.06, 0)), 'board')
bone('truck_F', add(BOARD, (0, TRUCK_Y, TRUCK_Z)), add(BOARD, (0, TRUCK_Y - 0.06, TRUCK_Z)), 'board')
bone('truck_B', add(BOARD, (0, TRUCK_Y, -TRUCK_Z)), add(BOARD, (0, TRUCK_Y - 0.06, -TRUCK_Z)), 'board')
bone('rack', RACK_W, add(RACK_W, (0, 0, -0.12)), 'torso')

# ---------------------------------------------------------------- blender scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
B = lambda p: Vector((p[0], -p[2], p[1]))   # three.js (Y up) -> Blender (Z up); exporter converts back
MATS = []
for nm in ('Body', 'Grip', 'DeckBottom', 'Visor'):
    m = bpy.data.materials.new(nm); m.diffuse_color = (1, 1, 1, 1); MATS.append(m)

arm_data = bpy.data.armatures.new('GrindRig')
arm = bpy.data.objects.new('GrindRig', arm_data)
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, h, t, parent in BONES:
    eb = arm_data.edit_bones.new(name); eb.head = B(h); eb.tail = B(t)
    if parent: eb.parent = arm_data.edit_bones[parent]
    eb.use_deform = True
bpy.ops.object.mode_set(mode='OBJECT')
BONE_NAMES = [b[0] for b in BONES]

def make_object(P):
    me = bpy.data.meshes.new(P.name)
    me.from_pydata([tuple(B(v)) for v in P.v], [], P.f)
    me.update()
    for m in MATS: me.materials.append(m)
    me.polygons.foreach_set('material_index', P.fm)
    ob = bpy.data.objects.new(P.name, me)
    scene.collection.objects.link(ob)
    groups = {n: ob.vertex_groups.new(name=n) for n in BONE_NAMES}
    for i, w in enumerate(P.w):
        for n, x in w.items(): groups[n].add([i], x, 'REPLACE')
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', [c for _ in P.v for c in (*P.color, 1.0)])
    me.attributes.new('_ZONE', 'FLOAT', 'POINT').data.foreach_set('value', [float(P.zone)] * len(P.v))
    me.attributes.new('aog', 'FLOAT', 'POINT').data.foreach_set('value', [float(P.ao)] * len(P.v))
    bm = bmesh.new(); bm.from_mesh(me)
    if P.normals == 'closed':
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if P.drop:
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[k] for k in P.drop], context='FACES_ONLY')
    bm.to_mesh(me); bm.free()
    if P.normals == 'axis':  # open bands: face normals must point away from the vertical axis
        for poly in me.polygons:
            c = poly.center
            if poly.normal.x * c.x + poly.normal.y * c.y < 0: poly.flip()
    if P.subsurf:
        mod = ob.modifiers.new('sub', 'SUBSURF'); mod.levels = P.subsurf; mod.render_levels = P.subsurf
        mod.quality = 3
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
            bpy.ops.object.modifier_apply(modifier=mod.name)
        me.validate(verbose=False, clean_customdata=False)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if P.hard:
        try: me.set_sharp_from_angle(angle=math.radians(38))
        except Exception as e: print('sharp_from_angle failed', e)
    if P.name in SNAP_TARGETS:   # subdivided surface, back in three.js space, for conforming overlays
        SURF[P.name] = BVHTree.FromPolygons([(v.co.x, v.co.z, -v.co.y) for v in me.vertices], [p.vertices[:] for p in me.polygons])
    return ob

objs, i, TRI_STATS = [], 0, {}
while i < len(PARTS):          # PARTS grows while deferred builders run
    P = PARTS[i]; i += 1
    if P.build:
        P.build(P); continue
    if not P.f: continue
    objs.append(make_object(P))
    if os.environ.get('SKATER_STATS'): TRI_STATS[P.name] = TRI_STATS.get(P.name, 0) + sum(len(q.vertices) - 2 for q in objs[-1].data.polygons)

for ob in scene.objects: ob.select_set(False)
for ob in objs: ob.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = 'Skater'; body.data.name = 'Skater'
me = body.data

# ---------------------------------------------------------------- crevice AO (ray-cast, per AO group)
nv = len(me.vertices)
co = [0.0] * nv * 3; me.vertices.foreach_get('co', co)
nr = [0.0] * nv * 3; me.vertices.foreach_get('normal', nr)
grp = [0.0] * nv; me.attributes['aog'].data.foreach_get('value', grp)
grp = [int(round(g)) for g in grp]
polys = [p.vertices[:] for p in me.polygons]
bvh = {}
for g, occ in AO_OCCLUDERS.items():
    keep = set(occ)
    bvh[g] = BVHTree.FromPolygons([Vector(co[k * 3:k * 3 + 3]) for k in range(nv)],
                                  [p for p in polys if grp[p[0]] in keep and grp[p[-1]] in keep])
DIRS = []
for k in range(48):  # fibonacci sphere
    y = 1 - 2 * (k + 0.5) / 48; r = math.sqrt(1 - y * y); phi = k * 2.399963
    DIRS.append(Vector((math.cos(phi) * r, math.sin(phi) * r, y)))
AO_DIST = 0.075
ao = [1.0] * nv
for k in range(nv):
    g = grp[k]
    if g not in bvh: continue
    n = Vector(nr[k * 3:k * 3 + 3]); o = Vector(co[k * 3:k * 3 + 3]) + n * 0.0015
    tot = occ = 0.0
    for d in DIRS:
        c = d.dot(n)
        if c < 0.12: continue
        tot += c
        hit = bvh[g].ray_cast(o, d, AO_DIST)
        if hit[0] is not None: occ += c * (1.0 - hit[3] / AO_DIST) ** 0.6
    if tot: ao[k] = max(0.42, min(1.0, 1.0 - 1.15 * occ / tot))
cols = [0.0] * nv * 4; me.color_attributes['Col'].data.foreach_get('color', cols)
for k in range(nv):
    for c in range(3): cols[k * 4 + c] *= ao[k]
    cols[k * 4 + 3] = ao[k]   # AO also rides in COLOR_0.a so zone recolouring at runtime keeps it (free u8 slot)
me.color_attributes['Col'].data.foreach_set('color', cols)
me.attributes.remove(me.attributes['aog'])
me.color_attributes.active_color = me.color_attributes['Col']

body.parent = arm
mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
tris = sum(len(p.vertices) - 2 for p in me.polygons)
dark = sum(1 for a in ao if a < 0.9)
for k_, v_ in sorted(TRI_STATS.items(), key=lambda x: -x[1]): print('SKATER part', k_, v_)
print(f'SKATER verts={nv} tris={tris} bones={len(BONES)} parts={len(objs)} ao<0.9={dark}')
print(f'SKATER rack joint={RACK_W} sole_bottom(ankle-relative)={-0.083 + 0.007:.3f}')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=False,
    export_texcoords=False, export_normals=True, export_tangents=False,
    export_materials='EXPORT', export_vertex_color='ACTIVE', export_all_vertex_colors=False,
    export_attributes=True, export_skins=True, export_influence_nb=4, export_def_bones=True,
    export_animations=False, export_morph=False, export_cameras=False, export_lights=False,
    export_extras=False, export_meshopt_compression_enable=True, export_meshopt_extension='EXT_meshopt_compression',
)
print('SKATER wrote', OUT, os.path.getsize(OUT), 'bytes')
