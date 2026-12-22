"""Bounded, read-only display adapters. Never load source code or linked resources."""
from math import isfinite
from pathlib import Path
import struct

from i2p_domain.mesh_formats import glb_panels
from i2p_domain.mesh_geometry import sub, cross
from library import require, encode, read
from mesh_scene import scene

HERE = Path(__file__).resolve().parent
MAX_BYTES = 24*1024*1024
LIMIT = 150000
# Match the validated panel worker output budget for indexed GLB assemblies.
GLB_LIMIT = 400000
SCALE = {"mm":1,"cm":10,"m":1000,"in":25.4}


def point(values,scale):
    xyz = tuple(float(x)*scale for x in values)
    require(len(xyz)==3 and all(isfinite(x) and abs(x)<=1e7 for x in xyz),"INVALID_VERTEX")
    return xyz


def stl(raw,scale):
    if len(raw)>=84 and 84+50*(count:=struct.unpack_from("<I",raw,80)[0])==len(raw):
        require(0<count<=LIMIT,"INVALID_STL_COUNT")
        for record in struct.iter_unpack("<12fH",memoryview(raw)[84:]):
            yield tuple(point(record[i:i+3],scale) for i in (3,6,9))
        return
    lines = iter(line.strip().split() for line in raw.decode("ascii").splitlines() if line.strip())
    require(next(lines,[])[:1]==["solid"],"INVALID_STL")
    for i,line in enumerate(lines):
        if line[:1]==["endsolid"]:
            require(not next(lines,None),"INVALID_STL_END")
            return
        require(i<LIMIT and line[:2]==["facet","normal"] and next(lines,None)==["outer","loop"],"INVALID_STL_FACET")
        vertices = []
        for _ in range(3):
            row = next(lines,[])
            require(row[:1]==["vertex"],"INVALID_STL_VERTEX")
            vertices.append(point(row[1:],scale))
        require(next(lines,None)==["endloop"] and next(lines,None)==["endfacet"],"INVALID_STL_FACET")
        yield tuple(vertices)
    raise ValueError("INVALID_STL_END")


def obj(raw,scale):
    vertices, groups, count = [], [[]], 0
    for line in raw.decode("utf-8-sig").splitlines():
        fields = line.partition("#")[0].split()
        if not fields:
            continue
        op,values = fields[0],fields[1:]
        if op=="v":
            require(len(vertices)<3*LIMIT,"OBJ_VERTEX_LIMIT")
            vertices.append(point(values,scale))
        elif op in ("o","g"):
            if groups[-1]:
                require(len(groups)<512,"OBJ_GROUP_LIMIT")
                groups.append([])
        elif op=="f":
            require(len(values)==3 and count<LIMIT,"EXPORT_TRIANGULATED_OBJ_WITHIN_LIMIT")
            face = []
            for v in values:
                index = int(v.partition("/")[0])
                require(index!=0 and abs(index)<=len(vertices),"INVALID_OBJ_INDEX")
                face.append(vertices[index-1 if index>0 else index])
            groups[-1].append(tuple(face))
            count += 1
        else:
            require(op in ("s","vn","vt","mtllib","usemtl"),"UNSUPPORTED_OBJ_RECORD")
    return [group for group in groups if group]


def bounds(points):
    it = iter(points)
    low = list(next(it))
    high = low.copy()
    for point_xyz in it:
        for i,x in enumerate(point_xyz):
            if x<low[i]:
                low[i] = x
            elif x>high[i]:
                high[i] = x
    return low+high


def thumbnail(meshes,box,count):
    # Sparse, inert wireframe for the project list. The interactive view uses every face.
    center = [(a+b)/2 for a,b in zip(box,box[3:])]
    size = max(b-a for a,b in zip(box,box[3:]))
    def project(p):
        x,y,z = ((a-b)*68/size for a,b in zip(p,center))
        return [round(80+.86*x+.5*y),round(56-.94*z-.3*y+.17*x)]
    faces = (face for group in meshes.values() for face in group)
    step = (count+159)//160
    return [[project(p) for p in face] for i,face in enumerate(faces) if i%step==0]


def parse(model,raw,unit):
    suffix = Path(model).suffix.lower()
    if suffix==".glb":
        require(unit=="m","GLB_USES_METRES")
        groups = glb_panels(raw,max_meshes=512,max_bytes=MAX_BYTES,max_triangles=GLB_LIMIT)
    else:
        require(suffix in (".stl",".obj"),"EXPORT_STL_OBJ_OR_STATIC_GLB")
        require(unit in SCALE,"SPECIFY_UNIT_MM_CM_M_OR_IN")
        scale = SCALE[unit]
        groups = obj(raw,scale) if suffix==".obj" else [list(stl(raw,scale))]
    meshes, rows, count = {}, [], 0
    for i,group in enumerate(groups,1):
        require(group and any(any(cross(sub(b,a),sub(c,a))) for a,b,c in group),"EMPTY_MESH")
        box = bounds(p for face in group for p in face)
        require(all(isfinite(x) and abs(x)<=1e7 for x in box),"INVALID_BOUNDS")
        key = f"M{i:03}"
        meshes[key] = group
        rows.append(dict(id=key,bounds=box,triangles=len(group)))
        count += len(group)
    require(0<count<=(GLB_LIMIT if suffix==".glb" else LIMIT),"EMPTY_OR_OVERSIZED_MESH")
    box = bounds(row["bounds"][i:i+3] for row in rows for i in (0,3))
    require(max(b-a for a,b in zip(box,box[3:]))>=1e-6,"MESH_TOO_SMALL")
    observed = dict(bounds_mm=box,dimensions_mm=[b-a for a,b in zip(box,box[3:])],
                    triangle_count=count,mesh_count=len(rows))
    return meshes,rows,observed


def bind_parts(parts,meshes,rows,generated):
    from mesh_observation import triangles
    from profile_design import identifier, part_spec
    from hashlib import sha256
    require(isinstance(parts,dict) and len(parts)<=512,"INVALID_PART_MAP")
    by_id = {row["id"]:row for row in rows}
    claimed = set()
    for key,part in parts.items():
        identifier(key)
        require(type(part) is dict and (generated or set(part)<={"meshes","material","role","process","features","material_id","finish"}),
                "INVALID_PART_METADATA")
        part_spec(part)
        for field in ("material_id","finish"):
            if field in part:
                from profile_design import label
                label(part[field])
        group = part["meshes"]
        require(type(group) is list and 1<=len(group)<=512,"INVALID_PART_MESHES")
        for mesh in group:
            require(mesh in meshes and mesh not in claimed,"UNKNOWN_OR_DUPLICATE_MESH")
            claimed.add(mesh)
            by_id[mesh].update(part=key,role=part["role"],material=part["material"])
        # Stable under reordering of exporter groups and triangles.
        faces = triangles({m:meshes[m] for m in group})
        digest = sha256()
        for face in sorted(faces):
            digest.update(face)
            digest.update(struct.pack("<I",faces[face]))
        part["mesh_sha256"] = digest.hexdigest()
    if generated:
        require(claimed==meshes.keys(),"INCOMPLETE_GENERATED_PART_MAP")


def preview(model,raw,unit,info,parts=None,generated=False,*,live=False):
    from review_view import I18N
    from mesh_observation import properties
    meshes,rows,observed = parse(model,raw,unit)
    if live:
        owners = {m:k for k,p in (parts or {}).items() for m in p["meshes"]}
        for row in rows:
            if row["id"] in owners:
                key = owners[row["id"]]
                row.update(part=key,role=parts[key]["role"],material=parts[key]["material"])
    elif parts is not None:
        bind_parts(parts,meshes,rows,generated)
    for row in rows:
        owner = (parts or {}).get(row.get("part"),{})
        for field in ("material_id","finish","drawing"):
            if field in owner:
                row[field] = owner[field]
        row.update(properties(meshes[row["id"]]))
    count,box = observed["triangle_count"],observed["bounds_mm"]
    data = scene(dict(info,members=rows,observed=observed),meshes)
    page = read(HERE/"open-view.html").replace(b"__LANGUAGE__",I18N)
    page = page.replace(b"__OBSERVE__",read(HERE/"mesh-observe.js"))
    page = page.replace(b"__APPEARANCE__",read(HERE/"appearance.js"))
    page = page.replace(b"__SCENE__",read(HERE/"mesh-scene.js"))
    return page.replace(b"__DATA__",encode(data).replace(b"<",b"\\u003c")),observed,thumbnail(meshes,box,count)
