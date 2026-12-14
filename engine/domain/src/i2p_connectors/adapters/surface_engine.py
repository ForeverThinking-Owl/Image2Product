"""Fixed CAD worker for a bicubic height graph on a rectangular base."""
import json
import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from structure_engine import check, read_step


def face(cq, rows):
    from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeFace
    from OCP.Geom import Geom_BezierSurface
    from OCP.TColgp import TColgp_Array2OfPnt
    from OCP.gp import gp_Pnt

    net = TColgp_Array2OfPnt(1, len(rows[0]), 1, len(rows))
    for j, row in enumerate(rows, 1):
        for i, point in enumerate(row, 1):
            net.SetValue(i, j, gp_Pnt(*point))
    return cq.Face(BRepBuilderAPI_MakeFace(Geom_BezierSurface(net), 1e-7).Face())


def body(cq, w, d, state):
    top = [[(w*i/3, d*j/3, z) for i, z in enumerate(row)] for j, row in enumerate(state["heights_mm"])]
    bottom = [[(0, 0, 0), (w, 0, 0)], [(0, d, 0), (w, d, 0)]]
    faces = [face(cq, top), face(cq, bottom)]
    columns = list(zip(*top))
    for edge in [top[0], top[-1], columns[0], columns[-1]]:
        faces.append(face(cq, [[(x, y, 0) for x, y, _ in edge], edge]))
    solid = cq.Solid.makeSolid(cq.Shell.makeShell(faces))
    check(solid.isValid() and all(s.Closed() for s in solid.Shells()) and
          math.isclose(solid.Volume(), state["volume_mm3"], rel_tol=1e-7), "Invalid surface solid or volume")
    return solid


def main():
    import cadquery as cq
    study = json.loads(Path("study.json").read_bytes())
    w, d, _ = study["surface"]["size_mm"]
    results = {}
    for name in ("free", "compressed"):
        state = study["surface"][name]
        if state is None:
            continue
        solid = body(cq, w, d, state)
        filename = name+".step"
        cq.exporters.export(solid, filename)
        verified = read_step(cq, {name: solid}, filename)[name]
        scene = cq.Assembly(name="surface_study")
        scene.add(verified.scale(0.001), name=name, color=cq.Color(0.78, 0.44, 0.33, 1.0, True))
        scene.export(name+".glb", tolerance=0.0001, angularTolerance=0.05)
        results[name] = dict(step_volume_mm3=verified.Volume(), faces=len(verified.Faces()))
    return dict(ok=True, cadquery_version=cq.__version__, states=results)


if __name__ == "__main__":
    try:
        print(json.dumps(main(), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:400]}))
        sys.exit(2)
