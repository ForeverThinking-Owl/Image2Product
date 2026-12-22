"""Read-only mesh observations in the exported coordinate frame, in millimetres."""
from collections import Counter
import math
import struct

from i2p_domain.mesh_geometry import cross, dot, sub
from library import require, read
from open_mesh import bounds, parse, MAX_BYTES


def number(x):
    require(type(x) in (int,float) and abs(x)<=1e9,"INVALID_OBSERVATION_NUMBER")
    return x


def vector(value):
    require(type(value) is list and len(value)==3,"EXPECTED_XYZ")
    return tuple(map(number,value))


def unit(direction):
    v = vector(direction)
    size = math.hypot(*v)
    require(size>1e-12,"ZERO_DIRECTION")
    return tuple(x/size for x in v)


def dimensions(box):
    return [b-a for a,b in zip(box,box[3:])]


def properties(group):
    # A paired oriented boundary is necessary for interpreting the signed integral.
    # Self-intersections and overlap between shells are not tested.
    edges = {}
    areas,volumes = [],[]
    origin = group[0][0]
    for a,b,c in group:
        normal = cross(sub(b,a),sub(c,a))
        areas.append(math.hypot(*normal)/2)
        volumes.append(dot(sub(a,origin),normal)/6)
        for p,q in ((a,b),(b,c),(c,a)):
            key = (p,q) if p<q else (q,p)
            edges[key] = edges.get(key,0)+(1 if p<q else 3)
    paired = all(areas) and all(n==4 for n in edges.values()) and len(edges)*2==3*len(group)
    volume = math.fsum(volumes) if paired else None
    centroid = None
    if volume:
        centroid = [origin[i]+math.fsum(v*sum(p[i]-origin[i] for p in tri)
                    for v,tri in zip(volumes,group))/(4*volume) for i in range(3)]
    return dict(centroid_mm=centroid,surface_mm2=math.fsum(areas),oriented_edges_paired=paired,
                signed_volume_mm3=volume)


def mass_properties(meshes):
    rows = [properties(tris) for tris in meshes.values()]
    if not rows or any(not r["centroid_mm"] for r in rows):
        return dict(status="UNVERIFIED",reason="OPEN_OR_DEGENERATE_MESH")
    volume = math.fsum(abs(r["signed_volume_mm3"]) for r in rows)
    return dict(status="UNIFORM_DENSITY_ESTIMATE",volume_mm3=volume,frame="exported XYZ mm",
                center_of_mass_mm=[math.fsum(abs(r["signed_volume_mm3"])*r["centroid_mm"][i]
                                   for r in rows)/volume for i in range(3)],
                limitations="Paired oriented edges only. Assumes consistent solids, no overlap or missing mass.")


def floor_bodies(meshes,parts,targets,binding):
    require(set(binding)=={"groups","support_basis","uncertainty_mm"} and
            type(binding["support_basis"]) is str and binding["support_basis"].strip()
            and number(binding["uncertainty_mm"])>=0,"DECLARE_SUPPORT_BASIS_AND_UNCERTAINTY")
    groups = binding["groups"]
    require(type(groups) is list and 1<=len(groups)<=64,"DECLARE_DENSITY_GROUPS")
    used = set()
    bodies = []
    for group in groups:
        require(set(group)=={"id","targets","density_kg_m3","source"} and type(group["source"]) is str
                and group["source"].strip() and number(group["density_kg_m3"])>0 and
                type(group["targets"]) is list and group["targets"],"DECLARE_DENSITY_AND_SOURCE")
        selected = {}
        for key in group["targets"]:
            require(key in targets or "model" in targets,"UNBOUND_BODY_TARGET")
            for m in (meshes if key=="model" else parts.get(key,{}).get("meshes",[key])):
                require(m in meshes and m not in used,"MISSING_OR_DUPLICATE_MASS")
                used.add(m)
                selected[m] = meshes[m]
        info = mass_properties(selected)
        require("volume_mm3" in info,"UNVERIFIED_MASS_GEOMETRY")
        mass = info["volume_mm3"]*group["density_kg_m3"]/1e9
        bodies.append(dict(id=group["id"],mass_kg=f"{mass:.9f}",
                           center_of_mass_mm=[f"{x:.9f}" for x in info["center_of_mass_mm"]]))
    require(used==meshes.keys(),"INCOMPLETE_BODY_BINDING")
    return bodies


def anchor(meshes,ref):
    require(type(ref) is dict and set(ref)<={"mesh","triangle","weights","revision_sha256"},"INVALID_PICK")
    key,index = ref.get("mesh"),ref.get("triangle")
    require(key in meshes and type(index) is int and 0<=index<len(meshes[key]),"INVALID_TRIANGLE")
    weights = vector(ref.get("weights",[1/3]*3))
    require(min(weights)>=0 and abs(sum(weights)-1)<1e-8,"INVALID_BARYCENTRIC_WEIGHTS")
    triangle = meshes[key][index]
    a,b,c = triangle
    normal = cross(sub(b,a),sub(c,a))
    size = math.hypot(*normal)
    require(size>0,"DEGENERATE_TRIANGLE")
    return dict(mesh=key,triangle=index,weights=weights,vertices_mm=triangle,
                point_mm=[dot(axis,weights) for axis in zip(*triangle)],
                area_mm2=size/2,normal=[x/size for x in normal])


def measure(meshes,picks):
    require(type(picks) is list and 1<=len(picks)<=3,"SELECT_ONE_TO_THREE_POINTS")
    hits = [anchor(meshes,p) for p in picks]
    result = dict(points=hits)
    if len(hits)>1:
        a,b = [hit["point_mm"] for hit in hits[:2]]
        result.update(distance_mm=math.dist(a,b),delta_mm=sub(b,a))
        if len(hits)==3:
            u,v = sub(a,b),sub(hits[2]["point_mm"],b)
            require(math.hypot(*u)>1e-9 and math.hypot(*v)>1e-9,"UNDEFINED_ANGLE")
            result["angle_deg"] = math.degrees(math.atan2(math.hypot(*cross(u,v)),dot(u,v)))
    return result


def ray(meshes,origin,direction):
    start,axis = vector(origin),unit(direction)
    hits = []
    for key,group in meshes.items():
        for i,(a,b,c) in enumerate(group):
            e,f = sub(b,a),sub(c,a)
            p = cross(axis,f)
            det = dot(e,p)
            if abs(det)<=1e-12*math.hypot(*e)*math.hypot(*f):
                continue
            s = sub(start,a)
            q = cross(s,e)
            u,v,t = dot(s,p)/det,dot(axis,q)/det,dot(f,q)/det
            if min(u,v,1-u-v)>=-1e-9 and t>=0:
                hits.append((t,key,i,[max(x,0) for x in (1-u-v,u,v)]))
    points,previous = [],{}
    for t,key,i,weights in sorted(hits):
        if t-previous.get(key,-math.inf)<1e-7:
            continue
        previous[key] = t
        if len(points)<32:
            ref = dict(mesh=key,triangle=i,weights=[x/sum(weights) for x in weights])
            points.append(dict(distance_mm=t,point_mm=anchor(meshes,ref)["point_mm"],pick=ref))
        else:
            return dict(hits=points,truncated=True)
    return dict(hits=points,truncated=False)


def section(meshes,normal,offset):
    axis,d = unit(normal),number(offset)
    segments,coplanar = {},0
    for key,group in meshes.items():
        for i,face in enumerate(group):
            dist = [dot(axis,p)-d for p in face]
            dist = [0 if abs(x)<1e-8 else x for x in dist]
            if not any(dist):
                coplanar += 1
                continue
            points = []
            for j,p in enumerate(face):
                a,b = dist[j],dist[j-1]
                if not a:
                    points.append(p)
                elif a*b<0:
                    points.append(tuple(x+(y-x)*a/(a-b) for x,y in zip(p,face[j-1])))
            if len(points)==2:
                pair = tuple(sorted(tuple(round(x,8) for x in p) for p in points))
                if pair[0]!=pair[1]:
                    segments.setdefault((key,pair),i)
    box = bounds(p for _,pair in segments for p in pair) if segments else None
    return dict(normal=axis,offset_mm=d,segment_count=len(segments),coplanar_faces_excluded=coplanar,
                bounds_mm=box,dimensions_mm=dimensions(box) if box else None,
                line_length_mm=math.fsum(math.dist(*pair) for _,pair in segments),
                sample=[dict(mesh=k,triangle=segments[k,pair],endpoints_mm=pair)
                        for k,pair in list(segments)[:24]])


def triangles(meshes):
    # Compare in the same coordinate frame, ignoring face order and winding.
    return Counter(struct.pack("<9d",*(x or 0 for p in sorted(face) for x in p))
                   for group in meshes.values() for face in group)


def compare(base,current):
    before,after = base[2],current[2]
    old,new = triangles(base[0]),triangles(current[0])
    def delta(field):
        return sub(after[field],before[field])
    def changed(diff):
        if not diff:
            return None
        return bounds(point for face in diff for point in struct.iter_unpack("<3d",face))
    added,removed = new-old,old-new
    return dict(base=before,current=after,dimensions_delta_mm=delta("dimensions_mm"),
                bounds_delta_mm=delta("bounds_mm"),added_triangles=sum(added.values()),
                added_bounds_mm=changed(added),removed_bounds_mm=changed(removed),
                removed_triangles=sum(removed.values()),same_triangle_geometry=old==new,
                method="Exact triangle coordinates, common frame, ignores grouping and winding. Retessellation can count as a change.")


def snapshot(saved,row):
    from open_design import relative
    path = saved/"outputs"
    pin = row["files"]["outputs/"+row["model"]]
    raw = read(path.joinpath(*relative(row["model"])),pin,limit=MAX_BYTES)
    return parse(row["model"],raw,row["unit"])


def query(current,spec,base=None):
    meshes,rows,observed = current
    op = spec.get("operation")
    allowed = {"summary":set(),"measure":{"picks"},"ray":{"mesh","origin_mm","direction"},
               "section":{"mesh","normal","offset_mm"},"compare":{"base_revision"}}
    require(op in allowed and set(spec)<=allowed[op]|{"operation","revision"},"INVALID_OBSERVATION")
    if op=="summary":
        return dict(observed=observed,meshes=[dict(id=r["id"],triangles=r["triangles"],bounds_mm=r["bounds"],
                    dimensions_mm=dimensions(r["bounds"]),**properties(meshes[r["id"]])) for r in rows])
    if op=="compare":
        require(base is not None,"BASE_REVISION_REQUIRED")
        return compare(base,current)
    if op=="measure":
        return measure(meshes,spec.get("picks"))
    if "mesh" in spec:
        key = spec["mesh"]
        require(key in meshes,"UNKNOWN_MESH")
        meshes = {key:meshes[key]}
    if op=="ray":
        return ray(meshes,spec.get("origin_mm"),spec.get("direction"))
    return section(meshes,spec.get("normal"),spec.get("offset_mm"))
