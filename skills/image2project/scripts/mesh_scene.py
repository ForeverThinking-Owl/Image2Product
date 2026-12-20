"""Common static mesh buffer for engineering and open previews."""
from base64 import b64encode
from math import hypot
from struct import pack
from i2p_domain.mesh_geometry import sub, cross


def scene(report,meshes):
    raw = bytearray()
    palette = [[.79,.53,.32],[.68,.39,.21],[.85,.66,.45],[.48,.32,.22]]
    members = []
    for i,row in enumerate(report["members"]):
        triangles = meshes[row["id"]]
        tint = [c/255 for c in bytes.fromhex(row["color"][1:])] if row.get("color") else palette[i%len(palette)]
        members.append(dict(row,start=len(raw)//24,tint=tint))
        for a,b,c in triangles:
            normal = cross(sub(b,a),sub(c,a))
            length = hypot(*normal) or 1
            n = [x/length for x in normal]
            for p in (a,b,c):
                raw.extend(pack("<6f",*p,*n))
    return dict(report,members=members,mesh=b64encode(raw).decode())
