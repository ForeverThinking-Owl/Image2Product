"""Pack the pieces onto A4 pages. A piece is never cut by a page edge."""
from __future__ import annotations
import importlib.util, json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("pat", os.path.join(HERE, "pattern.py"))
pat = importlib.util.module_from_spec(spec); spec.loader.exec_module(pat)

DPI = 300; PX = DPI / 25.4
A4 = (210.0, 297.0); MARGIN = 8.0
USABLE = (A4[0] - 2*MARGIN, A4[1] - 2*MARGIN)

argv = sys.argv[1:]
tpl_path = argv[argv.index("--template") + 1]
out_dir = argv[argv.index("--out-dir") + 1]
seam_mm = float(argv[argv.index("--seam") + 1]) if "--seam" in argv else 8.0

template = json.load(open(tpl_path, encoding="utf-8"))
scale = float(template.get("scale", 1.0))

raw = []
for piece in template["pieces"]:
    net = [(p[0]*scale, p[1]*scale) for p in piece["outline"]]
    cut = pat.offset_outline(net, seam_mm)
    marks = []
    for name, pts in (piece.get("seam_edges") or {}).items():
        if len(pts) >= 2:
            marks.append((pts[0][0]*scale, pts[0][1]*scale))
            marks.append((pts[-1][0]*scale, pts[-1][1]*scale))
    minx = min(p[0] for p in cut); miny = min(p[1] for p in cut)
    net = [(p[0]-minx, p[1]-miny) for p in net]
    cut = [(p[0]-minx, p[1]-miny) for p in cut]
    marks = [(m[0]-minx, m[1]-miny) for m in marks]
    holes_cut, holes_net = [], []
    for hole in piece.get("holes", []):
        hp = [(p[0]*scale, p[1]*scale) for p in hole]
        holes_net.append([(p[0]-minx, p[1]-miny) for p in hp])
        hp = pat.offset_outline(hp, -seam_mm)
        holes_cut.append([(p[0]-minx, p[1]-miny) for p in hp])
    w = max(p[0] for p in cut); h = max(p[1] for p in cut)
    rotated = False
    if w > USABLE[0] and h <= USABLE[0]:
        # a long narrow strip: turning it is the difference between usable and not
        net = [(p[1], p[0]) for p in net]
        cut = [(p[1], p[0]) for p in cut]
        marks = [(m[1], m[0]) for m in marks]
        holes_cut = [[(p[1], p[0]) for p in ring] for ring in holes_cut]
        holes_net = [[(p[1], p[0]) for p in ring] for ring in holes_net]
        w, h = h, w
        rotated = True
    raw.append({"id": piece["id"], "qty": piece.get("qty", 1), "net": net, "cut": cut, "marks": marks, "holes": holes_cut, "holes_net": holes_net,
                "w": w, "h": h, "rotated": rotated,
                "fits": w <= USABLE[0] and h <= USABLE[1]})

too_big = [p["id"] for p in raw if not p["fits"]]

# shelf packer: tallest first, new shelf when the row is full, new page when the shelf is
raw.sort(key=lambda p: (-p["h"], -p["w"]))
pages, shelf_y, shelf_h, cursor_x = [], 0.0, 0.0, 0.0
for pc in raw:
    if pc["w"] > USABLE[0] or pc["h"] > USABLE[1]:
        continue                                   # cannot be placed; reported below
    if cursor_x + pc["w"] > USABLE[0]:
        shelf_y += shelf_h + 6.0; cursor_x = 0.0; shelf_h = 0.0
    if shelf_y + pc["h"] > USABLE[1]:
        pages.append([]); shelf_y = 0.0; cursor_x = 0.0; shelf_h = 0.0
    if not pages:
        pages.append([])
    pages[-1].append((pc, cursor_x, shelf_y))
    cursor_x += pc["w"] + 6.0
    shelf_h = max(shelf_h, pc["h"])

def grain_axis(points):
    """Long axis of the piece, by principal direction. That is the grain line."""
    n = len(points)
    mx = sum(p[0] for p in points) / n
    my = sum(p[1] for p in points) / n
    cxx = sum((p[0] - mx) ** 2 for p in points) / n
    cyy = sum((p[1] - my) ** 2 for p in points) / n
    cxy = sum((p[0] - mx) * (p[1] - my) for p in points) / n
    theta = 0.5 * math.atan2(2 * cxy, cxx - cyy)
    return (math.cos(theta), math.sin(theta)), (mx, my)

from PIL import Image, ImageDraw, ImageFont
def load_font(px):
    for name in ("arial.ttf", "segoeui.ttf", "calibri.ttf"):
        p = os.path.join(r"C:\Windows\Fonts", name)
        if os.path.exists(p):
            try: return ImageFont.truetype(p, px)
            except Exception: pass
    return ImageFont.load_default()
F_BIG, F_MID, F_SMALL = load_font(58), load_font(34), load_font(26)

spare = []
images = []
for index, page in enumerate(pages):
    img = Image.new("RGB", (int(A4[0]*PX), int(A4[1]*PX)), (255, 255, 255))
    d = ImageDraw.Draw(img)
    def T(x, y): return ((x + MARGIN) * PX, (y + MARGIN) * PX)
    for pc, ox, oy in page:
        cut = [T(p[0]+ox, p[1]+oy) for p in pc["cut"]]
        net = [T(p[0]+ox, p[1]+oy) for p in pc["net"]]
        d.polygon(cut, outline=(20,20,20), fill=(253,248,240))
        for ring in pc.get("holes", []):
            d.polygon([T(p[0]+ox, p[1]+oy) for p in ring], outline=(20,20,20), fill=(255,255,255))
        for ring in pc.get("holes_net", []):
            pts = [T(p[0]+ox, p[1]+oy) for p in ring]
            d.line(pts + [pts[0]], fill=(180,83,9), width=1)
        d.line(net + [net[0]], fill=(180,83,9), width=1)
        cx = sum(p[0] for p in net)/len(net); cy = sum(p[1] for p in net)/len(net)
        d.text((cx-40, cy-38), pc["id"], fill=(20,20,20), font=F_BIG)
        d.text((cx-40, cy+26), "x%s%s" % (pc["qty"], "  (rotated)" if pc.get("rotated") else ""), fill=(90,90,90), font=F_MID)
        for mx, my in pc["marks"]:
            X, Y = T(mx+ox, my+oy)
            d.line([X-8, Y, X+8, Y], fill=(20,20,130), width=3)
            d.line([X, Y-8, X, Y+8], fill=(20,20,130), width=3)
        # grain line. shape only speaks when it is clearly elongated; a round piece
        # has no long axis to follow, so the default is vertical and the designer decides.
        aspect = max(pc["w"], pc["h"]) / max(1e-6, min(pc["w"], pc["h"]))
        if aspect < 1.3:
            vec = (0.0, 1.0)
            centre = (pc["w"] / 2.0, pc["h"] / 2.0)
        else:
            vec, centre = grain_axis(pc["net"])
        span = 0.34 * max(pc["w"], pc["h"])
        ax, ay = centre[0] + ox, centre[1] + oy
        p0 = T(ax - vec[0]*span, ay - vec[1]*span)
        p1 = T(ax + vec[0]*span, ay + vec[1]*span)
        d.line([p0, p1], fill=(30,30,30), width=2)
        for tip, back in ((p0, p1), (p1, p0)):
            ux, uy = tip[0]-back[0], tip[1]-back[1]
            ln = math.hypot(ux, uy) or 1.0
            ux, uy = ux/ln, uy/ln
            d.line([tip, (tip[0]-ux*18 - uy*9, tip[1]-uy*18 + ux*9)], fill=(30,30,30), width=2)
            d.line([tip, (tip[0]-ux*18 + uy*9, tip[1]-uy*18 - ux*9)], fill=(30,30,30), width=2)
        d.text((p0[0]+6, p0[1]+4), "nap", fill=(30,30,30), font=F_SMALL)
        # the stretch axis is across the piece: knits give sideways, and a head or a
        # limb only rounds out if the give runs around it, not along it
        perp = (-vec[1], vec[0])
        sspan = 0.18 * min(pc["w"], pc["h"])
        q0 = T(ax - perp[0]*sspan, ay - perp[1]*sspan)
        q1 = T(ax + perp[0]*sspan, ay + perp[1]*sspan)
        for i in range(0, 9, 2):
            a = (q0[0] + (q1[0]-q0[0])*i/8, q0[1] + (q1[1]-q0[1])*i/8)
            b = (q0[0] + (q1[0]-q0[0])*(i+1)/8, q0[1] + (q1[1]-q0[1])*(i+1)/8)
            d.line([a, b], fill=(160,90,30), width=3)
        d.text((q1[0]+5, q1[1]-4), "stretch", fill=(160,90,30), font=F_SMALL)
    if index == 0:
        # the square has to sit on bare paper: a control you cannot measure is no control
        boxes = [(ox, oy, ox + pc["w"], oy + pc["h"]) for pc, ox, oy in page]
        def free(x, y):
            return all(x + 104 <= b[0] or b[2] <= x or y + 104 <= b[1] or b[3] <= y for b in boxes)
        spot = None
        for cx, cy in ((0, USABLE[1] - 104), (USABLE[0] - 104, USABLE[1] - 104),
                       (USABLE[0] - 104, 60), (0, 60)):
            if cx >= 0 and cy >= 0 and free(cx, cy):
                spot = (cx, cy)
                break
        if spot:
            X0, Y0 = T(*spot)
            d.rectangle([X0, Y0, X0 + 100*PX, Y0 + 100*PX], outline=(120,120,120), width=2)
            d.text((X0 + 4, Y0 + 4), "100 mm - measure this", fill=(120,120,120), font=F_SMALL)
        else:
            d.text((MARGIN*PX, 86), "calibration square on the next page", fill=(150,150,150), font=F_SMALL)
            spare.append(index)
    d.text((MARGIN*PX, 10), "%s  |  seam %s mm  |  1:1, do not scale  |  page %d/%d"
           % (template.get("id"), seam_mm, index + 1, len(pages)), fill=(40,40,40), font=F_MID)
    d.text((MARGIN*PX, 46), "solid = cut   orange = seam   + = align mark   black arrow = nap   dashed = stretch",
           fill=(110,110,110), font=F_SMALL)
    d.text((MARGIN*PX, 74), "cut every piece with the pile running the same way, or the fur will read as blocks",
           fill=(150,60,60), font=F_SMALL)
    images.append(img)

os.makedirs(out_dir, exist_ok=True)
pdf = os.path.join(out_dir, "%s-1to1.pdf" % template.get("id", "pattern"))
if too_big or not images:
    print(json.dumps({"ok": False, "error": {"code": "A4_OVERFLOW", "message": "pieces do not fit A4: " + ", ".join(too_big)}}))
    raise SystemExit(2)
if spare:
    calibration = Image.new("RGB", (int(A4[0]*PX), int(A4[1]*PX)), (255,255,255))
    cd = ImageDraw.Draw(calibration)
    x0, y0 = MARGIN*PX, (MARGIN+10)*PX
    cd.rectangle([x0, y0, x0+100*PX, y0+100*PX], outline=(100,100,100), width=2)
    cd.text((x0, y0-55), "100 mm calibration - print at 100%", fill=(40,40,40), font=F_MID)
    images.append(calibration)
images[0].save(pdf, "PDF", resolution=DPI, save_all=True, append_images=images[1:])
for i, im in enumerate(images):
    im.save(os.path.join(out_dir, "page%d.png" % (i + 1)))
print(json.dumps({"ok": True, "pages": len(images), "pdf": os.path.basename(pdf),
                  "too_big_for_a4": too_big, "placed": sum(len(p) for p in pages)}, ensure_ascii=False))
