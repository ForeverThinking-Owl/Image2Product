"""Optional desktop PNG compositor. Isolated Python, no OCR, detection or network."""
import base64
import io
import json
import sys
import zlib
from PIL import Image, ImageDraw, ImageOps

BG = "#F7F6F1"
INK = "#173533"
GREEN = "#087960"
RED = "#DA4735"


def png(image):
    f = io.BytesIO()
    image.save(f,"PNG")
    return base64.b64encode(f.getvalue()).decode()


def photo(source):
    with Image.open(io.BytesIO(base64.b64decode(source)),formats=["JPEG","PNG"]) as im:
        if im.width*im.height>24000000 or getattr(im,"n_frames",1)!=1:
            raise ValueError("Use a single reference under 24 MP")
        return ImageOps.exif_transpose(im).convert("RGB")


def compose(data):
    panels = []
    frame = dict(status="HOST_ATTACHMENT_ONLY",size_px=data.get("size"))
    source = None
    if data.get("source"):
        try:
            source = photo(data["source"])
            frame.update(status="DIGEST_VERIFIED",original_px=list(source.size))
        except (ValueError,OSError,Image.DecompressionBombError) as exc:
            frame.update(status="INVALID_REFERENCE",error=str(exc)[:150])
    marks = data.get("marks",[])
    if source and frame["size_px"]:
        w,h = frame["size_px"]
        ratio = abs((source.width/source.height)/(w/h)-1)
        if source.size!=(w,h):
            frame.update(status="FRAME_MISMATCH",aspect_delta=ratio)
            marks = []
    if data.get("original") or (frame["status"]=="FRAME_MISMATCH" and "marks" in data):
        if source:
            source.thumbnail((1100,1400),Image.Resampling.LANCZOS)
            frame["display_px"] = list(source.size)
            panels.append(png(source))
    elif marks:
        w,h = data["size"]
        factor = min(680/w,860/h)
        size = max(1,round(factor*w)),max(1,round(factor*h))
        original = source.resize(size,Image.Resampling.LANCZOS) if source else Image.new("RGB",size,"#E7ECE7")
        sheet = Image.new("RGB",(size[0]*2+36,size[1]+64),BG)
        left = original.copy()
        right = original.copy()
        def annotate(img,paths,color):
            d = ImageDraw.Draw(img)
            for kind,pts in paths:
                points = [(round(x*factor),round(y*factor)) for x,y in pts]
                if kind in ("OUTER","INNER"):
                    points.append(points[0])
                if kind=="POINT":
                    x,y = points[0]
                    d.ellipse((x-4,y-4,x+4,y+4),outline=color,width=3)
                else:
                    d.line(points,fill=color,width=3 if kind=="SEAM" else 2)
        annotate(left,marks,GREEN)
        annotate(right,marks,GREEN)
        annotate(right,data.get("repeat",[]),RED)
        if data.get("alignment"):
            # Draw the assembled silhouette in the shared front frame, never fit individual members.
            scale,dx,dy,_ = data["alignment"]
            front = data["views"]["front"]
            step = front["frame"][2]
            mask = Image.frombytes("RGB",(data["pixels"],)*2,zlib.decompress(base64.b64decode(front["data"]))).convert("L").point(lambda v:255 if v else 0)
            from PIL import ImageChops, ImageFilter
            edges = ImageChops.subtract(mask,mask.filter(ImageFilter.MinFilter(5)))
            a = 1/(factor*scale*step)
            edges = edges.transform(size,Image.Transform.AFFINE,(a,0,-(dx/scale+front["frame"][0])/step,0,a,-(dy/scale+front["frame"][1])/step))
            right.paste("#3453DC",(0,0,*size),edges)
            annotate(right,data["model_marks"],"#3453DC")
        for i,img in enumerate((left,right)):
            sheet.paste(img,(12+i*(size[0]+12),40))
        d = ImageDraw.Draw(sheet)
        d.text((12,12),"Host marks" if source else "Marks only / compare native attachment",fill=GREEN)
        d.text((24+size[0],12),"Retrace in red / model in blue" if data.get("alignment") else "Retrace in red",fill=RED)
        d.text((12,size[1]+45),data["pin"][:14],fill=INK)
        panels.append(png(sheet))
    if data.get("views"):
        n = data["pixels"]
        groups = [data["before"],data["views"]] if data.get("before") else [data["views"]]
        sheet = Image.new("RGB",(n*3,(n+54)*len(groups)),BG)
        d = ImageDraw.Draw(sheet)
        for row,views in enumerate(groups):
            top = row*(n+54)
            suffix = (" / WITH ADDITIONS" if row else " / WITHOUT ADDITIONS") if len(groups)>1 else ""
            for i,(view,item) in enumerate(views.items()):
                img = Image.frombytes("RGB",(n,n),zlib.decompress(base64.b64decode(item["data"])))
                off = n*i
                sheet.paste(img,(off,top+34),img.convert("L").point(lambda v:255 if v else 0))
                d.text((off+14,top+12),view.upper()+suffix,fill=RED if row else GREEN)
                d.text((off+14,top+n+36),data["pin"][:14],fill=INK)
        panels.append(png(sheet))
    return dict(panels=panels,frame=frame)


if __name__=="__main__":
    try:
        result = compose(json.load(sys.stdin.buffer))
    except (ValueError,OSError,Image.DecompressionBombError) as exc:
        result = dict(error=str(exc)[:160])
    print(json.dumps(result))
