"""Greedy guillotine planning and independent cutting-tree verification."""
import math
import re
from ..contracts import exact,finite,require
EPS=1e-7;MAX_NODES=8192
SCOPE="recursive geometry, exact piece inventory, material, orientation, kerf and area balance only"
NOTE="Deterministic greedy full-length cuts inside trimmed stock; no optimality guarantee, saw handling/sequence, clamping, safety or machine execution validation."

def _id(v,label):
    require(isinstance(v,str) and re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{0,79}",v) and not v.endswith(("."," ")),label+": invalid identifier")
    return v

def validate_stock(s):
    exact(s,("material_id","thickness_mm","u_mm","v_mm","kerf_mm","trim_mm","max_sheets"),"stock")
    _id(s["material_id"],"material_id")
    for k in ("thickness_mm","u_mm","v_mm"):finite(s[k],k,1e-6,100000)
    finite(s["kerf_mm"],"kerf_mm",0,100)
    t=exact(s["trim_mm"],("uMin","uMax","vMin","vMax"),"trim")
    for k,v in t.items():finite(v,k,0,10000)
    require(type(s["max_sheets"]) is int and 1<=s["max_sheets"]<=1000,"max_sheets invalid")
    w=s["u_mm"]-t["uMin"]-t["uMax"];h=s["v_mm"]-t["vMin"]-t["vMax"]
    require(w>0 and h>0,"trim consumes stock")
    return {"x":t["uMin"],"y":t["vMin"],"w":w,"h":h}

def validate_pieces(pieces,stock):
    require(isinstance(pieces,list) and 1<=len(pieces)<=512,"piece count outside 1..512")
    ids=set()
    for p in pieces:
        exact(p,("id","u_mm","v_mm","thickness_mm","material_id","allow_rotate"),"piece")
        _id(p["id"],"piece id");require(p["id"] not in ids,"duplicate piece "+p["id"]);ids.add(p["id"])
        finite(p["u_mm"],"piece.u_mm",1e-6,100000);finite(p["v_mm"],"piece.v_mm",1e-6,100000)
        require(p["material_id"]==stock["material_id"] and p["thickness_mm"]==stock["thickness_mm"],"material/thickness mismatch")
        require(type(p["allow_rotate"]) is bool,"allow_rotate requires explicit boolean")

def _near(a,b):
    return type(a) in (int,float) and math.isfinite(a) and abs(a-b)<=EPS*max(1,abs(b))

def verify_guillotine(inputs):
    try:
        stock,pieces,sheets=inputs["stock"],inputs["pieces"],inputs["sheets"]
        rect=validate_stock(stock);validate_pieces(pieces,stock)
        require(isinstance(sheets,list) and 1<=len(sheets)<=stock["max_sheets"],"invalid sheet count")
        expected={p["id"]:p for p in pieces};found=set();sheet_ids=set();visited=set()
        part=free=kerf_area=0.0;cuts=0
        def walk(n,r,depth=0):
            nonlocal part,free,kerf_area,cuts
            require(depth<=1024 and isinstance(n,dict) and id(n) not in visited and len(visited)<MAX_NODES,"invalid or oversized cut tree")
            visited.add(id(n))
            for k in ("x","y","w","h"):require(_near(n.get(k),r[k]),"rectangle mismatch "+k)
            require(r["w"]>0 and r["h"]>0,"nonpositive rectangle")
            if n.get("kind")=="free":free+=r["w"]*r["h"];return
            if n.get("kind")=="piece":
                ident=n.get("piece_id");p=expected.get(ident);rot=n.get("rotated")
                require(p is not None and ident not in found and type(rot) is bool and (not rot or p["allow_rotate"]),"invalid piece id or rotation")
                require(_near(r["w"],p["v_mm"] if rot else p["u_mm"]) and _near(r["h"],p["u_mm"] if rot else p["v_mm"]),"piece dimension mismatch")
                found.add(ident);part+=r["w"]*r["h"];return
            require(n.get("kind")=="cut" and n.get("axis") in ("u","v") and _near(n.get("kerf_mm"),stock["kerf_mm"]) and isinstance(n.get("children"),list) and len(n["children"])==2,"invalid cut")
            vertical=n["axis"]=="u";total=r["w"] if vertical else r["h"];offset=n.get("offset_mm");k=stock["kerf_mm"]
            require(type(offset) in (int,float) and math.isfinite(offset) and offset>0 and total-offset-k>0,"invalid split")
            cuts+=1;kerf_area+=k*(r["h"] if vertical else r["w"])
            if vertical:
                walk(n["children"][0],dict(r,w=offset),depth+1)
                walk(n["children"][1],dict(r,x=r["x"]+offset+k,w=r["w"]-offset-k),depth+1)
            else:
                walk(n["children"][0],dict(r,h=offset),depth+1)
                walk(n["children"][1],dict(r,y=r["y"]+offset+k,h=r["h"]-offset-k),depth+1)
        for s in sheets:
            require(isinstance(s,dict) and type(s.get("sheet_id")) is int and s["sheet_id"] not in sheet_ids,"invalid sheet id")
            sheet_ids.add(s["sheet_id"]);walk(s.get("tree"),rect)
        require(len(found)==len(pieces),"missing piece")
        usable=len(sheets)*rect["w"]*rect["h"];total=len(sheets)*stock["u_mm"]*stock["v_mm"]
        require(_near(part+free+kerf_area,usable),"area conservation failed")
        return {"ok":True,"sheets":len(sheets),"pieces":len(found),"cut_count":cuts,"part_area_mm2":part,
                "kerf_area_mm2":kerf_area,"free_area_mm2":free,"trim_area_mm2":total-usable,
                "utilization":part/total,"scope":SCOPE}
    except (ValueError,TypeError,KeyError,RecursionError) as e:return {"ok":False,"error":str(e)}

def _locale_key(s):return (s.casefold(),0 if s.islower() else 1,s)

def guillotine_plan(inputs):
    stock,pieces=inputs["stock"],inputs["pieces"];root=validate_stock(stock);validate_pieces(pieces,stock);k=stock["kerf_mm"];sheets=[]
    def leaf(r):return dict(r,kind="free")
    def split(n,axis,at,first,second):
        if abs((n["w"] if axis=="u" else n["h"])-at)<=EPS:return first
        return dict(n,kind="cut",axis=axis,offset_mm=at,kerf_mm=k,children=[first,second])
    def place(n,p,w,h,rot):
        piece={"x":n["x"],"y":n["y"],"w":w,"h":h,"kind":"piece","piece_id":p["id"],"rotated":rot};left=piece
        if n["h"]-h>EPS:
            left=split({"x":n["x"],"y":n["y"],"w":w,"h":n["h"]},"v",h,piece,
                       leaf({"x":n["x"],"y":n["y"]+h+k,"w":w,"h":n["h"]-h-k}))
        if n["w"]-w>EPS:
            return split(n,"u",w,left,leaf({"x":n["x"]+w+k,"y":n["y"],"w":n["w"]-w-k,"h":n["h"]}))
        return left
    def candidates(n,p,sheet,parent,index,out):
        if n["kind"]=="cut":
            for i,c in enumerate(n["children"]):candidates(c,p,sheet,n,i,out)
            return
        if n["kind"]!="free":return
        for rot in ([False,True] if p["allow_rotate"] and p["u_mm"]!=p["v_mm"] else [False]):
            w=p["v_mm"] if rot else p["u_mm"];h=p["u_mm"] if rot else p["v_mm"]
            fit=lambda avail,need:abs(avail-need)<=EPS or avail-need>=k+EPS
            if w<=n["w"]+EPS and h<=n["h"]+EPS and fit(n["w"],w) and fit(n["h"],h):
                out.append({"sheet":sheet,"parent":parent,"index":index,"node":n,"w":w,"h":h,"rotated":rot,"score":n["w"]*n["h"]-w*h})
    for p in sorted(pieces,key=lambda p:(-p["u_mm"]*p["v_mm"],_locale_key(p["id"]))):
        opts=[]
        for s in sheets:candidates(s["tree"],p,s,None,0,opts)
        if not opts:
            if len(sheets)>=stock["max_sheets"]:raise ValueError("stock limit: "+p["id"])
            s={"sheet_id":len(sheets)+1,"tree":leaf(root)};candidates(s["tree"],p,s,None,0,opts)
            if not opts:raise ValueError("piece cannot fit stock with declared kerf/orientation: "+p["id"])
            sheets.append(s)
        opts.sort(key=lambda a:(a["score"],a["sheet"]["sheet_id"],a["node"]["y"],a["node"]["x"],a["rotated"]))
        best=opts[0];node=place(best["node"],p,best["w"],best["h"],best["rotated"])
        if best["parent"] is not None:best["parent"]["children"][best["index"]]=node
        else:best["sheet"]["tree"]=node
    report=verify_guillotine({"stock":stock,"pieces":pieces,"sheets":sheets})
    if not report["ok"]:raise ValueError("invalid cut plan: "+report["error"])
    return {"schema_version":"i2p-guillotine/1.0","stock":stock,"pieces":pieces,"sheets":sheets,
            "report":report,"authority":"ENGINEERING_DRAFT","production_release":"NONE","note":NOTE}
