# GRINDWORKS skater generator: 100% original, code-authored stylised rider + flexing board.
#
#   blender --background --factory-startup --python scripts/build_skater.py -- public/models/skater.glb
#
# Everything is modelled in three.js coordinates (Y up, rider faces +Z) in the *bind pose* of the
# procedural driver rig in src/render/skaterModel.js (hips yaw 0, limbs straight, arms A-posed by
# ARM_A). The runtime skins with  boneMatrix = rootInv * driverWorld * inverse(driverBind),  so only
# the joint POSITIONS below must match RIG / BIND in skaterModel.js; Blender bone orientation is
# irrelevant. Weights are authored per cage ring/part and smoothed by Catmull-Clark subdivision.
#
# Output: one skinned mesh, 3 primitives (Body = vertex colours, Grip, DeckBottom), custom _ZONE
# attribute for recolouring (0 fixed, 1 jacket, 2 pants, 3 skin, 4 hair, 5 deck), meshopt.
import bpy, bmesh, math, sys, os
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'public/models/skater.glb')

# ---------------------------------------------------------------- rig spec (keep in sync with skaterModel.js)
HIP_Y, HIP_X, THIGH, SHIN = 1.09, 0.14, 0.445, 0.445
SHOULDER_X, SHOULDER_Y, UPPER, FORE, ARM_A = 0.235, 0.44, 0.305, 0.305, 0.22
HEAD_Y, HOOD = 0.70, (0.0, 0.49, -0.13)
BOARD_Y, NOSE_Z, TRUCK_Z, TRUCK_Y = 0.16, 0.36, 0.30, -0.037
RACK = (0.0, 0.065, -0.46)
STANCE = 1.12  # hips yaw; shoes point toe-side along the hips' facing in board space

def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def norm(a):
    l = math.sqrt(dot(a, a)) or 1.0
    return (a[0] / l, a[1] / l, a[2] / l)
def lerp(a, b, t): return a + (b - a) * t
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

PAL = dict(
    jacket=0xc8ff1a, pants=0x1e2740, skin=0xc99272, hair=0x1a1d26, deck=0xff4f2b,
    black=0x1a1e29, ink=0x23283a, cream=0xf7f9ff, accent=0xff3b5c, canvas=0x2268f6, canvas2=0x184dc4,
    wheel=0xffe033, metal=0xb0b8c4, lens=0x19e6ff, pocket=0x2a3556, crate=0x2a3348, neon=0xd8ff3b,
    beanie=0xff3b5c, mouth=0x8a4b45,
)
ZONE = dict(jacket=1, pants=2, skin=3, hair=4, deck=5)

# ---------------------------------------------------------------- part builder
class Part:
    def __init__(self, name, color, subsurf=1, hard=False, mat=0, zone=None, normals='closed'):
        self.name, self.subsurf, self.hard, self.mat, self.normals = name, subsurf, hard, mat, normals
        self.color = srgb(PAL[color]) if isinstance(color, str) else color
        self.zone = ZONE.get(color, 0) if zone is None else zone
        self.v, self.w, self.f, self.fm = [], [], [], []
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

def loft(P, rings, caps=(True, True)):
    """rings: list of (points, weights). Closed loops of equal length, quads between them."""
    ids = [[P.vert(p, w) for p in pts] for pts, w in rings]
    n = len(ids[0])
    for a, b in zip(ids, ids[1:]):
        for i in range(n):
            j = (i + 1) % n
            P.face((a[i], a[j], b[j], b[i]))
    if caps[0]: P.face(list(reversed(ids[0])))
    if caps[1]: P.face(ids[-1])
    return ids

def hring(c, rx, rz, n, p=2.0, phase=0.0, dz=0.0):
    out = []
    for i in range(n):
        a = phase + 2 * math.pi * i / n
        x, z = se(math.cos(a), math.sin(a), p)
        out.append((c[0] + rx * x, c[1], c[2] + rz * z + dz * max(0.0, z)))
    return out

def tring(c, d, r1, r2, n, p=2.0, spin=None):
    u, w = frame(d) if spin is None else spin
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        x, z = se(math.cos(a), math.sin(a), p)
        out.append(add(c, add(mul(u, r1 * x), mul(w, r2 * z))))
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

def lathe(P, center, profile, n, weights, axis='y', p=2.0, rz_scale=1.0, deform=None):
    """Surface of revolution; profile = [(r, h)] from bottom to top; r == 0 ends become poles."""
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
    ids = loft(P, rings, (poles[0] is None, poles[1] is None))
    for slot, ring, flip in ((0, ids[0], True), (1, ids[-1], False)):
        if poles[slot] is None: continue
        h = poles[slot][0]
        q = add(center, (0.0, h, 0.0) if axis == 'y' else (h, 0.0, 0.0))
        c = P.vert(deform(q) if deform else q, weights(h))
        for i in range(n):
            j = (i + 1) % n
            P.face((ring[j], ring[i], c) if flip else (ring[i], ring[j], c))
    return ids

def box(P, segs, fn, weights):
    """Lattice cube surface on [-1,1]^3 with segs=(a,b,c); fn(u,v,w)->point; weights(u,v,w)->dict."""
    a, b, c = segs
    idx = {}
    def vid(i, j, k):
        key = (i, j, k)
        if key not in idx:
            u, v, w = -1 + 2 * i / a, -1 + 2 * j / b, -1 + 2 * k / c
            idx[key] = P.vert(fn(u, v, w), weights(u, v, w))
        return idx[key]
    def grid(fix, val, n1, n2, mk):
        for s in range(n1):
            for t in range(n2):
                q = [mk(s, t), mk(s + 1, t), mk(s + 1, t + 1), mk(s, t + 1)]
                P.face([vid(*x) for x in q])
    grid(0, 0, b, c, lambda s, t: (0, s, t)); grid(0, a, b, c, lambda s, t: (a, s, t))
    grid(1, 0, a, c, lambda s, t: (s, 0, t)); grid(1, b, a, c, lambda s, t: (s, b, t))
    grid(2, 0, a, b, lambda s, t: (s, t, 0)); grid(2, c, a, b, lambda s, t: (s, t, c))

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

# ---------------------------------------------------------------- head (big, 5.5-head stylisation)
HC = add(HEAD, (0.0, 0.035, 0.0))
def head_w(h): return W(head=1)
def face_shape(q):
    x, y, z = q[0] - HC[0], q[1] - HC[1], q[2] - HC[2]
    if y < 0.0:  # tapered jaw, chin slightly forward
        k = min(1.0, -y / 0.15)
        x *= 1.0 - 0.18 * k
        z = z * (1.0 - 0.10 * k) + 0.018 * k * max(0.0, z / 0.17)
    return (HC[0] + x, HC[1] + y, HC[2] + z * 1.03)
head = part('head', 'skin', subsurf=1)
lathe(head, HC, [(0, -0.165), (0.085, -0.152), (0.135, -0.105), (0.163, -0.03), (0.168, 0.05),
                 (0.152, 0.13), (0.10, 0.19), (0, 0.212)], 12, head_w, deform=face_shape)
nose = part('nose', 'skin', subsurf=1)
box(nose, (1, 1, 1), ellipsoid_fn(add(HC, (0.0, -0.025, 0.168)), (0.022, 0.03, 0.028)), lambda *a: W(head=1))
mouth = part('mouth', 'mouth', subsurf=1)
box(mouth, (2, 1, 1), basis_fn(add(HC, (0.0, -0.093, 0.153)), (1, 0, 0), (0, 1, 0), (0, 0, 1),
    lambda u, v, w: (u * 0.035, v * 0.006 - 0.008 * u * u, w * 0.012 - 0.01 * u * u)), lambda *a: W(head=1))
# wraparound shades
shades = part('shades_frame', 'black', subsurf=1)
def visor(r0, dr, y0, h, span, P, seg=6):
    def fn(u, v, w):
        a = u * span
        r = r0 + dr * (w + 1) * 0.5 + 0.012 * (1 - math.cos(a))
        y = y0 + v * h * (1 - 0.25 * abs(u) ** 2) + 0.008 * u * u
        return (HC[0] + math.sin(a) * r * 0.98, HC[1] + y, HC[2] + math.cos(a) * r * 1.03)
    box(P, (seg, 1, 1), fn, lambda *a: W(head=1))
visor(0.166, 0.016, 0.02, 0.042, 1.18, shades)
lens = part('shades_lens', 'lens', subsurf=1)
visor(0.178, 0.008, 0.02, 0.031, 1.02, lens)
# beanie with folded cuff and pom
beanie = part('beanie', 'beanie', subsurf=1)
lathe(beanie, HC, [(0.176, 0.07), (0.182, 0.12), (0.165, 0.18), (0.12, 0.235), (0.06, 0.262), (0, 0.27)],
      12, head_w, deform=lambda q: (q[0], q[1], q[2] * 1.03 - 0.008))
cuff = part('beanie_cuff', 'beanie', subsurf=0, zone=0)
cuff.color = srgb(0xd92a4a)
lathe(cuff, HC, [(0.17, 0.035), (0.188, 0.045), (0.19, 0.105), (0.172, 0.118)], 16, head_w,
      deform=lambda q: (q[0], q[1], q[2] * 1.03 - 0.006))
hair = part('hair', 'hair', subsurf=0)
for ang, y, ln in ((-2.35, 0.01, 0.075), (2.35, 0.01, 0.075), (-2.8, -0.005, 0.085), (2.8, -0.005, 0.085), (3.14, -0.01, 0.09)):
    base = add(HC, (math.sin(ang) * 0.165, y, math.cos(ang) * 0.17))
    tip = add(base, (math.sin(ang) * ln * 0.6, -ln * 0.8, math.cos(ang) * ln * 0.6))
    sweep(hair, [base, add(mul(base, 0.5), mul(tip, 0.5)), tip], lambda t: 0.036 * (1 - t) + 0.003, 5,
          lambda t: W(head=1))
# headphones: band over the beanie, chunky cups
phones = part('phones_band', 'cream', subsurf=0, hard=True)
band = [add(HC, (math.sin(a) * 0.205, 0.035 + math.cos(a) * 0.255, -0.02)) for a in [-1.45 + 2.9 * i / 10 for i in range(11)]]
sweep(phones, band, lambda t: (0.017, 0.01), 6, lambda t: W(head=1))
for s in (-1, 1):
    cup = part('phones_cup', 'black', subsurf=0)
    lathe(cup, add(HC, (s * 0.19, -0.005, -0.01)), [(0.0, -0.03 * s), (0.062, -0.03 * s), (0.068, 0.0), (0.06, 0.03 * s), (0.0, 0.035 * s)],
          10, lambda h: W(head=1), axis='x')
    rim = part('phones_rim', 'jacket', subsurf=0, hard=True, zone=0)
    rim.color = srgb(PAL['neon'])
    lathe(rim, add(HC, (s * 0.19, -0.005, -0.01)), [(0.0, 0.034 * s), (0.04, 0.036 * s), (0.0, 0.04 * s)],
          10, lambda h: W(head=1), axis='x')

# ---------------------------------------------------------------- neck
neck = part('neck', 'skin', subsurf=1)
sweep(neck, [(0, 1.53, -0.005), (0, 1.62, 0.0), (0, 1.72, 0.01)], lambda t: (0.058, 0.055), 8,
      lambda t: W(torso=1 - smooth(0.2, 0.9, t), head=smooth(0.2, 0.9, t)), caps=False)

# ---------------------------------------------------------------- oversized hoodie
def torso_w(y):
    h = smooth(1.20, 1.04, y)
    return W(hips=h, torso=1 - h)
TORSO = [  # y, rx, rz, front bulge
    (0.995, 0.236, 0.172, 0.0), (1.06, 0.242, 0.178, 0.0), (1.17, 0.252, 0.185, 0.012), (1.30, 0.262, 0.19, 0.02),
    (1.42, 0.266, 0.188, 0.02), (1.50, 0.252, 0.172, 0.01), (1.56, 0.19, 0.142, 0.0), (1.605, 0.105, 0.095, 0.0)]
hoodie = part('hoodie', 'jacket', subsurf=1)
loft(hoodie, [(hring((0, y, -0.005), rx, rz, 14, p=2.3, phase=math.pi / 14, dz=dz), torso_w(y)) for y, rx, rz, dz in TORSO],
     caps=(True, False))
hem = part('hem', 'jacket', subsurf=0, zone=0, normals='axis')
hem.color = srgb(0x9fd400)
loft(hem, [(hring((0, y, -0.005), rx, rz, 20, p=2.6, phase=math.pi / 20), torso_w(y)) for y, rx, rz in
           ((0.975, 0.232, 0.17), (0.985, 0.243, 0.180), (1.045, 0.246, 0.183), (1.06, 0.236, 0.174))], caps=(False, False))
stripe = part('chest_stripe', 'accent', subsurf=0, normals='axis')
loft(stripe, [(hring((0, y, -0.005), rx, rz, 24, p=2.6, phase=math.pi / 24, dz=0.018), W(torso=1)) for y, rx, rz in
              ((1.335, 0.258, 0.186), (1.345, 0.264, 0.192), (1.395, 0.265, 0.192), (1.405, 0.259, 0.186))], caps=(False, False))
pocket = part('kangaroo', 'pocket', subsurf=1)
box(pocket, (2, 1, 1), lambda u, v, w: (u * (0.15 - 0.03 * (v + 1) / 2), 1.135 + v * 0.065,
    0.172 + 0.012 + w * 0.012 + 0.012 * (1 - u * u)), lambda u, v, w: torso_w(1.135 + v * 0.065))
# hood: collar roll around the neck + soft hood mass on the back (jiggle bone)
collar = part('collar', 'jacket', subsurf=1)
cpath = [(math.sin(a) * 0.112, 1.59 + 0.012 * math.cos(a), math.cos(a) * 0.098 - 0.01) for a in
         [math.radians(32 + 296 * i / 9) for i in range(10)]]
sweep(collar, cpath, lambda t: 0.034 + 0.03 * math.sin(t * math.pi), 5, lambda t: W(torso=1))
hoodbag = part('hood', 'jacket', subsurf=1)
box(hoodbag, (2, 2, 1), ellipsoid_fn((0, 1.49, -0.20), (0.15, 0.12, 0.07),
    squash=lambda q: (q[0] * (1 - 0.25 * max(0, -q[1])), q[1], q[2])),
    lambda u, v, w: W(hood=smooth(0.9, -0.2, v) + 0.15, torso=smooth(-0.2, 0.9, v)))
lining = part('hood_lining', 'ink', subsurf=1)
box(lining, (2, 1, 1), ellipsoid_fn((0, 1.535, -0.145), (0.1, 0.05, 0.035)), lambda *a: W(hood=0.6, torso=0.4))
strings = part('drawstrings', 'cream', subsurf=0, hard=True)
aglets = part('aglets', 'accent', subsurf=0, hard=True)
for s in (-1, 1):
    pts = [(s * 0.036, 1.588, 0.098), (s * 0.044, 1.535, 0.182), (s * 0.05, 1.47, 0.206), (s * 0.054, 1.41, 0.21)]
    sweep(strings, pts, lambda t: 0.0075, 5, lambda t: W(torso=1))
    sweep(aglets, [(s * 0.054, 1.415, 0.21), (s * 0.055, 1.385, 0.209)], lambda t: 0.011, 6, lambda t: W(torso=1))

# ---------------------------------------------------------------- sleeves, cuffs, gloves
for side, tag in ((-1, 'L'), (1, 'R')):
    sh, el, wr, d = arm_joints(side)
    up, fo, ha = 'upperarm_' + tag, 'forearm_' + tag, 'hand_' + tag
    def arm_w(t, up=up, fo=fo):
        f = smooth(0.24, 0.37, t); tor = smooth(0.06, -0.05, t) * 0.55
        return {'torso': tor, up: (1 - f) * (1 - tor), fo: f * (1 - tor)}
    sleeve = part('sleeve', 'jacket', subsurf=1)
    spin = (norm(cross((0, 0, 1), d)), (0, 0, 1))
    loft(sleeve, [(tring(add(sh, mul(d, t)), d, r, r * 0.95, 8, spin=spin), arm_w(t)) for t, r in
                  ((-0.07, 0.085), (0.0, 0.106), (0.30, 0.09), (0.50, 0.104), (0.565, 0.1))],
         caps=(True, True))
    cuffp = part('cuff', 'black', subsurf=0, hard=True)
    loft(cuffp, [(tring(add(sh, mul(d, t)), d, r, r, 12, spin=spin), {fo: 1}) for t, r in
                 ((0.53, 0.07), (0.545, 0.082), (0.615, 0.079), (0.625, 0.066))])
    gu = spin[0]; gw = (0, 0, 1)
    glove = part('hand', 'skin', subsurf=1)
    box(glove, (1, 2, 2), basis_fn(add(wr, mul(d, 0.075)), gu, d, gw, lambda u, v, w: (
        u * 0.036 * (1 - 0.2 * v * v), v * 0.068, w * 0.056 * (1 - 0.12 * v) + 0.006)),
        lambda u, v, w, ha=ha, fo=fo: {ha: smooth(-1.2, -0.5, v), fo: 1 - smooth(-1.2, -0.5, v)})
    thumb = part('thumb', 'skin', subsurf=1)
    tb = add(wr, add(mul(d, 0.045), (0, 0, 0.045)))
    box(thumb, (1, 1, 1), basis_fn(add(tb, add(mul(d, 0.03), (0, 0, 0.018))), gu, norm(add(d, (0, 0, 0.6))), gw,
        lambda u, v, w: (u * 0.022, v * 0.038, w * 0.02)), lambda *a, ha=ha: {ha: 1})
    wrap = part('wrist_wrap', 'black', subsurf=0, hard=True)
    loft(wrap, [(tring(add(wr, mul(d, t)), d, r, r * 1.25, 10, spin=(gu, gw)), {ha: 0.5, fo: 0.5}) for t, r in
                ((0.0, 0.034), (0.006, 0.042), (0.034, 0.042), (0.04, 0.036))])

# ---------------------------------------------------------------- baggy cargo pants
pelvis = part('pelvis', 'pants', subsurf=1)
loft(pelvis, [(hring((0, y, 0.0), rx, rz, 12, p=2.4, phase=math.pi / 12), W(hips=1)) for y, rx, rz in
              ((0.93, 0.13, 0.10), (0.985, 0.215, 0.15), (1.06, 0.228, 0.162), (1.14, 0.22, 0.158))], caps=(True, True))
for side, tag in ((-1, 'L'), (1, 'R')):
    hip, knee, ank = leg_joints(side)
    th, sh_, ft = 'thigh_' + tag, 'shin_' + tag, 'foot_' + tag
    def leg_w(t, th=th, sh_=sh_):
        h = smooth(0.12, -0.02, t) * 0.6; f = smooth(0.39, 0.50, t)
        return {'hips': h, th: (1 - f) * (1 - h), sh_: f * (1 - h)}
    leg = part('pant_leg', 'pants', subsurf=1)
    rings = []
    for t, r, bulge in ((0.02, 0.118, 0.0), (0.17, 0.134, 0.012), (0.445, 0.117, 0.0),
                        (0.62, 0.122, 0.0), (0.80, 0.142, 0.0), (0.865, 0.138, 0.0)):
        c = (hip[0] + side * bulge, HIP_Y - t, 0.0)
        rings.append((hring(c, r, r * 0.97, 10, p=2.0, phase=math.pi / 10), leg_w(t)))
    loft(leg, rings, caps=(True, True))
    stack = part('pant_stack', 'pants', subsurf=0, zone=0, normals='axis')
    stack.color = srgb(0x2a3556)
    loft(stack, [(hring((hip[0], HIP_Y - t, 0.0), r, r * 0.97, 14, phase=math.pi / 14), {sh_: 1}) for t, r in
                 ((0.74, 0.122), (0.752, 0.137), (0.79, 0.141), (0.80, 0.128))], caps=(False, False))
    cargo = part('cargo_pocket', 'pocket', subsurf=1)
    pc = (hip[0] + side * 0.128, HIP_Y - 0.25, 0.012)
    box(cargo, (1, 2, 1), lambda u, v, w, pc=pc, side=side: (pc[0] + side * (0.02 + 0.02 * u * side), pc[1] + v * 0.1, pc[2] + w * 0.085),
        lambda *a, th=th: {th: 1})
    flap = part('cargo_flap', 'ink', subsurf=0, hard=True)
    box(flap, (1, 1, 1), lambda u, v, w, pc=pc, side=side: (pc[0] + side * (0.038 + 0.008 * u * side), pc[1] + 0.07 + v * 0.02, pc[2] + w * 0.08),
        lambda *a, th=th: {th: 1})

# ---------------------------------------------------------------- chunky skate shoes
for side, tag in ((-1, 'L'), (1, 'R')):
    _, _, ank = leg_joints(side)
    ft = 'foot_' + tag
    fw = lambda *a, ft=ft: {ft: 1}
    shoe_fn = lambda shape, ank=ank: basis_fn(add(ank, (0, 0.007, 0)), TOE, (0, 1, 0), TOE_SIDE, shape)  # soles clear the concave
    def sole_shape(u, v, w):
        x = -0.115 + (u + 1) * 0.5 * 0.345
        width = 0.074 * (0.82 + 0.18 * math.sin((u + 1) * 0.5 * math.pi * 0.9 + 0.3))
        y = -0.083 + (v + 1) * 0.5 * 0.042 + 0.03 * max(0.0, u - 0.55) ** 2
        return (x, y, w * width)
    sole = part('sole', 'cream', subsurf=1)
    box(sole, (4, 1, 2), shoe_fn(sole_shape), fw)
    sstripe = part('sole_stripe', 'accent', subsurf=0, normals='axis')
    loft(sstripe, [([shoe_fn(sole_shape)(math.cos(a) * 0.985, v, math.sin(a) * 1.045) for a in
                     [2 * math.pi * i / 20 for i in range(20)]], {ft: 1}) for v in (-0.15, 0.25)], caps=(False, False))
    def upper_shape(u, v, w):
        x = -0.105 + (u + 1) * 0.5 * 0.305
        top = 0.075 - 0.085 * smooth(-0.3, 1.0, u)
        y = -0.05 + (v + 1) * 0.5 * (top + 0.05)
        return (x, y, w * (0.064 + 0.006 * (1 - u * u)))
    upper = part('upper', 'cream', subsurf=1, zone=0)
    upper.color = srgb(0xe9ecf5)
    box(upper, (3, 2, 2), shoe_fn(upper_shape), fw)
    for s in (-1, 1):
        panel = part('shoe_panel', 'canvas', subsurf=1)
        box(panel, (2, 1, 1), shoe_fn(lambda u, v, w, s=s: (0.0 + u * 0.085, -0.02 + v * 0.018 + 0.012 * u, s * (0.071 + w * 0.006))), fw)
    collarp = part('shoe_collar', 'accent', subsurf=0)
    loft(collarp, [(tring(add(ank, add(mul(TOE, -0.02), (0, y, 0))), (0, 1, 0), r, r * 0.92, 12, spin=(TOE, TOE_SIDE)), {ft: 1})
                   for y, r in ((0.035, 0.066), (0.06, 0.074), (0.085, 0.072), (0.095, 0.058))], caps=(False, True))
    tongue = part('tongue', 'accent', subsurf=1, zone=0)
    tongue.color = srgb(0xff6f86)
    box(tongue, (1, 2, 1), shoe_fn(lambda u, v, w: (0.045 + u * 0.03 - 0.025 * v, 0.045 + v * 0.06, w * 0.04)), fw)
    laces = part('laces', 'cream', subsurf=0, hard=True)
    for k in range(3):
        x = 0.035 + k * 0.045
        y = 0.028 - 0.085 * smooth(-0.3, 1.0, (x + 0.105) / 0.305 * 2 - 1) + 0.006
        box(laces, (1, 1, 1), shoe_fn(lambda u, v, w, x=x, y=y: (x + u * 0.008, y + v * 0.006, w * 0.042)), fw)

# ---------------------------------------------------------------- tool bag backpack + straps
bag = part('backpack', 'canvas', subsurf=1)
box(bag, (2, 2, 1), lambda u, v, w: (u * 0.165 * (1 - 0.06 * v), 1.335 + v * 0.19, -0.27 + w * 0.085 - 0.012 * (1 - u * u)),
    lambda *a: W(torso=1))
bpocket = part('bag_pocket', 'canvas2', subsurf=1)
box(bpocket, (2, 1, 1), lambda u, v, w: (u * 0.12, 1.255 + v * 0.07, -0.36 + w * 0.025), lambda *a: W(torso=1))
bneon = part('bag_neon', 'neon', subsurf=0, hard=True)
box(bneon, (1, 1, 1), lambda u, v, w: (u * 0.15, 1.355 + v * 0.013, -0.357 + w * 0.006), lambda *a: W(torso=1))
bflap = part('bag_flap', 'accent', subsurf=1)
box(bflap, (2, 1, 1), lambda u, v, w: (u * 0.15, 1.47 + v * 0.05 - 0.02 * w, -0.33 + w * 0.035), lambda *a: W(torso=1))
straps = part('straps', 'black', subsurf=0, hard=True)
for s in (-1, 1):
    pts = [(s * 0.125, 1.25, 0.198), (s * 0.13, 1.40, 0.205), (s * 0.135, 1.53, 0.135), (s * 0.135, 1.585, 0.0),
           (s * 0.13, 1.545, -0.17), (s * 0.12, 1.47, -0.2)]
    sweep(straps, pts, lambda t: (0.022, 0.008), 4, lambda t: W(torso=1), p=4.0)
    sweep(straps, [(s * 0.17, 1.20, -0.31), (s * 0.17, 1.20, -0.40), (s * 0.17, RACK_W[1] + 0.09, RACK_W[2] + 0.05)],
          lambda t: (0.014, 0.012), 4, lambda t: W(torso=1 - t, rack=t), p=4.0)

# ---------------------------------------------------------------- milk crate (rack bone)
crate = part('crate', 'crate', subsurf=0, hard=True)
crim = part('crate_rim', 'accent', subsurf=0, hard=True)
def cbox(P, c, s):
    box(P, (1, 1, 1), lambda u, v, w: add(add(RACK_W, c), (u * s[0], v * s[1], w * s[2])), lambda *a: W(rack=1))
cbox(crate, (0, -0.105, 0), (0.23, 0.0175, 0.145))
for z in (-0.145, 0.145): cbox(crate, (0, -0.03, z), (0.23, 0.0125, 0.0125))
for x in (-0.23, 0.23): cbox(crate, (x, -0.03, 0), (0.0125, 0.0125, 0.145))
for z in (-0.145, 0.145): cbox(crim, (0, 0.105, z), (0.235, 0.015, 0.015))
for x in (-0.23, 0.23): cbox(crim, (x, 0.105, 0), (0.015, 0.015, 0.145))
for x in (-0.22, -0.11, 0.0, 0.11, 0.22):
    for z in (-0.14, 0.14): cbox(crate, (x, 0.0, z), (0.009, 0.105, 0.009))
for z in (-0.07, 0.07):
    for x in (-0.225, 0.225): cbox(crate, (x, 0.0, z), (0.009, 0.105, 0.009))

# ---------------------------------------------------------------- concave deck with kicks (6-bone board)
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
deck = part('deck', 'deck', subsurf=0, hard=True)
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
        deck.face((top[i][j], top[i][j + 1], top[i + 1][j + 1], top[i + 1][j]), 1)      # grip
        deck.face((bot[i][j], bot[i + 1][j], bot[i + 1][j + 1], bot[i][j + 1]), 2)      # graphic
outline_t = [r[0] for r in top] + [top[-1][j] for j in range(1, NX)] + [r[-1] for r in reversed(top)] + [top[0][j] for j in range(NX - 1, 0, -1)]
outline_b = [r[0] for r in bot] + [bot[-1][j] for j in range(1, NX)] + [r[-1] for r in reversed(bot)] + [bot[0][j] for j in range(NX - 1, 0, -1)]
for k in range(len(outline_t)):
    a, b = k, (k + 1) % len(outline_t)
    deck.face((outline_t[a], outline_b[a], outline_b[b], outline_t[b]), 0)

for tz, bone in ((TRUCK_Z, 'truck_F'), (-TRUCK_Z, 'truck_B')):
    tb = add(BOARD, (0.0, TRUCK_Y, tz))
    tw = lambda *a, bone=bone: {bone: 1}
    metal = part('truck', 'metal', subsurf=0, hard=True)
    box(metal, (1, 1, 1), lambda u, v, w, tb=tb: add(tb, (u * 0.05, 0.022 + v * 0.012, w * 0.046)), tw)
    box(metal, (2, 1, 1), lambda u, v, w, tb=tb: add(tb, (u * 0.13 * (1 - 0.25 * (v + 1) / 2), -0.028 + v * 0.02 - 0.012 * u * u, w * 0.022)), tw)
    box(metal, (1, 1, 1), lambda u, v, w, tb=tb: add(tb, (u * 0.016, 0.0 + v * 0.02, w * 0.016)), tw)
    axle = part('axle', 'metal', subsurf=0, hard=True)
    sweep(axle, [add(tb, (-0.175, -0.045, 0)), add(tb, (0.175, -0.045, 0))], lambda t: 0.008, 6, tw)
    for s in (-1, 1):
        wheel = part('wheel', 'wheel', subsurf=0, hard=True)
        lathe(wheel, add(tb, (s * 0.148, -0.045, 0.0)), [(0.0, -0.024), (0.04, -0.025), (0.055, -0.019), (0.059, -0.006),
              (0.059, 0.006), (0.055, 0.019), (0.04, 0.025), (0.0, 0.024)], 12, lambda h, bone=bone: {bone: 1}, axis='x')
        hub = part('hub', 'cream', subsurf=0, hard=True)
        lathe(hub, add(tb, (s * 0.148, -0.045, 0.0)), [(0.0, -0.026 * s), (0.026, -0.026 * s), (0.026, 0.026 * s), (0.0, 0.026 * s)],
              8, lambda h, bone=bone: {bone: 1}, axis='x')

# ---------------------------------------------------------------- bones
BONES = []
def bone(name, head, tail, parent=None): BONES.append((name, head, tail, parent))
bone('hips', HIPS, add(HIPS, (0, 0.14, 0)))
bone('torso', add(HIPS, (0, 0.001, 0)), add(HIPS, (0, SHOULDER_Y, 0)), 'hips')
bone('head', HEAD, add(HEAD, (0, 0.2, 0)), 'torso')
bone('hood', HOOD_W, add(HOOD_W, (0, -0.12, -0.06)), 'torso')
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
bone('rack', RACK_W, add(RACK_W, (0, 0, -0.18)), 'torso')

# ---------------------------------------------------------------- blender scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
B = lambda p: Vector((p[0], -p[2], p[1]))   # three.js (Y up) -> Blender (Z up); exporter converts back
MATS = []
for nm in ('Body', 'Grip', 'DeckBottom'):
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

objs = []
for P in PARTS:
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
    rgba = [c for _ in P.v for c in (*P.color, 1.0)]
    col.data.foreach_set('color', rgba)
    zone = me.attributes.new('_ZONE', 'FLOAT', 'POINT')
    zone.data.foreach_set('value', [float(P.zone)] * len(P.v))
    bm = bmesh.new(); bm.from_mesh(me)
    if P.normals == 'closed':
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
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
    objs.append(ob)

for ob in scene.objects: ob.select_set(False)
for ob in objs: ob.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = 'Skater'; body.data.name = 'Skater'
body.data.color_attributes.active_color = body.data.color_attributes['Col']
body.parent = arm
mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
print(f'SKATER verts={len(body.data.vertices)} tris={tris} bones={len(BONES)} parts={len(PARTS)}')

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
