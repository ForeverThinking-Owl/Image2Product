"""A3 panel review sheets. One paper-space display list drives both SVG and PDF."""
from html import escape
from math import cos, sin, pi, hypot
from i2p_math.precision import format_number
from .project_drawings import TOLERANCES, UVN

INK = "#17363d"
TEAL = "#007465"
MUTED = "#506a72"
LINE = "#c5d4d6"
PALE = "#eef4f4"
WHITE = "#ffffff"
ORANGE = "#b45321"
PAPER = (420,297)


def num(x):
    return format_number(x,4)


def dims(values):
    return " x ".join(map(num,values))


def scale_for(w,h,area):
    ratio = max(w/area[0],h/area[1])
    return next((k for k in (1,2,2.5,4,5,8,10,12,15,20,25,30,40,50,75,100,125,150,200,250) if k>=ratio),300)


class Paper:
    def __init__(self):
        self.items = []

    def text(self,x,y,value,size=3.3,color=INK,font="regular",align="left",limit=400):
        text = str(value)
        if text:
            self.items.append(["text",x,y,text,size,color,font,align,limit])

    def line(self,x,y,a,b,color=INK,width=.3):
        self.items.append(["line",x,y,a,b,color,width])

    def rect(self,x,y,w,h,fill=None,stroke=INK,width=.3,r=0):
        self.items.append(["rect",x,y,w,h,r,fill,stroke,width])

    def poly(self,points,fill=INK,stroke=None,width=.3):
        self.items.append(["poly",points,fill,stroke,width])

    def circle(self,x,y,r,fill=None,stroke=TEAL,width=.3):
        self.items.append(["circle",x,y,r,fill,stroke,width])

    def tag(self,x,y,label,color=TEAL):
        self.rect(x-6,y-2.8,12,5.6,color,None,r=1)
        self.text(x,y+1,label,2.95,WHITE,"bold","center",10)

    def dimension(self,x,y,span,value,vertical=False):
        # Arrow tips use paper units. The dimension value comes from the model.
        label = num(value)
        length = max(10,len(label)*2.05+3)
        if vertical:
            self.line(x-9,y,x-1,y,MUTED,.2)
            self.line(x-9,y+span,x-1,y+span,MUTED,.2)
            x -= 7
            self.line(x,y,x,y+span,TEAL,.22)
            for yy,sign in [(y,1),(y+span,-1)]:
                end = yy+sign*(2.4 if span>10 else -2.4)
                self.poly([(x,yy),(x-.58,end),(x+.58,end)],TEAL)
            cy = y+span/2 if span>=13 else y+span+7
            cx = x-min(4,length/3)
        else:
            self.line(x,y+1,x,y+10,MUTED,.2)
            self.line(x+span,y+1,x+span,y+10,MUTED,.2)
            y += 8
            self.line(x,y,x+span,y,TEAL,.22)
            for xx,sign in [(x,1),(x+span,-1)]:
                end = xx+sign*(2.4 if span>length+5 else -2.4)
                self.poly([(xx,y),(end,y-.58),(end,y+.58)],TEAL)
            cx = x+span/2 if span>length+5 else x+span+length/2+4
            cy = y
        self.rect(cx-length/2,cy-2.25,length,4.5,WHITE,None)
        self.text(cx,cy+1.1,label,3.35,TEAL,"bold","center",length-1)

    def title(self,doc,pin,sheet,title,subtitle,scale,page,count):
        self.rect(8,8,404,281,None,LINE,.32)
        self.rect(8,8,3,23,TEAL,None)
        self.text(16,16,"IMAGE2PROJECT    /    ENGINEERING DRAWINGS",3.2,TEAL,"bold")
        self.text(16,26,title,6.4,INK,"bold",limit=233)
        self.text(403,17,sheet["id"],6.4,INK,"bold","right")
        self.text(403,25,subtitle,3.35,MUTED,"regular","right",145)
        self.line(8,31,412,31,LINE)
        self.rect(8,266,404,23,PALE,None)
        for x,key,value in [(15,"PROJECT",doc["project_id"][:12]),(71,"REVISION","R"+str(doc["revision"])),
                            (108,"MODEL PIN",pin[:16]),(175,"PAPER / UNITS","A3   /   mm"),
                            (222,"SCALE",scale),(278,"ISSUE","Design review"),(367,"SHEET",f"{page} / {count}")]:
            self.text(x,274,key,2.85,MUTED,"bold")
            self.text(x,282,value,3.7,INK,"bold")
        self.text(15,261,"Use stated dimensions. Print at 100%. Values shown to 4 decimal places where needed. Full coordinates in the register.",3,MUTED)
        self.line(353,258,403,258,INK,.45)
        for x in (353,403):
            self.line(x,256,x,260)
        self.text(378,255,"50 mm print check",2.8,MUTED,"regular","center")


def svg(items):
    lines = ['<svg xmlns="http://www.w3.org/2000/svg" width="420mm" height="297mm" viewBox="0 0 420 297">',
             '<rect width="420" height="297" fill="white"/>']
    for kind,*a in items:
        if kind=="text":
            x,y,t,size,color,font,align,limit = a
            anchor = {"center":"middle","left":"start","right":"end"}[align]
            family = "monospace" if font=="mono" else "Arial,sans-serif"
            weight = 700 if font=="bold" else 400
            size = min(size,limit/(len(t)*(.61 if font=="mono" else .68)))
            lines.append(f'<text x="{x}" y="{y}" fill="{color}" font-family="{family}" font-size="{size}" '
                         f'font-weight="{weight}" text-anchor="{anchor}">{escape(t)}</text>')
            continue
        if kind=="line":
            x,y,u,v,color,width = a
            lines.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{width}"/>')
            continue
        *args,fill,stroke,width = a
        style = f'fill="{fill or "none"}" stroke="{stroke or "none"}" stroke-width="{width}"'
        if kind=="rect":
            x,y,w,h,r = args
            elem = f'rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"'
        elif kind=="poly":
            points = " ".join(f"{x},{y}" for x,y in args[0])
            elem = f'polygon points="{points}"'
        else:
            x,y,r = args
            elem = f'circle cx="{x}" cy="{y}" r="{r}"'
        lines.append(f'<{elem} {style}/>')
    return ("\n".join(lines)+"</svg>").encode()


def projections(canvas,ir):
    parts = list(ir["parts"].values())
    low = {k:min(p["origin_mm"][k] for p in parts) for k in "xyz"}
    extent = ir["envelope_mm"]
    mid = low["x"]+extent["x"]/2
    ratio = max(scale_for(extent[k],extent[j],(157,71)) for k,j in ("xz","yz","xy"))
    for i,(name,axes,order) in enumerate([("Front","xz","y"),("Right","yz","x"),("Top","xy","z"),("Section A-A","yz","x")]):
        left,top = 15+198*(i%2),37+106*(i//2)
        a,b = axes
        w,h = extent[a]/ratio,extent[b]/ratio
        x,y = left+102-w/2,top+50-h/2
        canvas.text(left,top+4,name,4,INK,"bold")
        note = "X = "+num(mid)+" mm" if i==3 else "+"+a.upper()+" right   /   +"+b.upper()+" up"
        canvas.text(left+187,top+4,note,3.1,MUTED,"regular","right")
        canvas.line(left,top+7,left+187,top+7,LINE,.2)
        for p in sorted(parts,key=lambda p:p["origin_mm"][order],reverse=order=="y"):
            o,s = p["origin_mm"],p["size_mm"]
            if i==3 and not o["x"]<=mid<o["x"]+s["x"]:
                continue
            xx,yy = x+(o[a]-low[a])/ratio,y+h-(o[b]+s[b]-low[b])/ratio
            u,v = s[a]/ratio,s[b]/ratio
            canvas.rect(xx,yy,u,v,"#dcece9" if i==3 else "#f3f7f6",INK,.28)
            if i==3:
                t = 1
                while t<u+v:
                    start,end = max(0,t-v),min(u,t)
                    canvas.line(xx+start,yy+t-start,xx+end,yy+t-end,TEAL,.18)
                    t += 2.2
        if i==2:
            cx = x+w/2
            for j in range(int(h/4)+1):
                canvas.line(cx,y+j*4,cx,min(y+h,y+j*4+2.5),ORANGE,.32)
            for yy in [y-2,y+h+1]:
                canvas.poly([(cx-2,yy),(cx+1,yy-1),(cx+1,yy+1)],ORANGE)
                canvas.text(cx+2,yy+1,"A",3.2,ORANGE,"bold")
        if i==3:
            # Dimension only the material intersected by the cut, even for an open frame.
            hit = [p for p in parts if p["origin_mm"]["x"]<=mid<p["origin_mm"]["x"]+p["size_mm"]["x"]]
            if hit:
                starts = [min(p["origin_mm"][k] for p in hit) for k in (a,b)]
                spans = [max(p["origin_mm"][k]+p["size_mm"][k] for p in hit)-t for k,t in zip((a,b),starts)]
                sx = x+(starts[0]-low[a])/ratio
                bottom = y+h-(starts[1]-low[b])/ratio
                canvas.dimension(sx,bottom,spans[0]/ratio,spans[0])
                canvas.dimension(sx,bottom-spans[1]/ratio,spans[1]/ratio,spans[1],True)
            else:
                canvas.text(left+96,top+50,"No panels at this station",3.2,MUTED,"regular","center")
        else:
            canvas.dimension(x,y+h,w,extent[a])
            canvas.dimension(x,y,h,extent[b],True)
    canvas.text(15,250,"Finished panel envelopes only. A-A looks toward -X. The section excludes hardware, bores and pockets. See part sheets for local details.",3.3,MUTED)
    return "1:"+num(ratio)


def assembly(canvas,ir,geometry):
    offsets = {m["instance"]:m["explode_mm"] for m in geometry["members"] if not m.get("role")}
    def project(p):
        k = p["id"]
        x,y,z = [p["origin_mm"][a]+t for a,t in zip("xyz",offsets[k])]
        w,d,h = [p["size_mm"][a] for a in "xyz"]
        # Shift broad front and rear skins out of the exploded core for readable part leaders.
        if p["normal"]=="y" and len(offsets)>1:
            x += (-1 if offsets[k][1]<0 else 1)*ir["envelope_mm"]["x"]*1.26
        points = [(x+i*w+.51*(y+j*d),-z-l*h-.32*(y+j*d)+.15*(x+i*w))
                  for l in (0,1) for j in (0,1) for i in (0,1)]
        return (x*.51-y+z*.4,k,points)
    panels = sorted(project(p) for p in ir["parts"].values())
    xs,ys = zip(*(q for _,_,points in panels for q in points))
    scale = min(197/(max(xs)-min(xs)),190/(max(ys)-min(ys)))
    ox,oy = 140-(min(xs)+max(xs))*scale/2,140-(min(ys)+max(ys))*scale/2
    leaders = []
    for _,k,points in panels:
        pts = [(ox+a*scale,oy+b*scale) for a,b in points]
        for ids,color in [((1,3,7,5),"#acc8c8"),((0,1,5,4),"#d4e7e4"),((4,5,7,6),"#f3f9f7")]:
            canvas.poly([pts[j] for j in ids],color,INK,.29)
        a,b = pts[4]
        leaders.append((b,a,ir["drawings"]["parts"][k]["item"]))
    for right in (False,True):
        group = sorted(row for row in leaders if (row[1]>140)==right)
        for idx,(y,x,item) in enumerate(group):
            yy = 142+(idx-(len(group)-1)/2)*min(23,183/max(1,len(group)-1))
            xx = 254 if right else 23
            canvas.line(x,y,xx,yy,TEAL,.23)
            canvas.circle(x,y,.83,TEAL,None)
            canvas.tag(xx,yy,item)
    canvas.text(271,42,"Panel register",4.5,INK,"bold")
    for x,key in [(271,"ITEM"),(290,"PART"),(342,"FINISHED U x V x N"),(403,"BAND")]:
        canvas.text(x,51,key,2.9,MUTED,"bold","right" if x==403 else "left")
    y = 60
    for k,t in ir["drawings"]["parts"].items():
        p = ir["parts"][k]
        canvas.line(271,y-5.7,403,y-5.7,LINE,.2)
        canvas.text(271,y,t["item"],3.3,TEAL,"bold")
        canvas.text(290,y,k,3.2,INK,"mono",limit=49)
        canvas.text(342,y,dims(p["finished_mm"]),3.1,INK,"regular",limit=48)
        canvas.text(403,y,num(p["edges"]["vMin"]["band_mm"]),3.2,INK,"regular","right")
        y += 8
    canvas.text(271,y+5,"Fitting candidates",4.2,INK,"bold")
    for j,r in enumerate(ir["fabrication"]["bom"],1):
        canvas.text(271,y+6+j*7,f'K{j:02}    {r["sku"]}    /    {r["method"]}',3.1,INK,"mono")
        canvas.text(403,y+6+j*7,str(r["quantity"])+" pcs",3.3,TEAL,"bold","right")
    canvas.text(15,248,"Exploded panel envelopes. Item numbers match bom.csv. See placements.csv for fitting positions and operations.csv for precedence.",3.3,MUTED)
    return "NTS"


def cut_label(f):
    if "size_mm" in f:
        return dims(f["size_mm"])+" R"+num(f["radius_mm"])
    result = "D"+num(f["diameter_mm"])
    if f.get("head_mm"):
        result += " / D"+num(f["head_mm"])+" 90 deg"
    if "diameter_pm_mm" in f:
        result += " +/-"+num(f["diameter_pm_mm"])
    return result


def label_positions(points,bounds):
    """Displace tags in paper space only, leaving all dimension anchors fixed."""
    left,top,right,bottom = bounds
    used = []
    for x,y,_,_ in points:
        choices = []
        for d in (10,15,21,30,42,58,78,108):
            for j in range(16):
                a,b = x+d*cos(pi*j/8),y+d*sin(pi*j/8)
                if not (28<=a<=225 and 65<=b<=194):
                    continue
                if (left-21<a<left+6 and top-3<b<bottom+10 or
                        left-7<a<right+8 and bottom-1<b<bottom+12):
                    continue
                if any(abs(a-u)<13 and abs(b-v)<7 for u,v in used):
                    continue
                overlap = sum(u-7<a<u+w+7 and v-h-4<b<v+4 if w else hypot(a-u,b-v)<h+7
                              for u,v,w,h in points)
                border = (left-6<a<right+6 and min(abs(b-top),abs(b-bottom))<3.5 or
                          top-3<b<bottom+3 and min(abs(a-left),abs(a-right))<6.5)
                choices.append((overlap+int(border),d,abs(a-x),a,b))
            if choices and min(choices)[0]==0:
                break
        _,_,_,a,b = min(choices)
        used.append((a,b))
    return used


def part_view(canvas,ir,sheet):
    p = ir["parts"][sheet["part"]]
    u,v = sheet["span_mm"]
    a,b = sheet["plane"].upper()
    ratio = scale_for(u,v,(181,118))
    w,h = u/ratio,v/ratio
    x,y = 131-w/2,130-h/2
    canvas.text(16,42,"Core datum",4.1,INK,"bold")
    canvas.text(16,50,"Lower left = 0, 0     /     +"+a+" right     /     +"+b+" up     /     "+sheet["face"].upper(),3.3,TEAL,"bold")
    canvas.text(16,56,"Positive axes on both sides. No mirror compensation.",3.1,MUTED)
    if sheet["cuts"]:
        canvas.text(230,56,"INWARD   "+sheet["cuts"][0]["direction"].upper(),3,TEAL,"bold","right")
    canvas.rect(x,y,w,h,"#f4f8f7",INK,.42)
    if sheet["plane"]=="uv" and p["edges"]["vMin"]["band_mm"]:
        canvas.line(x,y+h,x+w,y+h,ORANGE,.85)
        canvas.text(230,50,"V MIN  /  BAND",3.15,ORANGE,"bold","right")
    canvas.dimension(x,y+h,w,u)
    canvas.dimension(x,y,h,v,True)
    canvas.circle(x,y+h,.9,INK,None)
    canvas.text(239,42,"Feature coordinates",4.1,INK,"bold")
    canvas.text(404,42,sheet["setup"]+".dxf",3.5,TEAL,"bold","right")
    canvas.text(239,50,"Hole center or slot lower left. D = diameter. T = through.",3.15,MUTED)
    if sheet["pages"]>1:
        canvas.text(404,50,f'Face sheet {sheet["page"]} of {sheet["pages"]}',3.15,ORANGE,"bold","right")
    canvas.rect(238,55,167,9,INK,None)
    for column,heading in [(240,"REF"),(254,"TYPE"),(287,a),(307,b),(327,"PROFILE"),(371,"DEPTH"),(392,"STEP")]:
        canvas.text(column,61,heading,2.9,WHITE,"bold")
    points = []
    for i,f in enumerate(sheet["cuts"]):
        xx,yy = f["point_mm"]
        sx,sy = x+xx/ratio,y+h-yy/ratio
        color = ORANGE if f["review_envelope"] else TEAL
        if "size_mm" in f:
            rw,rh = (n/ratio for n in f["size_mm"])
            canvas.rect(sx,sy-rh,rw,rh,"#d8ebe7",color,.34,f["radius_mm"]/ratio)
            footprint = (rw,rh)
        else:
            radius = (f["head_mm"] or f["diameter_mm"])/(2*ratio)
            for d in [f["head_mm"],f["diameter_mm"]]:
                if d:
                    canvas.circle(sx,sy,d/(2*ratio),WHITE,color,.3)
            footprint = (0,radius)
            q = radius+1.2
            canvas.line(sx-q,sy,sx+q,sy,MUTED,.14)
            canvas.line(sx,sy-q,sx,sy+q,MUTED,.14)
        points.append((sx,sy,*footprint))
        cy = 70.5+i*9
        if i%2==0:
            canvas.rect(238,cy-6,167,9,PALE,None)
        name = {"THREAD_ENVELOPE":"ENVELOPE","DOWEL_BORE":"DOWEL","SUPPORT_BORE":"SUPPORT",
                "COUNTERSINK":"CSK","HINGE_CUP":"CUP"}.get(f["kind"],f["kind"])
        depth = num(f["depth_mm"])+(" T" if f["through"] else "")
        for pos,value,limit in [(240,f["mark"],13),(254,name,31),(287,num(xx),19),(307,num(yy),19),
                                (327,cut_label(f),42),(371,depth,20),(392,f["step"],11)]:
            canvas.text(pos,cy,value,3.15,color if pos in (240,254) else INK,"bold" if pos==240 else "regular",limit=limit)
    for f,(sx,sy,_,_),(tx,ty) in zip(sheet["cuts"],points,label_positions(points,(x,y,x+w,y+h))):
        color = ORANGE if f["review_envelope"] else TEAL
        canvas.line(sx,sy,tx,ty,color,.2)
        canvas.tag(tx,ty,f["mark"],color)
    if not points:
        canvas.text(240,75,"No cuts on this face. Check the full part register.",3.4,MUTED)
    if len(points)<=7 and p["edges"]["vMin"]["band_mm"]:
        canvas.text(239,139,"Front edge detail    /    schematic",3.5,INK,"bold")
        canvas.rect(244,146,9,19,"#f6ddc8",ORANGE)
        canvas.rect(253,146,77,19,PALE,INK)
        canvas.text(292,157,"CORE    "+num(p["core_mm"][1])+" mm",3.4,INK,"bold","center")
        canvas.line(249,165,249,170,ORANGE,.25)
        canvas.line(249,170,257,170,ORANGE,.25)
        canvas.text(259,171,"V MIN   +"+num(p["edges"]["vMin"]["band_mm"])+" mm",3,ORANGE,"bold")
        canvas.text(340,151,"Finished V",3.2,MUTED)
        canvas.text(340,160,num(p["finished_mm"][1])+" mm",4.4,INK,"bold")
    canvas.line(238,176,405,176,LINE)
    canvas.text(239,184,"Dimensional limits   /   +/- mm",3.55,INK,"bold")
    tol = ir["drawings"]["tolerances"]
    for i,(key,name) in enumerate(zip(TOLERANCES,("Core size","Coordinates","Bore diameter","Blind depth"))):
        cx,cy = 239+82*(i%2),193+8*(i//2)
        canvas.text(cx,cy,name,3.1,MUTED)
        canvas.text(cx+39,cy,num(tol[key]) if key in tol else "Unspecified",3.1,INK,"bold")
    canvas.text(239,209,"Row limits override general limits. See register for source.",3,MUTED)
    canvas.line(15,214,405,214,LINE)
    band = p["edges"]["vMin"]
    fields = [("MATERIAL",p["material"]["id"]),("CORE   /   U x V x N",dims(p["core_mm"])),
              ("FINISHED   /   U x V x N",dims(p["finished_mm"])),("V MIN BAND",num(band["band_mm"])+" mm"),
              ("U / V / N", " / ".join(p["axes"].upper()))]
    for (cx,width),(name,value) in zip([(16,88),(111,80),(197,80),(288,54),(351,53)],fields):
        canvas.text(cx,222,name,2.9,MUTED,"bold")
        canvas.text(cx,230,value,4.25,INK,"bold",limit=width)
    finishes = []
    for k in ("min","max"):
        look = p["surfaces"][k]["appearance"]
        finishes.append("N "+k.upper()+"   "+look["name"]+("  /  grain +"+look["axis"].upper() if look["texture"]=="wood" else ""))
    if band["band_mm"]:
        finishes.append("V MIN band   "+band["appearance"]["name"]+"   /   net length "+num(p["core_mm"][0]))
    canvas.text(16,239,"       ".join(finishes),3.35,TEAL,"bold",limit=382)
    note = "Thread envelope only. No pilot diameter specified." if any(f["review_envelope"] for f in sheet["cuts"]) else (
        "CSK is on the outer face, opposite the joint reference in features.csv." if any(f["head_mm"] for f in sheet["cuts"] if "diameter_mm" in f)
        else "Coordinates start at the unbanded core. STEP column links to operations.csv. Check stock and setup before release.")
    canvas.text(16,248,note,3.45,ORANGE if "only" in note or "CSK" in note else MUTED)
    return "1:"+num(ratio)


def plot(doc,pin,geometry):
    ir = doc["product_ir"]
    records = ir["drawings"]["sheets"]
    for number,sheet in enumerate(records,1):
        canvas = Paper()
        if sheet["kind"]=="PROJECTIONS":
            scale = projections(canvas,ir)
            title,subtitle = "General arrangement","Orthographic views    /    Mid-plane section"
        elif sheet["kind"]=="ASSEMBLY":
            scale = assembly(canvas,ir,geometry)
            title,subtitle = "Exploded assembly","Panel index    /    Candidate hardware"
        else:
            scale = part_view(canvas,ir,sheet)
            title = sheet["item"]+"   /   "+sheet["part"]
            subtitle = "Substrate    /    "+sheet["face"].upper()+"    /    +"+sheet["axes"][0].upper()+" right   +"+sheet["axes"][1].upper()+" up"
        canvas.title(doc,pin,sheet,title,subtitle,scale,number,len(records))
        yield canvas.items
