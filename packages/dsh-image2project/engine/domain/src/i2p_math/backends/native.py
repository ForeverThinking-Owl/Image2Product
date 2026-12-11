"""Python-owned native codecs and trusted C++ process boundary."""
import hashlib,json,math,os,subprocess,tempfile
from pathlib import Path
from ..contracts import finite,finite_tree,require
from ..registry import NATIVE_VERSION,lookup
from . import standard
from ..manufacturing.guillotine import validate_stock,validate_pieces,verify_guillotine,MAX_NODES,SCOPE,NOTE
from ..industries.furniture.cabinet import cabinet_from_native,native_preflight_values,native_preflight_result
from ..geometry.projective import image_size,point

MAX_OUTPUT=32*1024*1024;MAX_VALUES=1000000;AXES=("x","y","z")

def resolve_kernel():
    explicit=os.environ.get("I2P_NATIVE_KERNEL")
    if explicit:
        f=Path(explicit);require(f.is_absolute() and f.is_file(),"I2P_NATIVE_KERNEL must be an operator-selected absolute executable path");return f
    here=Path(__file__).resolve()
    if len(here.parents)<6 or here.parents[3].name!="domain" or here.parents[4].name!="engine":return None
    root=here.parents[5];binary="i2p-native.exe" if os.name=="nt" else "i2p-native"
    candidates=[root/"native/bin"/binary,root.parent.parent/"build/native"/binary,root.parent.parent/"build/native/Release"/binary]
    return next((p for p in candidates if p.is_file()),None)

def file_sha256(file):
    h=hashlib.sha256()
    with file.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()

def _invoke(file,args,data=None,limit=MAX_OUTPUT):
    with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
        proc=subprocess.run([str(file)]+args,input=data if data is not None else b"",stdout=out,stderr=err,
                            timeout=15,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        out.seek(0);raw=out.read(limit+1);require(len(raw)<=limit,"native response exceeds size limit")
        if proc.returncode:
            err.seek(0);msg=err.read(500).decode("utf-8","replace").strip()
            raise ValueError("native calculation failed: "+(msg or str(proc.returncode)))
        return raw

def _tokens(values):
    require(isinstance(values,list) and len(values)<=MAX_VALUES,"invalid native numeric array")
    return [repr(finite(v,"native argument")) for v in values]

def _run(file,op,values=None,data=None):
    digest=file_sha256(file)
    version=_invoke(file,["--version"],limit=1024).decode("ascii").strip()
    require(version==NATIVE_VERSION,"native kernel version mismatch: expected "+NATIVE_VERSION)
    tokens=_tokens(values or [])
    if data is not None:raw=_invoke(file,[op],data)
    else:
        require(len(tokens)<=512,"native argument count exceeds limit");raw=_invoke(file,[op]+tokens)
    result=json.loads(raw.decode("utf-8"));require(isinstance(result,dict),"invalid native response");finite_tree(result)
    require(file_sha256(file)==digest,"native kernel changed during execution")
    return result,{"kind":"native_cpp","version":version,"binary_sha256":digest}

def _parts_values(inputs):
    parts=inputs["parts"];require(isinstance(parts,list) and 1<=len(parts)<=512,"invalid part array")
    values=[len(parts)];ids=set()
    for p in parts:
        ident=p["id"];require(isinstance(ident,str) and 1<=len(ident)<=80 and all(c.isalnum() or c in "_-." for c in ident) and not ident.endswith(("."," ")),"part id: invalid identifier")
        require(ident not in ids,"duplicate part id");ids.add(ident)
        o,s=p["origin_mm"],p["size_mm"];require(set(o)==set(AXES) and set(s)==set(AXES),"Cartesian coordinates: fields must match contract")
        values += [finite(o[k],k,-100000,100000) for k in AXES]+[finite(s[k],k,1e-6,100000) for k in AXES]
    return values

def _decode_contacts(raw,inputs):
    rows=raw.get("contacts");require(isinstance(rows,list),"invalid native contact response");contacts=[]
    for row in rows:
        require(isinstance(row,list) and len(row)==11 and all(type(v) in (int,float) and math.isfinite(v) for v in row),"invalid native contact row")
        i,j,axis,coordinate,area,u,ulo,uhi,v,vlo,vhi=row
        require(type(i) is int and type(j) is int and 0<=i<j<len(inputs["parts"]) and all(type(k) is int and 0<=k<3 for k in (axis,u,v)) and len({axis,u,v})==3 and area>0,"invalid native contact indices")
        contacts.append({"from":inputs["parts"][i]["id"],"to":inputs["parts"][j]["id"],"normal_axis":AXES[axis],
            "coordinate_mm":coordinate,"area_mm2":area,"face_bounds":[{"axis":AXES[u],"min_mm":ulo,"max_mm":uhi},{"axis":AXES[v],"min_mm":vlo,"max_mm":vhi}]})
    return {"contacts":contacts,"authority":"CALCULATED","note":"Nominal contact surfaces only. No fastener design, physical contact or load rating is established."}

def _rectify_values(inputs):
    w,h=image_size(inputs["image_width_px"],inputs["image_height_px"]);q=inputs["quad_px"];pts=inputs["points_px"]
    require(isinstance(q,list) and len(q)==4 and isinstance(pts,list) and len(pts)<=1024,"invalid quadrilateral or point array")
    values=[w,h]
    for p in q:values+=point(p,w,h)
    values.append(len(pts))
    for p in pts:values+=point(p,w,h)
    return values

def _decode_rectification(raw,inputs):
    pts=raw.get("rectified_uv");m=raw.get("unit_to_image_matrix");e=raw.get("corner_mapping_error_px")
    require(isinstance(pts,list) and len(pts)==len(inputs["points_px"]) and all(isinstance(p,list) and len(p)==2 and all(type(x) in (int,float) and math.isfinite(x) for x in p) for p in pts)
        and isinstance(m,list) and len(m)==9 and all(type(x) in (int,float) and math.isfinite(x) for x in m) and type(e) in (int,float) and math.isfinite(e) and e>=0,"invalid native rectification response")
    return {"rectified_uv":pts,"unit_to_image_matrix":m,"corner_mapping_error_px":e,"authority":"PROJECTIVE_COORDINATES_ONLY",
            "note":"Maps an annotated plane to unit coordinates. Four-corner residual is a numerical check, not measurement accuracy. No metric aspect or physical scale is implied."}

def _stock_values(inputs):
    s,p=inputs["stock"],inputs["pieces"];validate_stock(s);validate_pieces(p,s)
    order=sorted(range(len(p)),key=lambda i:(p[i]["id"].casefold(),0 if p[i]["id"].islower() else 1,p[i]["id"]))
    ranks={i:n for n,i in enumerate(order)};t=s["trim_mm"]
    values=[s["u_mm"],s["v_mm"],s["kerf_mm"],t["uMin"],t["uMax"],t["vMin"],t["vMax"],s["max_sheets"],len(p)]
    for i,x in enumerate(p):values += [x["u_mm"],x["v_mm"],int(x["allow_rotate"]),ranks[i]]
    return values

def _verify_values(inputs):
    checked=verify_guillotine(inputs)
    require(checked["ok"],checked.get("error","invalid cut tree"))
    values=_stock_values(inputs);s,p,trees=inputs["stock"],inputs["pieces"],inputs["sheets"]
    require(isinstance(trees,list) and 1<=len(trees)<=s["max_sheets"],"invalid sheet count")
    ids={x["id"]:i for i,x in enumerate(p)};seen=set();values.append(len(trees))
    def walk(n,rows,depth):
        require(isinstance(n,dict) and id(n) not in seen and len(seen)<MAX_NODES and depth<=1024,"invalid or oversized cut tree")
        seen.add(id(n));r=[finite(n[k],"cut rectangle") for k in ("x","y","w","h")];kind=n.get("kind")
        if kind=="free":rows.append(r+[0,0,0,0]);return
        if kind=="piece":
            ident=n.get("piece_id");require(ident in ids and type(n.get("rotated")) is bool,"invalid piece id or rotation")
            rows.append(r+[1,ids[ident],int(n["rotated"]),0]);return
        require(kind=="cut" and n.get("axis") in ("u","v") and isinstance(n.get("children"),list) and len(n["children"])==2,"invalid cut")
        rows.append(r+[2,0 if n["axis"]=="u" else 1,finite(n["offset_mm"],"cut offset"),finite(n["kerf_mm"],"cut kerf")])
        walk(n["children"][0],rows,depth+1);walk(n["children"][1],rows,depth+1)
    for sheet in trees:
        require(isinstance(sheet,dict) and type(sheet.get("sheet_id")) is int,"invalid sheet id")
        rows=[];walk(sheet.get("tree"),rows,0);values += [len(rows)]+[v for row in rows for v in row]
    return values

def _verify_report(r):
    require(r.get("ok") is True and all(type(r.get(k)) is int and r[k]>=0 for k in ("sheets","pieces","cut_count")) and
        all(type(r.get(k)) in (int,float) and math.isfinite(r[k]) and r[k]>=0 for k in ("part_area_mm2","kerf_area_mm2","free_area_mm2","trim_area_mm2","utilization")) and r["utilization"]<=1+1e-7,
        "invalid native nesting report")
    return dict(r,scope=SCOPE)

def _decode_plan(raw,inputs):
    all_rows=raw.get("sheets");require(isinstance(all_rows,list) and 1<=len(all_rows)<=inputs["stock"]["max_sheets"],"invalid native sheet count")
    visited=0;sheets=[]
    for i,rows in enumerate(all_rows):
        require(isinstance(rows,list) and rows,"invalid native cut tree");cursor=0
        def walk(depth):
            nonlocal cursor,visited
            require(cursor<len(rows),"truncated native cut tree")
            row=rows[cursor];cursor+=1;visited+=1
            require(visited<=MAX_NODES and depth<=1024 and isinstance(row,list) and len(row)==8 and all(type(v) in (int,float) and math.isfinite(v) for v in row),"invalid native cut node")
            x,y,w,h,kind,key,value,kerf=row;r={"x":x,"y":y,"w":w,"h":h}
            if kind==0:return dict(r,kind="free")
            if kind==1:
                require(type(key) is int and 0<=key<len(inputs["pieces"]) and value in (0,1),"invalid native piece")
                return dict(r,kind="piece",piece_id=inputs["pieces"][key]["id"],rotated=value==1)
            require(kind==2 and key in (0,1),"invalid native cut")
            return dict(r,kind="cut",axis="u" if key==0 else "v",offset_mm=value,kerf_mm=kerf,children=[walk(depth+1),walk(depth+1)])
        tree=walk(0);require(cursor==len(rows),"trailing native cut nodes");sheets.append({"sheet_id":i+1,"tree":tree})
    report=_verify_report(raw.get("report",{}));require(report["sheets"]==len(sheets) and report["pieces"]==len(inputs["pieces"]),"native inventory mismatch")
    independent=verify_guillotine({"stock":inputs["stock"],"pieces":inputs["pieces"],"sheets":sheets})
    require(independent["ok"],"Python cut-tree verification failed: "+independent.get("error","unknown"))
    for key in ("cut_count","part_area_mm2","kerf_area_mm2","free_area_mm2","trim_area_mm2","utilization"):
        a,b=report[key],independent[key]
        require(abs(a-b)<=1e-7*max(1,abs(b)),"native/Python cutting report mismatch: "+key)
    return {"schema_version":"i2p-guillotine/1.0","stock":inputs["stock"],"pieces":inputs["pieces"],"sheets":sheets,
            "report":report,"authority":"ENGINEERING_DRAFT","production_release":"NONE",
            "note":"Deterministic greedy full-length cuts inside trimmed stock; no optimality guarantee, saw handling/sequence, clamping, safety or machine execution validation."}

def _encode(algorithm,inputs):
    simple={"geometry.planar_ratio","geometry.shape_ratio_scale","geometry.even_openings","geometry.centered_row","geometry.orthographic_box",
            "manufacturing.panel_blank","manufacturing.panel_metrics","engineering.shelf_beam","linear.solve_dense","geometry.vector3_metrics"}
    if algorithm in simple:return standard.prepare(algorithm,inputs),None
    if algorithm=="geometry.face_contacts":return None,(" ".join(map(repr,_parts_values(inputs)))+"\n").encode("ascii")
    if algorithm=="vision.rectify_plane":return None,(" ".join(map(repr,_rectify_values(inputs)))+"\n").encode("ascii")
    if algorithm=="manufacturing.guillotine_plan":return None,(" ".join(map(repr,_stock_values(inputs)))+"\n").encode("ascii")
    if algorithm=="manufacturing.guillotine_verify":return None,(" ".join(map(repr,_verify_values(inputs)))+"\n").encode("ascii")
    if algorithm=="furniture.open_cabinet":
        return [finite(inputs[k],k) for k in ("width_mm","height_mm","depth_mm","panel_mm","back_mm","shelf_count")],None
    if algorithm=="furniture.open_cabinet_preflight":
        from ..registry import cabinet_fields
        return native_preflight_values(inputs["parameters"],cabinet_fields),None
    raise ValueError("algorithm has no native input codec: "+algorithm)

def _decode(algorithm,raw,inputs):
    simple={"geometry.planar_ratio","geometry.shape_ratio_scale","geometry.even_openings","geometry.centered_row","geometry.orthographic_box",
            "manufacturing.panel_blank","manufacturing.panel_metrics","engineering.shelf_beam","linear.solve_dense","geometry.vector3_metrics"}
    if algorithm in simple:return standard.decorate(algorithm,raw,inputs)
    if algorithm=="geometry.face_contacts":return _decode_contacts(raw,inputs)
    if algorithm=="vision.rectify_plane":return _decode_rectification(raw,inputs)
    if algorithm=="manufacturing.guillotine_plan":return _decode_plan(raw,inputs)
    if algorithm=="manufacturing.guillotine_verify":return _verify_report(raw)
    if algorithm=="furniture.open_cabinet":return cabinet_from_native(inputs,raw)
    if algorithm=="furniture.open_cabinet_preflight":
        from ..registry import cabinet_fields
        return native_preflight_result(inputs["parameters"],raw,cabinet_fields)
    raise ValueError("algorithm has no native output codec: "+algorithm)

def execute(algorithm,inputs,executable):
    spec=lookup(algorithm);op,transport=spec["native_operation"],spec["native_transport"]
    require(op is not None and transport in ("stdin","argv"),"algorithm has no native backend")
    values,data=_encode(algorithm,inputs)
    raw,backend=_run(executable,op,values=values,data=data)
    return {"result":_decode(algorithm,raw,inputs),"execution_backend":backend}

def raw_execute(op,values,executable):
    return _run(executable,op,values=values)

def native_check(algorithm,values,executable):
    require(algorithm=="furniture.open_cabinet","unsupported independent native check")
    raw,backend=raw_execute("open-cabinet",values,executable)
    return {"result":raw,"execution_backend":backend}
