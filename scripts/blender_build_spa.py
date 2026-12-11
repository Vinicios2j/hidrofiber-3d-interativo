"""
Constrói o casco do spa no Blender a partir do JSON gerado por scripts/generate-spec.ts
e exporta um GLB otimizado.

Uso (headless):
  blender --background --factory-startup --python scripts/blender_build_spa.py -- \
      models/new-vancouver.spec.json public/models/new-vancouver.glb

Convenção: o JSON está em Y-up (X=comprimento, Z=largura). O Blender é Z-up; o exportador
glTF converte de volta para Y-up. Mapeamento usado aqui: (x, y, z)_gltf -> (x, -z, y)_blender.
Ativos 100% gerados proceduralmente por este script (sem modelos/texturas de terceiros).
"""
import json
import math
import os
import sys

# numpy (exigido pelo exportador glTF) instalado localmente em .tools/pydeps, se necessário
_LOCAL = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '.tools', 'pydeps'))
if os.path.isdir(_LOCAL):
    sys.path.insert(0, _LOCAL)

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SPEC_PATH = argv[0] if argv else "models/new-vancouver.spec.json"
OUT_PATH = argv[1] if len(argv) > 1 else "public/models/new-vancouver.glb"

with open(SPEC_PATH, encoding="utf-8") as fh:
    spec = json.load(fh)

C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # gltf -> blender


def to_b(p):
    return Vector((p[0], -p[2], p[1]))


def rounded_rect(a, b, r, counts):
    """Mesmo algoritmo e ordem de vértices de src/model/contour.ts."""
    rr = max(1e-4, min(r, a - 1e-4, b - 1e-4))
    ax, bz = a - rr, b - rr
    pts = []

    def line(f, t, n):
        for i in range(n):
            k = i / n
            pts.append((f[0] + (t[0] - f[0]) * k, f[1] + (t[1] - f[1]) * k))

    def arc(cx, cz, a0, n):
        for i in range(n):
            ang = a0 + (math.pi / 2) * (i / n)
            pts.append((cx + rr * math.cos(ang), cz + rr * math.sin(ang)))

    c, lo, sh = counts["corner"], counts["long"], counts["short"]
    half = sh // 2
    line((a, 0), (a, bz), half)
    arc(ax, bz, 0, c)
    line((ax, b), (-ax, b), lo)
    arc(-ax, bz, math.pi / 2, c)
    line((-a, bz), (-a, -bz), sh)
    arc(-ax, -bz, math.pi, c)
    line((-ax, -b), (ax, -b), lo)
    arc(ax, -bz, 3 * math.pi / 2, c)
    line((a, -bz), (a, 0), sh - half)
    return pts


def material(name, color, roughness, metallic=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    h = color.lstrip("#")
    rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    bsdf.inputs["Base Color"].default_value = (*lin, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.03
    return m


bpy.ops.wm.read_factory_settings(use_empty=True)
mats = spec["materials"]
M_ACRYLIC = material("Acrylic", mats["shellColor"], mats["shellRoughness"], coat=mats["shellClearcoat"])
M_HEADREST = material("Headrest", mats["headrestColor"], 0.55)
M_CHROME = material("Chrome", mats["jetColor"], 0.12, metallic=1.0)
M_NOZZLE = material("JetNozzle", "#2a2e33", 0.45)

# ---------- Casco (varredura do perfil) ----------
A, B = spec["A"], spec["B"]
counts = spec["counts"]
cap = spec["capRings"]
prof = spec["profile"]
first, last = prof[0], prof[-1]
first_ring = rounded_rect(A - first["s"], B - first["s"], first["r"], counts)
last_ring = rounded_rect(A - last["s"], B - last["s"], last["r"], counts)
rings = []  # (pontos, y, oclusão) — mesma regra de src/model/shell.ts
for k in range(cap):
    f = k / cap
    rings.append(([(x * f, z * f) for x, z in first_ring], first["y"], 0.9))
for p in prof:
    rings.append((rounded_rect(A - p["s"], B - p["s"], p["r"], counts), p["y"], p["ao"]))
for k in range(cap - 1, -1, -1):
    f = k / cap
    rings.append(([(x * f, z * f) for x, z in last_ring], last["y"], last["ao"] - 0.03 * (1 - f)))

bm = bmesh.new()
n = len(first_ring)
verts = []
col_layer = bm.verts.layers.float_color.new("Col")  # criado antes dos vértices
for pts, y, ao in rings:
    row = [bm.verts.new(to_b((x, y, z))) for x, z in pts]
    for v in row:
        v[col_layer] = (ao, ao, ao, 1.0)
    verts.append(row)

for i in range(len(rings) - 1):
    for j in range(n):
        j1 = (j + 1) % n
        a, b_, c, d = verts[i][j], verts[i][j1], verts[i + 1][j1], verts[i + 1][j]
        # mesmo winding do TS (a, c, b) + (a, d, c) => quad (a, d, c, b)
        try:
            bm.faces.new((a, d, c, b_))
        except ValueError:
            pass
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)  # funde os centros degenerados das tampas
bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
shell_mesh = bpy.data.meshes.new("ShellMesh")
bm.to_mesh(shell_mesh)
bm.free()
for poly in shell_mesh.polygons:
    poly.use_smooth = True
shell_mesh.materials.append(M_ACRYLIC)
shell = bpy.data.objects.new("Shell", shell_mesh)
bpy.context.collection.objects.link(shell)

# ---------- Encosto de cabeça (malha compartilhada) ----------
bm = bmesh.new()
bmesh.ops.create_cube(bm, size=1.0)
bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=0.32, segments=5, affect="EDGES", profile=0.5)
hr_mesh = bpy.data.meshes.new("HeadrestMesh")
bm.to_mesh(hr_mesh)
bm.free()
for poly in hr_mesh.polygons:
    poly.use_smooth = True
hr_mesh.materials.append(M_HEADREST)
for i, h in enumerate(spec["headrests"]):
    ob = bpy.data.objects.new(f"Headrest_{i:02d}", hr_mesh)
    yaw, tilt = h["yaw"], h["tilt"]
    ry = Matrix.Rotation(yaw, 3, "Y")
    rx = Matrix.Rotation(-tilt, 3, "X")
    rot = C @ (ry @ rx) @ C.inverted()
    sx, sy, sz = h["size"]
    scale = Matrix.Diagonal(Vector((sx, sz, sy)))  # tamanho em eixos Blender (x, -z, y)
    ob.matrix_world = Matrix.Translation(to_b(h["position"])) @ rot.to_4x4() @ scale.to_4x4()
    bpy.context.collection.objects.link(ob)

# ---------- Jato (aro cromado + bocal), malha compartilhada ----------
# aro: toro achatado de raio ~1 (o objeto é escalado pelo raio do jato)
bpy.ops.mesh.primitive_torus_add(major_radius=0.78, minor_radius=0.22, major_segments=28, minor_segments=10)
torus = bpy.context.active_object
torus.scale = (1, 1, 0.55)
bpy.ops.object.transform_apply(scale=True)
torus.data.materials.append(M_CHROME)
bpy.ops.mesh.primitive_cylinder_add(radius=0.62, depth=0.12, vertices=24, location=(0, 0, -0.02))
disk = bpy.context.active_object
disk.data.materials.append(M_NOZZLE)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.22, segments=16, ring_count=8, location=(0, 0, 0.04))
nozzle = bpy.context.active_object
nozzle.scale = (1, 1, 0.6)
bpy.ops.object.transform_apply(scale=True)
nozzle.data.materials.append(M_CHROME)
bpy.ops.object.select_all(action="DESELECT")
for o in (torus, disk, nozzle):
    o.select_set(True)
bpy.context.view_layer.objects.active = torus
bpy.ops.object.join()
jet_template = bpy.context.active_object
for poly in jet_template.data.polygons:
    poly.use_smooth = True
jet_mesh = jet_template.data
jet_mesh.name = "JetMesh"
bpy.data.objects.remove(jet_template)

for i, j in enumerate(spec["jets"]):
    ob = bpy.data.objects.new(f"Jet_{i:02d}", jet_mesh)
    nb = (C @ Vector(j["normal"])).normalized()
    q = Vector((0, 0, 1)).rotation_difference(nb)
    r = j["radius"]
    ob.matrix_world = Matrix.Translation(to_b(j["position"]) + nb * 0.002) @ q.to_matrix().to_4x4() @ Matrix.Diagonal(Vector((r, r, r, 1)))
    bpy.context.collection.objects.link(ob)

extra = {}
try:
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    if "export_vertex_color" in props:
        extra["export_vertex_color"] = "ACTIVE"
    elif "export_colors" in props:
        extra["export_colors"] = True
except Exception:  # noqa: BLE001
    pass
bpy.ops.export_scene.gltf(
    **extra,
    filepath=OUT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_texcoords=False,
    export_normals=True,
    export_materials="EXPORT",
    export_cameras=False,
    export_lights=False,
)
print(f"GLB exportado: {OUT_PATH} | casco {len(shell_mesh.vertices)} vértices | "
      f"{len(spec['headrests'])} encostos | {len(spec['jets'])} jatos")
