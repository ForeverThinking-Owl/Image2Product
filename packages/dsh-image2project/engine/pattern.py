"""Turn a pattern template into a sewable sheet.

A sewing pattern is not a mesh unfolded. It is a designed set of flat pieces:
where the cuts go, which edge joins which, and where the seam allowance is
allowed to exist (never on a fold). This engine takes such a template as data
and emits the sheet, then checks the thing a sewer would check first: do the
two edges of a seam actually measure the same?

Usage: python pattern.py --template <json> --out-dir <dir> [--seam 8]
"""
from __future__ import annotations

import json
import math
import os
import sys


def emit(payload, code=0):
    sys.stdout.buffer.write((json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8"))
    sys.stdout.buffer.flush()
    raise SystemExit(code)


def dist(a, b):
    return math.hypot(b[0] - a[0], b[1] - a[1])


def polyline_length(points):
    return sum(dist(points[i], points[i + 1]) for i in range(len(points) - 1))


def offset_outline(points, seam_mm, closed=True):
    """Push a closed outline outwards by seam_mm along each vertex bisector."""
    n = len(points)
    out = []
    for i in range(n):
        prev = points[(i - 1) % n]
        cur = points[i]
        nxt = points[(i + 1) % n]
        v1 = (cur[0] - prev[0], cur[1] - prev[1])
        v2 = (nxt[0] - cur[0], nxt[1] - cur[1])
        l1 = math.hypot(*v1) or 1e-9
        l2 = math.hypot(*v2) or 1e-9
        v1 = (v1[0] / l1, v1[1] / l1)
        v2 = (v2[0] / l2, v2[1] / l2)
        # outward normal of this vertex: average of the two edge normals
        n1 = (v1[1], -v1[0])
        n2 = (v2[1], -v2[0])
        nx, ny = n1[0] + n2[0], n1[1] + n2[1]
        nl = math.hypot(nx, ny)
        if nl < 1e-6:
            nx, ny, nl = n1[0], n1[1], 1.0
        nx, ny = nx / nl, ny / nl
        cos_half = max(0.35, (nx * n1[0] + ny * n1[1]))
        push = seam_mm / cos_half
        out.append((cur[0] + nx * push, cur[1] + ny * push))
    return out


def svg_sheet(template, pieces, seam_mm, out_path):
    pad = 40
    minx = min(min(p[0] for p in pc["cut"]) for pc in pieces) - pad
    miny = min(min(p[1] for p in pc["cut"]) for pc in pieces) - pad
    maxx = max(max(p[0] for p in pc["cut"]) for pc in pieces) + pad
    maxy = max(max(p[1] for p in pc["cut"]) for pc in pieces) + pad
    w, h = maxx - minx, maxy - miny
    body = []
    for pc in pieces:
        cut = " ".join("%.2f,%.2f" % (p[0], p[1]) for p in pc["cut"])
        net = " ".join("%.2f,%.2f" % (p[0], p[1]) for p in pc["net"])
        body.append('<polygon points="%s" fill="#fdf6ec" stroke="#111" stroke-width="0.8"/>' % cut)
        body.append('<polygon points="%s" fill="none" stroke="#b45309" stroke-width="0.5" stroke-dasharray="3 2"/>' % net)
        cx = sum(p[0] for p in pc["net"]) / len(pc["net"])
        cy = sum(p[1] for p in pc["net"]) / len(pc["net"])
        body.append('<text x="%.2f" y="%.2f" font-size="7" text-anchor="middle" fill="#111">%s</text>'
                    % (cx, cy - 2, pc["label"]))
        body.append('<text x="%.2f" y="%.2f" font-size="4.5" text-anchor="middle" fill="#555">%s</text>'
                    % (cx, cy + 5, pc["qty_note"]))
    # 100 mm calibration square: print it, measure it, believe nothing else
    body.append('<rect x="%.2f" y="%.2f" width="100" height="100" fill="none" stroke="#999" stroke-width="0.4"/>' % (minx + 10, miny + 10))
    body.append('<text x="%.2f" y="%.2f" font-size="6" fill="#999">100 mm</text>' % (minx + 10, miny + 8))
    svg = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<svg xmlns="http://www.w3.org/2000/svg" width="%.2fmm" height="%.2fmm" viewBox="%.2f %.2f %.2f %.2f">\n'
           '<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" fill="#ffffff"/>\n'
           '<text x="%.2f" y="%.2f" font-size="8" fill="#111">%s — seam %s mm, 1:1, do not scale when printing</text>\n'
           '%s\n</svg>\n') % (
        w, h, minx, miny, w, h,
        minx, miny, w, h,
        minx + 10, miny - 14, template.get("title", "pattern"), seam_mm,
        "\n".join(body))
    with open(out_path, "w", encoding="utf-8") as fh:
        fh.write(svg)
    return {"file": os.path.basename(out_path), "width_mm": round(w, 2), "height_mm": round(h, 2)}


def png_preview(template, pieces, out_path):
    from PIL import Image, ImageDraw
    s = 3  # px per mm
    pad = 30
    minx = min(min(p[0] for p in pc["cut"]) for pc in pieces) - pad
    miny = min(min(p[1] for p in pc["cut"]) for pc in pieces) - pad
    maxx = max(max(p[0] for p in pc["cut"]) for pc in pieces) + pad
    maxy = max(max(p[1] for p in pc["cut"]) for pc in pieces) + pad
    img = Image.new("RGB", (int((maxx - minx) * s), int((maxy - miny) * s)), (250, 246, 238))
    d = ImageDraw.Draw(img)
    for pc in pieces:
        cut = [((p[0] - minx) * s, (p[1] - miny) * s) for p in pc["cut"]]
        net = [((p[0] - minx) * s, (p[1] - miny) * s) for p in pc["net"]]
        d.polygon(cut, fill=(255, 253, 247), outline=(25, 25, 25))
        d.line(net + [net[0]], fill=(180, 83, 9), width=1)
        cx = sum(p[0] for p in net) / len(net)
        cy = sum(p[1] for p in net) / len(net)
        d.text((cx - 8, cy - 4), pc["label"], fill=(20, 20, 20))
    img.save(out_path)
    return {"file": os.path.basename(out_path), "px": [img.width, img.height]}


def main():
    argv = sys.argv[1:]

    def arg(name, default=None):
        return argv[argv.index(name) + 1] if name in argv else default

    tpl_path = arg("--template")
    out_dir = arg("--out-dir")
    seam_mm = float(arg("--seam", "8"))
    if not tpl_path or not out_dir:
        emit({"ok": False, "error": {"code": "BAD_ARGS", "message": "--template and --out-dir are required"}}, 2)

    with open(tpl_path, encoding="utf-8") as fh:
        template = json.load(fh)
    os.makedirs(out_dir, exist_ok=True)

    scale = float(template.get("scale", 1.0))
    pieces = []
    for piece in template["pieces"]:
        net = [(p[0] * scale, p[1] * scale) for p in piece["outline"]]
        fold = piece.get("fold_edge_segments", [])
        cut = []
        n = len(net)
        for i in range(n):
            a, b = net[i], net[(i + 1) % n]
            if i in fold:
                cut.append(a)  # fold edge: no allowance, the cut is on the fold line
            else:
                seg = [(b[0] - a[0], b[1] - a[1])]
                ln = math.hypot(*seg[0]) or 1e-9
                nx, ny = seg[0][1] / ln, -seg[0][0] / ln
                cut.append((a[0] + nx * seam_mm, a[1] + ny * seam_mm))
                cut.append((b[0] + nx * seam_mm, b[1] + ny * seam_mm))
        # dedupe near-identical points, keeping order
        clean = []
        for p in cut:
            if not clean or dist(clean[-1], p) > 0.01:
                clean.append(p)
        if len(clean) > 2 and dist(clean[0], clean[-1]) < 0.01:
            clean.pop()
        pieces.append({
            "label": piece["id"], "qty_note": "x%s" % piece.get("qty", 1),
            "net": net, "cut": clean,
        })

    # lay the pieces out side by side: a sheet whose pieces overlap cannot be cut
    cursor_x = 0.0
    for pc in pieces:
        minx = min(p[0] for p in pc["cut"])
        for key in ("net", "cut"):
            pc[key] = [(p[0] - minx + cursor_x, p[1]) for p in pc[key]]
        cursor_x += max(p[0] for p in pc["cut"]) + 12.0

    # the check a sewer would make first: paired seam edges must match
    seam_report = []
    piece_by_id = {pc["id"]: pc for pc in template["pieces"]}
    for piece in template["pieces"]:
        for seam in piece.get("seams", []):
            pair = seam.get("pair")
            if not pair:
                continue
            other_id, other_edge = pair.split(".")
            a = piece_by_id.get(other_id)
            if not a:
                seam_report.append({"seam": piece["id"] + "." + seam["edge"], "error": "paired piece missing"})
                continue
            def edge_points(doc, edge_name):
                return [(p[0] * scale, p[1] * scale) for p in doc.get("seam_edges", {}).get(edge_name, [])]
            la = polyline_length(edge_points(piece, seam["edge"]))
            lb = polyline_length(edge_points(a, other_edge))
            diff = abs(la - lb) / max(la, lb, 1e-9) * 100
            seam_report.append({
                "seam": piece["id"] + "." + seam["edge"] + " <-> " + pair,
                "length_mm": round(la, 2), "pair_length_mm": round(lb, 2),
                "difference_pct": round(diff, 2),
                "status": "ok" if diff <= 1.5 else "MISMATCH",
            })

    svg = svg_sheet(template, pieces, seam_mm, os.path.join(out_dir, "pattern-1to1.svg"))
    png = png_preview(template, pieces, os.path.join(out_dir, "pattern-preview.png"))
    meta = {
        "ok": True,
        "template": template.get("id"),
        "title": template.get("title"),
        "pieces": len(pieces),
        "piece_list": [{"id": p["label"], "qty": p["qty_note"], "net_area_mm2": round(abs(sum(
            (p["net"][i][0] * p["net"][(i + 1) % len(p["net"])][1] - p["net"][(i + 1) % len(p["net"])][0] * p["net"][i][1])
            for i in range(len(p["net"]))) / 2), 1)} for p in pieces],
        "seam_mm": seam_mm,
        "seams": seam_report,
        "mismatches": sum(1 for s in seam_report if s.get("status") == "MISMATCH"),
        "sheet": svg,
        "preview": png,
        "notes": [
            "the dashed line is the seam line; the solid line is the cut line",
            "fold edges get no allowance: the cut sits on the fold",
            "differences under 1.5% are normal ease, not an error",
        ],
    }
    with open(os.path.join(out_dir, "pattern.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    emit(meta)


if __name__ == "__main__":
    main()
