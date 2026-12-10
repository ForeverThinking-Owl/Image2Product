"""Lay the pattern onto A4 pages at 1:1 and draw the marks a sewer needs."""
from __future__ import annotations

import importlib.util
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("pat", os.path.join(HERE, "pattern.py"))
pat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pat)

DPI = 300
PX = DPI / 25.4            # pixels per millimetre
A4 = (210.0, 297.0)
MARGIN = 8.0

argv = sys.argv[1:]
tpl_path = argv[argv.index("--template") + 1]
out_dir = argv[argv.index("--out-dir") + 1]
seam_mm = float(argv[argv.index("--seam") + 1]) if "--seam" in argv else 8.0

template = json.load(open(tpl_path, encoding="utf-8"))
scale = float(template.get("scale", 1.0))

pieces = []
for piece in template["pieces"]:
    net = [(p[0] * scale, p[1] * scale) for p in piece["outline"]]
    cut = pat.offset_outline(net, seam_mm)
    pieces.append({"id": piece["id"], "qty": piece.get("qty", 1), "net": net, "cut": cut})
pieces = pat.layout(pieces)

# alignment marks: the two ends of every named seam edge, pulled 5 mm inward
marks = []
for piece in template["pieces"]:
    target = next(p for p in pieces if p["id"] == piece["id"])
    for name, pts in (piece.get("seam_edges") or {}).items():
        if len(pts) < 2:
            continue
        for p in (pts[0], pts[-1]):
            marks.append((target["id"], p[0] * scale, p[1] * scale))

minx = min(min(p[0] for p in pc["cut"]) for pc in pieces)
miny = min(min(p[1] for p in pc["cut"]) for pc in pieces)
maxx = max(max(p[0] for p in pc["cut"]) for pc in pieces)
maxy = max(max(p[1] for p in pc["cut"]) for pc in pieces)
# keep the laid-out x offsets, shift to the origin for tiling
for pc in pieces:
    pc["net"] = [(p[0] - minx, p[1] - miny) for p in pc["net"]]
    pc["cut"] = [(p[0] - minx, p[1] - miny) for p in pc["cut"]]
Sheet = (maxx - minx, maxy - miny)

from PIL import Image, ImageDraw, ImageFont

def load_font(size_px):
    for name in ("arial.ttf", "segoeui.ttf", "calibri.ttf", "DejaVuSans.ttf"):
        for root in (r"C:\Windows\Fonts", "/usr/share/fonts/truetype/dejavu"):
            p = os.path.join(root, name)
            if os.path.exists(p):
                try:
                    return ImageFont.truetype(p, size_px)
                except Exception:
                    pass
    return ImageFont.load_default()

F_BIG = load_font(64)
F_MID = load_font(38)
F_SMALL = load_font(28)

usable_w = A4[0] - 2 * MARGIN
usable_h = A4[1] - 2 * MARGIN
tiles_x = max(1, math.ceil(Sheet[0] / usable_w))
tiles_y = max(1, math.ceil(Sheet[1] / usable_h))

pages = []
for ty in range(tiles_y):
    for tx in range(tiles_x):
        img = Image.new("RGB", (int(A4[0] * PX), int(A4[1] * PX)), (255, 255, 255))
        d = ImageDraw.Draw(img)
        ox = MARGIN - tx * usable_w
        oy = MARGIN - ty * usable_h

        def T(p):
            return ((p[0] + ox) * PX, (p[1] + oy) * PX)

        # tile border: where a piece continues onto the next page
        d.rectangle([0, 0, img.width - 1, img.height - 1], outline=(210, 210, 210))
        for pc in pieces:
            cut = [T(p) for p in pc["cut"]]
            net = [T(p) for p in pc["net"]]
            d.polygon(cut, outline=(20, 20, 20), fill=(253, 248, 240))
            d.line(net + [net[0]], fill=(180, 83, 9), width=1)
            cx = sum(p[0] for p in net) / len(net)
            cy = sum(p[1] for p in net) / len(net)
            d.text((cx - 40, cy - 40), pc["id"], fill=(20, 20, 20), font=F_BIG)
            d.text((cx - 40, cy + 30), "x%s" % pc["qty"], fill=(90, 90, 90), font=F_MID)
        for pid, mx, my in marks:
            if pid not in [p["id"] for p in pieces]:
                continue
            X, Y = T((mx, my))
            d.line([X - 9, Y, X + 9, Y], fill=(20, 20, 130), width=3)
            d.line([X, Y - 9, X, Y + 9], fill=(20, 20, 130), width=3)
        # calibration square goes in the free space below the pieces
        if tx == 0 and ty == 0:
            sx = MARGIN + 2
            sy = MARGIN + Sheet[1] + 12
            X0, Y0 = sx * PX, sy * PX
            d.rectangle([X0, Y0, X0 + 100 * PX, Y0 + 100 * PX], outline=(120, 120, 120), width=2)
            d.text((X0 + 4, Y0 + 4), "100 mm - measure this", fill=(120, 120, 120), font=F_SMALL)
        d.text((MARGIN * PX, 12), "%s  |  seam allowance %s mm  |  1:1, do not scale" % (template.get("id"), seam_mm), fill=(40, 40, 40), font=F_MID)
        d.text((MARGIN * PX, 12 + 46), "solid = cut line   orange = seam line   + = align mark", fill=(110, 110, 110), font=F_SMALL)
        pages.append(img)

os.makedirs(out_dir, exist_ok=True)
pdf_path = os.path.join(out_dir, "%s-1to1.pdf" % template.get("id", "pattern"))
pages[0].save(pdf_path, "PDF", resolution=DPI, save_all=True, append_images=pages[1:])
pages[0].save(os.path.join(out_dir, "page1.png"))

print(json.dumps({
    "ok": True,
    "sheet_mm": [round(Sheet[0], 1), round(Sheet[1], 1)],
    "a4_tiles": [tiles_x, tiles_y],
    "pages": len(pages),
    "pdf": os.path.basename(pdf_path),
    "marks": len(marks),
    "fits_one_a4": tiles_x * tiles_y == 1,
}, ensure_ascii=False))
