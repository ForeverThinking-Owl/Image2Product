"""Fixed local CAD study. The only inputs are the adapter's checked snapshot and plan."""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from structure_engine import build, check, contacts, read_step, xyz


def drill(cq, core, holes, key):
    cutters = []
    for hole in holes:
        start, axis = xyz(hole["entry_mm"]), xyz(hole["direction"])
        radius, depth = float(hole["diameter_mm"])/2, float(hole["depth_mm"])
        envelope = cq.Solid.makeCylinder(radius + hole["min_edge_web_mm"],
                                         depth + hole["min_bottom_web_mm"], start, axis)
        check(math.isclose(core.intersect(envelope).Volume(), envelope.Volume(), rel_tol=1e-8, abs_tol=1e-7),
              "Hole clearance exceeds actual substrate: " + hole["hole_id"])
        cutters.append(cq.Solid.makeCylinder(radius, depth, start, axis))
    if not cutters:
        return core
    result = core.cut(*cutters).Solids()
    removed = math.fsum(c.Volume() for c in cutters)
    check(len(result) == 1 and result[0].isValid() and
          math.isclose(core.Volume()-result[0].Volume(), removed, rel_tol=1e-7, abs_tol=1e-5),
          "Bore volume or solid mismatch: " + key)
    return result[0]


def main():
    import cadquery as cq
    data = json.loads(Path("input.json").read_bytes())
    model, study = data["geometry"], data["study"]
    originals = {p["id"]: build(cq, p) for p in model["members"]}
    contacts(read_step(cq, originals), model["contacts"])
    assembly = cq.Assembly(name="structure_assembly")
    machined, rows = {}, []
    for p in study["members"]:
        key = p["part_id"]
        core = build(cq, dict(p["core"], id=key))
        holes = [h for h in study["joinery"]["holes"] if h["part_id"] == key]
        solid = drill(cq, core, holes, key)
        machined[key] = solid
        assembly.add(solid, name=key)
        rows.append({"part_id": key, "hole_count": len(holes), "core_volume_mm3": core.Volume(),
                     "net_volume_mm3": solid.Volume()})
    assembly.export("drilled-cores.step")
    verified = read_step(cq, machined, "drilled-cores.step")
    return {"ok": True, "cadquery_version": cq.__version__, "step_solids": len(verified),
            "members": rows, "checks": ["PARENT_STEP_OVERLAP", "PROFILE_CLEARANCE",
                                       "REMOVED_VOLUME", "CORE_STEP_OVERLAP"]}


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
