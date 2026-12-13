"""Rebuild the reference cores and measure the actual pinned STEP solids."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from structure_engine import build, check, read_step
from structure_process_engine import drill


def main():
    import cadquery as cq
    data = json.loads(Path("input.json").read_bytes())
    expected = {}
    for part in data["members"]:
        key = part["part_id"]
        core = build(cq, dict(part["core"], id=key))
        expected[key] = drill(cq, core, [h for h in data["holes"] if h["part_id"] == key], key)
    solids = read_step(cq, expected, "drilled-cores.step")
    for point in data["points"]:
        solid = solids[point["part_id"]]
        xyz = tuple(map(float, point["point_mm"]))
        check(solid.isInside(xyz, tolerance=1e-7), "Point outside drilled substrate: " + point["id"])
    return {"ok": True, "cadquery_version": cq.__version__,
            "measured": {k: {"volume_mm3": v.Volume(), "center_mm": v.Center().toTuple()}
                         for k, v in solids.items()}}


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
