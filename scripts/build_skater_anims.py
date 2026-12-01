# GRINDWORKS skate animation clips: 100% original, code-authored keyposes -> Blender NLA actions -> GLB.
#
#   blender --background --factory-startup --python scripts/build_skater_anims.py -- public/models/skater_anims.glb
#
# Animation-only asset (zero meshes, zero materials/textures): a 23-bone armature whose REST pose is the
# driver rig's bind pose from src/render/skaterModel.js (hips yaw 0, limbs straight, arms A-posed), plus
# seven weighty, asymmetric skate clips, each its own action pushed onto its own NLA track:
#
#   roll (1.6 s loop)   push (0.85 s loop)   charge (0.5 s ramp)   air (0.7 s)
#   grind (1.2 s loop)  manual (1.2 s loop)  bail (0.9 s)
#
# Keyposes are written in three.js space as *driver semantics* (hips position/rotation, torso Euler, head look
# direction, IK hand/foot targets with elbow/knee hints, wrist droop) and solved with the same 2-bone IK as the
# runtime (`reach`). Each solved pose becomes a world-space delta D = R_driver * inverse(R_bind) per bone,
# which is converted to Blender pose-bone bases and keyed with Bezier (auto-clamped) ease, cycle-aware on loops.
# The exporter samples every clip at 30 Hz.
#
# The runtime never depends on Blender bone orientation: it reconstructs R_driver = (W_anim * inverse(W_rest))
# * R_bind per joint, then reads joint positions as IK targets. So only the joint POSITIONS below must match
# RIG in skaterModel.js (same numbers as scripts/build_skater.py).
import bpy, math, sys, os
from mathutils import Vector, Quaternion, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'public/models/skater_anims.glb')
FPS = 30

# ---------------------------------------------------------------- rig spec (keep in sync with skaterModel.js RIG)
HIP_Y, HIP_X, THIGH, SHIN = 1.09, 0.14, 0.445, 0.445
SHOULDER_X, SHOULDER_Y, UPPER, FORE, ARM_A = 0.245, 0.44, 0.305, 0.305, 0.22
HEAD_Y, HOOD, RACK = 0.68, (0.0, 0.475, -0.105), (0.0, 0.115, -0.225)
BOARD_Y, NOSE_Z, TRUCK_Z, TRUCK_Y = 0.16, 0.36, 0.30, -0.037
STANCE = 1.12
SOCKET_Y, SOCKET_Z = BOARD_Y + 0.09, 0.27          # ankle on the grip tape (sole = ankle - 0.076 = 0.174)
GROUND_ANKLE = 0.08                                 # ankle height with the sole on the ground (push kick)

V = lambda *a: Vector(a)
AX, AY, AZ, DOWN = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1), V(0, -1, 0)
def Q(axis, ang): return Quaternion(axis, ang)
def euler(x, y, z, order='XYZ'):   # three.js Euler semantics ('XYZ' -> Rx * Ry * Rz)
    q, parts = Quaternion(), {'X': Q(AX, x), 'Y': Q(AY, y), 'Z': Q(AZ, z)}
    for c in order: q = q @ parts[c]
    return q

# ---------------------------------------------------------------- bones: name, parent, bind head, tail offset
def bind_pos():
    P = {'hips': V(0, HIP_Y, 0), 'torso': V(0, HIP_Y, 0), 'head': V(0, HIP_Y + HEAD_Y, 0),
         'hood': V(0, HIP_Y, 0) + V(*HOOD), 'rack': V(0, HIP_Y, 0) + V(*RACK), 'board': V(0, BOARD_Y, 0),
         'nose': V(0, BOARD_Y, NOSE_Z), 'tail': V(0, BOARD_Y, -NOSE_Z), 'flex': V(0, BOARD_Y, 0),
         'truck_F': V(0, BOARD_Y + TRUCK_Y, TRUCK_Z), 'truck_B': V(0, BOARD_Y + TRUCK_Y, -TRUCK_Z)}
    for s, t in ((-1, 'L'), (1, 'R')):
        P['thigh_' + t] = V(s * HIP_X, HIP_Y, 0)
        P['shin_' + t] = V(s * HIP_X, HIP_Y - THIGH, 0)
        P['foot_' + t] = V(s * HIP_X, HIP_Y - THIGH - SHIN, 0)
        sh, d = V(s * SHOULDER_X, HIP_Y + SHOULDER_Y, 0), V(s * math.sin(ARM_A), -math.cos(ARM_A), 0)
        P['upperarm_' + t], P['forearm_' + t], P['hand_' + t] = sh, sh + d * UPPER, sh + d * (UPPER + FORE)
    return P
BIND = bind_pos()
BIND_ROT = {n: Quaternion() for n in BIND}
for s, t in ((-1, 'L'), (1, 'R')):
    for b in ('upperarm_', 'forearm_', 'hand_'): BIND_ROT[b + t] = Q(AZ, s * ARM_A)

BONES = [  # (name, parent, tail offset from head)
    ('hips', None, (0, 0.14, 0)), ('torso', 'hips', (0, 0.42, 0)), ('head', 'torso', (0, 0.22, 0)),
    ('hood', 'torso', (0, 0.1, -0.08)),
    ('thigh_L', 'hips', (0, -THIGH, 0)), ('shin_L', 'thigh_L', (0, -SHIN, 0)), ('foot_L', 'shin_L', (0, -0.02, 0.15)),
    ('thigh_R', 'hips', (0, -THIGH, 0)), ('shin_R', 'thigh_R', (0, -SHIN, 0)), ('foot_R', 'shin_R', (0, -0.02, 0.15)),
    ('upperarm_L', 'torso', None), ('forearm_L', 'upperarm_L', None), ('hand_L', 'forearm_L', None),
    ('upperarm_R', 'torso', None), ('forearm_R', 'upperarm_R', None), ('hand_R', 'forearm_R', None),
    ('board', None, (0, 0, 0.2)), ('nose', 'board', (0, 0.04, 0.18)), ('tail', 'board', (0, 0.04, -0.18)),
    ('flex', 'board', (0, -0.06, 0)), ('truck_F', 'board', (0, -0.06, 0)), ('truck_B', 'board', (0, -0.06, 0)),
    ('rack', 'torso', (0, 0, -0.12)),
]
PARENT = {n: p for n, p, _ in BONES}
ANIMATED = ['hips', 'torso', 'head', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R',
            'upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R']

# ---------------------------------------------------------------- runtime-identical 2-bone IK
def reach(joint, upper, lower, target, bend):
    """Port of skaterModel.js reach(): returns (joint local quat, knee local quat) in the parent's space."""
    t = target - joint
    d = max(0.03, min(upper + lower - 1e-4, t.length))
    dr = t.normalized()
    b = bend - dr * bend.dot(dr)
    if b.length_squared < 1e-5: b = V(1, 0, 0) - dr * dr.x
    b.normalize()
    along = (upper * upper - lower * lower + d * d) / (2 * d)
    knee = dr * along + b * math.sqrt(max(0.0, upper * upper - along * along))
    jq = DOWN.rotation_difference(knee.normalized())
    low = jq.inverted() @ (dr * d - knee).normalized()
    return jq, DOWN.rotation_difference(low), t.length

def look_rot(yaw, pitch, tilt):
    """World rotation whose +Z (face) points along travel (+Z) turned by yaw (+ -> heel side +X), pitched down."""
    f = V(math.sin(yaw) * math.cos(pitch), -math.sin(pitch), math.cos(yaw) * math.cos(pitch))
    up = Q(f, tilt) @ V(0, 1, 0)
    x = up.cross(f).normalized(); y = f.cross(x)
    return Matrix((x, y, f)).transposed().to_quaternion()

WARN = []
def solve(k, tag):
    """Keypose (driver semantics, three.js space) -> {bone: (world rotation, world head position)}."""
    W = {}
    hp, Rh = V(*k['hips']), euler(k['hrot'][0], -STANCE + k['hrot'][1], k['hrot'][2], 'YXZ')
    Rt = Rh @ euler(*k['torso'])
    W['hips'] = (Rh, hp); W['torso'] = (Rt, hp)
    W['head'] = (look_rot(*k['look']), hp + Rt @ V(0, HEAD_Y, 0))
    W['hood'] = (Rt, hp + Rt @ V(*HOOD)); W['rack'] = (Rt, hp + Rt @ V(*RACK))
    for i, (s, t) in enumerate(((-1, 'L'), (1, 'R'))):
        # arm i: 0 = trail (tail side), 1 = lead (nose side); hand target + elbow hint in torso space
        sh = V(s * SHOULDER_X, SHOULDER_Y, 0)
        jq, kq, dist = reach(sh, UPPER, FORE, V(*k['hands'][i]), V(*k['elbows'][i]))
        if dist > UPPER + FORE - 0.005: WARN.append(f'{tag}: arm {t} over-extended ({dist:.3f})')
        Rua = Rt @ jq; pua = hp + Rt @ sh
        Rfa = Rua @ kq; pfa = pua + Rua @ V(0, -UPPER, 0)
        droop, twist = k['wrists'][i]
        fdir = Rfa @ DOWN                                           # forearm direction, world
        want = fdir.lerp(V(0, -1, 0), droop).normalized()           # relaxed wrist: fingers droop toward the ground
        wq = DOWN.rotation_difference(Rfa.inverted() @ want) @ Q(AY, twist)
        W['upperarm_' + t] = (Rua, pua); W['forearm_' + t] = (Rfa, pfa); W['hand_' + t] = (Rfa @ wq, pfa + Rfa @ V(0, -FORE, 0))
        # leg i: 0 = trail (tail socket), 1 = lead (nose socket); foot target root space, knee hint hips space
        hj = V(s * HIP_X, 0, 0)
        target = Rh.inverted() @ (V(*k['feet'][i]) - hp)
        jq, kq, dist = reach(hj, THIGH, SHIN, target, V(*k['knees'][i]))
        if dist > THIGH + SHIN - 0.002: WARN.append(f'{tag}: leg {t} cannot reach its foot target ({dist:.3f})')
        Rth = Rh @ jq; pth = hp + Rh @ hj
        Rsh = Rth @ kq; psh = pth + Rth @ V(0, -THIGH, 0)
        W['thigh_' + t] = (Rth, pth); W['shin_' + t] = (Rsh, psh)
        W['foot_' + t] = (euler(*k['footrot'][i], 'YXZ'), psh + Rsh @ V(0, -SHIN, 0))
    for n in ('board', 'nose', 'tail', 'flex', 'truck_F', 'truck_B'): W[n] = (Quaternion(), BIND[n].copy())
    return W

# ---------------------------------------------------------------- keyposes
SOCK = [(0.0, SOCKET_Y, -SOCKET_Z), (0.0, SOCKET_Y, SOCKET_Z)]
BASE = dict(
    hips=(0.05, 0.84, -0.02), hrot=(0.2, 0.14, 0.03), torso=(0.36, 0.52, -0.06), look=(-0.12, 0.16, 0.1),
    hands=[(-0.58, -0.02, 0.0), (0.6, 0.03, 0.15)], elbows=[(-0.4, -0.3, -0.9), (0.45, -0.6, -0.55)],
    wrists=[(0.5, 0.0), (0.55, 0.0)], feet=SOCK, footrot=[(0, 0, 0), (0, 0, 0)],
    knees=[(-0.3, 0.0, 1.0), (0.3, 0.0, 1.0)])
def K(**kw):
    k = dict(BASE); k.update(kw)
    return k
def nudge(k, **add):   # additive tweak on tuple fields of a keypose
    out = dict(k)
    for f, d in add.items():
        if isinstance(out[f], list): out[f] = [tuple(a + b for a, b in zip(v, dv)) for v, dv in zip(out[f], d)]
        else: out[f] = tuple(a + b for a, b in zip(out[f], d))
    return out

# roll: low crouched carving stance; lead arm long & low toward the nose, trail arm back & lower as a counterweight.
ROLL0 = K()
ROLL_SINK = nudge(ROLL0, hips=(0.01, -0.022, 0.0), hrot=(0.02, 0, 0), torso=(0.035, 0.02, 0.0),
                  hands=[(0.0, -0.025, -0.01), (0.015, -0.03, 0.01)], look=(0, -0.02, 0))
ROLL_SWAY = nudge(ROLL0, hips=(-0.012, -0.008, 0.012), hrot=(0, 0.03, -0.02), torso=(0.01, -0.03, 0.03),
                  hands=[(0.01, 0.02, 0.02), (-0.02, 0.025, -0.02)], look=(0.04, 0.0, -0.03))
ROLL_RISE = nudge(ROLL0, hips=(0.0, 0.012, 0.0), torso=(-0.02, 0.0, 0.0), hands=[(0, 0.012, 0), (0, 0.01, 0)])

# push: torso opens toward travel, weight drops onto the front leg over the bolts, back foot plants, kicks, recovers.
PUSH_BASE = K(hips=(-0.02, 0.86, 0.1), hrot=(0.16, 0.48, 0.0), torso=(0.3, 0.42, 0.0), look=(-0.05, 0.1, 0.02),
              knees=[(-0.1, 0.0, 1.0), (0.2, 0.0, 1.0)], footrot=[(0, 0, 0), (0, 0.55, 0)])
def push_key(foot, fr, drop, swing, twist):
    # swing > 0: trail arm forward / lead arm back (opposite to the kicking trail leg)
    return nudge(dict(PUSH_BASE, feet=[foot, (0.03, SOCKET_Y, 0.24)], footrot=[fr, (0, 0.55, 0)]),
                 hips=(0, -drop, -drop * 0.6), torso=(drop * 0.8, twist, 0), hrot=(0, twist * 0.4, 0),
                 hands=[(0, 0, 0), (0, 0, 0)])
PUSH_HANDS = lambda sw: [(-0.36 + sw * 0.18, 0.06 - abs(sw) * 0.02, 0.06 + sw * 0.3), (0.36 - sw * 0.14, 0.1, 0.1 - sw * 0.3)]
PUSH_KEYS = []
for f, foot, fr, drop, sw, tw in (
        (0, (-0.2, GROUND_ANKLE, 0.0), (0.1, 0.6, 0.0), 0.0, -0.7, -0.08),        # plant beside the front foot
        (5, (-0.2, GROUND_ANKLE, -0.22), (0.0, 0.7, 0.0), 0.05, 0.0, 0.0),         # drive: weight over the front bolts
        (10, (-0.18, GROUND_ANKLE + 0.01, -0.5), (-0.35, 0.8, 0.0), 0.07, 0.8, 0.12),  # full extension, toe flick
        (15, (-0.14, 0.2, -0.46), (-0.2, 0.7, 0.0), 0.04, 0.5, 0.06),            # lift off
        (21, (-0.16, 0.24, -0.16), (0.15, 0.4, 0.0), 0.0, -0.4, -0.06)):          # swing forward to reach again
    k = push_key(foot, fr, drop, sw, tw); k['hands'] = PUSH_HANDS(sw)
    k['elbows'] = [(-0.5, -0.4, -0.7), (0.5, -0.4, -0.7)]
    PUSH_KEYS.append((f, k))

# charge: coil — hips drop low, chest over the knees, trail arm sweeps down/back, lead arm reaches over the front knee.
CHARGE0 = nudge(ROLL0, hips=(0, -0.03, 0), torso=(0.04, 0, 0))
CHARGE_MID = K(hips=(0.05, 0.74, -0.02), hrot=(0.28, 0.12, 0.03), torso=(0.52, 0.44, -0.05), look=(-0.12, 0.08, 0.1),
               hands=[(-0.52, 0.0, -0.2), (0.5, 0.04, 0.28)], wrists=[(0.55, 0), (0.6, 0)])
CHARGE_DEEP = K(hips=(0.06, 0.66, -0.03), hrot=(0.34, 0.12, 0.04), torso=(0.66, 0.42, -0.04), look=(-0.12, 0.0, 0.08),
                hands=[(-0.46, 0.0, -0.3), (0.46, 0.02, 0.32)], elbows=[(-0.5, 0.4, -0.8), (0.5, -0.5, -0.3)],
                wrists=[(0.6, 0), (0.65, 0)], knees=[(-0.35, 0, 1.0), (0.35, 0, 1.0)])

# air: pop (arms fly up), knees pulled toward the chest at the apex, arms wide for balance, legs extend to land.
AIR_POP = K(hips=(0.03, 0.88, -0.01), hrot=(0.1, 0.12, 0.02), torso=(0.2, 0.48, -0.05), look=(-0.1, 0.12, 0.08),
            hands=[(-0.5, 0.46, -0.08), (0.56, 0.52, 0.08)], elbows=[(-0.3, 0.6, -0.8), (0.4, 0.2, -0.8)],
            wrists=[(0.3, 0), (0.3, 0)])
AIR_TUCK = K(hips=(0.04, 0.72, -0.01), hrot=(0.3, 0.12, 0.04), torso=(0.42, 0.48, -0.08), look=(-0.12, 0.1, 0.12),
             hands=[(-0.62, 0.3, -0.06), (0.64, 0.38, 0.1)], elbows=[(-0.4, 0.3, -0.9), (0.4, -0.2, -0.9)],
             wrists=[(0.45, 0), (0.4, 0)], knees=[(-0.4, 0.2, 1.0), (0.4, 0.2, 1.0)])
AIR_APEX = nudge(AIR_TUCK, hips=(0, -0.05, 0), hrot=(0.06, 0, 0), torso=(0.06, 0, 0), hands=[(0.02, 0.02, 0), (-0.02, 0.04, 0)])
AIR_LAND = K(hips=(0.04, 0.8, -0.01), hrot=(0.2, 0.12, 0.03), torso=(0.3, 0.5, -0.06), look=(-0.12, 0.2, 0.1),
             hands=[(-0.6, 0.16, -0.1), (0.62, 0.26, 0.16)], wrists=[(0.45, 0), (0.5, 0)])

# grind: 50-50 balance, low and wide; hips sway and the arms see-saw against it.
GRIND0 = K(hips=(0.02, 0.8, -0.01), hrot=(0.22, 0.12, 0.0), torso=(0.3, 0.46, -0.04), look=(-0.1, 0.2, 0.08),
           hands=[(-0.64, 0.3, -0.06), (0.64, 0.36, 0.08)], elbows=[(-0.3, 0.3, -1.0), (0.3, -0.1, -1.0)],
           wrists=[(0.5, 0), (0.5, 0)], knees=[(-0.35, 0, 1.0), (0.35, 0, 1.0)])
GRIND_A = nudge(GRIND0, hips=(0.03, -0.012, 0), hrot=(0, 0.02, 0.06), torso=(0, 0.04, -0.06),
                hands=[(0.02, -0.07, 0), (0.0, 0.08, -0.02)], look=(0, 0, -0.05))
GRIND_B = nudge(GRIND0, hips=(-0.03, -0.006, 0), hrot=(0, -0.02, -0.06), torso=(0.02, -0.03, 0.06),
                hands=[(0.0, 0.08, 0.02), (-0.02, -0.06, 0)], look=(0, 0, 0.05))

# manual: weight decisively back over the tail, front knee lifted with the nose, arms counter-balance fore/aft.
MANUAL0 = K(hips=(0.0, 0.86, -0.13), hrot=(0.06, 0.16, 0.0), torso=(0.12, 0.52, -0.05), look=(-0.1, 0.18, 0.06),
            hands=[(-0.62, 0.28, -0.2), (0.5, 0.42, 0.3)], elbows=[(-0.3, 0.2, -1.0), (0.3, -0.5, -0.6)],
            wrists=[(0.5, 0), (0.45, 0)], knees=[(-0.25, 0, 1.0), (0.3, 0.15, 1.0)])
MANUAL_BACK = nudge(MANUAL0, hips=(0, -0.01, -0.025), hrot=(-0.03, 0, 0), torso=(-0.03, 0.02, 0),
                    hands=[(-0.02, -0.03, 0), (0.02, 0.05, 0.03)])
MANUAL_FWD = nudge(MANUAL0, hips=(0, 0.005, 0.02), hrot=(0.03, 0, 0), torso=(0.04, -0.02, 0),
                   hands=[(0.02, 0.05, 0), (-0.02, -0.03, -0.02)])

# bail: whiplash, stumble off the board, tuck, shoulder roll toward the toe side.
BAIL0 = K(hips=(0.06, 0.92, 0.04), hrot=(-0.25, 0.1, 0.1), torso=(-0.2, 0.4, 0.15), look=(0.1, -0.25, 0.2),
          hands=[(-0.5, 0.7, 0.1), (0.48, 0.74, 0.2)], elbows=[(-0.4, 0.6, -0.6), (0.4, 0.6, -0.6)], wrists=[(0.1, 0), (0.1, 0)],
          feet=[(0.02, 0.27, -0.24), (0.04, 0.3, 0.3)], knees=[(-0.3, 0, 1.0), (0.3, 0, 1.0)])
BAIL_STUMBLE = K(hips=(-0.08, 0.8, 0.2), hrot=(0.4, 0.2, -0.1), torso=(0.5, 0.3, 0.2), look=(-0.2, 0.5, 0.25),
                 hands=[(-0.3, 0.2, 0.45), (0.45, 0.4, 0.4)], elbows=[(-0.6, 0.0, -0.6), (0.5, -0.2, -0.7)], wrists=[(0.2, 0), (0.2, 0)],
                 feet=[(-0.32, GROUND_ANKLE, 0.36), (0.1, 0.22, 0.1)], knees=[(-0.4, 0, 1.0), (0.3, 0.3, 1.0)])
BAIL_TUCK = K(hips=(-0.26, 0.56, 0.38), hrot=(0.9, 0.3, -0.2), torso=(0.7, 0.2, 0.3), look=(-0.4, 1.1, 0.3),
              hands=[(-0.16, 0.62, 0.3), (0.18, 0.66, 0.28)], elbows=[(-0.8, 0.0, 0.2), (0.8, 0.0, 0.2)], wrists=[(0.0, 0), (0.0, 0)],
              feet=[(-0.36, GROUND_ANKLE, 0.24), (-0.05, 0.3, 0.05)], knees=[(-0.3, 0, 1.0), (0.3, 0.2, 1.0)])
BAIL_ROLL = K(hips=(-0.42, 0.4, 0.6), hrot=(1.35, 0.4, -0.45), torso=(0.75, 0.15, 0.45), look=(-0.5, 1.2, 0.6),
              hands=[(-0.12, 0.5, 0.36), (0.14, 0.58, 0.32)], elbows=[(-0.8, 0.0, 0.2), (0.8, 0.0, 0.2)], wrists=[(0.0, 0), (0.0, 0)],
              feet=[(-0.3, 0.3, 0.1), (-0.12, 0.5, -0.05)], knees=[(-0.3, 0.2, 1.0), (0.3, 0.3, 1.0)])

CLIPS = [  # name, duration (s), loop, [(frame, keypose)]
    ('roll', 1.6, True, [(0, ROLL0), (12, ROLL_SINK), (24, ROLL_SWAY), (36, ROLL_RISE), (48, ROLL0)]),
    ('push', 0.85, True, PUSH_KEYS + [(25.5, PUSH_KEYS[0][1])]),
    ('charge', 0.5, False, [(0, CHARGE0), (7, CHARGE_MID), (15, CHARGE_DEEP)]),
    ('air', 0.7, False, [(0, AIR_POP), (6, AIR_TUCK), (11, AIR_APEX), (15, AIR_APEX), (21, AIR_LAND)]),
    ('grind', 1.2, True, [(0, GRIND0), (9, GRIND_A), (18, GRIND0), (27, GRIND_B), (36, GRIND0)]),
    ('manual', 1.2, True, [(0, MANUAL0), (10, MANUAL_BACK), (18, MANUAL0), (28, MANUAL_FWD), (36, MANUAL0)]),
    ('bail', 0.9, False, [(0, BAIL0), (8, BAIL_STUMBLE), (17, BAIL_TUCK), (27, BAIL_ROLL)]),
]

# ---------------------------------------------------------------- blender scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps, scene.render.fps_base = FPS, 1.0
CONV = Matrix.Rotation(math.radians(90), 3, 'X')            # three.js (Y up) -> Blender (Z up): (x, y, z) -> (x, -z, y)
CONV_INV = CONV.transposed()
B = lambda p: CONV @ Vector(p)

arm_data = bpy.data.armatures.new('GrindAnimRig')
arm = bpy.data.objects.new('GrindAnimRig', arm_data)
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, parent, tail in BONES:
    h = BIND[name]
    if tail is None:   # arm bones point down the A-posed limb
        s = -1 if name.endswith('_L') else 1
        tail = tuple(V(s * math.sin(ARM_A), -math.cos(ARM_A), 0) * (0.1 if name.startswith('hand') else UPPER))
    eb = arm_data.edit_bones.new(name); eb.head = B(h); eb.tail = B(h + V(*tail))
    if parent: eb.parent = arm_data.edit_bones[parent]
    eb.use_connect = False; eb.use_deform = True
bpy.ops.object.mode_set(mode='OBJECT')
REST = {b.name: b.matrix_local.copy() for b in arm_data.bones}

def pose_matrix(rot, pos, name):
    """Armature-space pose matrix: world delta D = R * inverse(R_bind) applied to the bone's rest frame."""
    D = rot @ BIND_ROT[name].inverted()
    m = (CONV @ D.to_matrix() @ CONV_INV @ REST[name].to_3x3()).to_4x4()
    m.translation = B(pos)
    return m

def bases(W):
    M = {n: pose_matrix(*W[n], n) for n in W}
    out = {}
    for n in ANIMATED:
        p = PARENT[n]
        out[n] = REST[n].inverted() @ M[n] if p is None else REST[n].inverted() @ REST[p] @ M[p].inverted() @ M[n]
    return out

def channelbag_fcurves(act):
    out = []
    for layer in act.layers:
        for strip in layer.strips:
            for cb in strip.channelbags: out.extend(cb.fcurves)
    return out

arm.animation_data_create()
for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'
report = []
for name, dur, loop, keys in CLIPS:
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    prev = {}
    for frame, k in keys:
        for n, m in bases(solve(k, f'{name}@{frame}')).items():
            loc, rot, _ = m.decompose()
            if n in prev and prev[n].dot(rot) < 0: rot.negate()            # keep quaternion keys sign-continuous
            prev[n] = rot
            pb = arm.pose.bones[n]
            pb.rotation_quaternion = rot
            pb.keyframe_insert('rotation_quaternion', frame=frame, group=n)
            if n == 'hips':
                pb.location = loc
                pb.keyframe_insert('location', frame=frame, group=n)
    fcs = channelbag_fcurves(act)
    for fc in fcs:
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'; kp.easing = 'AUTO'
            kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        if loop: fc.modifiers.new('CYCLES')
        fc.update()
    act.use_frame_range = True
    act.frame_start, act.frame_end = 0, math.ceil(dur * FPS - 1e-6)
    act.use_cyclic = loop
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, act)
    strip.extrapolation = 'HOLD' if not loop else 'NOTHING'
    track.mute = True
    arm.animation_data.action = None
    report.append(f'{name}: {dur}s loop={loop} keys={len(keys)} fcurves={len(fcs)}')

for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
for w in WARN: print('SKATER_ANIMS WARN', w)
for r in report: print('SKATER_ANIMS clip', r)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
RAW = OUT + '.raw.glb'   # exporter output; slimmed into OUT below, then removed
bpy.ops.export_scene.gltf(
    filepath=RAW, export_format='GLB', export_yup=True, export_apply=False,
    export_materials='NONE', export_texcoords=False, export_normals=False,
    export_skins=True, export_def_bones=False, export_leaf_bone=False,
    export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1,
    export_optimize_animation_size=True, export_anim_slide_to_zero=False, export_bake_animation=False,
    export_reset_pose_bones=True, export_rest_position_armature=True, export_anim_single_armature=True,
    export_morph=False, export_cameras=False, export_lights=False, export_extras=False,
)

# ---------------------------------------------------------------- slim the GLB
# The exporter writes T/R/S for all 23 joints per clip; the runtime only needs the 15 animated rotations plus the
# hips translation (everything else equals the rest pose stored on the nodes). Rewrite the GLB with just those
# tracks, shared time accessors and rotations as normalized int16 (glTF core allows normalized SHORT outputs).
import json, struct
def slim_glb(src, dst):
    with open(src, 'rb') as fh: raw = fh.read()
    jl = struct.unpack_from('<I', raw, 12)[0]
    gj = json.loads(raw[20:20 + jl]); binc = raw[20 + jl + 8:]
    def read(ai):
        a = gj['accessors'][ai]; bv = gj['bufferViews'][a['bufferView']]
        n = a['count'] * {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        assert a['componentType'] == 5126 and not bv.get('byteStride')
        return list(struct.unpack_from(f'<{n}f', binc, bv.get('byteOffset', 0) + a.get('byteOffset', 0))), a
    out, views, accs = bytearray(), [], []
    def push(data, acc):
        while len(out) % 4: out.append(0)
        views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(data)}); out.extend(data)
        acc['bufferView'] = len(views) - 1; accs.append(acc); return len(accs) - 1
    names = [n.get('name') for n in gj['nodes']]
    for sk in gj.get('skins', []):
        if 'inverseBindMatrices' in sk:
            v, a = read(sk['inverseBindMatrices'])
            sk['inverseBindMatrices'] = push(struct.pack(f'<{len(v)}f', *v), {'componentType': 5126, 'count': a['count'], 'type': 'MAT4'})
    stats = []
    for anim in gj['animations']:
        times, chans, samps = {}, [], []
        for c in anim['channels']:
            nm, path = names[c['target']['node']], c['target']['path']
            if not ((nm in ANIMATED and path == 'rotation') or (nm == 'hips' and path == 'translation')): continue
            sm = anim['samplers'][c['sampler']]
            tv, ta = read(sm['input']); ov, oa = read(sm['output'])
            key = tuple(round(t, 6) for t in tv)
            if key not in times:
                times[key] = push(struct.pack(f'<{len(tv)}f', *tv), {'componentType': 5126, 'count': len(tv), 'type': 'SCALAR',
                                                                     'min': [min(tv)], 'max': [max(tv)]})
            if path == 'rotation':
                for i in range(0, len(ov), 4):   # normalise + hemisphere-continuous before quantising
                    q = ov[i:i + 4]; l = math.sqrt(sum(x * x for x in q)) or 1.0
                    if i and sum(a * b for a, b in zip(q, ov[i - 4:i])) < 0: l = -l
                    ov[i:i + 4] = [x / l for x in q]
                data = struct.pack(f'<{len(ov)}h', *[max(-32767, min(32767, round(x * 32767))) for x in ov])
                oi = push(data, {'componentType': 5122, 'normalized': True, 'count': oa['count'], 'type': 'VEC4'})
            else:
                oi = push(struct.pack(f'<{len(ov)}f', *ov), {'componentType': 5126, 'count': oa['count'], 'type': 'VEC3'})
            samps.append({'input': times[key], 'output': oi, 'interpolation': sm.get('interpolation', 'LINEAR')})
            chans.append({'sampler': len(samps) - 1, 'target': c['target']})
        anim['channels'], anim['samplers'] = chans, samps
        stats.append(f"{anim['name']}: {len(chans)} tracks x {max(accs[s['input']]['count'] for s in samps)} samples")
    gj['accessors'], gj['bufferViews'] = accs, views
    while len(out) % 4: out.append(0)
    gj['buffers'] = [{'byteLength': len(out)}]
    gj['asset']['generator'] = 'GRINDWORKS build_skater_anims.py (Blender %s glTF exporter, slimmed)' % bpy.app.version_string
    js = json.dumps(gj, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack('<II', len(js), 0x4E4F534A) + js \
        + struct.pack('<II', len(out), 0x004E4942) + bytes(out)
    with open(dst, "wb") as fh: fh.write(glb)
    return stats

for line in slim_glb(RAW, OUT): print('SKATER_ANIMS track', line)
os.remove(RAW)
print('SKATER_ANIMS wrote', OUT, os.path.getsize(OUT), 'bytes')
