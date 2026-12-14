"""Create a separate offline presentation from verified CAD meshes without changing any vertex or index."""
import hashlib
import json
import math
import random
import struct
import zlib
from functools import lru_cache
from i2p_domain.mesh_formats import parse_glb
from i2p_math.contracts import require


@lru_cache(maxsize=1)
def veneer():
    """Seamless synthetic veneer. All palette and texture data is illustrative."""
    def chunk(kind,data):
        return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
    width,height = 512,256
    texture = bytearray()
    rng = random.Random(29)
    fibres = [rng.uniform(-13,13) for _ in range(height)]
    sin,tau = math.sin,2*math.pi
    profile = [(sin(tau*i/width),sin(2*tau*i/width+.4),sin(5*tau*i/width)) for i in range(width)]
    for j in range(height):
        texture.append(0)
        y = tau*j/height
        for x,x2,x5 in profile:
            phase = y+.16*sin(2*y+x)+.05*x2+.018*x5
            rings = 16*phase+.8*sin(7*phase)+1.6*x
            fine = fibres[int(phase*height/tau)%height]
            tone = (235+fine-13*sin(4*phase+x2)-20*abs(sin(rings/2))**12
                    -6*sin(4*rings+x5)+rng.uniform(-4,4))
            texture.append(min(255,max(0,int(tone))))
    return (b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,0,0,0,0))
            +chunk(b"IDAT",zlib.compress(bytes(texture),6))+chunk(b"IEND",b""))


def linear(color):
    def channel(i):
        v = int(color[i:i+2],16)/255
        return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
    return [channel(i) for i in (1,3,5)]+[1]


def bind(ir,member,positions):
    """Classify OCCT surface primitives by their actual outer plane. Never paint the inside of a bore."""
    ap = ir["appearance"]
    if member.get("role")=="FITTING":
        dowel = member["profile"]["type"]=="DOWEL"
        kind = "dowel" if dowel else "hardware"
        return kind,ap["dowel"] if dowel else ap["scopes"]["hardware"],member["axis"],None
    key = member["instance"]
    part = ir["parts"][key]
    u,v,n = part["axes"]
    if member.get("role")=="EDGE":
        return key+".band",ap["faces"][key+".band"],u,n
    idx = "xyz".index(n)
    for suffix in ("min","max"):
        plane = member["origin_mm"][n]+(member["size_mm"][n] if suffix=="max" else 0)
        if all(abs(p[idx]*1000-plane)<.002 for p in positions):
            face = part["surfaces"][suffix]["id"]
            look = ap["faces"][face]
            return face,look,look["axis"],v if look["axis"]==u else u
    return "core",ap["core"],u,n


def motion_frames(ir):
    rows = []
    for check in ir["fabrication"]["motion_checks"]:
        t = check["transform"]
        row = dict(part=check["target"],kind=t["kind"],status=check["status"],
                   obstacles=check["obstructions"],method=check["metric"])
        if t["kind"]=="HINGE":
            row.update(pivot=[(x-ir["origin_mm"][k])/1000 for x,k in zip(t["pivot_mm"],"xyz")],
                       angle=t["angle_deg"])
        else:
            row.update(translation=[x/1000 for x in t["travel_mm"]])
        rows.append(row)
    return rows


def styled_glb(ir, geometry, raw):
    doc,source = parse_glb(raw,max_bytes=16*1024*1024)
    members = {m["id"]:m for m in geometry["members"]}
    require(set(members)=={n["name"] for n in doc["nodes"][1:]},"Appearance member mismatch")
    data = bytearray(source)
    def view(blob,**extra):
        data.extend(bytes((-len(data))%4))
        doc["bufferViews"].append(dict(buffer=0,byteLength=len(blob),byteOffset=len(data),**extra))
        data.extend(blob)
        return len(doc["bufferViews"])-1
    def append(values,kind,**extra):
        n = {"SCALAR":1,"VEC2":2,"VEC3":3,"VEC4":4}[kind]
        binary = struct.pack("<%df"%len(values),*values)
        accessor = dict(bufferView=view(binary,**({"target":34962} if kind=="VEC2" else {})),
                        componentType=5126,type=kind,count=len(values)//n,**extra)
        doc["accessors"].append(accessor)
        return len(doc["accessors"])-1
    doc["images"] = [dict(bufferView=view(veneer()),mimeType="image/png",name="Illustrative veneer")]
    doc["textures"] = [dict(source=0)]
    old_count = len(doc["accessors"])
    doc["materials"] = []
    materials,coverage = {},{}
    def assign(key,look):
        if key not in materials:
            pbr = dict(baseColorFactor=linear(look["color"]),roughnessFactor=look["roughness"],
                       metallicFactor=look["metalness"])
            if look["texture"]=="wood":
                pbr["baseColorTexture"] = dict(index=0)
            materials[key] = len(materials)
            doc["materials"].append(dict(name=key,pbrMetallicRoughness=pbr,extras=dict(finish=look["name"])))
        coverage[key] = coverage.get(key,0)+1
        return materials[key]
    by_part = {}
    for number,node in enumerate(doc["nodes"][1:],1):
        member = members[node["name"]]
        by_part.setdefault(member["instance"],[]).append(number)
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            attr = prim["attributes"]
            acc = doc["accessors"][attr["POSITION"]]
            buf = doc["bufferViews"][acc["bufferView"]]
            start = buf.get("byteOffset",0)+acc.get("byteOffset",0)
            points = [struct.unpack_from("<3f",source,start+i*buf.get("byteStride",12)) for i in range(acc["count"])]
            key,look,a,b = bind(ir,member,points)
            prim["material"] = assign(key,look)
            b = b or next(k for k in "xyz" if k!=a)
            dims = [("xyz".index(k),length) for k,length in zip((a,b),ir["appearance"]["repeat_mm"])]
            uv = [p[k]*1000/length for p in points for k,length in dims]
            attr["TEXCOORD_0"] = append(uv,"VEC2")
    require(ir["appearance"]["faces"].keys()<=coverage.keys(),"Missing visible finish plane")
    animations = []
    for frame in motion_frames(ir):
        if frame["status"]=="FAIL":
            continue
        part = frame["part"]
        indices = by_part[part]
        root = doc["nodes"][0]
        pivot = frame.get("pivot",[0,0,0])
        move = dict(name="Motion_"+part,children=indices,translation=pivot)
        node_id = len(doc["nodes"])
        doc["nodes"].append(move)
        root["children"] = [i for i in root["children"] if i not in indices]+[node_id]
        for i in indices:
            doc["nodes"][i]["translation"] = [-x for x in pivot]
        if frame["kind"]=="HINGE":
            angle = math.radians(frame["angle"])/2
            path = "rotation"
            output = append([0,0,0,1,0,0,math.sin(angle),math.cos(angle)],"VEC4")
        else:
            path = "translation"
            output = append([0,0,0]+frame["translation"],"VEC3")
        sampler = dict(input=append([0,1.5],"SCALAR",min=[0],max=[1.5]),output=output,interpolation="LINEAR")
        animations.append(dict(name="Travel_"+part,samplers=[sampler],
                               channels=[dict(sampler=0,target=dict(node=node_id,path=path))]))
    if animations:
        doc["animations"] = animations
    doc["asset"]["generator"] = "Image2Project appearance / OCCT geometry"
    doc["asset"]["extras"] = dict(appearance_sha256=ir["appearance"]["appearance_sha256"],
                                  authority="ILLUSTRATIVE",model_sha256=hashlib.sha256(raw).hexdigest())
    doc["buffers"][0]["byteLength"] = len(data)
    data.extend(bytes((-len(data))%4))
    header = json.dumps(doc,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()
    header += b" "*((-len(header))%4)
    require(len(header)<=2*1024*1024 and len(data)<=24*1024*1024,"Appearance presentation exceeds budget")
    result = (struct.pack("<4sIII4s",b"glTF",2,28+len(header)+len(data),len(header),b"JSON")+header+
              struct.pack("<I4s",len(data),b"BIN\0")+data)
    start = 28+len(header)
    require(result[start:start+len(source)]==source,"Changed source buffers")
    return result,dict(primitives=coverage,original_accessors=old_count,animations=len(animations),
                       source_bytes=len(source),**doc["asset"]["extras"])
