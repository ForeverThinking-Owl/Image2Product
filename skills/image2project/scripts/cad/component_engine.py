"""Validate nested solids and actual planar mating interfaces before and after STEP."""
import json
from importlib.util import find_spec
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from structure_engine import check, export
from fitting_engine import machine


def main():
    import cadquery as cq
    if sys.argv[1:] == ["--probe"]:
        cube = cq.Solid.makeBox(1, 1, 1)
        check(cube.isValid(), "Invalid CadQuery test solid")
        return dict(available=True, version=cq.__version__,
                    drawings=dict(ezdxf=find_spec("ezdxf") is not None,
                                  reportlab=find_spec("reportlab") is not None))
    model = json.loads(Path("geometry.json").read_bytes())
    solids,owners,checks = machine(cq,model)
    measured = {}
    result = dict(export(cq,model,solids,owners,deflection=0.0001,measurements=measured),**checks)
    result["step_measurements"] = measured
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
