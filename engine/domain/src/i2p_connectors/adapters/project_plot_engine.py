"""Isolated PDF plotter and audited 1:1 panel DXF writer. No caller-supplied paths."""
import json
import sys
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parent))
from structure_package_engine import check, near, outline, circle_ok


def pdf(pages):
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.lib.colors import HexColor
    from reportlab.lib.units import mm
    doc = Canvas("drawings.pdf",pagesize=(420*mm,297*mm),invariant=1,pageCompression=1)
    doc.setTitle("Image2Project / Engineering drawings")
    doc.setAuthor("Image2Project")
    fonts = {"regular":"Helvetica","bold":"Helvetica-Bold","mono":"Courier"}
    for page in pages:
        doc.bookmarkPage(page["id"])
        doc.addOutlineEntry(page["id"]+"   "+page["label"],page["id"])
        doc.scale(mm,mm)
        for kind,*a in page["items"]:
            if kind=="text":
                x,y,text,size,color,font,align,limit = a
                name = fonts[font]
                size = min(size,limit/doc.stringWidth(text,name,1))
                doc.setFont(name,size)
                doc.setFillColor(HexColor(color))
                {"left":doc.drawString,"center":doc.drawCentredString,"right":doc.drawRightString}[align](x,297-y,text)
            elif kind=="line":
                x,y,u,v,color,width = a
                doc.setLineWidth(width)
                doc.setStrokeColor(HexColor(color))
                doc.line(x,297-y,u,297-v)
            else:
                *args,fill,stroke,width = a
                if fill:
                    doc.setFillColor(HexColor(fill))
                if stroke:
                    doc.setStrokeColor(HexColor(stroke))
                doc.setLineWidth(width)
                style = dict(fill=int(bool(fill)),stroke=int(bool(stroke)))
                if kind=="rect":
                    x,y,w,h,r = args
                    doc.roundRect(x,297-y-h,w,h,r,**style)
                elif kind=="circle":
                    x,y,r = args
                    doc.circle(x,297-y,r,**style)
                else:
                    points = args[0]
                    path = doc.beginPath()
                    path.moveTo(points[0][0],297-points[0][1])
                    for x,y in points[1:]:
                        path.lineTo(x,297-y)
                    path.close()
                    doc.drawPath(path,**style)
        doc.showPage()
    doc.save()


def shapes(view):
    yield "CORE",outline(dict(profile={"type":"box"},span_mm=view["span_mm"]))
    for f in view["cuts"]:
        x,y = f["point_mm"]
        if f["kind"]=="SLOT":
            slot = dict(profile={"type":"rounded_rectangle","radius_mm":f["radius_mm"]},span_mm=f["size_mm"])
            yield "POCKET",[(x+u,y+v,b) for u,v,b in outline(slot)]
        else:
            layer = "ENVELOPE" if f["review_envelope"] else "THROUGH" if f["through"] else "BLIND"
            yield layer,(x,y,f["diameter_mm"]/2)
            if f["head_mm"]:
                yield "CSK",(x,y,f["head_mm"]/2)


def dxf(ezdxf,view,path):
    doc = ezdxf.new("R2010",units=ezdxf.units.MM,setup=True)
    for name,color in (("CORE",7),("POCKET",6),("BLIND",1),("THROUGH",3),("ENVELOPE",30),
                       ("CSK",4),("NOTES",8),("DIMENSIONS",5)):
        doc.layers.add(name,color=color)
    space = doc.modelspace()
    for layer,shape in shapes(view):
        attr = {"layer":layer}
        if isinstance(shape,list):
            space.add_lwpolyline(shape,format="xyb",close=True,dxfattribs=attr)
        else:
            x,y,r = shape
            space.add_circle((x,y),r,dxfattribs=attr)
    w,h = view["span_mm"]
    size = max(.5,min(10,max(w,h)/95))
    for i,label in enumerate(view["notes"],1):
        space.add_text(label,height=size,dxfattribs={"layer":"NOTES","insert":(0,-2*i*size)})
    for point,angle,base in [((w,0),0,(0,h+4*size)),((0,h),90,(-4*size,0))]:
        dim = space.add_linear_dim(base=base,p1=(0,0),p2=point,angle=angle,
                                   override={"dimtxt":size,"dimasz":size,"dimdec":4,"dimlfac":1.0},
                                   dxfattribs={"layer":"DIMENSIONS"})
        dim.render()
    doc.saveas(path)
    verify(ezdxf,view,path)


def verify(ezdxf,view,path):
    doc = ezdxf.readfile(path)
    audit = doc.audit()
    check(not audit.errors and not audit.fixes and doc.units==ezdxf.units.MM,"Drawing units or audit failure")
    entities = iter(doc.modelspace())
    for layer,shape in shapes(view):
        e = next(entities)
        check(e.dxf.layer==layer,"Wrong DXF layer")
        if isinstance(shape,list):
            points = list(e.get_points("xyb"))
            check(e.closed and len(points)==len(shape) and all(near(a,b) for u,v in zip(shape,points)
                  for a,b in zip(u,v)),"Outline or slot mismatch")
        else:
            check(circle_ok(e,*shape),"Bore geometry mismatch")
    for i,t in enumerate(view["notes"],1):
        e = next(entities)
        check(e.dxftype()=="TEXT" and e.dxf.layer=="NOTES" and e.dxf.text==t,"Drawing note mismatch")
    for value in view["span_mm"]:
        e = next(entities)
        check(e.dxftype()=="DIMENSION" and e.dxf.layer=="DIMENSIONS" and near(e.get_measurement(),value),
              "Dimension mismatch")
    check(next(entities,None) is None,"Extra DXF entities")


def main():
    import ezdxf
    import reportlab
    data = json.loads(Path("plots.json").read_bytes())
    for i,view in enumerate(data["views"]):
        dxf(ezdxf,view,Path(f"{i:03}.dxf"))
    pdf(data["pages"])
    return dict(ok=True,ezdxf=ezdxf.__version__,reportlab=reportlab.Version,
                pages=len(data["pages"]),setups=len(data["views"]),features=sum(len(v["cuts"]) for v in data["views"]))


if __name__=="__main__":
    try:
        print(json.dumps(main()))
    except Exception as exc:
        print(json.dumps(dict(ok=False,error=str(exc)[:400])))
        sys.exit(2)
