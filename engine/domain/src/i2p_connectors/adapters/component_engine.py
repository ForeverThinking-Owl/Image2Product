"""Validate nested solids and actual planar mating interfaces before and after STEP."""
from collections import defaultdict
import json
import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from structure_engine import build, check, export, read_step


def partition(cq, model):
    envelopes, solids = {}, {}
    owners = defaultdict(list)
    for part in model["members"]:
        key = part["id"]
        outer = envelopes[key] = build(cq, part)
        inner = part.get("inner")
        if inner:
            core = envelopes[inner]
            pieces = outer.cut(core).Solids()
            check(len(pieces) == 1 and pieces[0].isValid() and len(pieces[0].Shells()) == 2 and
                  math.isclose(pieces[0].Volume(), outer.Volume()-core.Volume(), rel_tol=1e-7, abs_tol=1e-6),
                  "Invalid nested layer: " + key)
            solids[key] = pieces[0]
        else:
            solids[key] = outer
        owners[part["instance"]].append(key)
    return solids, owners


def main():
    import cadquery as cq
    if sys.argv[1:] == ["--probe"]:
        cube = cq.Solid.makeBox(1, 1, 1)
        check(cube.isValid(), "Invalid CadQuery test solid")
        try:
            import ezdxf
            import reportlab
            drawings = dict(available=True,ezdxf=ezdxf.__version__,reportlab=reportlab.Version)
        except ImportError:
            drawings = dict(available=False,reason="Full panel export needs ezdxf and ReportLab in the CAD environment.")
        return {"available": True, "version": cq.__version__, "scope": "component solid", "drawings": drawings}
    model = json.loads(Path("geometry.json").read_bytes())
    if "fabrication" in model:
        from fitting_engine import machine
        solids,owners,checks = machine(cq,model)
        return dict(export(cq,model,solids,owners,deflection=0.0001),**checks)
    solids, owners = partition(cq, model)
    if model["base_count"]:
        base = {p["id"]: solids[p["id"]] for p in model["members"][:model["base_count"]]}
        read_step(cq, base, "parent.step")
    # Avoid over-tessellating spherical corners. The mesh still has to pass
    # the shared per-solid bounds and net-volume checks against exact CAD.
    return export(cq, model, solids, owners, deflection=0.0005)


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
