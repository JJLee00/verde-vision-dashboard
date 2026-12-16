#!/usr/bin/env python3
"""Draws every piece of furniture for the dashboard from its app model.

The app ships each piece as a USDZ. The dashboard can't show one of those, so
this reads the model in Blender and writes the two drawings the dashboard
needs, both at the model's own size:

  src/lib/viewer/furniture/bodies/<Model>.json   the 3D view's body: the model
      cut down to a few hundred faces, in the model's own colours
  src/lib/viewer/furniture/plan.json             the plan symbol: its outline
      from straight above, and the lines inside it worth drawing

  python3 scripts/gen-furniture.py [--app ~/Verde-Vision] [Model ...]

Run it (npm run gen:furniture) after gen-catalog.mjs whenever a piece is added
to the app or its model changes, then npm run gen:plan-symbols, and commit
what they write. Never edit the JSON by hand: a plan symbol that needs a line
the model doesn't give goes in DETAIL below.

A run stops if a model is missing, or isn't the size the catalog says it is.
"""
import json, math, os, subprocess, sys

try:
    import bpy  # noqa: F401
except ImportError:
    BL = os.environ.get("BLENDER") or "/Applications/Blender.app/Contents/MacOS/Blender"
    if not os.path.exists(BL):
        sys.exit("ERROR: Blender not found; set BLENDER=/path/to/Blender")
    sys.exit(subprocess.call(
        [BL, "--background", "--factory-startup", "--python-exit-code", "1", "--python", os.path.abspath(__file__), "--"]
        + sys.argv[1:]))

import bmesh
import numpy as np
from mathutils import Vector, kdtree

args = sys.argv[sys.argv.index("--") + 1:]
APP = os.path.expanduser("~/Verde-Vision")
if "--app" in args:
    i = args.index("--app")
    APP = os.path.expanduser(args[i + 1])
    del args[i:i + 2]
ONLY = set(args)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(APP, "Test/Packages/RealityKitContent/Sources/RealityKitContent/RealityKitContent.rkassets")
OUT = os.path.join(ROOT, "src/lib/viewer/furniture")

# Faces in a body, about: plenty for a chair on screen, and light enough for
# a patio full of them.
BUDGET = 1100
# One that's a single scanned skin, with no parts to it, needs more.
SKIN = 1600

# What's drawn inside a piece's outline on the plan. The outline is read off
# the model; these are the few lines a drafter would add, measured off it from
# above, in centimetres from its middle: x across, z toward the viewer. A
# piece with none here is its outline alone, which is right, only plainer.
# Keep it to what still reads when a bench is half an inch long: the arms, the
# back, the cushions, a post where it stands.


def line(*at):
    return [list(at)]


def rect(x0, z0, x1, z1):
    return [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]]


def circle(x, z, r, n=32):
    at = [(x + r * math.cos(k / n * 2 * math.pi), z + r * math.sin(k / n * 2 * math.pi)) for k in range(n + 1)]
    return [[*p, *q] for p, q in zip(at, at[1:])]


def both(*at):
    """A line, and the same one mirrored front to back."""
    x0, z0, x1, z1 = at
    return [[x0, z0, x1, z1], [x0, -z0, x1, -z1]]


def posts(x, z, half):
    return [l for sx in (-1, 1) for sz in (-1, 1) for l in rect(sx * x - half, sz * z - half, sx * x + half, sz * z + half)]


DETAIL = {
    # Arms, the back, and the seat's boards.
    "VVBenchTeak3seat": line(-68, -31, -68, 31) + line(68, -31, 68, 31)
    + [[-68, z, 68, z] for z in (-21, -8, 5, 18)],
    # The fanned back and its boards, the arms, and the seat.
    "VVChairTeakAdirondack": line(-29, -41, -23, -14) + line(29, -41, 23, -14) + line(-23, -14, 23, -14)
    + line(-29, -41, -15, -46) + line(-15, -46, 15, -46) + line(15, -46, 29, -41)
    + line(-10, -46, -8, -14) + line(10, -46, 8, -14)
    + line(-25, -14, -25, 47) + line(25, -14, 25, 47) + [[-25, z, 25, z] for z in (2, 17, 32)],
    "VVFirepitConcreteRound": circle(0, 0, 36),
    # The side burner, the grill's lid, the two bowls and the tap.
    "VVGrillIslandStainlessSink": rect(-123, -23, -91, 25) + rect(-85, -28, 5, 25) + rect(50, -20, 119, 24)
    + line(89, -20, 89, 24) + line(80, -30, 80, 2),
    # The rails, and the raised back.
    "VVLoungerAluminumSling": both(-100, 30, 73, 30) + line(23, -30, 23, 30) + line(73, -30, 73, 30),
    # The arms, and the back cushion.
    "VVLoungerWickerArmrest": both(-100, 29, 100, 29) + both(10, 29, 10, 37.5) + line(-86, -29, -86, 29) + line(-42, -29, -42, 29),
    # The frame, every other louvre, and the posts.
    "VVPergolaAluminumLouvered": rect(-165, -134, 165, 134) + [[x, -134, x, 134] for x in (-132, -99, -66, -33, 0, 33, 66, 99, 132)]
    + posts(171, 140.5, 6),
    # The beams, the rafters over them, and the posts.
    "VVPergolaWood4post": both(-245, 158, 245, 158) + both(-245, 145, 245, 145)
    + [[x, -200, x, 200] for x in (-210, -150, -90, -30, 30, 90, 150, 210)] + posts(200, 150, 7.5),
    # The rim and its mitred corners.
    "VVPlanterCedarRaised": rect(-106, -46, 106, 46) + both(-120, 60, -106, 46) + both(106, 46, 120, 60),
    "VVPlanterConcreteRectangular": rect(-46, -16, 46, 16),
    "VVPlanterTerracottaUrn": circle(0, 0, 23),
    # The arms, the back rail, the back cushions and the three seats.
    "VVSofaAcaciaCushioned": line(-90.5, -40, -90.5, 40) + line(90.5, -40, 90.5, 40) + line(-90.5, -35, 90.5, -35)
    + line(-90.5, -13, 90.5, -13) + line(-30.5, -35, -30.5, 40) + line(30.5, -35, 30.5, 40),
    # The boards across its ends, and the long ones between.
    "VVTableAcaciaDining": line(-82, -45, -82, 45) + line(82, -45, 82, 45) + [[-82, z, 82, z] for z in (-27, -9, 9, 27)],
    "VVTableAluminumBistroRound": circle(0, 0, 31),
    # The net, past both edges, and the centre line.
    "VVTabletennisAluminumOutdoor": line(0, -91.5, 0, 91.5) + line(-137, 0, 137, 0),
}
# An outline the model's own edge from above isn't: a table is its top, not
# the posts of its net.
OUTLINE = {
    "VVTabletennisAluminumOutdoor": [[137, 76.25], [-137, 76.25], [-137, -76.25], [137, -76.25]],
}

# Materials whose parts stay out of the 3D body: fine things half sunk in
# something else, which cross it in slivers once both are cut down.
LEAVE_OFF = {
    # The burner's ring, lying in the lava rock.
    "VVFirepitConcreteRound": ("stainless_steel",),
}


def load(path):
    """The model as arrays in the app's own axes (x right, y up, z toward the
    viewer), metres: corners, faces, each face's part and its colour."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.usd_import(filepath=path)
    bm = bmesh.new()
    slots = []
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        me = o.data.copy()
        me.transform(o.matrix_world)
        me.calc_loop_triangles()
        shift = len(slots)
        slots += [s.material for s in o.material_slots] or [None]
        n = len(bm.faces)
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[n:]:
            f.material_index += shift
    bmesh.ops.triangulate(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.active
    pics = [picture(m) for m in slots]
    cols = []
    for f in bm.faces:
        px, flat = pics[f.material_index] if f.material_index < len(pics) else (None, (0.6, 0.6, 0.6))
        if px is None or uv is None:
            cols.append(flat)
            continue
        a, b, c = (l[uv].uv for l in f.loops)
        got = []
        for wa, wb, wc in ((1 / 3, 1 / 3, 1 / 3), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6)):
            u = (a[0] * wa + b[0] * wb + c[0] * wc) % 1
            v = (a[1] * wa + b[1] * wb + c[1] * wc) % 1
            got.append(px[min(int(v * px.shape[0]), px.shape[0] - 1), min(int(u * px.shape[1]), px.shape[1] - 1)])
        cols.append(np.mean(got, axis=0))
    tint = bm.faces.layers.float_vector.new("tint")
    for f, c in zip(bm.faces, cols):
        f[tint] = Vector([float(v) for v in c])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    return bm, tint, [m.name if m else "" for m in slots]


def picture(mat):
    """A material's colour: its picture as rows of srgb, or one flat colour."""
    flat = (0.6, 0.6, 0.6)
    if not mat or not mat.use_nodes:
        return None, flat
    node = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not node:
        return None, flat
    plug = node.inputs["Base Color"]
    if plug.is_linked and plug.links[0].from_node.type == "TEX_IMAGE":
        im = plug.links[0].from_node.image
        w, h = im.size
        a = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(a)
        return a.reshape(h, w, 4)[:, :, :3], flat
    c = [v for v in plug.default_value][:3]
    return None, tuple(1.055 * v ** (1 / 2.4) - 0.055 if v > 0.0031308 else v * 12.92 for v in c)


def parts_of(bm):
    """The faces of each separate piece of the model, biggest first."""
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()
    seen = np.zeros(len(bm.faces), bool)
    out = []
    for f in bm.faces:
        if seen[f.index]:
            continue
        seen[f.index] = True
        todo, got = [f], []
        while todo:
            g = todo.pop()
            got.append(g)
            for v in g.verts:
                for n in v.link_faces:
                    if not seen[n.index]:
                        seen[n.index] = True
                        todo.append(n)
        out.append(got)
    return sorted(out, key=lambda fs: -sum(f.calc_area() for f in fs))


def soup(fs):
    """Faces as corner points and triangles of their own."""
    at, pts, tri = {}, [], []
    for f in fs:
        t = []
        for v in f.verts:
            if v.index not in at:
                at[v.index] = len(pts)
                pts.append(tuple(v.co))
            t.append(at[v.index])
        tri.append(t)
    return np.array(pts), np.array(tri)


def volume(p, t):
    a, b, c = p[t[:, 0]], p[t[:, 1]], p[t[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6)


def boxed(p, t):
    """The box a board is, its eased edges squared off — or None, when it
    isn't a box."""
    a, b, c = p[t[:, 0]], p[t[:, 1]], p[t[:, 2]]
    n = np.cross(b - a, c - a)
    area = np.linalg.norm(n, axis=1)
    ok = area > 1e-12
    n, area = n[ok] / area[ok][:, None], area[ok]

    def main(nn, w):
        best, got = -1, None
        for k in np.argsort(-w)[:24]:
            s = w[np.abs(nn @ nn[k]) > 0.995].sum()
            if s > best:
                best, got = s, nn[k]
        return got

    u = main(n, area)
    side = np.abs(n @ u) < 0.08
    if not side.any():
        return None
    v = main(n[side], area[side])
    v = v - u * (u @ v)
    v /= np.linalg.norm(v)
    w = np.cross(u, v)
    R = np.array([u, v, w])
    q = p @ R.T
    lo, hi = q.min(0), q.max(0)
    size = np.prod(hi - lo)
    if size <= 0 or abs(volume(p, t)) / size < 0.86:
        return None
    k = np.array([[x, y, z] for x in (0, 1) for y in (0, 1) for z in (0, 1)])
    pts = (lo + k * (hi - lo)) @ R
    quads = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    tri = np.array([[a, b, c] for q4 in quads for a, b, c in ((q4[0], q4[1], q4[2]), (q4[0], q4[2], q4[3]))])
    if volume(pts, tri) < 0:
        tri = tri[:, ::-1]
    return pts, tri


def cut(p, t, want, skin=0):
    """A shape cut down to about `want` faces; with `skin`, its surface laid
    again first in pieces that size, for a mesh too tangled to cut."""
    me = bpy.data.meshes.new("cut")
    me.from_pydata([tuple(v) for v in p], [], [tuple(int(i) for i in f) for f in t])
    ob = bpy.data.objects.new("cut", me)
    bpy.context.scene.collection.objects.link(ob)
    if skin:
        m = ob.modifiers.new("r", "REMESH")
        m.mode = "VOXEL"
        m.voxel_size = skin
        t = range(10**9)
    if len(t) > want:
        if skin:
            t = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh().loop_triangles
        m = ob.modifiers.new("d", "DECIMATE")
        m.ratio = min(1, want / max(len(t), 1))
        m.use_collapse_triangulate = True
    got = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    got.calc_loop_triangles()
    pts = np.array([tuple(v.co) for v in got.vertices])
    tri = np.array([tuple(l.vertices) for l in got.loop_triangles])
    bpy.data.objects.remove(ob, do_unlink=True)
    return pts, tri


def hulled(p):
    bm = bmesh.new()
    for v in p:
        bm.verts.new(v)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.verts.index_update()
    pts = np.array([tuple(v.co) for v in bm.verts])
    tri = np.array([[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    if volume(pts, tri) < 0:
        tri = tri[:, ::-1]
    return pts, tri


def body(parts, tint, off):
    """The model's parts as a body's corners, faces and colours."""
    areas = [sum(f.calc_area() for f in fs) for fs in parts]
    total = sum(areas)
    P, T, C = [], [], []
    n = 0

    def add(p, t, cols):
        nonlocal n
        P.append(p)
        T.append(t + n)
        C.extend(cols)
        n += len(p)

    drawn = []
    for fs, area in zip(parts, areas):
        p, t = soup(fs)
        long = float((p.max(0) - p.min(0)).max())
        # Screws, seams and specks: never more than a pixel or two.
        if long < 0.03 or (long < 0.09 and area < total * 0.002):
            continue
        if fs[0].material_index in off:
            continue
        drawn.append((fs, area, p, t))
    free = (BUDGET if len(drawn) > 3 else SKIN) - 12 * len(drawn)
    rest = sum(a for fs, a, p, t in drawn if boxed(p, t) is None) or 1
    for fs, area, p, t in drawn:
        each = np.array([tuple(f[tint]) for f in fs])
        w = np.array([max(f.calc_area(), 1e-12) for f in fs])
        mean = (each * w[:, None]).sum(0) / w.sum()
        box = boxed(p, t)
        if box is not None:
            add(*box, [mean] * 12)
            continue
        want = int(max(28, min(len(t), free * area / rest)))
        if len(drawn) > 3 or len(fs) < 4000:
            h = hulled(p)
            solid = abs(volume(p, t)) / max(volume(*h), 1e-12)
            q = cut(*(h if solid > 0.93 else (p, t)), want)
            add(*q, [mean] * len(q[1]))
            continue
        # One skin in many colours: each face takes the colour of the skin
        # it stands for.
        edges = {}
        for a, b, c in t:
            for e in ((a, b), (b, c), (c, a)):
                edges[tuple(sorted(e))] = edges.get(tuple(sorted(e)), 0) + 1
        tangled = sum(1 for n in edges.values() if n > 2) > 20
        q = cut(p, t, want, long / 70 if tangled else 0)
        mid = np.array([tuple(f.calc_center_median()) for f in fs])
        nrm = np.array([tuple(f.normal) for f in fs])
        kd = kdtree.KDTree(len(mid))
        for i, m in enumerate(mid):
            kd.insert(m, i)
        kd.balance()
        cols = []
        for a, b, c in q[0][q[1]]:
            nn = np.cross(b - a, c - a)
            r = math.sqrt(max(np.linalg.norm(nn) / 2, 1e-10))
            nn = nn / (np.linalg.norm(nn) or 1)
            got = [(i, d) for _, i, d in kd.find_n(Vector((a + b + c) / 3), 40) if nrm[i] @ nn > 0.3 and d < r * 1.2]
            idx = [i for i, _ in got] or [kd.find(Vector((a + b + c) / 3))[1]]
            cols.append((each[idx] * w[idx][:, None]).sum(0) / w[idx].sum())
        add(*q, palette(np.array(cols), 9))
    return np.concatenate(P), np.concatenate(T), np.array(C)


def palette(c, k):
    """Colours brought down to `k` of them, so a skin reads as materials."""
    rng = np.random.default_rng(1)
    mid = c[rng.choice(len(c), min(k, len(c)), replace=False)].copy()
    for _ in range(30):
        near = ((c[:, None] - mid[None]) ** 2).sum(2).argmin(1)
        for j in range(len(mid)):
            if (near == j).any():
                mid[j] = c[near == j].mean(0)
    return mid[((c[:, None] - mid[None]) ** 2).sum(2).argmin(1)]


def axes(p):
    """Blender's axes to the app's: x right, y up, z toward the viewer."""
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)


# ── The plan symbol ──────────────────────────────────────────────

def hull2(p):
    p = sorted(set(map(tuple, np.round(p, 5))))
    if len(p) < 3:
        return np.array(p)

    def half(src):
        out = []
        for q in src:
            while len(out) >= 2 and (out[-1][0] - out[-2][0]) * (q[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (q[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(q)
        return out[:-1]

    return np.array(half(p) + half(p[::-1]))


def area2(p):
    x, y = p[:, 0], p[:, 1]
    return abs((x * np.roll(y, -1) - y * np.roll(x, -1)).sum()) / 2


def thin(p, tol):
    """A closed outline without the corners that don't bend it."""
    p = list(map(np.array, p))
    while len(p) > 3:
        worst, at = tol, -1
        for i in range(len(p)):
            a, b, c = p[i - 1], p[i], p[(i + 1) % len(p)]
            L = np.linalg.norm(c - a)
            d = abs((c - a)[0] * (b - a)[1] - (c - a)[1] * (b - a)[0]) / L if L > 1e-9 else 0
            if d < worst:
                worst, at = d, i
        if at < 0:
            break
        p.pop(at)
    return np.array(p)


def shape(p, span):
    """A part from above as the simplest outline that is it: a circle, a
    rectangle, or its hull."""
    h = hull2(p)
    if len(h) < 3:
        return None
    lo, hi = h.min(0), h.max(0)
    mid, half = (lo + hi) / 2, (hi - lo) / 2
    r = np.linalg.norm(h - mid, axis=1)
    if len(h) >= 12 and r.max() - r.min() < 0.06 * r.max() and abs(half[0] - half[1]) < 0.04 * r.max():
        return ("circle", mid, float(r.mean()))
    if area2(h) > 0.93 * 4 * half[0] * half[1]:
        return ("poly", np.array([[hi[0], hi[1]], [lo[0], hi[1]], [lo[0], lo[1]], [hi[0], lo[1]]]))
    return ("poly", thin(h, 0.012 * span))


def ring(mid, r, n=40):
    a = np.arange(n) / n * 2 * math.pi
    return np.stack([mid[0] + np.cos(a) * r, mid[1] + np.sin(a) * r], 1)


def plan(parts, span, m):
    """Its outline and the lines in it, in halves of its longer side, so the
    longer side runs from -1 to 1 — the plan radius the app and the dashboard
    both draw it at."""
    k = 2 / span
    if m in OUTLINE:
        out = np.array(OUTLINE[m]) / 100
    else:
        whole = shape(np.array([(v.co.x, -v.co.y) for fs in parts for f in fs for v in f.verts]), span)
        out = ring(whole[1], whole[2]) if whole[0] == "circle" else whole[1]
    R = lambda v: round(float(v), 4) + 0.0
    return {
        "outline": [[R(x * k), R(y * k)] for x, y in out],
        "lines": [[R(v / 100 * k) for v in l] for l in DETAIL.get(m, [])],
    }


def main():
    cat = json.load(open(os.path.join(ROOT, "src/lib/catalog.json")))
    pieces = [(s["modelName"], p) for p in cat["plants"] if p["category"] == "Furniture" for s in p["sizes"]]
    os.makedirs(os.path.join(OUT, "bodies"), exist_ok=True)
    plan_path = os.path.join(OUT, "plan.json")
    plans = json.load(open(plan_path)) if os.path.exists(plan_path) else {}
    known = {m for m, _ in pieces}
    for m, piece in pieces:
        if ONLY and m not in ONLY:
            continue
        path = os.path.join(ASSETS, m + ".usdz")
        if not os.path.exists(path):
            raise SystemExit(f"ERROR: {piece['name']}: no model at {path}")
        bm, tint, names = load(path)
        bm.verts.index_update()
        co = np.array([tuple(v.co) for v in bm.verts])
        size = co.max(0) - co.min(0)
        w, d = float(size[0]), float(size[1])
        said = piece.get("footprintCm")
        if said and (abs(said[0] / 100 - w) > 0.03 or abs(said[1] / 100 - d) > 0.03):
            raise SystemExit(f"ERROR: {piece['name']} is {w * 100:.0f} x {d * 100:.0f} cm, but the catalog says {said[0]} x {said[1]}")
        if abs(float(co[:, 2].min())) > 0.02:
            raise SystemExit(f"ERROR: {piece['name']} doesn't stand on the ground: its foot is at {co[:, 2].min():.3f} m")
        parts = parts_of(bm)
        P, T, C = body(parts, tint, {i for i, n in enumerate(names) if n in LEAVE_OFF.get(m, ())})
        P = np.round(axes(P) * 1000).astype(int)
        hexes = ["#%02x%02x%02x" % tuple(int(round(min(max(v, 0), 1) * 255)) for v in c) for c in C]
        pal = sorted(set(hexes))
        data = {"v": P.ravel().tolist(), "f": T.astype(int).ravel().tolist(), "c": [pal.index(h) for h in hexes], "p": pal}
        with open(os.path.join(OUT, "bodies", m + ".json"), "w") as f:
            json.dump(data, f, separators=(",", ":"))
            f.write("\n")
        plans[m] = plan(parts, max(w, d), m)
        print(f"DREW {m}: {len(T)} faces, {len(pal)} colours, {len(plans[m]['outline'])} corners, {len(plans[m]['lines'])} lines, "
              f"{os.path.getsize(os.path.join(OUT, 'bodies', m + '.json')) // 1024} KB")
        bm.free()
    # Pieces the app no longer has.
    for m in [m for m in plans if m not in known]:
        del plans[m]
    for f in os.listdir(os.path.join(OUT, "bodies")):
        if f.endswith(".json") and f[:-5] not in known:
            os.remove(os.path.join(OUT, "bodies", f))
    with open(plan_path, "w") as f:
        f.write("{\n" + ",\n".join(f"  {json.dumps(m)}: {json.dumps(plans[m], separators=(',', ':'))}" for m in sorted(plans)) + "\n}\n")


main()
