"""Axis-aligned spatial calculations and nominal contact analysis."""
import math
import re
from ..contracts import exact, finite, require

AXES=("x","y","z")

def orthographic_box(inputs):
    origin,size=inputs["origin_mm"],inputs["size_mm"]
    exact(origin,AXES,"origin");exact(size,AXES,"size")
    o={k:finite(origin[k],k,-100000,100000) for k in AXES}
    s={k:finite(size[k],k,1e-6,100000) for k in AXES}
    face=lambda u,v:{"u_mm":o[u],"v_mm":o[v],"width_mm":s[u],"height_mm":s[v]}
    return {"front":face("x","z"),"right":face("y","z"),"top":face("x","y"),
            "authority":"CALCULATED","note":"Axis-aligned orthographic projected bounds, not hidden-line removal or a released drawing."}

def contact_rectangles(inputs):
    parts=inputs["parts"]
    require(isinstance(parts,list) and 1<=len(parts)<=512,"invalid part array")
    seen=set();boxes=[]
    for p in parts:
        require(isinstance(p,dict) and all(k in p for k in ("id","origin_mm","size_mm")),"part: missing required fields")
        ident=p["id"]
        require(isinstance(ident,str) and re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{0,79}",ident) and not ident.endswith(("."," ")),"part id: invalid identifier")
        require(ident not in seen,"duplicate part id");seen.add(ident)
        exact(p["origin_mm"],AXES,"origin");exact(p["size_mm"],AXES,"size")
        o=[finite(p["origin_mm"][k],k,-100000,100000) for k in AXES]
        s=[finite(p["size_mm"][k],k,1e-6,100000) for k in AXES]
        boxes.append((o,s))
    contacts=[];eps=1e-7
    for i,(ao,az) in enumerate(boxes):
        for j in range(i+1,len(boxes)):
            bo,bz=boxes[j];lo=[];hi=[];length=[]
            for k in range(3):
                a=max(ao[k],bo[k]);b=min(ao[k]+az[k],bo[k]+bz[k])
                lo.append(a);hi.append(b);length.append(b-a)
            if all(v>eps for v in length):
                raise ValueError("interfering parts "+parts[i]["id"]+" / "+parts[j]["id"])
            flat=[k for k,v in enumerate(length) if abs(v)<=eps]
            opened=[k for k,v in enumerate(length) if v>eps]
            if len(flat)==1 and len(opened)==2:
                axis=flat[0]
                contacts.append({"from":parts[i]["id"],"to":parts[j]["id"],"normal_axis":AXES[axis],
                    "coordinate_mm":(lo[axis]+hi[axis])/2,"area_mm2":length[opened[0]]*length[opened[1]],
                    "face_bounds":[{"axis":AXES[k],"min_mm":lo[k],"max_mm":hi[k]} for k in opened]})
    return {"contacts":contacts,"authority":"CALCULATED",
            "note":"Nominal contact surfaces only. No fastener design, physical contact or load rating is established."}
