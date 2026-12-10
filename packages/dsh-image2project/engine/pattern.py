"""Turn a pattern template into a sewable sheet.

A sewing pattern is not a mesh unfolded. It is a designed set of flat pieces:
where the cuts go, which edge joins which, and where the seam allowance may
exist (never on a fold). This engine takes such a template as data, emits the
sheet, and then checks the things a sewer checks before cutting.

It refuses to call a piece cuttable when its own outline crosses itself.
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


def signed_area(points):
    total = 0.0
    n = len(points)
    for i in range(n):
        x1, y1 = points[i]
        x2, y2 = points[(i + 1) % n]
        total += x1 * y2 - x2 * y1
    return total / 2.0


def ccw(points):
    return points if signed_area(points) > 0 else list(reversed(points))


def _orientation(a, b, c):
    v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if abs(v) < 1e-9:
        return 0
    return 1 if v > 0 else -1


def _on_segment(a, b, c):
    return (min(a[0], b[0]) - 1e-9 <= c[0] <= max(a[0], b[0]) + 1e-9
            and min(a[1], b[1]) - 1e-9 <= c[1] <= max(a[1], b[1]) + 1e-9)


def segments_cross(p1, p2, p3, p4):
    o1 = _orientation(p1, p2, p3)
    o2 = _orientation(p1, p2, p4)
    o3 = _orientation(p3, p4, p1)
    o4 = _orientation(p3, p4, p2)
    if o1 != o2 and o3 != o4:
        return True
    if o1 == 0 and _on_segment(p1, p2, p3):
        return True
    if o2 == 0 and _on_segment(p1, p2, p4):
        return True
    if o3 == 0 and _on_segment(p3, p4, p1):
        return True
    if o4 == 0 and _on_segment(p3, p4, p2):
        return True
    return False


def count_self_intersections(points):
    """How many non-adjacent segment pairs cross. Zero means the piece is cuttable."""
    n = len(points)
    hits = 0
    for i in range(n):
        a1, a2 = points[i], points[(i + 1) % n]
        for j in range(i + 1, n):
            if abs(i - j) <= 1 or (i == 0 and j == n - 1):
                continue
            b1, b2 = points[j], points[(j + 1) % n]
            if segments_cross(a1, a2, b1, b2):
                hits += 1
    return hits


def point_segment_distance(p, a, b):
    ax, ay = a
    bx, by = b
    px, py = p
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def ring_clearance(a, b):
    """Smallest distance between two closed rings."""
    best = float("inf")
    for ring_a, ring_b in ((a, b), (b, a)):
        for i in range(len(ring_a)):
            p = ring_a[i]
            for j in range(len(ring_b)):
                best = min(best, point_segment_distance(p, ring_b[j], ring_b[(j + 1) % len(ring_b)]))
    return best


def offset_outline(points, seam_mm):
    """Outward offset with beveled corners.

    A vertex bisector spikes on a sharp corner (the push is seam/sin(half)),
    and a spike is a self-intersection. Where the miter would be long, this
    bevels instead: two points, no crossing, still seam_mm of allowance.
    """
    pts = ccw(points)
    n = len(pts)
    edges = []
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        if ln < 1e-9:
            edges.append(None)
            continue
        nx, ny = dy / ln, -dx / ln
        edges.append(((a[0] + nx * seam_mm, a[1] + ny * seam_mm),
                      (b[0] + nx * seam_mm, b[1] + ny * seam_mm)))
    out = []
    for i in range(n):
        prev_edge = edges[(i - 1) % n]
        cur_edge = edges[i]
        if prev_edge is None or cur_edge is None:
            continue
        prev_end = prev_edge[1]
        cur_start = cur_edge[0]
        gap = dist(prev_end, cur_start)
        # shrinking (a hole) always uses the corner itself: beveling inward puts the
        # two points in the wrong order and loops the outline at every vertex
        if seam_mm < 0 or gap <= seam_mm * 1.2:
            out.append(((prev_end[0] + cur_start[0]) / 2.0, (prev_end[1] + cur_start[1]) / 2.0))
        else:
            out.append(prev_end)
            out.append(cur_start)
    clean = []
    for p in out:
        if not clean or dist(clean[-1], p) > 0.01:
            clean.append(p)
    if len(clean) > 2 and dist(clean[0], clean[-1]) < 0.01:
        clean.pop()
    return clean


def layout(pieces, gap_mm=12.0):
    cursor_x = 0.0
    for pc in pieces:
        # measure before moving: the width of a piece does not depend on where it sits
        minx = min(p[0] for p in pc["cut"])
        miny = min(p[1] for p in pc["cut"])
        width = max(p[0] for p in pc["cut"]) - minx
        for key in ("net", "cut"):
            pc[key] = [(p[0] - minx + cursor_x, p[1] - miny) for p in pc[key]]
        for key in ("net_holes", "cut_holes"):
            if key in pc:
                pc[key] = [[(p[0] - minx + cursor_x, p[1] - miny) for p in ring] for ring in pc[key]]
        cursor_x += width + gap_mm
    return pieces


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
        for hc in pc.get("cut_holes", []):
            body.append('<polygon points="%s" fill="#ffffff" stroke="#111" stroke-width="0.8"/>'
                        % " ".join("%.2f,%.2f" % (p[0], p[1]) for p in hc))
        for hn in pc.get("net_holes", []):
            body.append('<polygon points="%s" fill="none" stroke="#b45309" stroke-width="0.5" stroke-dasharray="3 2"/>'
                        % " ".join("%.2f,%.2f" % (p[0], p[1]) for p in hn))
        body.append('<polygon points="%s" fill="none" stroke="#b45309" stroke-width="0.5" stroke-dasharray="3 2"/>' % net)
        cx = sum(p[0] for p in pc["net"]) / len(pc["net"])
        cy = sum(p[1] for p in pc["net"]) / len(pc["net"])
        body.append('<text x="%.2f" y="%.2f" font-size="7" text-anchor="middle" fill="#111">%s</text>' % (cx, cy - 2, pc["label"]))
        body.append('<text x="%.2f" y="%.2f" font-size="4.5" text-anchor="middle" fill="#555">%s</text>' % (cx, cy + 5, pc["qty_note"]))
    body.append('<rect x="%.2f" y="%.2f" width="100" height="100" fill="none" stroke="#999" stroke-width="0.4"/>' % (minx + 10, miny + 10))
    body.append('<text x="%.2f" y="%.2f" font-size="6" fill="#999">100 mm</text>' % (minx + 10, miny + 8))
    svg = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<svg xmlns="http://www.w3.org/2000/svg" width="%.2fmm" height="%.2fmm" viewBox="%.2f %.2f %.2f %.2f">\n'
           '<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" fill="#ffffff"/>\n'
           '<text x="%.2f" y="%.2f" font-size="8" fill="#111">%s - seam %s mm, 1:1, do not scale when printing</text>\n'
           '%s\n</svg>\n') % (
        w, h, minx, miny, w, h, minx, miny, w, h,
        minx + 10, miny - 14, template.get("title", "pattern"), seam_mm, "\n".join(body))
    with open(out_path, "w", encoding="utf-8") as fh:
        fh.write(svg)
    return {"file": os.path.basename(out_path), "width_mm": round(w, 2), "height_mm": round(h, 2)}


def png_preview(template, pieces, out_path):
    from PIL import Image, ImageDraw
    s = 3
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
        for hc in pc.get("cut_holes", []):
            d.polygon([((p[0]-minx)*s, (p[1]-miny)*s) for p in hc], fill=(250, 246, 238), outline=(25, 25, 25))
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
    broken = []
    for piece in template["pieces"]:
        net = [(p[0] * scale, p[1] * scale) for p in piece["outline"]]
        fold = set(piece.get("fold_edge_segments", []))
        if fold:
            cut = []
            n = len(net)
            for i in range(n):
                a, b = net[i], net[(i + 1) % n]
                if i in fold:
                    cut.append(a)
                else:
                    dx, dy = b[0] - a[0], b[1] - a[1]
                    ln = math.hypot(dx, dy) or 1e-9
                    nx, ny = dy / ln, -dx / ln
                    cut.append((a[0] + nx * seam_mm, a[1] + ny * seam_mm))
                    cut.append((b[0] + nx * seam_mm, b[1] + ny * seam_mm))
        else:
            cut = offset_outline(net, seam_mm)
        # a hole is the other way round: its cut line is smaller than its seam line,
        # because the allowance has to live in the material around the opening
        net_holes, cut_holes = [], []
        for hole in piece.get("holes", []):
            hpts = [(p[0] * scale, p[1] * scale) for p in hole]
            net_holes.append(hpts)
            cut_holes.append(offset_outline(hpts, -seam_mm))
        net_x = count_self_intersections(net)
        cut_x = count_self_intersections(cut)
        for hpts in net_holes:
            net_x += count_self_intersections(hpts)
        for hpts in cut_holes:
            cut_x += count_self_intersections(hpts)
        if net_x or cut_x:
            broken.append({"piece": piece["id"], "net_crossings": net_x, "cut_crossings": cut_x})
        # holes must not touch each other or the outline, and the strip of cloth
        # between them has to be wide enough to turn a seam: two holes that merely
        # do not cross still produce a piece nobody can sew
        tight = []
        for i in range(len(net_holes)):
            gap = ring_clearance(net_holes[i], net)
            if gap < 12.0:
                tight.append({"pair": "hole %d seam <-> outline seam" % i, "clearance_mm": round(gap, 2)})
            for j in range(i + 1, len(net_holes)):
                gap = ring_clearance(net_holes[i], net_holes[j])
                if gap < 12.0:
                    tight.append({"pair": "hole %d seam <-> hole %d seam" % (i, j), "clearance_mm": round(gap, 2)})
        if tight:
            broken.append({"piece": piece["id"], "tight_clearance": tight})
        pieces.append({"label": piece["id"], "qty_note": "x%s" % piece.get("qty", 1),
                       "net": net, "cut": cut, "net_holes": net_holes, "cut_holes": cut_holes})

    pieces = layout(pieces)

    seam_report = []
    by_id = {pc["id"]: pc for pc in template["pieces"]}
    for piece in template["pieces"]:
        for seam in piece.get("seams", []):
            pair = seam.get("pair")
            if not pair:
                continue
            other_id, other_edge = pair.split(".")
            copies = 1
            if "*" in other_edge:
                other_edge, n = other_edge.split("*")
                copies = int(n)
            other = by_id.get(other_id)
            if not other:
                seam_report.append({"seam": piece["id"] + "." + seam["edge"], "status": "MISMATCH", "error": "paired piece missing"})
                continue
            def edge_points(doc, name):
                return [(p[0] * scale, p[1] * scale) for p in doc.get("seam_edges", {}).get(name, [])]
            la = polyline_length(edge_points(piece, seam["edge"]))
            lb = polyline_length(edge_points(other, other_edge)) * copies
            diff = abs(la - lb) / max(la, lb, 1e-9) * 100
            seam_report.append({
                "seam": piece["id"] + "." + seam["edge"] + " <-> " + pair + ("  (one edge to %d)" % copies if copies > 1 else ""),
                "length_mm": round(la, 2), "pair_length_mm": round(lb, 2),
                "difference_pct": round(diff, 2),
                "status": "ok" if diff <= 1.5 else "MISMATCH",
            })

    # a neck is not one edge against one edge: it is a loop of edges against a loop
    ring_report = []
    for ring in template.get("rings", []):
        def total(side):
            acc = 0.0
            for ref in ring.get(side, []):
                doc = by_id.get(ref["piece"])
                if not doc:
                    return None
                pts = [(p[0] * scale, p[1] * scale) for p in doc.get("seam_edges", {}).get(ref["edge"], [])]
                acc += polyline_length(pts) * int(ref.get("copies", 1))
            return acc
        a, b = total("a"), total("b")
        if a is None or b is None:
            ring_report.append({"ring": ring.get("id"), "status": "MISMATCH", "error": "piece not found"})
            continue
        diff = abs(a - b) / max(a, b, 1e-9) * 100
        ring_report.append({
            "ring": ring.get("id"),
            "a_mm": round(a, 2), "b_mm": round(b, 2),
            "difference_pct": round(diff, 2),
            "status": "ok" if diff <= 1.5 else "MISMATCH",
            "note": ring.get("note"),
        })

    svg = svg_sheet(template, pieces, seam_mm, os.path.join(out_dir, "pattern-1to1.svg"))
    png = png_preview(template, pieces, os.path.join(out_dir, "pattern-preview.png"))
    meta = {
        "ok": True,
        "template": template.get("id"),
        "title": template.get("title"),
        "pieces": len(pieces),
        "piece_list": [{"id": p["label"], "qty": p["qty_note"], "net_area_mm2": round(abs(signed_area(p["net"])), 1)} for p in pieces],
        "seam_mm": seam_mm,
        "seams": seam_report,
        "rings": ring_report,
        "mismatches": (sum(1 for s in seam_report if s.get("status") == "MISMATCH")
                       + sum(1 for r in ring_report if r.get("status") == "MISMATCH")),
        "self_intersections": broken,
        "clearance_rule": "hole seams at least 12 mm apart, so the two allowances do not fight",
        "cuttable": (not broken
                     and not any(s.get("status") == "MISMATCH" for s in seam_report)
                     and not any(r.get("status") == "MISMATCH" for r in ring_report)),
        "sheet": svg,
        "preview": png,
        "notes": [
            "the dashed line is the seam line; the solid line is the cut line",
            "fold edges get no allowance: the cut sits on the fold",
            "differences under 1.5% are normal ease, not an error",
            "a piece whose outline crosses itself is reported, not exported as good",
        ],
    }
    with open(os.path.join(out_dir, "pattern.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=2)
    emit(meta)


if __name__ == "__main__":
    main()
