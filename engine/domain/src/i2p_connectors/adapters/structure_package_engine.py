"""Fixed local DXF export and readback. Each file uses one positive-axis frame."""
import json
import math
import sys
from pathlib import Path


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def near(a, b):
    return math.isclose(a, b, rel_tol=0, abs_tol=1e-7)


def outline(view):
    w, h = view["span_mm"]
    shape = view["profile"]
    kind = shape["type"]
    if kind == "polygon":
        return [(x, y, 0) for x, y in shape["points_mm"]]
    if kind == "rounded_rectangle":
        r = shape["radius_mm"]
        b = math.tan(math.pi/8)
        return [(r, 0, 0), (w-r, 0, b), (w, r, 0), (w, h-r, b),
                (w-r, h, 0), (r, h, b), (0, h-r, 0), (0, r, b)]
    check(kind in ("box", "datum"), "Unknown drawing profile")
    return [(0, 0, 0), (w, 0, 0), (w, h, 0), (0, h, 0)]


def circle_ok(entity, x, y, radius):
    p = entity.dxf.center
    return entity.dxftype() == "CIRCLE" and near(p.x, x) and near(p.y, y) and near(entity.dxf.radius, radius)


def draw(ezdxf, view, path):
    doc = ezdxf.new("R2010", units=ezdxf.units.MM)
    for layer, color in (("CORE", 7), ("DATUM", 8), ("BLIND", 1), ("REVIEW", 3)):
        doc.layers.add(layer, color=color)
    space = doc.modelspace()
    w, h = view["span_mm"]
    profile = view["profile"]["type"]
    layer = "DATUM" if profile == "datum" else "CORE"
    if profile == "cylinder":
        space.add_circle((w/2, h/2), w/2, dxfattribs={"layer": layer})
    else:
        space.add_lwpolyline(outline(view), format="xyb", close=True, dxfattribs={"layer": layer})
    labels = [view["label"], view["dimensions"], "HOLD / 1:1 MM / NO MACHINE USE"]
    for hole in view["holes"]:
        x, y = hole["point_mm"]
        space.add_circle((x, y), float(hole["diameter_mm"])/2, dxfattribs={"layer": "BLIND"})
        labels.append(hole["label"])
    height = max(1.5, min(8, w/65))
    for i, text in enumerate(labels, 1):
        space.add_text(text, height=height, dxfattribs={"layer": "REVIEW", "insert": (0, -2*i*height)})
    doc.saveas(path)
    saved = ezdxf.readfile(path)
    audit = saved.audit()
    check(not audit.errors and not audit.fixes and saved.units == ezdxf.units.MM, "DXF header or audit error")
    entities = list(saved.modelspace())
    check(len(entities) == 1+len(labels)+len(view["holes"]), "Unexpected DXF entity count")
    border = entities[0]
    check(border.dxf.layer == layer, "Wrong DXF layer")
    if profile == "cylinder":
        check(circle_ok(border, w/2, h/2, w/2), "Wrong circular outline")
    else:
        actual, expected = list(border.get_points("xyb")), outline(view)
        check(border.closed and len(actual) == len(expected) and
              all(near(a, b) for p, q in zip(actual, expected) for a, b in zip(p, q)), "Outline mismatch")
    for entity, hole in zip(entities[1:], view["holes"]):
        check(entity.dxf.layer == "BLIND" and circle_ok(entity, *hole["point_mm"], float(hole["diameter_mm"])/2),
              "Blind hole mismatch")
    check([e.dxf.text for e in entities[-len(labels):]] == labels, "Drawing notes mismatch")


def main():
    import ezdxf
    views = json.loads(Path("views.json").read_bytes())
    for i, view in enumerate(views, 1):
        draw(ezdxf, view, Path(f"{i:03}.dxf"))
    return {"ok": True, "ezdxf_version": ezdxf.__version__, "drawings": len(views),
            "blind_circles": sum(len(v["holes"]) for v in views)}


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
