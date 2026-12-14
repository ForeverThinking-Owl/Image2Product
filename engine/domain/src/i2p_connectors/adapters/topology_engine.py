"""Generate exact local surface zones and recheck their clipped interfaces."""
import json
import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from structure_engine import AXES, bounds, build, check, export
from surface_engine import body

COLORS = ("#167974", "#DF955B", "#5085A2", "#B76362", "#9E895A", "#7174A2")


def flat_faces(solid, axis, at):
    # Ruled sides of a trimmed Bezier solid may remain non-analytic in STEP.
    for face in solid.Faces():
        box = bounds(face)
        if abs(box[axis]-at) < 1e-5 and abs(box[axis+3]-at) < 1e-5:
            yield face


def make_zone(cq, cell, mask, half_turn=None):
    x, y = cell["origin_mm"]
    w, d = cell["span_mm"]
    poles = cell["heights_mm"]
    volume = w*d*math.fsum(map(math.fsum, poles))/16
    if min(map(min, poles)) == max(map(max, poles)):
        raw = cq.Solid.makeBox(w, d, poles[0][0])
    else:
        raw = body(cq, w, d, dict(heights_mm=poles, volume_mm3=volume))
    raw = raw.translate((x, y, 0))
    if mask is None:
        return raw
    pieces = raw.intersect(mask).Solids()
    # Tangencies at a rounded corner can produce an empty Boolean result.
    # A half turn about the outline's center preserves this exact mask.
    if not pieces and half_turn is not None:
        start, end = half_turn
        rotated = raw.rotate(start, end, 180).intersect(mask)
        pieces = [piece.rotate(start, end, -180) for piece in rotated.Solids()]
    if not pieces:
        return None
    check(len(pieces) == 1, "Disconnected region in " + cell["id"] + ". Refine the grid.")
    part = pieces[0]
    check(part.isValid() and 0 < part.Volume() <= volume*(1+1e-6), "Invalid clipped zone " + cell["id"])
    return part


def main():
    import cadquery as cq
    plan = json.loads(Path("plan.json").read_bytes())
    layout = plan["layout"]
    w, d = plan["span_mm"]
    h = max(max(map(max, c["heights_mm"])) for c in layout["cells"])
    profile = plan["footprint"]
    mask = None
    area = w*d
    if profile["type"] != "box":
        mask = build(cq, dict(id="outline", origin_mm=dict.fromkeys(AXES, 0),
                              size_mm=dict(x=w, y=d, z=h+1), profile=profile))
        area = mask.Volume()/(h+1)
    half_turn = None
    if profile["type"] == "rounded_rectangle":
        half_turn = ((w/2, d/2, 0), (w/2, d/2, 1))
    solids, members, empty = {}, [], []
    for i, cell in enumerate(layout["cells"]):
        key = cell["id"]
        part = make_zone(cq, cell, mask, half_turn)
        if part is None:
            empty.append(key)
            continue
        solids[key] = part
        box = bounds(part)
        size = [box[j+3]-box[j] for j in range(3)]
        check(min(size) >= 0.1, "Clipped zone below 0.1 mm: " + key)
        shift = [(box[j]+size[j]/2-span/2)*0.42 for j, span in enumerate((w, d))]+[0]
        members.append(dict(id=key, kind="block", color=COLORS[i % len(COLORS)], profile=dict(type="surface_zone"),
                            origin_mm=dict(zip(AXES, box)), size_mm=dict(zip(AXES, size)), explode_mm=shift))
    covered = math.fsum(f.Area() for solid in solids.values() for f in flat_faces(solid, 2, 0))
    check(solids and math.isclose(covered, area, rel_tol=1e-6), "Footprint coverage mismatch")
    pairs = [dict(row, area_mm2=h*row["length_mm"], optional=True) for row in layout["potential_interfaces"]
             if row["from"] in solids and row["to"] in solids]
    model = dict(members=members, contacts=pairs, envelope_mm=dict(x=w, y=d, z=max(bounds(s)[5] for s in solids.values())))
    report = export(cq, model, solids, deflection=0.0001, face_selector=flat_faces)
    report.update(footprint_mm2=area, covered_mm2=covered, empty_cells=empty)
    model["contacts"] = report["contacts"] = [r for r in report["contacts"] if r["area_mm2"] > 0]
    Path("geometry.json").write_text(json.dumps(model, allow_nan=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
