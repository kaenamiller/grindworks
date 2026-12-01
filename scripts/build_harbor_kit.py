# GRINDWORKS harbor kit generator: Direction G ("Vertical Skyway Drydock") hero architecture.
#
#   blender --background --factory-startup --python scripts/build_harbor_kit.py -- out.glb
#
# 100% original, code-authored modular set. Every asset is modelled in three.js coordinates
# (Y up, front faces +Z, length-wise assets run along +X) and converted to Blender Z-up on emit,
# so the glTF exporter's +Y-up conversion lands them back exactly as authored.
#
# Each asset = one mesh object with two material slots:
#   Body  -> vertex colours (Direction G palette) x Cycles raytraced vertex AO (BVH ray-cast fallback)
#   Glow  -> unlit emissive vertex colours (induction rings, lamps) picked up by bloom at runtime
# The runtime (src/render/environment.js) applies toon(0xffffff, { vertexColors: true }) to Body.
import bpy, bmesh, math, sys, os
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else 'public/models/harbor_kit_raw.glb')

# ------------------------------------------------------------------ Direction G palette (sRGB)
WHITE, WHITE2 = '#F2F0EA', '#E2E0DA'
CREAM, CREAM2 = '#EFE2C8', '#E5D8BE'
CONC, CONC2 = '#D9D3C6', '#C8C3BA'
SLATE, CHAR, SLATE_M, SLATE_L = '#3B465E', '#283044', '#4A5672', '#5A6B88'
STEEL, STEEL_L = '#4E6A9A', '#AEB6C6'
CORAL, OCHRE, TURQ = '#F06438', '#F2B830', '#22B5C8'
GLASS, GLASS_D, GLASS_B = '#A3BADC', '#2A3550', '#86A0CA'
AWN_BLUE, LEAF = '#2F6FD0', '#4E9A6A'
LEAF2, BARK, SOIL, WOOD = '#3E8462', '#7A5E48', '#6B5A48', '#B98A5A'
CYAN_GLOW, AMBER_GLOW, WARM_GLOW = '#3FE6FF', '#FFB21A', '#FFE7B0'
AO_TINT = '#5A6B88'


def lin(h):
    h = h.lstrip('#')
    def c(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (c(int(h[0:2], 16)), c(int(h[2:4], 16)), c(int(h[4:6], 16)))


def T(x, y, z): return Matrix.Translation((x, y, z))
def Ry(a): return Matrix.Rotation(a, 4, 'Y')
def Rx(a): return Matrix.Rotation(a, 4, 'X')
def Rz(a): return Matrix.Rotation(a, 4, 'Z')
def S(x, y, z): return Matrix.Diagonal((x, y, z, 1.0))


def ray_hit(cx, cy, th, poly):
    """First hit of the ray from (cx, cy) at angle th with a convex XY polygon (which contains the origin)."""
    dx, dy = math.cos(th), math.sin(th)
    best = None
    n = len(poly)
    for k in range(n):
        (px, py), (qx, qy) = poly[k], poly[(k + 1) % n]
        ex, ey = qx - px, qy - py
        den = dx * ey - dy * ex
        if abs(den) < 1e-9:
            continue
        wx, wy = px - cx, py - cy
        t = (wx * ey - wy * ex) / den
        s = (wx * dy - wy * dx) / den
        if t > 1e-6 and -1e-6 <= s <= 1 + 1e-6:
            best = t if best is None else min(best, t)
    return cx + dx * best, cy + dy * best


def to_axis(v):
    """Rotation taking local +Z onto direction v (three coords)."""
    return Vector((0, 0, 1)).rotation_difference(Vector(v).normalized()).to_matrix().to_4x4()


class Asset:
    """Accumulates closed solid parts (three.js coords) with per-face colour + material slot."""

    def __init__(self, name, ao_radius=2.0, ground=None, ao_strength=0.34):
        self.name, self.ao_radius, self.ground, self.ao_strength = name, ao_radius, ground, ao_strength
        self.V, self.F, self.FC, self.FM, self.FS = [], [], [], [], []

    # -- core emit -------------------------------------------------------------------------
    def emit(self, bm, color, glow=False, bevel=0.0, M=None, fcols=None, smooth=False):
        """fcols: optional per-face colour list (creation order, no bevel). smooth: AO is averaged per
        vertex across these faces (organic forms read as soft cel volumes instead of facets)."""
        if M is not None:
            bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.verts) + list(bm.edges), offset=bevel, offset_type='OFFSET',
                            segments=1, profile=0.5, affect='EDGES', clamp_overlap=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.verts.index_update()
        base = len(self.V)
        for v in bm.verts:
            x, y, z = v.co
            self.V.append((x, -z, y))           # three (Y up, +Z front) -> Blender (Z up, -Y front)
        col = lin(color)
        for k, f in enumerate(bm.faces):
            self.F.append(tuple(base + v.index for v in f.verts))
            self.FC.append(lin(fcols[k]) if fcols else col)
            self.FM.append(1 if glow else 0)
            self.FS.append(smooth)
        bm.free()

    # -- sculpted primitives ---------------------------------------------------------------
    def shell(self, cx, cy, r, poly, a0, a1, z0, z1, face, bore, side, cap, segs=40, dx=0.0):
        """One half of a split-shell ring portal: the slab between a convex XY outline `poly` and a true
        circular bore of radius r round (cx, cy), for bore angles a0..a1, extruded z0..z1, slid dx along X
        (two halves slid apart open a see-through slit above + below the bore)."""
        angs = [a0 + (a1 - a0) * k / max(2, math.ceil((a1 - a0) / (2 * math.pi / segs)))
                for k in range(max(2, math.ceil((a1 - a0) / (2 * math.pi / segs))) + 1)]
        for px, py in poly:
            t = math.atan2(py - cy, px - cx)
            while t < a0:
                t += 2 * math.pi
            if a0 + 1e-4 < t < a1 - 1e-4:
                angs.append(t)
        angs = sorted(angs)
        angs = [t for i, t in enumerate(angs) if i == 0 or t - angs[i - 1] > 1e-4]
        bm = bmesh.new()
        # radial grid: rings along every bore->outline ray (a tight collar at the bore, then a few more
        # toward the outline) so vertex AO stays local instead of smearing down long fan triangles
        FR, BK = [], []
        for t in angs:
            ix, iy = cx + r * math.cos(t), cy + r * math.sin(t)
            ox, oy = ray_hit(cx, cy, t, poly)
            L = max(1e-6, math.hypot(ox - ix, oy - iy))
            fr = sorted({0.0, min(0.3, 0.35 / L), 0.5, 0.78, 0.92, 1.0})
            fr = [f for i, f in enumerate(fr) if i == 0 or f - fr[i - 1] > 0.02]
            while len(fr) < 6:
                fr.insert(-1, (fr[-2] + fr[-1]) / 2)
            pts = [(ix + (ox - ix) * f + dx, iy + (oy - iy) * f) for f in fr]
            FR.append([bm.verts.new((x, y, z1)) for x, y in pts])
            BK.append([bm.verts.new((x, y, z0)) for x, y in pts])
        cols = []
        R_ = len(FR[0])
        for i in range(len(angs) - 1):
            j = i + 1
            for k in range(R_ - 1):
                bm.faces.new((FR[i][k], FR[j][k], FR[j][k + 1], FR[i][k + 1])); cols.append(face)
                bm.faces.new((BK[i][k], BK[i][k + 1], BK[j][k + 1], BK[j][k])); cols.append(face)
            bm.faces.new((FR[i][0], BK[i][0], BK[j][0], FR[j][0])); cols.append(bore)
            bm.faces.new((FR[i][-1], FR[j][-1], BK[j][-1], BK[i][-1])); cols.append(side)
        for e, (F_, B_) in enumerate(((FR[0], BK[0]), (FR[-1], BK[-1]))):
            loop = F_ + list(reversed(B_))
            bm.faces.new(loop if e == 0 else list(reversed(loop))); cols.append(cap)
        self.emit(bm, face, fcols=cols)

    def torus(self, c, R, r, segs, csegs, color, glow=False, M=None):
        """Torus round local +Z (ring in the XY plane), optionally re-oriented by M, centred on c."""
        bm = bmesh.new()
        rows = []
        for i in range(segs):
            u = 2 * math.pi * i / segs
            rows.append([bm.verts.new(((R + r * math.cos(v)) * math.cos(u), (R + r * math.cos(v)) * math.sin(u), r * math.sin(v)))
                         for v in (2 * math.pi * j / csegs for j in range(csegs))])
        for i in range(segs):
            p, q = rows[i], rows[(i + 1) % segs]
            for j in range(csegs):
                k = (j + 1) % csegs
                bm.faces.new((p[j], q[j], q[k], p[k]))
        self.emit(bm, color, glow, M=T(*c) @ (M if M is not None else Matrix.Identity(4)))

    def vloft(self, bot, top, y0, y1, color, glow=False):
        """Vertical loft between two XZ footprints with matching vertex counts (tapered planters, plinths)."""
        bm = bmesh.new()
        b = [bm.verts.new((x, y0, z)) for x, z in bot]
        t = [bm.verts.new((x, y1, z)) for x, z in top]
        bm.faces.new(t)
        bm.faces.new(list(reversed(b)))
        n = len(bot)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((b[i], b[j], t[j], t[i]))
        self.emit(bm, color, glow)

    def puff(self, c, r, color, sy=0.8, sx=1.0, sz=1.0, subdiv=2):
        """Smooth stylized foliage puff (icosphere, soft-AO): reads as a cel-shaded cloud, not a facet blob."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0, matrix=T(*c) @ S(r * sx, r * sy, r * sz))
        self.emit(bm, color, smooth=True)

    # -- primitives ------------------------------------------------------------------------
    def box(self, c, s, color, ry=0.0, bevel=0.0, glow=False):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0, matrix=T(*c) @ Ry(ry) @ S(*s))
        self.emit(bm, color, glow, bevel)

    def span(self, x0, y0, z0, x1, y1, z1, color, bevel=0.0, glow=False):
        """Axis-aligned box from min to max corner."""
        self.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), color, bevel=bevel, glow=glow)

    def beam(self, p0, p1, w, h, color, up=(0, 1, 0), glow=False):
        """Rectangular member between two points (w across `side`, h across the in-plane normal)."""
        a, b = Vector(p0), Vector(p1)
        d = b - a
        L = d.length
        if L < 1e-6:
            return
        dn = d / L
        u = Vector(up)
        side = dn.cross(u)
        if side.length < 1e-4:
            side = dn.cross(Vector((1, 0, 0)))
            if side.length < 1e-4:
                side = dn.cross(Vector((0, 0, 1)))
        side.normalize()
        nrm = side.cross(dn).normalized()
        m = (a + b) / 2
        A, B_, C = dn * L, nrm * h, side * w
        M = Matrix(((A.x, B_.x, C.x, m.x), (A.y, B_.y, C.y, m.y), (A.z, B_.z, C.z, m.z), (0, 0, 0, 1)))
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0, matrix=M)
        self.emit(bm, color, glow)

    def cyl(self, c, rb, rt, h, segs, color, axis='y', glow=False, bevel=0.0):
        rot = {'y': Rx(-math.pi / 2), 'x': Ry(math.pi / 2), 'z': Matrix.Identity(4)}[axis]
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=rb, radius2=rt,
                              depth=h, matrix=T(*c) @ rot)
        self.emit(bm, color, glow, bevel)

    def ring(self, c, r_out, r_in, depth, segs, color, glow=False, ry=0.0):
        """Annulus in the XY plane (faces ±Z), thickness along Z."""
        bm = bmesh.new()
        ring_v = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            ring_v.append([bm.verts.new((ca * r, sa * r, z)) for r, z in
                           ((r_out, depth / 2), (r_in, depth / 2), (r_in, -depth / 2), (r_out, -depth / 2))])
        for i in range(segs):
            p, q = ring_v[i], ring_v[(i + 1) % segs]
            for k in range(4):
                k2 = (k + 1) % 4
                bm.faces.new((p[k], q[k], q[k2], p[k2]))
        self.emit(bm, color, glow, M=T(*c) @ Ry(ry))

    def prism(self, pts, z0, z1, color, M=None, bevel=0.0, glow=False):
        """Extrude an XY profile polygon from z0 to z1 (then transform by M)."""
        bm = bmesh.new()
        fr = [bm.verts.new((x, y, z1)) for x, y in pts]
        bk = [bm.verts.new((x, y, z0)) for x, y in pts]
        bm.faces.new(fr)
        bm.faces.new(list(reversed(bk)))
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((fr[i], bk[i], bk[j], fr[j]))
        self.emit(bm, color, glow, bevel, M=M)

    def vprism(self, pts, y0, y1, color, glow=False, bevel=0.0):
        """Vertical extrusion of an XZ footprint polygon from y0 to y1."""
        bm = bmesh.new()
        bot = [bm.verts.new((x, y0, z)) for x, z in pts]
        top = [bm.verts.new((x, y1, z)) for x, z in pts]
        bm.faces.new(top)
        bm.faces.new(list(reversed(bot)))
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((bot[i], bot[j], top[j], top[i]))
        self.emit(bm, color, glow, bevel)

    def blob(self, c, r, color, sy=1.0, sx=1.0, glow=False):
        """Faceted low-poly icosphere (stylized foliage, lamp globes)."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0, matrix=T(*c) @ S(r * sx, r * sy, r))
        self.emit(bm, color, glow)

    def sweep(self, pts, hw, hd, color, closed_ends=True, glow=False):
        """Sweep a rectangle along an XY polyline; hw across the in-plane normal, hd along Z."""
        bm = bmesh.new()
        secs = []
        n = len(pts)
        for i in range(n):
            p = Vector(pts[i])
            t = (Vector(pts[min(n - 1, i + 1)]) - Vector(pts[max(0, i - 1)])).normalized()
            nn = Vector((-t.y, t.x, 0.0))
            secs.append([bm.verts.new(p + nn * a + Vector((0, 0, b))) for a, b in ((hw, hd), (-hw, hd), (-hw, -hd), (hw, -hd))])
        for i in range(n - 1):
            p, q = secs[i], secs[i + 1]
            for k in range(4):
                k2 = (k + 1) % 4
                bm.faces.new((p[k], q[k], q[k2], p[k2]))
        if closed_ends:
            bm.faces.new(secs[0])
            bm.faces.new(list(reversed(secs[-1])))
        self.emit(bm, color, glow)

    # -- build -----------------------------------------------------------------------------
    def build(self, mats):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.V, [], self.F)
        me.update()
        for m in mats:
            me.materials.append(m)
        me.polygons.foreach_set('material_index', self.FM)
        try:
            me.shade_smooth()
        except Exception:
            me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        try:
            me.set_sharp_from_angle(angle=math.radians(34))
        except Exception as e:
            print('HARBOR sharp_from_angle failed', e)
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        self.ob, self.me = ob, me
        return ob

    # -- ambient occlusion -----------------------------------------------------------------
    def ao_bvh(self, me):
        """Fallback per-corner AO (1 = open, 0 = occluded) by BVH hemisphere ray casting."""
        tree = BVHTree.FromPolygons(self.V, self.F)
        N = 20
        dirs = []
        for i in range(N):
            u = (i + 0.5) / N
            r, phi = math.sqrt(u), i * 2.399963
            dirs.append(Vector((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1 - u)))))
        R, g = self.ao_radius, self.ground
        cache = {}
        ao = [1.0] * len(me.loops)
        for poly in me.polygons:
            n = poly.normal.copy()
            tx = n.orthogonal().normalized()
            ty = n.cross(tx)
            for li in range(poly.loop_start, poly.loop_start + poly.loop_total):
                vi = me.loops[li].vertex_index
                key = (vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                occ = cache.get(key)
                if occ is None:
                    co = me.vertices[vi].co
                    o = co + (poly.center - co) * 0.02 + n * 0.02
                    acc = 0.0
                    for d in dirs:
                        wd = tx * d.x + ty * d.y + n * d.z
                        hit = tree.ray_cast(o, wd, R)
                        dist = hit[3] if hit[0] is not None else None
                        if g is not None and wd.z < -1e-3:
                            tg = (g - o.z) / wd.z
                            if 0 < tg < R and (dist is None or tg < dist):
                                dist = tg
                        if dist is not None:
                            acc += 1.0 - dist / R
                    occ = min(1.0, acc / N * 1.7)
                    cache[key] = occ
                ao[li] = 1.0 - occ
        return ao

    def compose(self, ao):
        """Multiply the raytraced AO (per corner, 1 = open) onto the Direction G palette: occlusion pulls
        each corner toward cool slate and down in value. Inside-geometry corners (AO ~ 0 where parts
        interpenetrate) are floored so they read as a contact crease rather than a black smear."""
        me = self.me
        AO_FLOOR = 0.3
        if any(self.FS):   # soft organic forms: one AO value per vertex across all their faces
            acc, cnt = {}, {}
            for poly in me.polygons:
                if self.FS[poly.index]:
                    for li in range(poly.loop_start, poly.loop_start + poly.loop_total):
                        vi = me.loops[li].vertex_index
                        acc[vi] = acc.get(vi, 0.0) + ao[li]; cnt[vi] = cnt.get(vi, 0) + 1
            for poly in me.polygons:
                if self.FS[poly.index]:
                    for li in range(poly.loop_start, poly.loop_start + poly.loop_total):
                        vi = me.loops[li].vertex_index
                        ao[li] = acc[vi] / cnt[vi]
        tint = Vector(lin(AO_TINT))
        out = [0.0] * (len(me.loops) * 4)
        strength = self.ao_strength
        for poly in me.polygons:
            base = Vector(self.FC[poly.index])
            glow = self.FM[poly.index] == 1
            for li in range(poly.loop_start, poly.loop_start + poly.loop_total):
                if glow:
                    c = base
                else:
                    occ = (1.0 - max(AO_FLOOR, min(1.0, ao[li]))) / (1.0 - AO_FLOOR)
                    k = (occ ** 0.85) * strength
                    c = base.lerp(tint, k) * (1.0 - 0.22 * k)
                out[li * 4:li * 4 + 4] = (c.x, c.y, c.z, 1.0)
        for a in [a for a in me.color_attributes]:
            me.color_attributes.remove(a)
        col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        col.data.foreach_set('color', out)
        me.color_attributes.active_color = col
        try:
            me.color_attributes.render_color_index = me.color_attributes.active_color_index
        except Exception:
            pass
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        print(f'HARBOR {self.name}: verts={len(me.vertices)} tris={tris}')
        return tris


AO_SAMPLES = 512


def cycles_bake_ao(assets):
    """Real Cycles raytraced ambient occlusion, baked per corner into a temporary 'AO' colour attribute.
    Each asset is baked alone (slid 5 km away from the others so nothing cross-occludes), with its own AO
    distance and, for grounded assets, a temporary ground plane so feet / plinths pick up contact shadow.
    Returns {asset name: [ao per loop]} or None when Cycles is unavailable."""
    sc = bpy.context.scene
    try:
        sc.render.engine = 'CYCLES'
        sc.cycles.device = 'CPU'
        sc.cycles.samples = AO_SAMPLES
        sc.render.bake.target = 'VERTEX_COLORS'
    except Exception as e:
        print('HARBOR cycles unavailable, BVH AO fallback:', e)
        return None
    if sc.world is None:
        sc.world = bpy.data.worlds.new('World')
    out = {}
    for i, a in enumerate(assets):
        ob, me = a.ob, a.me
        attr = me.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER')
        me.color_attributes.active_color = attr
        ob.location.x = i * 5000.0
        plane = None
        if a.ground is not None:
            xs = [v[0] for v in a.V]; ys = [v[1] for v in a.V]
            pad = a.ao_radius * 2 + 1
            pme = bpy.data.meshes.new('AOGround')
            x0, x1, y0, y1, gz = min(xs) - pad, max(xs) + pad, min(ys) - pad, max(ys) + pad, a.ground
            pme.from_pydata([(x0, y0, gz), (x1, y0, gz), (x1, y1, gz), (x0, y1, gz)], [], [(0, 1, 2, 3)])
            plane = bpy.data.objects.new('AOGround', pme)
            sc.collection.objects.link(plane)
            plane.location.x = i * 5000.0
        sc.world.light_settings.distance = a.ao_radius
        for o in sc.objects:
            o.select_set(False)
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        try:
            bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
            buf = [0.0] * (len(me.loops) * 4)
            attr.data.foreach_get('color', buf)
            out[a.name] = [buf[k * 4] for k in range(len(me.loops))]
        except Exception as e:
            print(f'HARBOR cycles bake failed for {a.name} ({e}), BVH fallback')
            out[a.name] = None
        if plane is not None:
            bpy.data.objects.remove(plane, do_unlink=True)
            bpy.data.meshes.remove(pme)
        ob.location.x = 0.0
    return out


# ================================================================== assets
def plasma_core(a, cx, cy, r_bore, gap, R, tube, cz=0.0):
    """Suspended cyan + amber plasma induction torus inside a split bore, held off the bore by 4 clamps."""
    a.torus((cx, cy, cz), R, tube, 32, 6, CYAN_GLOW, glow=True)
    a.torus((cx, cy, cz), R * 0.7, tube * 0.7, 28, 5, AMBER_GLOW, glow=True, M=Ry(0.5))
    a.torus((cx, cy, cz), R * 0.7, tube * 0.45, 24, 4, CYAN_GLOW, glow=True, M=Ry(-0.5) @ Rx(0.35))
    for k in range(4):
        t = math.pi / 4 + k * math.pi / 2
        c, s = math.cos(t), math.sin(t)
        sx = gap if c > 0 else -gap
        p0 = (cx + sx + r_bore * c + 0.05 * c, cy + r_bore * s + 0.05 * s, cz)
        p1 = (cx + (R + tube + 0.06) * c, cy + (R + tube + 0.06) * s, cz)
        a.beam(p0, p1, 0.1, 0.12, STEEL_L, up=(0, 0, 1))
        a.box((p1[0], p1[1], cz), (0.22, 0.22, tube * 2 + 0.16), CHAR)
        a.box((p0[0] - 0.08 * c, p0[1] - 0.08 * s, cz), (0.3, 0.3, 0.5), SLATE)


def split_ring_pylon(a, cx, poly, cy, r, gap, depth, face_l, face_r, side_l, side_r, segs=44):
    """Two monolithic shells (left / right of x = cx) sharing one true circular bore: the see-through hole
    plus the open slits above and below it read from every angle."""
    a.shell(cx, cy, r, poly, math.pi / 2, 3 * math.pi / 2, -depth, depth, face_l, CHAR, side_l, SLATE, segs, dx=-gap)
    a.shell(cx, cy, r, poly, -math.pi / 2, math.pi / 2, -depth, depth, face_r, CHAR, side_r, SLATE, segs, dx=gap)


CORAL_D, WHITE_S = '#D9552F', '#D6D4CE'


def portal_arch():
    """Monumental split-shell induction-ring portal. Opening ±9.8 m, 14 m tall, front +Z. Each pylon is a
    matte-white outer shell + coral-orange inner shell around a real hollow bore with a plasma torus."""
    a = Asset('DrydockPortalArch', ao_radius=2.4, ground=0.0, ao_strength=0.55)
    PX, PW, PD, H = 11.5, 3.4, 2.6, 14.0
    CY, RB, G = 6.9, 1.5, 0.2
    for sx in (-1, 1):
        x = sx * PX
        a.span(x - PW / 2 - 0.5, 0, -PD / 2 - 0.5, x + PW / 2 + 0.5, 0.9, PD / 2 + 0.5, CHAR, bevel=0.08)   # plinth
        a.span(x - PW / 2 - 0.52, 0.9, -PD / 2 - 0.52, x + PW / 2 + 0.52, 1.02, PD / 2 + 0.52, OCHRE)      # plinth edge
        poly = [(x - 1.45, 0.9), (x + 1.45, 0.9), (x + 1.7, 1.9), (x + 1.7, 13.2), (x - 1.7, 13.2), (x - 1.7, 1.9)]
        # the shell facing the opening is coral, the outer one matte white
        if sx > 0:
            split_ring_pylon(a, x, poly, CY, RB, G, PD / 2, CORAL, WHITE, CORAL_D, WHITE_S)
        else:
            split_ring_pylon(a, x, poly, CY, RB, G, PD / 2, WHITE, CORAL, WHITE_S, CORAL_D)
        plasma_core(a, x, CY, RB, G, 1.08, 0.12)
        for side in (-1, 1):                                                                           # split safety band
            xa, xb = (x - 1.76 - G, x - G) if side < 0 else (x + G, x + 1.76 + G)
            a.span(xa, 2.5, -PD / 2 - 0.04, xb, 2.86, PD / 2 + 0.04, OCHRE)
            a.span(xa, 10.4, -PD / 2 - 0.03, xb, 10.56, PD / 2 + 0.03, CHAR)
        for fz in (-1, 1):
            zf = fz * (PD / 2 + 0.02)
            a.box((x, CY - RB - 0.75, zf), (2.2, 0.16, 0.06), AMBER_GLOW, glow=True)                   # status lamps
            a.box((x - G - 0.9, CY + RB + 0.9, zf), (0.9, 0.12, 0.06), CYAN_GLOW, glow=True)
            a.box((x + G + 0.9, CY + RB + 0.9, zf), (0.9, 0.12, 0.06), CYAN_GLOW, glow=True)
        a.box((x, H + 0.15, 0), (PW + 0.6, 0.5, PD + 0.6), CHAR, bevel=0.06)                               # cap
    # lintel with recessed sign panel (the GRINDWORKS neon mounts on its front face at y 12.5)
    a.box((0, 12.5, 0), (2 * PX + PW - 0.4, 3.0, 2.2), WHITE, bevel=0.18)
    a.box((0, 10.95, 0), (2 * PX - PW + 0.2, 0.22, 2.3), CORAL)
    for fz in (-1, 1):
        a.box((0, 12.5, fz * 1.12), (17.4, 2.3, 0.06), CHAR)
        a.box((0, 13.82, fz * 1.13), (17.8, 0.14, 0.08), OCHRE)
    a.box((0, 14.25, 0), (2 * PX + PW + 0.2, 0.5, 2.6), CHAR, bevel=0.06)
    a.ring((0, 15.9, 0), 1.6, 1.25, 0.5, 32, WHITE2)                                                    # crown ring
    a.ring((0, 15.9, 0), 1.24, 1.0, 0.36, 32, CYAN_GLOW, glow=True)
    a.box((0, 14.7, 0), (0.6, 0.6, 0.6), CHAR)
    return a


def mega_arch():
    """Soaring white + charcoal drydock gantry arch (span ±35 m, apex 56 m), front +Z."""
    a = Asset('DrydockMegaArch', ao_radius=6.0, ground=0.0, ao_strength=0.5)
    n = 36
    E = lambda ax, by, t: (ax * math.cos(t), 2 + by * math.sin(t), 0)
    ts = [math.pi * i / n for i in range(n + 1)]
    OA, OB, IA, IB = 35.0, 54.0, 28.0, 47.0                       # outer / inner chord centre-line ellipses
    a.sweep([E(OA, OB, t) for t in ts], 1.7, 2.9, WHITE)           # white-titanium outer chord
    a.sweep([E(IA, IB, t) for t in ts], 1.0, 2.2, SLATE)           # slate inner (tension) chord
    a.sweep([E(OA + 1.1, OB + 1.1, t) for t in ts[6:n - 5]], 0.3, 3.0, CORAL)   # coral crown pinstripe
    a.sweep([E(IA - 0.55, IB - 0.55, t) for t in ts[2:n - 1]], 0.16, 2.28, CYAN_GLOW, glow=True)
    for i in range(1, n):
        t = ts[i]
        p_in, p_out = E(IA + 0.9, IB + 0.9, t), E(OA - 1.5, OB - 1.5, t)
        major = i % 3 == 0
        # repeating chamfered web ribs; every third is a deep major rib with a charcoal collar
        a.beam(p_in, p_out, 0.75 if major else 0.5, 6.6 if major else 4.8, WHITE2 if major else SLATE_M, up=(0, 0, 1))
        if major:
            dt = 0.012
            a.beam(E(OA, OB, t - dt), E(OA, OB, t + dt), 4.1, 6.4, CHAR, up=(0, 0, 1))
            a.beam(E(IA, IB, t - dt), E(IA, IB, t + dt), 2.6, 5.2, CHAR, up=(0, 0, 1))
        if i % 3 == 1 and i + 2 < n:                               # X-bracing tension rods in each bay
            for z in (-2.0, 2.0):
                a.beam((*E(IA + 0.9, IB + 0.9, t)[:2], z), (*E(OA - 1.5, OB - 1.5, ts[i + 2])[:2], z), 0.16, 0.16, CHAR, up=(0, 0, 1))
                a.beam((*E(OA - 1.5, OB - 1.5, t)[:2], z), (*E(IA + 0.9, IB + 0.9, ts[i + 2])[:2], z), 0.16, 0.16, CHAR, up=(0, 0, 1))
        if i % 6 == 3:                                              # tension hoops clamped round the inner chord
            tx, ty = -IA * math.sin(t), IB * math.cos(t)
            a.torus(E(IA, IB, t), 2.75, 0.24, 20, 6, CORAL if i % 12 == 3 else STEEL_L, M=to_axis((tx, ty, 0)))
    for sx in (-1, 1):
        a.span(sx * 33 - 6, 0, -5, sx * 33 + 6, 4.0, 5, CHAR, bevel=0.15)
        a.span(sx * 33 - 4.6, 4.0, -3.6, sx * 33 + 4.6, 4.7, 3.6, OCHRE)
        a.span(sx * 33 - 4.0, 4.7, -3.2, sx * 33 + 4.0, 9.0, 3.2, WHITE, bevel=0.2)
        a.span(sx * 33 - 4.05, 7.6, -3.25, sx * 33 + 4.05, 8.1, 3.25, CORAL)
    # gantry deck + hoist trolley + hanging induction ring
    a.span(-25.5, 31.0, -3.0, 25.5, 33.0, 3.0, WHITE2, bevel=0.12)
    a.span(-25.6, 30.6, -3.1, 25.6, 31.0, 3.1, CHAR)
    for x in range(-24, 23, 6):
        a.beam((x, 31, 3.05), (x + 3, 33, 3.05), 0.25, 0.3, SLATE_M, up=(0, 0, 1))
        a.beam((x, 31, -3.05), (x + 3, 33, -3.05), 0.25, 0.3, SLATE_M, up=(0, 0, 1))
    a.span(-4, 28.5, -2.4, 4, 31.0, 2.4, WHITE, bevel=0.1)
    a.span(-4.05, 29.2, -2.45, 4.05, 29.7, 2.45, CORAL)
    for sx in (-1, 1):
        a.beam((sx * 1.8, 28.5, 0), (sx * 2.6, 22.5, 0), 0.2, 0.2, CHAR)
    a.ring((0, 19.0, 0), 4.2, 3.4, 0.9, 40, WHITE)
    a.ring((0, 19.0, 0), 3.38, 2.9, 0.6, 40, CYAN_GLOW, glow=True)
    a.ring((0, 19.0, 0), 2.85, 2.6, 0.5, 40, AMBER_GLOW, glow=True)
    return a


def kiosk_bay():
    """Street-level striped-awning kiosk tucked into a retaining wall. Wall face at z=0, front +Z, 6.4 m wide."""
    a = Asset('KioskBay', ao_radius=1.4, ground=0.0)
    a.span(-3.2, 0, 0, -2.5, 4.3, 0.75, CONC, bevel=0.05)                 # piers
    a.span(2.5, 0, 0, 3.2, 4.3, 0.75, CONC, bevel=0.05)
    a.span(-3.2, 3.1, 0, 3.2, 4.3, 0.75, CONC, bevel=0.05)                # header
    a.span(-3.22, 3.28, 0.6, 3.22, 3.46, 0.79, CORAL)                     # header accent
    a.span(-3.3, 4.3, -0.05, 3.3, 4.5, 0.85, SLATE_M, bevel=0.03)         # cornice
    a.span(-2.5, 0, 0, 2.5, 3.1, 0.12, CHAR)                              # dark recessed interior
    a.span(-2.5, 0, 0, 2.5, 0.12, 0.7, CONC2)                             # threshold
    # counter + shelves of stock
    a.span(-2.3, 0, 0.3, 0.6, 1.05, 0.82, TURQ, bevel=0.03)
    a.span(-2.38, 1.05, 0.25, 0.68, 1.14, 0.9, CREAM)
    for k, y in enumerate((1.55, 2.05)):
        a.span(-2.3, y - 0.05, 0.12, 0.5, y, 0.4, SLATE_L)
        for i in range(6):
            a.span(-2.2 + i * 0.44, y, 0.16, -1.92 + i * 0.44, y + 0.32, 0.36, (CORAL, OCHRE, TURQ, WHITE)[(i + k) % 4])
    a.span(-2.1, 2.5, 0.12, 0.3, 2.85, 0.18, WARM_GLOW, glow=True)       # lit menu board
    # side door with porthole
    a.span(1.0, 0, 0.1, 2.3, 2.5, 0.22, SLATE_M, bevel=0.02)
    a.cyl((1.65, 1.75, 0.24), 0.22, 0.22, 0.06, 14, CYAN_GLOW, axis='z', glow=True)
    a.span(1.1, 1.0, 0.2, 1.25, 1.2, 0.3, STEEL_L)
    # angled blue/white striped awning + valance + brackets: 11 strips spanning exactly +-3.0 m (skateable top plane
    # y = 3.0863 - 0.275 (z - 0.75) and the steel lip bar are terrain.js KIOSK_AWNING: collision + grind line)
    sw = 6.0 / 11
    for i in range(11):
        x = -3.0 + (i + 0.5) * sw
        col = AWN_BLUE if i % 2 == 0 else WHITE
        a.beam((x, 3.05, 0.75), (x, 2.5, 2.75), sw, 0.07, col)
        a.span(x - sw / 2, 2.18, 2.71, x + sw / 2, 2.52, 2.79, col)
    a.cyl((0, 2.555, 2.77), 0.035, 0.035, 6.0, 8, STEEL_L, axis='x')        # steel lip bar (grind)
    for sx in (-1, 1):
        a.beam((sx * 3.0, 3.3, 0.75), (sx * 3.0, 2.45, 2.7), 0.06, 0.06, CHAR)
        a.beam((sx * 3.0, 2.0, 0.75), (sx * 3.0, 2.45, 2.7), 0.05, 0.05, CHAR)
    a.span(-2.4, 2.9, 0.75, 2.4, 2.98, 0.82, WARM_GLOW, glow=True)       # under-awning light strip
    # bollards + planter
    for x in (-3.6, 3.6):
        a.cyl((x, 0.45, 1.3), 0.15, 0.13, 0.9, 10, CHAR)
        a.cyl((x, 0.78, 1.3), 0.155, 0.155, 0.12, 10, OCHRE)
    a.span(2.55, 0, 1.0, 3.25, 0.6, 2.2, CONC, bevel=0.04)
    a.span(2.62, 0.6, 1.07, 3.18, 0.62, 2.13, '#6B5A48')
    for i, (z, h) in enumerate(((1.25, 0.55), (1.6, 0.75), (1.95, 0.5))):
        a.box((2.9, 0.62 + h / 2, z), (0.46, h, 0.34), LEAF, ry=0.3 * i, bevel=0.06)
    return a


def terrace_wall_bay(name='TerraceWallBay', ay0=-3.0):
    """Retaining wall bay: top at y=0 on the wall face (z=0), front +Z, 8 m wide, hangs 10 m down.
    The recessed mural alcove spans pilaster to pilaster (7 m) from ay0 up to just under the coping, so
    the wildstyle mural (environment.js bayArt) reads as a full-wall piece, not a framed sticker."""
    a = Asset(name, ao_radius=1.2, ao_strength=0.5)
    W, D = 8.0, 0.16
    ay1, aw = -0.55, 7.0                                                 # mural alcove (mural plane at z 0.05)
    a.span(-W / 2, -10, 0, W / 2, ay0, D, '#56627E')                     # panel below alcove
    a.span(-W / 2, ay1, 0, W / 2, -0.3, D, '#56627E')                    # panel above alcove
    a.span(-W / 2, ay0, 0, -aw / 2, ay1, D, '#56627E')
    a.span(aw / 2, ay0, 0, W / 2, ay1, D, '#56627E')
    a.span(-aw / 2, ay0, 0, aw / 2, ay1, 0.03, CHAR)                      # alcove back
    for x0, y0, x1, y1 in ((-aw / 2 - 0.16, ay1, aw / 2 + 0.16, ay1 + 0.16), (-aw / 2 - 0.16, ay0 - 0.16, aw / 2 + 0.16, ay0),
                           (-aw / 2 - 0.16, ay0, -aw / 2, ay1), (aw / 2, ay0, aw / 2 + 0.16, ay1)):
        a.span(x0, y0, 0, x1, y1, 0.24, SLATE)                            # recessed frame lip
    a.span(-aw / 2, ay0 - 0.16, 0.16, aw / 2, ay0 - 0.04, 0.3, SLATE_L)   # sill
    for sx in (-1, 1):
        a.span(sx * W / 2 - 0.28, -10, 0, sx * W / 2 + 0.28, -0.3, 0.3, SLATE, bevel=0.05)    # pilasters
        a.span(sx * W / 2 - 0.3, ay0 + 0.25, 0.28, sx * W / 2 + 0.3, ay0 + 0.5, 0.34, CORAL)
        a.box((sx * W / 2, -1.0, 0.34), (0.32, 0.16, 0.08), AMBER_GLOW, glow=True)           # wall lamp
        a.span(sx * W / 2 - 0.2, -0.72, 0.3, sx * W / 2 + 0.2, -0.55, 0.6, CHAR)              # lamp hood
    a.span(-W / 2 - 0.02, -0.34, -0.35, W / 2 + 0.02, 0.03, 0.36, CREAM, bevel=0.04)          # coping cap
    a.span(-W / 2 - 0.02, -0.46, 0.3, W / 2 + 0.02, -0.34, 0.36, OCHRE)
    # The deck handrail along the top is NOT baked here: src/world/terrain.js WALL_RAILS draws it procedurally (merged
    # into one continuous rail across chained bays) from the same coordinates that give it collision + a grind line.
    return a


def lattice_crane():
    """Ship-to-shore lattice gantry crane. Origin at sea-level deck under the crane centre, boom along X."""
    a = Asset('LatticeCrane', ao_radius=2.0)
    LX, LZ, TOP = 22.0, 6.0, 19.4
    for sx in (-1, 1):
        x = sx * LX
        for sz in (-1, 1):
            z = sz * LZ
            a.span(x - 1.0, -1.8, z - 1.6, x + 1.0, -0.6, z + 1.6, CHAR)                     # bogie
            a.box((x, (TOP - 0.6) / 2, z), (1.0, TOP + 0.6, 1.0), STEEL, bevel=0.06)          # leg
            a.box((x, 3.0, z), (1.06, 0.7, 1.06), CORAL)
        a.box((x, 8.0, 0), (0.9, 0.9, 2 * LZ + 0.6), STEEL)                                    # portal tie
        a.box((x, TOP, 0), (1.5, 1.2, 2 * LZ + 1.6), STEEL, bevel=0.05)                       # portal head
        for y0, y1 in ((8.4, TOP - 0.6),):
            a.beam((x, y0, -LZ + 0.4), (x, y1, LZ - 0.4), 0.3, 0.3, STEEL, up=(1, 0, 0))
            a.beam((x, y0, LZ - 0.4), (x, y1, -LZ + 0.4), 0.3, 0.3, STEEL, up=(1, 0, 0))
        for sz in (-1, 1):                                                                     # sway braces along X
            a.beam((x, TOP - 0.6, sz * LZ), (x - sx * 4.5, TOP - 5.0, sz * LZ), 0.3, 0.3, STEEL)
    # boom: two Warren-truss girders at z = ±1.6
    X0, X1, YB, YT = -29.0, 34.0, 19.95, 21.65
    for sz in (-1.6, 1.6):
        a.box(((X0 + X1) / 2, YT, sz), (X1 - X0, 0.4, 0.42), STEEL)
        a.box(((X0 + X1) / 2, YB, sz), (X1 - X0, 0.4, 0.42), STEEL)
        x, k = X0, 0
        while x < X1 - 0.1:
            x2 = min(X1, x + 3.0)
            a.beam((x, YB, sz), (x, YT, sz), 0.2, 0.2, STEEL, up=(1, 0, 0))
            if k % 2 == 0:
                a.beam((x, YB, sz), (x2, YT, sz), 0.18, 0.18, STEEL, up=(0, 0, 1))
            else:
                a.beam((x, YT, sz), (x2, YB, sz), 0.18, 0.18, STEEL, up=(0, 0, 1))
            x, k = x2, k + 1
        a.beam((X1, YB, sz), (X1, YT, sz), 0.2, 0.2, STEEL, up=(1, 0, 0))
    x = X0
    while x <= X1:
        a.beam((x, YT + 0.1, -1.6), (x, YT + 0.1, 1.6), 0.16, 0.16, STEEL_L)
        x += 6.0
    a.box((X1 + 0.2, (YB + YT) / 2, 0), (0.5, 2.1, 3.8), CORAL)                                 # boom tip
    # apex A-frame + stays
    AX, AY = -19.0, 34.0
    for sz in (-1.6, 1.6):
        a.beam((-24.0, YT, sz), (AX, AY, sz * 0.75), 0.55, 0.55, STEEL)
        a.beam((-14.0, YT, sz), (AX, AY, sz * 0.75), 0.55, 0.55, STEEL)
        a.beam((AX, AY, sz * 0.75), (X1 - 0.3, YT + 0.2, sz), 0.12, 0.12, CHAR)
        a.beam((AX, AY, sz * 0.75), (8.0, YT + 0.2, sz), 0.1, 0.1, CHAR)
        a.beam((AX, AY, sz * 0.75), (X0 + 0.3, YT + 0.2, sz), 0.12, 0.12, CHAR)
    a.box((AX, AY + 0.3, 0), (1.4, 1.0, 3.4), WHITE, bevel=0.06)
    a.box((AX, AY + 1.05, 0), (0.4, 0.4, 0.4), AMBER_GLOW, glow=True)
    # machinery house + counterweight
    a.span(-28.5, YT + 0.2, -2.6, -21.0, YT + 3.9, 2.6, WHITE, bevel=0.1)
    a.span(-28.55, YT + 2.5, -2.65, -20.95, YT + 3.0, 2.65, CORAL)
    a.span(-28.8, YT + 3.9, -2.9, -20.7, YT + 4.3, 2.9, SLATE, bevel=0.04)
    for i in range(4):
        a.span(-27.8 + i * 1.7, YT + 1.0, 2.62, -26.8 + i * 1.7, YT + 2.0, 2.66, GLASS_D)
    a.span(-29.0, YB - 3.4, -1.4, -25.8, YB - 0.2, 1.4, CHAR, bevel=0.06)
    a.span(-29.05, YB - 1.4, -1.45, -25.75, YB - 1.0, 1.45, OCHRE)
    # operator cab hung off the seaward girder
    a.span(-13.4, 16.8, 2.0, -10.4, 19.6, 4.6, WHITE, bevel=0.08)
    a.span(-13.45, 17.6, 4.55, -10.35, 19.0, 4.65, GLASS)
    a.span(-13.45, 16.75, 2.0, -10.35, 17.05, 4.65, CORAL)
    a.beam((-11.9, 19.6, 3.3), (-11.9, YB, 1.6), 0.2, 0.2, STEEL)
    return a


def monorail_pylon():
    """Sculpted T-shaped viaduct pier. Origin = guideway top (beam occupies y -1.6..0); track along X."""
    a = Asset('MonorailPylon', ao_radius=2.2)
    a.box((0, -26, 0), (3.0, 40, 3.6), CONC, bevel=0.32)                                         # shaft
    a.box((0, -38, 0), (3.12, 0.5, 3.72), SLATE)
    a.box((0, -12.5, 0), (3.08, 0.35, 3.68), CORAL)
    cap = [(-4.8, -1.75), (4.8, -1.75), (4.8, -2.9), (1.8, -7.2), (-1.8, -7.2), (-4.8, -2.9)]
    a.prism(cap, -1.6, 1.6, CONC, M=Ry(math.pi / 2), bevel=0.12)                                # hammerhead (profile in ZY)
    a.prism([(-4.82, -1.75), (4.82, -1.75), (4.82, -2.15), (-4.82, -2.15)], -1.62, 1.62, CORAL, M=Ry(math.pi / 2))
    for sz in (-1.1, 1.1):
        a.span(-1.0, -1.75, sz - 0.4, 1.0, -1.6, sz + 0.4, CHAR)                                  # bearing pads
    a.box((0, -2.3, 4.85), (0.5, 0.35, 0.12), AMBER_GLOW, glow=True)
    a.box((0, -2.3, -4.85), (0.5, 0.35, 0.12), AMBER_GLOW, glow=True)
    return a


def monorail_car(name, nose):
    """Sleek aerodynamic straddle-beam car, 14 m, centred, forward +X, sits on the beam top (y=0)."""
    a = Asset(name, ao_radius=0.9)
    if nose:
        prof = [(-7.0, 0.35), (4.0, 0.35), (6.3, 0.85), (7.05, 1.8), (6.4, 2.75), (4.6, 3.55), (-7.0, 3.6)]
    else:
        prof = [(-7.0, 0.35), (7.0, 0.35), (7.0, 3.6), (-7.0, 3.6)]
    a.prism(prof, -1.5, 1.5, WHITE, bevel=0.14)
    x1 = 4.4 if nose else 6.4
    for sz in (-1, 1):
        z = sz * 1.53
        a.span(-6.4, 2.35, z - 0.04, x1 - 0.6, 3.05, z + 0.04, GLASS_D)                          # window band
        a.span(-6.4, 1.15, z - 0.05, x1, 1.55, z + 0.05, CORAL)                                    # coral livery
        a.span(-6.4, 1.62, z - 0.05, x1, 1.72, z + 0.05, OCHRE)
        a.span(-6.4, 3.07, z - 0.04, x1 - 0.6, 3.13, z + 0.04, CYAN_GLOW, glow=True)
        for dx in (-3.6, 1.6):
            a.span(dx - 0.6, 0.6, z - 0.03, dx + 0.6, 2.95, z + 0.03, WHITE2)                        # door panels
        a.span(-6.8, -0.9, sz * 1.6 - 0.12, 6.4 if nose else 6.8, 0.45, sz * 1.6 + 0.12, CHAR)    # straddle skirt
    a.span(-5.5, 3.6, -0.9, 3.0 if nose else 5.5, 3.95, 0.9, SLATE_M, bevel=0.06)                # roof pod
    if nose:
        a.beam((6.35, 2.8, 0), (4.75, 3.5, 0), 2.7, 0.12, GLASS_D, up=(0, 0, 1))                 # visor
        a.beam((6.4, 2.72, 0), (6.1, 2.86, 0), 2.6, 0.06, CYAN_GLOW, up=(0, 0, 1), glow=True)
        for sz in (-0.85, 0.85):
            a.box((6.93, 1.45, sz), (0.12, 0.3, 0.5), WARM_GLOW, glow=True)
        a.span(6.3, 0.85, -1.3, 6.95, 1.1, 1.3, CORAL)
    else:
        for sx in (-1, 1):
            a.span(sx * 7.0 - 0.1, 0.6, -1.3, sx * 7.0 + 0.1, 3.4, 1.3, SLATE_M)                      # gangway
    return a


def cable_pylon():
    """A-frame cable-stayed skybridge tower. Origin = deck level on the guideway, track along X."""
    a = Asset('CableBridgePylon', ao_radius=3.0)
    for sz in (-1, 1):
        a.beam((0, -46, sz * 10.5), (0, 56, sz * 1.6), 3.0, 2.4, WHITE, up=(1, 0, 0))
        a.beam((0, 40, sz * 4.4), (0, 44, sz * 3.7), 3.06, 2.46, CORAL, up=(1, 0, 0))
    a.box((0, 63, 0), (3.6, 16, 4.4), WHITE, bevel=0.25)                                       # head
    a.box((0, 71.3, 0), (3.9, 0.6, 4.7), CHAR)
    a.box((0, 66.5, 0), (3.66, 0.4, 4.46), CORAL)
    a.box((0, 72.2, 0), (0.6, 1.2, 0.6), AMBER_GLOW, glow=True)
    a.box((0, -3.2, 0), (3.2, 2.4, 19.6), CHAR, bevel=0.08)                                    # deck strut
    a.box((0, 24.0, 0), (2.6, 1.6, 13.2), SLATE_M, bevel=0.06)                                 # upper strut
    for side in (-1, 1):
        for i, dx in enumerate((14, 26, 38, 50, 62)):
            y0 = 58.5 + i * 2.4
            for sz in (-1, 1):
                a.beam((side * 1.4, y0, sz * 1.2), (side * dx, 0.2, sz * 1.9), 0.13, 0.13, WHITE2)
    return a


def chamf(w, d, c, x=0.0, z=0.0):
    """Octagonal (chamfered-rectangle) XZ footprint."""
    hw, hd = w / 2, d / 2
    return [(x - hw + c, z - hd), (x + hw - c, z - hd), (x + hw, z - hd + c), (x + hw, z + hd - c),
            (x + hw - c, z + hd), (x - hw + c, z + hd), (x - hw, z + hd - c), (x - hw, z - hd + c)]


def ribbons(a, x, z, w, d, y0, y1, pitch, band, color, proud=0.12):
    """Horizontal glazing ribbons wrapped round a solid block (one slightly-proud box per floor)."""
    y = y0
    while y + band <= y1 + 1e-3:
        a.box((x, y + band / 2, z), (w + proud, band, d + proud), color)
        y += pitch


# ---------------------------------------------------------------- skyline archetypes (origin = ground, front +Z)
def sky_tower_blade():
    """Tall sleek chamfered glass shaft with white vertical fins, a side blade and a raked crown (~96 m)."""
    a = Asset('SkyTowerBlade', ao_radius=3.0, ground=0.0, ao_strength=0.28)
    a.vprism(chamf(13.2, 11.2, 1.6), 0, 7, GLASS_D)                                            # recessed lobby
    a.box((0, 7.2, 6.6), (15, 0.5, 3.6), WHITE)                                                 # entrance canopy
    a.box((0, 6.9, 8.35), (15.1, 0.22, 0.12), CORAL)
    a.vprism(chamf(14, 12, 2.2), 7, 77, GLASS)                                                  # glass shaft
    for y in (7.0, 18.5, 30.0, 41.5, 53.0, 64.5):
        a.vprism(chamf(14.5, 12.5, 2.35), y, y + 0.9, WHITE)                                   # mechanical spandrels
    for z in (-6.12, 6.12):
        for x in (-4.4, -1.5, 1.5, 4.4):
            a.box((x, 42, z), (0.34, 70, 0.55), WHITE2)                                         # vertical fins
    a.prism([(7.0, 4.0), (8.9, 4.0), (8.9, 90.0), (7.0, 97.0)], -3.4, 3.4, WHITE)              # side blade
    a.prism([(7.0, 90.5), (8.9, 89.0), (8.9, 90.0), (7.0, 97.0)], -3.45, 3.45, CORAL)           # coral blade tip
    a.vprism(chamf(13.6, 11.6, 2.0), 77, 79, WHITE2)
    a.prism([(-6.8, 79), (6.8, 79), (6.8, 86.5), (-6.8, 81.5)], -5.8, 5.8, WHITE)              # raked crown
    a.prism([(-6.85, 81.3), (6.85, 86.3), (6.85, 86.7), (-6.85, 81.7)], -5.85, 5.85, CHAR)
    a.cyl((-3.5, 90.5, 0), 0.22, 0.12, 9, 6, STEEL_L)
    a.box((-3.5, 95.2, 0), (0.4, 0.4, 0.4), AMBER_GLOW, glow=True)
    return a


def sky_tower_cantilever():
    """Brutalist block with a top-heavy cantilevered upper volume, recessed sky terrace and coral service core."""
    a = Asset('SkyTowerCantilever', ao_radius=3.0, ground=0.0, ao_strength=0.3)
    a.box((-3, 17, 0), (20, 34, 16), CONC)                                                     # lower block
    a.box((-3, 1.9, 0), (20.4, 3.8, 16.4), GLASS_D)                                            # glazed ground floor
    a.box((-3, 4.1, 8.9), (21, 0.4, 2.4), WHITE)
    ribbons(a, -3, 0, 20, 16, 6.2, 33, 3.4, 1.45, GLASS_B)
    a.box((-3, 36, 0), (13, 4, 10), GLASS)                                                      # recessed sky terrace
    for sx in (-1, 1):
        for sz in (-1, 1):
            a.box((-3 + sx * 8.6, 36, sz * 6.6), (0.9, 4, 0.9), CONC2)
    a.box((-3, 34.45, 7.4), (18, 0.9, 0.9), CONC2)
    a.box((-3, 35.2, 7.4), (17.6, 0.6, 0.7), LEAF)
    a.box((3, 48, 0), (26, 20, 16.4), CREAM2)                                                  # cantilevered upper block
    a.box((3, 38.3, 0), (26.2, 0.6, 16.6), CHAR)                                               # shadow-gap soffit
    ribbons(a, 3, 0, 26, 16.4, 40.5, 57, 3.3, 1.5, GLASS_D)
    for sz in (-7.4, 7.4):
        a.beam((7.2, 20, sz), (15.2, 38, sz), 0.9, 0.9, CHAR)                                  # raking struts
    a.box((-9.2, 29.5, 8.9), (2.8, 59, 2.0), CORAL)                                             # service core stripe
    a.box((-9.2, 59.6, 8.9), (3.1, 0.6, 2.3), CHAR)
    a.box((8, 59.5, -2), (7, 3, 5), SLATE_M)                                                    # plant room
    a.box((8, 61.2, -2), (7.4, 0.4, 5.4), CHAR)
    a.cyl((-6, 59.4, 3), 1.6, 1.6, 2.8, 10, CONC2)
    a.cyl((14.5, 60.5, 4), 0.14, 0.1, 5, 6, STEEL_L)
    return a


def sky_tower_twin_core():
    """Paired slender slabs joined by two glazed skybridges, on a shared podium."""
    a = Asset('SkyTowerTwinCore', ao_radius=3.0, ground=0.0, ao_strength=0.28)
    a.box((0, 3.5, 0), (32, 7, 16), CONC)                                                       # podium
    a.box((0, 2.2, 0), (32.3, 3.6, 16.3), GLASS_D)
    a.box((0, 4.6, 8.9), (30, 0.35, 2.2), CORAL)
    for cx, h, body in ((-9, 74, WHITE), (9, 60, CREAM2)):
        a.box((cx, 7 + h / 2, 0), (10, h, 12), body)
        a.box((cx, 7 + h / 2, 0), (7.4, h - 3, 12.3), GLASS)                                  # full-height glazing
        for y in range(7 + 14, 7 + h - 4, 14):
            a.box((cx, y, 0), (10.3, 0.7, 12.4), body)                                         # refuge-floor bands
        for z in (-6.2, 6.2):
            a.box((cx, 7 + h / 2, z), (0.4, h - 3, 0.5), WHITE2)                               # centre fin
        a.box((cx, 7 + h + 0.6, 0), (10.7, 1.2, 12.7), CHAR, bevel=0.05)                       # crown
    for y, hgt in ((44, 3.6), (25, 3.0)):
        a.box((0, y, 0), (8.2, hgt, 5), GLASS_B)                                                # skybridges
        a.box((0, y + hgt / 2 + 0.25, 0), (8.6, 0.5, 5.4), WHITE)
        a.box((0, y - hgt / 2 - 0.25, 0), (8.6, 0.5, 5.4), WHITE)
        a.box((0, y - hgt / 2 - 0.6, 0), (8.6, 0.2, 5.5), CORAL)
    a.cyl((-9, 90, 0), 0.25, 0.12, 15, 6, STEEL_L)                                              # antenna
    a.box((-9, 97.6, 0), (0.45, 0.45, 0.45), AMBER_GLOW, glow=True)
    a.prism([(4.2, 67.8), (13.8, 67.8), (13.8, 69.5), (4.2, 73.5)], -5.5, 5.5, WHITE2)        # raked cap on the short slab
    return a


def sky_tower_industrial():
    """Wide waterfront factory warehouse: sawtooth north-light roof, vents, crane rail, coral roller doors."""
    a = Asset('SkyTowerIndustrial', ao_radius=3.0, ground=0.0, ao_strength=0.3)
    a.box((0, 7, 0), (44, 14, 24), CONC2)                                                       # main hall
    a.box((0, 1.4, 0), (44.3, 2.8, 24.3), SLATE_M)                                             # base plinth
    a.box((0, 13.7, 0), (44.4, 0.6, 24.4), CREAM)                                              # fascia
    a.box((0, 10.2, 0), (44.25, 1.7, 24.25), GLASS_D)                                          # clerestory ribbon
    for i in range(5):                                                                          # sawtooth roof
        x0 = -22 + i * 8.8
        a.prism([(x0, 14.0), (x0 + 8.8, 14.0), (x0 + 0.25, 19.6), (x0, 19.6)], -11.8, 11.8, SLATE_M)
        a.box((x0 + 0.1, 16.8, 0), (0.22, 5.2, 22.8), GLASS)
    for x in (-14, 0, 14):                                                                      # roller doors
        a.box((x, 3.6, 12.1), (7, 7.2, 0.24), CORAL)
        a.box((x, 7.5, 12.15), (7.8, 0.6, 0.35), CHAR)
        for y in (1.5, 3.0, 4.5, 6.0):
            a.box((x, y, 12.25), (6.9, 0.08, 0.06), '#C9502C')
    for x, z in ((-16, -6), (-7, 5), (6, -5), (15, 6)):                                         # rooftop vents
        a.cyl((x, 21.0, z), 0.75, 0.6, 2.4, 8, STEEL_L)
        a.cyl((x, 22.4, z), 1.0, 1.0, 0.35, 8, CHAR)
    for x in (-22, -11, 0, 11, 22):                                                             # crane rail on the quay side
        a.box((x, 9, 13.6), (0.7, 18, 0.7), STEEL)
    a.box((0, 18.2, 13.6), (45.4, 0.8, 0.9), STEEL)
    a.box((9, 19.2, 13.6), (3.2, 1.4, 2.2), CORAL)                                              # travelling hoist
    a.box((9, 19.95, 13.6), (3.4, 0.15, 2.4), CHAR)
    a.cyl((-18, 16, -8), 1.5, 1.2, 32, 10, WHITE)                                               # stack
    for y in (26.5, 29.5):
        a.cyl((-18, y, -8), 1.42, 1.38, 1.1, 10, CORAL)
    a.box((27, 11, -4), (10, 22, 13), WHITE)                                                    # office annex
    ribbons(a, 27, -4, 10, 13, 3, 21, 3.6, 1.6, GLASS_D)
    a.box((27, 22.4, -4), (10.6, 0.8, 13.6), CHAR)
    return a


def sky_tower_terraced():
    """Stepped residential / commercial podium block: terraces step back from the waterfront, planted edges."""
    a = Asset('SkyTowerTerraced', ao_radius=3.0, ground=0.0, ao_strength=0.3)
    tiers = [(34, 22, 0.0, CREAM), (30, 16, -3.0, WHITE), (25, 11, -5.5, CREAM2), (19, 7, -7.5, WHITE), (12, 4, -9.0, CREAM)]
    y = 0.0
    for k, (w, d, z, body) in enumerate(tiers):
        h = 8.0 if k < 4 else 6.0
        a.box((0, y + h / 2, z), (w, h, d), body)
        ribbons(a, 0, z, w, d, y + 1.4, y + h - 1.0, 4.0, 1.7, GLASS_B if k % 2 else GLASS)
        if k < 4:                                                                               # planted terrace edge
            nd = tiers[k + 1][1]
            fz = z + d / 2 - 0.6
            if fz - 1.0 > tiers[k + 1][2] + nd / 2:
                a.box((0, y + h + 0.4, fz), (w - 1.2, 0.8, 0.9), CONC2)
                a.box((0, y + h + 0.95, fz), (w - 1.6, 0.4, 0.7), LEAF)
                for sx in (-1, 1):
                    a.blob((sx * (w / 2 - 2.2), y + h + 1.9, fz - 0.3), 0.95, LEAF2, sy=1.15)
            a.box((0, y + h + 1.05, z + d / 2 - 0.06), (w - 0.4, 0.08, 0.1), STEEL_L)          # balustrade rail
        y += h
    a.box((0, 3.4, 11.9), (31, 0.3, 2.6), CORAL)                                                # shopfront awning
    a.box((0, 1.6, 11.05), (31, 3.0, 0.15), GLASS_D)
    a.cyl((3, y + 1.6, -9), 1.3, 1.3, 3.2, 10, CONC2)                                           # roof water tank
    a.cyl((3, y + 3.4, -9), 1.45, 0.25, 0.6, 10, SLATE)
    a.box((-3, y + 0.5, -9), (4, 1.0, 2.4), STEEL_L)
    return a


# ---------------------------------------------------------------- harbor plaza street-life modules
def harbor_canopy_bay():
    """Cantilevered steel + slate louvre transit canopy (12 m along X). Column line at z=0, cantilevers to +Z."""
    a = Asset('HarborCanopyBay', ao_radius=1.6, ground=0.0)
    # The roof is a skateable surface: plane y = P(z) over x +-6.3, z -1.0..6.4, with steel coping bars 0.06 above it
    # round all four edges (terrain.js CANOPY_ROOF gives the same numbers its collision overhang + grind lines), so
    # nothing pokes up through it: the old stay masts / tension rods became knee struts under the cantilever.
    P = lambda z: 5.27 - 0.093 * (z + 0.7)
    XE, ZB, ZF, BAR = 6.3, -0.95, 6.32, 0.06
    for x in (-5.0, 0.0, 5.0):
        a.span(x - 0.45, 0, -0.45, x + 0.45, 0.25, 0.45, CHAR)                                 # footing
        a.beam((x, 0.2, 0.0), (x, 4.95, 0.9), 0.36, 0.36, STEEL)                               # raked column
        a.beam((x, 5.0, -1.0), (x, 4.42, 6.2), 0.3, 0.42, SLATE)                               # cantilever rib
        a.beam((x, 2.9, 0.51), (x, 4.45, 3.2), 0.12, 0.12, STEEL)                              # knee strut under the rib
    a.box((0, 4.86, 0.9), (12.6, 0.4, 0.6), STEEL)                                              # spine (under the slats)
    for i in range(13):                                                                         # louvre slats -> striped shadow
        z = -0.7 + i * 0.55
        a.box((0, 5.02 - 0.093 * (z + 0.7) + 0.2, z), (12.4, 0.1, 0.3), SLATE_M if i % 4 else WHITE2)
    a.box((0, 4.42, 6.3), (12.6, 0.45, 0.2), WHITE)                                             # fascia
    a.box((0, 4.17, 6.25), (12.2, 0.06, 0.12), CYAN_GLOW, glow=True)
    a.box((0, P(ZB) - 0.12, ZB), (2 * XE, 0.24, 0.16), SLATE_M)                                  # back edge beam
    for sx in (-1, 1):                                                                          # sloped side edge beams
        a.beam((sx * XE, P(ZB) - 0.1, ZB), (sx * XE, P(ZF) - 0.1, ZF), 0.14, 0.2, SLATE_M)
    a.cyl((0, P(ZF) + BAR, ZF), 0.045, 0.045, 2 * XE, 10, STEEL_L, axis='x')                    # steel coping bars (grind)
    a.cyl((0, P(ZB) + BAR, ZB), 0.045, 0.045, 2 * XE, 10, STEEL_L, axis='x')
    for sx in (-1, 1):
        a.beam((sx * XE, P(ZB) + BAR, ZB), (sx * XE, P(ZF) + BAR, ZF), 0.09, 0.09, STEEL_L)
    a.box((2.8, 4.1, 0.9), (2.8, 0.75, 0.14), CHAR)                                             # transit sign
    a.box((1.62, 4.1, 0.98), (0.45, 0.75, 0.04), CORAL)
    a.box((3.1, 4.1, 0.99), (2.0, 0.16, 0.04), CYAN_GLOW, glow=True)
    a.box((-2.5, 0.46, 0.5), (4.2, 0.1, 0.62), WOOD)                                            # bench
    for x in (-4.2, -0.8):
        a.box((x, 0.21, 0.5), (0.12, 0.42, 0.5), CHAR)
    for x in (-5.9, 5.9):
        a.cyl((x, 0.45, 6.0), 0.14, 0.12, 0.9, 8, CHAR)
        a.cyl((x, 0.72, 6.0), 0.145, 0.145, 0.12, 8, OCHRE)
    return a


LEAF_HI, LEAF_D = '#86C978', '#2F6E55'


def canopy_cluster(a, c, r, k=0):
    """One stylized cel foliage cluster: a big mid-green puff, a sun-lit cap puff offset up toward the sun
    and a deep under-puff, so the toon ramp + soft AO give a crisp three-tone cloud."""
    x, y, z = c
    a.puff((x, y, z), r, LEAF, sy=0.72)
    a.puff((x - 0.22 * r, y + 0.34 * r, z + 0.18 * r), r * 0.62, LEAF_HI, sy=0.62, subdiv=2)
    a.puff((x + 0.25 * r, y - 0.3 * r, z - 0.2 * r), r * 0.7, LEAF_D, sy=0.6, subdiv=1)
    if k % 2 == 0:
        a.puff((x + 0.55 * r, y + 0.05 * r, z + 0.35 * r), r * 0.45, LEAF, sy=0.7, subdiv=1)


def planter_bench_island():
    """Sculptural tapered planter (6.4 x 2.4 x 0.7) with a multi-cluster stylized canopy tree, flowering
    shrubs, a wood/steel skate bench along the front edge and bollards."""
    a = Asset('PlanterBenchIsland', ao_radius=1.1, ground=0.0, ao_strength=0.55)
    a.vloft(chamf(6.1, 2.1, 0.3), chamf(6.4, 2.4, 0.42), 0.12, 0.62, CONC)                    # flared body
    a.vprism(chamf(6.2, 2.2, 0.32), 0, 0.12, SLATE_M)                                          # recessed kick plate
    a.vprism(chamf(6.56, 2.56, 0.44), 0.62, 0.74, CREAM)                                       # chamfered rim cap
    a.vprism(chamf(6.44, 2.44, 0.43), 0.44, 0.5, CORAL)                                        # coral inlay band
    a.box((0, 0.75, -0.45), (5.7, 0.04, 1.15), SOIL)
    for z in (0.42, 0.7, 0.98):                                                                 # bench slats along the front
        a.box((0.35, 0.79, z), (4.6, 0.08, 0.22), WOOD)
    for x in (-1.8, 0.35, 2.5):
        a.box((x, 0.76, 0.7), (0.12, 0.06, 0.8), CHAR)                                          # slat brackets
    a.box((0, 0.73, 1.25), (5.9, 0.06, 0.1), STEEL_L)                                           # steel coping angle
    # coastal canopy tree: tapered trunk, three limbs, four foliage clusters
    TX, TZ = -1.75, -0.5
    a.cyl((TX, 1.75, TZ), 0.17, 0.11, 2.1, 8, BARK)
    a.cyl((TX, 0.8, TZ), 0.32, 0.17, 0.16, 8, BARK)                                            # root flare
    limbs = [((TX - 0.9, 3.35, TZ + 0.25), 0.95), ((TX + 0.85, 3.25, TZ - 0.15), 0.9),
             ((TX - 0.05, 3.85, TZ - 0.45), 1.1), ((TX + 0.1, 3.4, TZ + 0.55), 0.75)]
    for k, (p, r) in enumerate(limbs):
        a.beam((TX, 2.55, TZ), (p[0] * 0.6 + TX * 0.4, p[1] - 0.35, p[2] * 0.6 + TZ * 0.4), 0.12, 0.12, BARK)
        canopy_cluster(a, p, r, k)
    # flowering shrub bed at the other end
    for k, (x, z, r) in enumerate(((0.55, -0.55, 0.48), (1.35, -0.35, 0.42), (2.2, -0.6, 0.5), (2.75, -0.2, 0.34))):
        a.puff((x, 0.98, z), r, LEAF if k % 2 else LEAF2, sy=0.75, subdiv=1)
        a.puff((x - 0.12, 1.14, z + 0.08), r * 0.5, LEAF_HI, sy=0.6, subdiv=1)
    for x, z in ((0.9, -0.2), (1.95, -0.25), (2.55, -0.65), (0.3, -0.75)):
        a.puff((x, 1.28, z), 0.12, CORAL, sy=0.9, subdiv=1)
    for x in (-3.55, 3.55):
        a.cyl((x, 0.42, 0.0), 0.14, 0.12, 0.84, 8, CHAR)
        a.cyl((x, 0.7, 0.0), 0.145, 0.145, 0.12, 8, OCHRE)
    a.box((-2.7, 0.77, 0.9), (0.3, 0.05, 0.08), WARM_GLOW, glow=True)                          # uplight
    return a


def street_lamp_mast():
    """Angled double-arm dock light mast (~9.8 m) with glowing cyan fixtures; arms along X."""
    a = Asset('StreetLampMast', ao_radius=0.8, ground=0.0)
    a.vprism(chamf(1.0, 1.0, 0.22), 0, 0.5, CHAR)
    a.cyl((0, 4.85, 0), 0.2, 0.12, 8.7, 8, WHITE)
    a.cyl((0, 1.0, 0), 0.215, 0.21, 0.3, 8, SLATE)
    a.cyl((0, 2.5, 0), 0.205, 0.2, 0.36, 8, CORAL)
    a.box((0.2, 5.6, 0), (0.06, 1.8, 0.7), CORAL)                                               # banner
    a.box((0.2, 5.6, 0.05), (0.07, 0.9, 0.5), WHITE)
    for sx in (-1, 1):
        a.beam((0, 8.6, 0), (sx * 2.3, 9.7, 0), 0.16, 0.16, WHITE2)
        a.box((sx * 2.55, 9.68, 0), (1.1, 0.24, 0.44), CHAR)
        a.box((sx * 2.55, 9.54, 0), (0.92, 0.06, 0.32), CYAN_GLOW, glow=True)
    a.cyl((0, 9.3, 0), 0.16, 0.08, 0.4, 8, CHAR)
    return a


def induction_ring_pylon():
    """Freestanding Direction G split-shell induction-ring portal (~11 m) framing the skate roll-in: a
    matte-white and a coral-orange monolith, chamfered and raked at the crown, slid apart round one true
    hollow bore (sky shows through the hole and the slits) that holds a suspended cyan + amber plasma
    torus. Charcoal plinth with ochre safety edge, amber beacon. Front +Z, origin at ground."""
    a = Asset('InductionRingPylon', ao_radius=1.6, ground=0.0, ao_strength=0.58)
    a.vprism(chamf(3.4, 2.4, 0.3), 0, 0.9, CHAR, bevel=0.04)                                   # plinth
    a.vprism(chamf(3.52, 2.52, 0.32), 0, 0.14, SLATE)                                          # kick plate
    a.vprism(chamf(3.46, 2.46, 0.31), 0.9, 1.0, OCHRE)                                         # plinth safety edge
    poly = [(-1.25, 1.0), (1.25, 1.0), (1.6, 3.6), (1.6, 8.3), (1.0, 9.5), (-0.35, 10.9), (-1.05, 10.9),
            (-1.6, 10.0), (-1.6, 3.6)]
    CY, RB, G, D = 6.3, 1.2, 0.17, 0.8
    split_ring_pylon(a, 0.0, poly, CY, RB, G, D, WHITE, CORAL, WHITE_S, CORAL_D)
    plasma_core(a, 0.0, CY, RB, G, 0.86, 0.1)
    for side in (-1, 1):
        xa, xb = (-1.42 - G, -G) if side < 0 else (G, 1.42 + G)
        a.span(xa, 2.0, -D - 0.04, xb, 2.36, D + 0.04, OCHRE)                                   # split safety band
    for fz in (-1, 1):
        zf = fz * (D + 0.02)
        a.box((G + 0.72, 3.6, zf), (0.95, 0.7, 0.05), SLATE_M)                                  # ID plate (coral shell)
        a.box((G + 0.72, 3.6, zf + fz * 0.03), (0.65, 0.1, 0.04), CYAN_GLOW, glow=True)
        a.box((-G - 0.6, 3.6, zf), (0.16, 1.4, 0.05), CHAR)                                     # service seam (white shell)
        a.box((0, CY - RB - 0.5, zf), (1.3, 0.12, 0.06), AMBER_GLOW, glow=True)                 # status lamp
        a.box((-G - 0.75, CY + RB + 0.55, zf), (0.6, 0.09, 0.05), CYAN_GLOW, glow=True)
        a.box((G + 0.7, CY + RB + 0.45, zf), (0.5, 0.09, 0.05), CYAN_GLOW, glow=True)
    a.span(G + 0.25, 8.75, -D - 0.03, G + 1.25, 8.95, D + 0.03, WHITE)                          # crown trim on the coral shell
    a.box((-G - 0.67, 11.02, 0), (0.34, 0.24, 0.34), AMBER_GLOW, glow=True)                    # beacon on the white peak
    return a


def seawall_podium_strip():
    """Low terraced waterfront podium (40 m along X, 16 m deep behind the front at z=0) the skyline stands on."""
    a = Asset('SeawallPodiumStrip', ao_radius=2.0, ground=0.0)
    a.box((0, 2.25, -8), (40, 4.5, 16), CREAM)                                                  # L1 retail level
    a.box((0, 1.6, 0.05), (39, 2.6, 0.2), GLASS_D)                                              # shopfront glazing
    for i in range(9):
        a.box((-20 + i * 5, 2.25, 0.15), (0.7, 4.5, 0.4), CONC)                                 # piers
    a.box((0, 3.45, 0.8), (40.2, 0.45, 1.6), WHITE)                                             # canopy fascia
    a.box((0, 3.15, 0.85), (40.3, 0.18, 1.65), CORAL)
    a.box((0, 3.0, 0.9), (38, 0.06, 0.1), WARM_GLOW, glow=True)
    a.box((0, 5.0, -0.25), (40, 1.0, 0.1), GLASS)                                               # terrace balustrade
    a.box((0, 5.52, -0.25), (40.1, 0.08, 0.14), STEEL_L)
    for x in (-14, -2, 10):                                                                     # terrace planters + trees
        a.box((x, 4.9, -1.6), (6, 0.8, 1.4), CONC2)
        a.box((x, 5.4, -1.6), (5.6, 0.3, 1.1), LEAF)
        a.blob((x + 1.5, 6.5, -1.6), 1.0, LEAF2, sy=1.1)
    a.box((0, 6.5, -11), (40, 4, 10), CREAM2)                                                   # L2 setback
    a.box((0, 6.3, -11), (40.15, 1.8, 10.15), GLASS_B)
    a.box((0, 8.62, -11), (40.3, 0.25, 10.3), CHAR)
    a.box((0, 10.0, -13.5), (40, 2.6, 5), WHITE)                                                # L3 tower plinth
    a.box((0, 9.4, -10.95), (40.1, 0.3, 0.15), CORAL)
    for x in (-19.2, 19.2):
        a.box((x, 5.5, -8), (1.6, 11, 16.2), SLATE_M)                                           # end pylons
    return a


# ---------------------------------------------------------------- industrial dressing
def pipe_rack():
    """Overhead industrial pipe bridge, 12 m bay along X (chain bays end to end: flanges meet at x = ±6).
    Two steel portal bents carry a coral process main, an insulated white line with charcoal straps, an
    ochre gas line, two steel service lines and a cable tray; ~5.4 m clear underneath. Origin at ground."""
    a = Asset('PipeRack', ao_radius=1.4, ground=0.0, ao_strength=0.55)
    L, Y1, Y2 = 12.0, 4.6, 5.9
    for x in (-5.0, 5.0):
        for z in (-1.0, 1.0):
            a.span(x - 0.4, 0, z - 0.4, x + 0.4, 0.3, z + 0.4, CONC2, bevel=0.04)               # footing
            a.box((x, 0.36, z), (0.5, 0.12, 0.5), CHAR)                                         # base plate
            a.box((x, (Y2 + 0.42) / 2, z), (0.32, Y2 - 0.3, 0.32), STEEL)                       # column
            a.box((x, 1.0, z), (0.36, 1.2, 0.36), OCHRE)                                        # hazard sleeve
            for y in (0.55, 1.15):
                a.box((x, y, z), (0.37, 0.14, 0.37), CHAR)
        for y in (Y1 - 0.2, Y2 - 0.2):
            a.box((x, y, 0), (0.36, 0.36, 2.9), STEEL)                                           # cross beams
        for z in (-1.0, 1.0):
            a.beam((x, Y1 - 1.3, z), (x, Y1 - 0.2, z * 0.35), 0.16, 0.16, STEEL, up=(1, 0, 0))   # knee braces
    for y in (Y1 - 0.2, Y2 - 0.2):
        a.box((0, y + 0.02, -1.0), (L - 0.2, 0.22, 0.2), SLATE_M)                               # longitudinal ties
    pipes = [(-0.65, Y1 + 0.28, 0.3, CORAL), (0.15, Y1 + 0.36, 0.38, WHITE), (0.85, Y1 + 0.18, 0.18, OCHRE),
             (-0.6, Y2 + 0.15, 0.13, STEEL_L), (-0.2, Y2 + 0.15, 0.13, STEEL_L)]
    for z, y, r, col in pipes:
        a.cyl((0, y, z), r, r, L, 14, col, axis='x')
        for x in (-L / 2 + 0.12, L / 2 - 0.12):
            a.cyl((x, y, z), r + 0.07, r + 0.07, 0.16, 14, CHAR if col != CHAR else SLATE, axis='x')   # flanges
        if col == WHITE:
            for x in (-3.5, -1.0, 1.5, 4.0):
                a.cyl((x, y, z), r + 0.025, r + 0.025, 0.12, 14, CHAR, axis='x')                  # insulation straps
        if col == CORAL:
            a.cyl((1.2, y, z), r + 0.12, r + 0.12, 0.5, 14, CHAR, axis='x')                      # valve body
            a.cyl((1.2, y + r + 0.35, z), 0.05, 0.05, 0.5, 6, STEEL_L)
            a.cyl((1.2, y + r + 0.62, z), 0.28, 0.28, 0.06, 12, CORAL)                           # handwheel
    a.box((0, Y2 + 0.12, 0.6), (L - 0.1, 0.16, 0.7), SLATE)                                      # cable tray
    a.box((0, Y2 + 0.22, 0.6), (L - 0.1, 0.06, 0.6), STEEL_L)
    a.cyl((0, 6.19, 0.95), 0.035, 0.035, L, 8, STEEL_L, axis='x')                               # tray lip bar (grind)
    for x in (-2.5, 2.5):                                                                         # hazard / ID plates
        a.box((x, Y1 - 0.2, 1.05), (1.4, 0.3, 0.05), OCHRE)
        a.box((x, Y1 - 0.2, 1.08), (0.9, 0.08, 0.03), CHAR)
    return a


def vent_cluster():
    """Industrial vent cluster that dresses the foot of a bare retaining wall. Origin at the wall foot,
    wall face at z = 0, front +Z, ~5.4 m wide, ≤ 2.3 m deep (curb bumpers included); stacks rise ~5.6 m."""
    a = Asset('IndustrialVentCluster', ao_radius=1.3, ground=0.0, ao_strength=0.6)
    a.span(-2.7, 0, 0, 2.7, 0.22, 1.5, CONC2, bevel=0.03)                                      # equipment plinth
    a.span(-2.72, 0.16, 1.44, 2.72, 0.24, 1.52, OCHRE)
    # louvred air handler
    a.span(-2.5, 0.22, 0.08, 0.1, 1.95, 1.25, SLATE_M, bevel=0.04)
    for i in range(7):
        a.span(-2.35, 0.42 + i * 0.2, 1.22, -0.55, 0.5 + i * 0.2, 1.3, CHAR)
    a.span(-2.52, 1.95, 0.06, 0.12, 2.05, 1.27, CHAR)
    a.cyl((-1.2, 2.13, 0.66), 0.48, 0.48, 0.16, 16, SLATE)                                     # fan shroud
    a.cyl((-1.2, 2.2, 0.66), 0.36, 0.36, 0.06, 16, CHAR)
    a.span(-0.45, 0.55, 1.25, -0.05, 1.55, 1.3, CORAL)                                          # access panel
    # vent stacks up the wall face
    for x, h, r, col in ((-2.05, 5.6, 0.28, STEEL_L), (-1.35, 4.6, 0.22, WHITE), (0.6, 5.1, 0.24, CORAL)):
        z = r + 0.12
        a.cyl((x, 0.22 + h / 2, z), r, r, h, 12, col)
        for y in (1.6, 3.2, 4.4):
            if y < h:
                a.span(x - r - 0.05, y, 0, x + r + 0.05, y + 0.1, z + r + 0.05, CHAR)          # wall brackets
        a.cyl((x, 0.22 + h + 0.06, z), r + 0.04, r + 0.04, 0.12, 12, CHAR)
        a.cyl((x, 0.22 + h + 0.42, z), r + 0.32, 0.05, 0.36, 12, SLATE)                        # rain cap
        a.cyl((x, 0.22 + h + 0.22, z), 0.06, 0.06, 0.3, 6, CHAR)
    # electrical cabinet + conduit
    a.span(0.95, 0.22, 0.05, 2.3, 1.9, 0.62, WHITE2, bevel=0.03)
    a.span(0.93, 1.5, 0.6, 2.32, 1.62, 0.64, CORAL)
    a.span(1.1, 0.4, 0.6, 1.6, 1.3, 0.64, SLATE_L)
    a.box((2.05, 1.2, 0.64), (0.14, 0.14, 0.04), CYAN_GLOW, glow=True)
    a.cyl((1.4, 3.2, 0.12), 0.07, 0.07, 2.6, 6, SLATE)
    a.cyl((1.9, 3.0, 0.12), 0.07, 0.07, 2.2, 6, SLATE)
    a.cyl((0.0, 2.1, 0.2), 0.11, 0.11, 5.4, 8, OCHRE, axis='x')                               # gas line along the wall
    # precast curb bumpers protecting it + bollards
    for x in (-1.6, 1.2):
        curb_stop(a, x, 2.0)
    for x in (-2.95, 2.95):
        a.cyl((x, 0.45, 1.7), 0.15, 0.13, 0.9, 10, CHAR)
        a.cyl((x, 0.78, 1.7), 0.155, 0.155, 0.12, 10, OCHRE)
    return a


def curb_stop(a, x, z, ry=0.0):
    """Precast concrete wheel stop (2.0 x 0.32 x 0.16 m, chamfered) with ochre paint and steel pins."""
    prof = [(-0.16, 0.0), (0.16, 0.0), (0.16, 0.08), (0.08, 0.16), (-0.08, 0.16), (-0.16, 0.08)]
    M = T(x, 0, z) @ Ry(ry) @ Ry(math.pi / 2)
    a.prism(prof, -1.0, 1.0, CONC, M=M)
    for u in (-0.55, 0.55):
        a.prism([(p[0] * 1.03, p[1] + 0.004) for p in prof], u - 0.18, u + 0.18, OCHRE, M=M)
    for u in (-0.8, 0.8):
        p = M @ Vector((0, 0.17, u))
        a.cyl((p.x, p.y, p.z), 0.035, 0.035, 0.03, 6, STEEL_L)


def curb_bumper():
    """Standalone precast wheel stop (origin at ground centre, long axis along X)."""
    a = Asset('CurbBumper', ao_radius=0.5, ground=0.0, ao_strength=0.6)
    curb_stop(a, 0, 0)
    return a


# ================================================================== scene + export
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for me in list(bpy.data.meshes):
    bpy.data.meshes.remove(me)

def material(name, rgb, emissive=False):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1.0)
    try:
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
            bsdf.inputs['Roughness'].default_value = 0.85
            if emissive:
                bsdf.inputs['Emission Color'].default_value = (*rgb, 1.0)
                bsdf.inputs['Emission Strength'].default_value = 2.0
    except Exception as e:
        print('HARBOR material nodes skipped:', e)
    return m

MATS = [material('Body', (1.0, 1.0, 1.0)), material('Glow', lin(CYAN_GLOW), emissive=True)]

builders = [portal_arch, mega_arch, kiosk_bay, terrace_wall_bay,
            lambda: terrace_wall_bay('TerraceWallBayTall', -5.75), lattice_crane, monorail_pylon,
            lambda: monorail_car('MonorailCar', True), lambda: monorail_car('MonorailCarMid', False),
            cable_pylon, sky_tower_blade, sky_tower_cantilever, sky_tower_twin_core, sky_tower_industrial,
            sky_tower_terraced, harbor_canopy_bay, planter_bench_island, street_lamp_mast, seawall_podium_strip,
            induction_ring_pylon, pipe_rack, vent_cluster, curb_bumper]
assets = [b() for b in builders]
objs = [a.build(MATS) for a in assets]
import time as _time
_t0 = _time.time()
baked = cycles_bake_ao(assets) or {}
mode = 'cycles' if baked and all(baked.get(a.name) is not None for a in assets) else 'mixed/bvh'
print(f'HARBOR AO bake: {mode}, {AO_SAMPLES} spp, {_time.time() - _t0:.1f}s')
total = sum(a.compose(baked.get(a.name) or a.ao_bvh(a.me)) for a in assets)
print(f'HARBOR assets={len(objs)} tris={total}')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=False,
    export_texcoords=False, export_normals=True, export_tangents=False,
    export_materials='EXPORT', export_vertex_color='ACTIVE', export_all_vertex_colors=False,
    export_attributes=False, export_skins=False, export_animations=False, export_morph=False,
    export_cameras=False, export_lights=False, export_extras=False,
)
print('HARBOR wrote', OUT, os.path.getsize(OUT), 'bytes')
