# Headless Blender 5.2 script: rigs a Tripo v3.1 Option 2B FBX mesh onto GRINDWORKS's
# canonical 23-bone GrindRig + 6-bone skateboard and exports public/models/skater_tripo.glb.
#
#   blender --background --factory-startup --python scripts/rig_tripo_skater.py -- \
#     art/tripo-skater/opt2b_model.fbx public/models/skater_tripo.glb
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SRC_FBX = os.path.abspath(argv[0] if len(argv) > 0 else 'art/tripo-skater/opt2b_model.fbx')
OUT_GLB = os.path.abspath(argv[1] if len(argv) > 1 else 'public/models/skater_tripo.glb')

# ---------------------------------------------------------------- canonical RIG (in sync with skaterModel.js)
HIP_Y, HIP_X, THIGH, SHIN = 1.09, 0.14, 0.445, 0.445
SHOULDER_X, SHOULDER_Y, UPPER, FORE, ARM_A = 0.245, 0.44, 0.305, 0.305, 0.22
HEAD_Y, HOOD = 0.68, (0.0, 0.475, -0.105)
BOARD_Y, NOSE_Z, TRUCK_Z, TRUCK_Y = 0.16, 0.36, 0.30, -0.037
RACK = (0.0, 0.115, -0.225)
STANCE = 1.12

def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)
def srgb(h):
    def c(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c((h >> 16) & 255), c((h >> 8) & 255), c(h & 255))

HIPS = (0.0, HIP_Y, 0.0)
HEAD = (0.0, HIP_Y + HEAD_Y, 0.0)
HOOD_W = add(HIPS, HOOD)
RACK_W = add(HIPS, RACK)
BOARD = (0.0, BOARD_Y, 0.0)
TOE = (-math.sin(STANCE), 0.0, math.cos(STANCE))
B = lambda p: Vector((p[0], -p[2], p[1]))  # three.js (Y up, +Z front) -> Blender (Z up, -Y front)

def leg_joints(side):
    hip = (side * HIP_X, HIP_Y, 0.0)
    knee = (hip[0], HIP_Y - THIGH, 0.0)
    return hip, knee, (hip[0], HIP_Y - THIGH - SHIN, 0.0)

def arm_joints(side, arm_a=ARM_A):
    sh = (side * SHOULDER_X, HIP_Y + SHOULDER_Y, 0.0)
    d = (side * math.sin(arm_a), -math.cos(arm_a), 0.0)
    el = add(sh, mul(d, UPPER))
    return sh, el, add(el, mul(d, FORE)), d

# Canonical 23-bone list
BONES = []
def def_bone(name, head, tail, parent=None): BONES.append((name, head, tail, parent))
def_bone('hips', HIPS, add(HIPS, (0, 0.14, 0)))
def_bone('torso', add(HIPS, (0, 0.001, 0)), add(HIPS, (0, SHOULDER_Y, 0)), 'hips')
def_bone('head', HEAD, add(HEAD, (0, 0.2, 0)), 'torso')
def_bone('hood', HOOD_W, add(HOOD_W, (0, -0.06, -0.06)), 'torso')
for side, tag in ((-1, 'L'), (1, 'R')):
    hip, knee, ank = leg_joints(side)
    def_bone('thigh_' + tag, hip, knee, 'hips')
    def_bone('shin_' + tag, knee, ank, 'thigh_' + tag)
    def_bone('foot_' + tag, ank, add(ank, mul(TOE, 0.16)), 'shin_' + tag)
    sh, el, wr, d = arm_joints(side, ARM_A)
    def_bone('upperarm_' + tag, sh, el, 'torso')
    def_bone('forearm_' + tag, el, wr, 'upperarm_' + tag)
    def_bone('hand_' + tag, wr, add(wr, mul(d, 0.1)), 'forearm_' + tag)
def_bone('board', BOARD, add(BOARD, (0, 0, 0.2)))
def_bone('nose', add(BOARD, (0, 0, NOSE_Z)), add(BOARD, (0, 0.04, 0.54)), 'board')
def_bone('tail', add(BOARD, (0, 0, -NOSE_Z)), add(BOARD, (0, 0.04, -0.54)), 'board')
def_bone('flex', add(BOARD, (0, 0.001, 0)), add(BOARD, (0, -0.06, 0)), 'board')
def_bone('truck_F', add(BOARD, (0, TRUCK_Y, TRUCK_Z)), add(BOARD, (0, TRUCK_Y - 0.06, TRUCK_Z)), 'board')
def_bone('truck_B', add(BOARD, (0, TRUCK_Y, -TRUCK_Z)), add(BOARD, (0, TRUCK_Y - 0.06, -TRUCK_Z)), 'board')
def_bone('rack', RACK_W, add(RACK_W, (0, 0, -0.12)), 'torso')
BONE_NAMES = [b[0] for b in BONES]

# ---------------------------------------------------------------- 1. Import & orient Tripo FBX
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.fbx(filepath=SRC_FBX)

meshes = [o for o in bpy.data.objects if o.type == 'MESH']
assert meshes, "No mesh found in FBX"
tripo = meshes[0]
tripo.name = 'TripoSkater'

# Bake world transform into mesh vertices
bpy.context.view_layer.objects.active = tripo
tripo.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# Detect orientation: width axis vs front/back axis, then rotate so front faces -Y (Three.js +Z)
verts = [v.co.copy() for v in tripo.data.vertices]
xs = [v.x for v in verts]; ys = [v.y for v in verts]; zs = [v.z for v in verts]
sx, sy, sz = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
print(f"Raw Tripo size: X={sx:.3f} Y={sy:.3f} Z={sz:.3f}")

# If Y is wider than X, character is facing +/-X -> rotate 90 deg around Z first
if sy > sx:
    # Check toe protrusion along X in bottom 10% of Z
    z_cut = min(zs) + 0.10 * sz
    foot_xs = [v.x for v in verts if v.z <= z_cut]
    mid_x = (min(xs) + max(xs)) * 0.5
    foot_mean_x = sum(foot_xs) / max(1, len(foot_xs))
    # If toes point +X, rotating -90 deg around Z maps +X -> -Y (front in Blender = +Z in Three.js)
    ang = -math.pi / 2 if foot_mean_x >= mid_x else math.pi / 2
    print(f"Rotating Z by {math.degrees(ang):.1f} deg (foot_mean_x={foot_mean_x:.4f}, mid_x={mid_x:.4f})")
    tripo.rotation_euler = (0, 0, ang)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
else:
    # Check if toes point +Y (backwards) and flip 180 if needed
    z_cut = min(zs) + 0.10 * sz
    foot_ys = [v.y for v in verts if v.z <= z_cut]
    mid_y = (min(ys) + max(ys)) * 0.5
    if sum(foot_ys) / max(1, len(foot_ys)) > mid_y:
        print("Flipping 180 deg around Z so toes face -Y")
        tripo.rotation_euler = (0, 0, math.pi)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

# Normalize scale & placement: soles at Z = 0.105 (matching build_skater.py), crown at Z = 1.975 (1.87 m tall)
verts = [v.co for v in tripo.data.vertices]
mn_x = min(v.x for v in verts); mx_x = max(v.x for v in verts)
mn_y = min(v.y for v in verts); mx_y = max(v.y for v in verts)
mn_z = min(v.z for v in verts); mx_z = max(v.z for v in verts)
h_cur = mx_z - mn_z
TARGET_SOLE = 0.105
TARGET_HEIGHT = 1.87
sc = TARGET_HEIGHT / h_cur
cx = (mn_x + mx_x) * 0.5
# Center torso Y (around chest Z=65%..80%) at Y=0 so hips/torso sit cleanly on the spine
z_chest0 = mn_z + 0.60 * h_cur; z_chest1 = mn_z + 0.80 * h_cur
chest_ys = [v.y for v in verts if z_chest0 <= v.z <= z_chest1 and abs(v.x - cx) < 0.12 * h_cur]
cy = sum(chest_ys) / max(1, len(chest_ys)) if chest_ys else (mn_y + mx_y) * 0.5

for v in tripo.data.vertices:
    v.co.x = (v.co.x - cx) * sc
    v.co.y = (v.co.y - cy) * sc
    v.co.z = (v.co.z - mn_z) * sc + TARGET_SOLE
tripo.data.update()

# Measure actual Tripo limb geometry (wrist & ankle centers) so TempTripoRig sits dead-center inside the mesh
verts = [v.co for v in tripo.data.vertices]
r_hand_vs = [v for v in verts if v.x > 0.38]
if r_hand_vs:
    tip_x = max(v.x for v in r_hand_vs)
    # Finger tips are at max X; wrist sits ~0.11 m inboard along the arm from the fingertip
    tip_pts = [v for v in r_hand_vs if v.x > tip_x - 0.06]
    tip_z = sum(v.z for v in tip_pts) / len(tip_pts)
    tip_y = sum(v.y for v in tip_pts) / len(tip_pts)
    arm_vec = Vector((tip_x - SHOULDER_X, tip_y, tip_z - (HIP_Y + SHOULDER_Y)))
    arm_len_tip = arm_vec.length
    arm_dir = arm_vec.normalized()
    # Wrist is ~0.105 m back from fingertip along arm_dir
    TRIPO_ARM_LEN = max(0.48, arm_len_tip - 0.105)
    TRIPO_ARM_A = math.atan2(max(0.05, arm_dir.x), max(0.05, -arm_dir.z))
    TRIPO_ARM_Y = arm_dir.y
else:
    TRIPO_ARM_LEN = UPPER + FORE
    TRIPO_ARM_A = 0.62
    TRIPO_ARM_Y = 0.0

# Measure actual Tripo ankle X (wide A-pose legs vs canonical HIP_X = 0.14)
r_ank_vs = [v for v in verts if v.x > 0.02 and 0.16 <= v.z <= 0.28]
TRIPO_ANK_X = (sum(v.x for v in r_ank_vs) / len(r_ank_vs)) if r_ank_vs else HIP_X
TRIPO_LEG_A = math.atan2(max(0.0, TRIPO_ANK_X - HIP_X), THIGH + SHIN)
print(f"Measured Tripo arm: angle={math.degrees(TRIPO_ARM_A):.1f} deg, wrist_len={TRIPO_ARM_LEN:.3f} m (canonical {UPPER+FORE:.3f} m) | ankle_x={TRIPO_ANK_X:.3f} (leg_a={math.degrees(TRIPO_LEG_A):.1f} deg)")

# Downscale packed albedo texture to 1024x1024 for fast web loading
for img in bpy.data.images:
    if img.size[0] > 1024 or img.size[1] > 1024:
        img.scale(1024, 1024)
        img.pack()
        print(f"Downscaled texture {img.name} -> 1024x1024")

# Rename Tripo material to 'TripoBody' and ensure clean Principled BSDF with Base Color map
if tripo.data.materials:
    tmat = tripo.data.materials[0]
    tmat.name = 'TripoBody'
    if tmat.use_nodes:
        for n in tmat.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                n.inputs['Roughness'].default_value = 0.85
                if 'Metallic' in n.inputs:
                    n.inputs['Metallic'].default_value = 0.0

# ---------------------------------------------------------------- 2. Auto-weight on Tripo-pose armature, then repose to canonical ARM_A
def make_armature(name, arm_a, human_only=False, arm_len=UPPER + FORE, ank_x=HIP_X):
    ad = bpy.data.armatures.new(name)
    ao = bpy.data.objects.new(name, ad)
    scene.collection.objects.link(ao)
    bpy.context.view_layer.objects.active = ao
    bpy.ops.object.mode_set(mode='EDIT')
    human_bones = []
    human_bones.append(('hips', HIPS, add(HIPS, (0, 0.14, 0)), None))
    human_bones.append(('torso', add(HIPS, (0, 0.001, 0)), add(HIPS, (0, SHOULDER_Y, 0)), 'hips'))
    human_bones.append(('head', HEAD, add(HEAD, (0, 0.2, 0)), 'torso'))
    half_arm = arm_len * 0.5
    for side, tag in ((-1, 'L'), (1, 'R')):
        hip = (side * HIP_X, HIP_Y, 0.0)
        ank = (side * ank_x, HIP_Y - THIGH - SHIN, 0.0)
        knee = (side * (HIP_X + ank_x) * 0.5, HIP_Y - THIGH, 0.0)
        human_bones.append(('thigh_' + tag, hip, knee, 'hips'))
        human_bones.append(('shin_' + tag, knee, ank, 'thigh_' + tag))
        human_bones.append(('foot_' + tag, ank, add(ank, (0, 0, 0.16)), 'shin_' + tag))
        sh = (side * SHOULDER_X, HIP_Y + SHOULDER_Y, 0.0)
        d = (side * math.sin(arm_a), -math.cos(arm_a), 0.0)
        el = add(sh, mul(d, half_arm))
        wr = add(el, mul(d, half_arm))
        human_bones.append(('upperarm_' + tag, sh, el, 'torso'))
        human_bones.append(('forearm_' + tag, el, wr, 'upperarm_' + tag))
        human_bones.append(('hand_' + tag, wr, add(wr, mul(d, 0.1)), 'forearm_' + tag))
    src_list = human_bones if human_only else BONES
    for bname, h, t, parent in src_list:
        eb = ad.edit_bones.new(bname)
        eb.head = B(h); eb.tail = B(t)
        if parent and parent in ad.edit_bones:
            eb.parent = ad.edit_bones[parent]
        eb.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    return ao

temp_arm = make_armature('TempTripoRig', TRIPO_ARM_A, human_only=True, arm_len=TRIPO_ARM_LEN, ank_x=TRIPO_ANK_X)
bpy.ops.object.select_all(action='DESELECT')
tripo.select_set(True)
temp_arm.select_set(True)
bpy.context.view_layer.objects.active = temp_arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# Ensure zero unweighted vertices (assign any island to nearest bone)
bone_mids = [(b.name, (b.head_local + b.tail_local) * 0.5) for b in temp_arm.data.bones]
fixed_unweighted = 0
for v in tripo.data.vertices:
    total_w = sum(g.weight for g in v.groups)
    if total_w < 1e-4:
        best = min(bone_mids, key=lambda bm: (v.co - bm[1]).length)[0]
        tripo.vertex_groups[best].add([v.index], 1.0, 'REPLACE')
        fixed_unweighted += 1
if fixed_unweighted:
    print(f"Assigned {fixed_unweighted} unweighted vertices to nearest bone")

# Cleanly separate hands (past wrist plane -> hand_L/R) and boots (below ankle -> foot_L/R) so grabs & deck pins never distort
for side, tag in ((-1, 'L'), (1, 'R')):
    hb = temp_arm.data.bones['hand_' + tag]
    fb = temp_arm.data.bones['forearm_' + tag]
    wrist_pos = hb.head_local.copy()
    arm_axis = (hb.tail_local - fb.head_local).normalized()
    vg_hand = tripo.vertex_groups['hand_' + tag]
    vg_fore = tripo.vertex_groups['forearm_' + tag]
    vg_foot = tripo.vertex_groups['foot_' + tag]
    vg_shin = tripo.vertex_groups['shin_' + tag]
    for v in tripo.data.vertices:
        # Hand zone: on the correct side, near the arm, past wrist_pos along arm_axis
        if v.co.x * side > 0.25 and (v.co - wrist_pos).length < 0.22:
            along = (v.co - wrist_pos).dot(arm_axis)
            if along > -0.02:
                t = max(0.0, min(1.0, (along + 0.02) / 0.045))
                if t >= 0.99:
                    for g in list(v.groups):
                        tripo.vertex_groups[g.group].remove([v.index])
                    vg_hand.add([v.index], 1.0, 'REPLACE')
                else:
                    for g in list(v.groups):
                        tripo.vertex_groups[g.group].remove([v.index])
                    vg_hand.add([v.index], t, 'REPLACE')
                    vg_fore.add([v.index], 1.0 - t, 'REPLACE')
        # Foot zone: below ankle z = 0.22 on the correct side -> crisp boot weighting
        if v.co.x * side > 0.02 and v.co.z < 0.22:
            t = max(0.0, min(1.0, (0.22 - v.co.z) / 0.045))
            for g in list(v.groups):
                tripo.vertex_groups[g.group].remove([v.index])
            if t >= 0.99:
                vg_foot.add([v.index], 1.0, 'REPLACE')
            else:
                vg_foot.add([v.index], t, 'REPLACE')
                vg_shin.add([v.index], 1.0 - t, 'REPLACE')

# Pose arms (from TRIPO_ARM_A -> ARM_A + match canonical arm length) and legs (from TRIPO_ANK_X -> HIP_X) into GrindRig bind pose!
delta_arm = TRIPO_ARM_A - ARM_A
arm_scale = (UPPER + FORE) / TRIPO_ARM_LEN
bpy.context.view_layer.objects.active = temp_arm
bpy.ops.object.mode_set(mode='POSE')
for side, tag in ((-1, 'L'), (1, 'R')):
    pb = temp_arm.pose.bones['upperarm_' + tag]
    rot3 = Matrix.Rotation(side * delta_arm, 3, 'Y')
    rest3 = pb.bone.matrix_local.to_3x3()
    m_rot = (rest3.inverted() @ rot3 @ rest3).to_4x4()
    # Match canonical arm reach so Tripo wrists sit dead-on GrindRig hand_L/R joints!
    m_scl = Matrix.Diagonal((1.0, arm_scale, 1.0, 1.0))
    pb.matrix_basis = m_rot @ m_scl
    # Gently align legs inward from wide A-pose stance to canonical HIP_X so ankles sit dead-on foot_L/R joints
    if TRIPO_LEG_A > 0.01:
        pbl = temp_arm.pose.bones['thigh_' + tag]
        rot3l = Matrix.Rotation(side * TRIPO_LEG_A, 3, 'Y')
        rest3l = pbl.bone.matrix_local.to_3x3()
        pbl.matrix_basis = (rest3l.inverted() @ rot3l @ rest3l).to_4x4()
bpy.ops.object.mode_set(mode='OBJECT')

# Apply Armature modifier to bake reposed A-pose into Tripo mesh, then delete temp_arm
bpy.ops.object.select_all(action='DESELECT')
tripo.select_set(True)
bpy.context.view_layer.objects.active = tripo
for m in list(tripo.modifiers):
    if m.type == 'ARMATURE':
        bpy.ops.object.modifier_apply(modifier=m.name)
tripo.parent = None
bpy.data.objects.remove(temp_arm, do_unlink=True)

# ---------------------------------------------------------------- 3. Build canonical 23-bone GrindRig + 6-bone skateboard
arm = make_armature('GrindRig', ARM_A, human_only=False)

# Ensure Tripo mesh has all 23 vertex groups and parent to GrindRig
for bn in BONE_NAMES:
    if bn not in tripo.vertex_groups:
        tripo.vertex_groups.new(name=bn)
tripo.parent = arm
mod = tripo.modifiers.new('Armature', 'ARMATURE')
mod.object = arm

# Build the exact 6-bone skateboard from build_skater.py (Grip, DeckBottom, Body for ply/trucks/wheels)
PAL = dict(deck=0xf26438, char=0x323a4a, metal=0xc8d0db, coral=0xf26438, wheel=0xf2ead8)
MAT_BODY, MAT_GRIP, MAT_BOTTOM = 0, 1, 2
BMATS = []
for nm in ('Body', 'Grip', 'DeckBottom'):
    m = bpy.data.materials.new(nm)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    if nm == 'Body' and bsdf:
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Color'
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    BMATS.append(m)

board_v, board_w, board_c, board_f, board_fm = [], [], [], [], []
def bvert(p, w, col_key):
    idx = len(board_v)
    board_v.append(tuple(B(p)))
    board_w.append(w)
    board_c.append(srgb(PAL[col_key]))
    return idx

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
    return {'board': rest * (1 - flex), 'flex': rest * flex, 'nose': nose, 'tail': tail}

NZ, NX, TH = 22, 5, 0.024
zs = [-0.54 + 1.08 * (0.5 - 0.5 * math.cos(math.pi * i / NZ)) for i in range(NZ + 1)]
top, bot = [], []
for z in zs:
    hw = deck_half_width(z)
    rt, rb = [], []
    for j in range(NX + 1):
        x = -hw + 2 * hw * j / NX
        y = deck_top(x, z, hw)
        rt.append(bvert(add(BOARD, (x, y, z)), deck_w(z), 'deck'))
        rb.append(bvert(add(BOARD, (x * 0.985, y - TH, z * 0.997)), deck_w(z), 'deck'))
    top.append(rt); bot.append(rb)
for i in range(NZ):
    for j in range(NX):
        board_f.append((top[i][j], top[i][j + 1], top[i + 1][j + 1], top[i + 1][j])); board_fm.append(MAT_GRIP)
        board_f.append((bot[i][j], bot[i + 1][j], bot[i + 1][j + 1], bot[i][j + 1])); board_fm.append(MAT_BOTTOM)
outline_t = [r[0] for r in top] + [top[-1][j] for j in range(1, NX)] + [r[-1] for r in reversed(top)] + [top[0][j] for j in range(NX - 1, 0, -1)]
outline_b = [r[0] for r in bot] + [bot[-1][j] for j in range(1, NX)] + [r[-1] for r in reversed(bot)] + [bot[0][j] for j in range(NX - 1, 0, -1)]
for k in range(len(outline_t)):
    a, b = k, (k + 1) % len(outline_t)
    board_f.append((outline_t[a], outline_b[a], outline_b[b], outline_t[b])); board_fm.append(MAT_BODY)

def add_box(center, sx, sy, sz, bone_name, col_key):
    w = {bone_name: 1.0}
    cs = []
    for dz in (-0.5, 0.5):
        for dy in (-0.5, 0.5):
            for dx in (-0.5, 0.5):
                cs.append(bvert(add(center, (dx * sx, dy * sy, dz * sz)), w, col_key))
    for q in ((0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)):
        board_f.append(tuple(cs[i] for i in q)); board_fm.append(MAT_BODY)

def add_cyl_x(center, r, length, segs, bone_name, col_key):
    w = {bone_name: 1.0}
    r0, r1 = [], []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        cy_, cz_ = r * math.cos(a), r * math.sin(a)
        r0.append(bvert(add(center, (-length * 0.5, cy_, cz_)), w, col_key))
        r1.append(bvert(add(center, ( length * 0.5, cy_, cz_)), w, col_key))
    c0 = bvert(add(center, (-length * 0.5, 0, 0)), w, col_key)
    c1 = bvert(add(center, ( length * 0.5, 0, 0)), w, col_key)
    for i in range(segs):
        j = (i + 1) % segs
        board_f.append((r0[i], r1[i], r1[j], r0[j])); board_fm.append(MAT_BODY)
        board_f.append((c0, r0[j], r0[i])); board_fm.append(MAT_BODY)
        board_f.append((c1, r1[i], r1[j])); board_fm.append(MAT_BODY)

for tz, bname in ((TRUCK_Z, 'truck_F'), (-TRUCK_Z, 'truck_B')):
    tb = add(BOARD, (0.0, TRUCK_Y, tz))
    add_box(add(tb, (0, 0.024, 0)), 0.104, 0.016, 0.096, bname, 'char')
    add_box(add(tb, (0, -0.024, 0)), 0.24, 0.036, 0.044, bname, 'metal')
    add_cyl_x(add(tb, (0, -0.045, 0)), 0.008, 0.35, 6, bname, 'metal')
    for s in (-1, 1):
        add_cyl_x(add(tb, (s * 0.148, -0.045, 0)), 0.058, 0.048, 12, bname, 'wheel')
        add_cyl_x(add(tb, (s * 0.148, -0.045, 0)), 0.026, 0.052, 8, bname, 'coral')

bmesh_data = bpy.data.meshes.new('Skateboard')
bmesh_data.from_pydata(board_v, [], board_f)
bmesh_data.update()
for m in BMATS: bmesh_data.materials.append(m)
bmesh_data.polygons.foreach_set('material_index', board_fm)
ca = bmesh_data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
for i, col in enumerate(board_c):
    ca.data[i].color = (col[0], col[1], col[2], 1.0)
board_obj = bpy.data.objects.new('Skateboard', bmesh_data)
scene.collection.objects.link(board_obj)
bgroups = {bn: board_obj.vertex_groups.new(name=bn) for bn in BONE_NAMES}
for i, wd in enumerate(board_w):
    for k, val in wd.items():
        if val > 1e-5:
            bgroups[k].add([i], val, 'REPLACE')
board_obj.parent = arm
bmod = board_obj.modifiers.new('Armature', 'ARMATURE')
bmod.object = arm

# ---------------------------------------------------------------- 4. Export GLB
tripo.data.validate(verbose=False)
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB, export_format='GLB', export_yup=True,
    export_texcoords=True, export_normals=True, export_materials='EXPORT',
    export_attributes=True, export_skins=True, export_influence_nb=4, export_def_bones=True,
    export_animations=False, export_apply=False,
)
print(f"EXPORTED {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes) | Tripo verts={len(tripo.data.vertices)} polys={len(tripo.data.polygons)}")
