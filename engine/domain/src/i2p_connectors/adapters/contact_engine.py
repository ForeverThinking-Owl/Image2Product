"""Isolated OCCT classification worker for a bounded, local, millimetre STEP study."""
from itertools import combinations, product
from math import ceil, prod
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from step_validation_engine import OCP, cq, bounds, read_solids, require
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.gp import gp_Pnt
from OCP.TopAbs import TopAbs_IN, TopAbs_ON, TopAbs_OUT


def coordinates(records, grid):
    axes = []
    for axis, pitch in enumerate(grid["pitch_mm"]):
        breaks = sorted(set(b[k] for b in records for k in (axis, axis+3)))
        values = {breaks[-1]}
        for a, b in zip(breaks, breaks[1:]):
            n = ceil((b-a)/pitch)
            require(n <= 128, "Excessive mesh density")
            values.update(a+(b-a)*i/n for i in range(n))
        for value in grid["planes_mm"]["xyz"[axis]]:
            require(breaks[0] < value < breaks[-1], "Refinement plane outside model")
            values.add(value)
        values = sorted(values)
        require(len(values) <= 129 and min(b-a for a, b in zip(values, values[1:])) >= 1e-4,
                "Grid planes too close or too numerous")
        axes.append(values)
    return axes


def classify(solid, box, axes, key):
    classifier = BRepClass3d_SolidClassifier(solid.wrapped)

    def state(p):
        classifier.Perform(gp_Pnt(*p), 1e-7)
        value = classifier.State()
        require(value in (TopAbs_IN, TopAbs_OUT, TopAbs_ON), "Unresolved OCCT classification")
        return value

    starts = [a.index(x) for a, x in zip(axes, box[:3])]
    ends = [a.index(x) for a, x in zip(axes, box[3:])]
    ranges = [range(i, j) for i, j in zip(starts, ends)]
    require(prod(map(len, ranges)) <= 4096, "Too many STEP sample cells")
    cells, faces = [], []
    mixed = 0
    volume = 0.
    sampled_error = 0.
    for ijk in product(*ranges):
        lo = [a[i] for a, i in zip(axes, ijk)]
        h = [a[i+1]-a[i] for a, i in zip(axes, ijk)]
        center = [p+d/2 for p, d in zip(lo, h)]
        inside = state(center) == TopAbs_IN
        votes = sum(state([x+d*s for x, d, s in zip(center, h, signs)]) == TopAbs_IN
                    for signs in product((-0.25, 0.25), repeat=3))
        mixed += int(votes != 8*inside)
        sampled_error += abs(votes/8-inside)*prod(h)
        if not inside:
            continue
        cells.append(ijk)
        volume += prod(h)
        for k in range(3):
            for side in (0, 1):
                if ijk[k]+side != (starts, ends)[side][k]:
                    continue
                point = center.copy()
                point[k] = axes[k][ijk[k]+side]
                if state(point) == TopAbs_ON:
                    faces.append([len(cells)-1, k, side])
    require(cells, "Solid lost at this resolution. Refine the grid")
    true = solid.Volume()
    return dict(id=key, bounds_mm=box, cells=cells, faces=faces, cad_volume_mm3=true, mesh_volume_mm3=volume,
                relative_volume_error=abs(true-volume)/true, sampled_disagreement=sampled_error/true,
                mixed_cells=mixed, cad_face_count=len(solid.Faces()), curved_faces=sum(
                    f.geomType() != "PLANE" for f in solid.Faces()))


def run():
    runtime = (cq.__version__, OCP.__version__)
    require(runtime in (("2.7.0", "7.8.1.1"), ("2.8.0", "7.9.3.1")), "Unsupported concept mesh runtime")
    req = json.loads(Path("input.json").read_text())
    solids = read_solids(Path("assembly.step"), req["step_sha256"])
    require(1 <= len(solids) <= 8, "Expected 1 to 8 solids")
    for s in solids:
        require(s.isValid() and 0 < s.Volume() and len(s.Faces()) <= 512, "Invalid or oversized STEP solid")
    solids.sort(key=lambda s: (*bounds(s), s.Volume(), *s.Center().toTuple()))
    boxes = [[round(v, 8) for v in bounds(s)] for s in solids]
    require(len(set(map(tuple, boxes))) == len(boxes), "Ambiguous coincident body bounds")
    for i, j in combinations(range(len(boxes)), 2):
        a, b = boxes[i], boxes[j]
        if all(min(a[k+3], b[k+3])-max(a[k], b[k]) > 1e-7 for k in range(3)):
            require(not solids[i].intersect(solids[j]).Solids(), "Positive-volume STEP interference")
    axes = coordinates(boxes, req["grid"])
    parts = [classify(s, box, axes, "P%02d" % i) for i, (s, box) in enumerate(zip(solids, boxes), 1)]
    return dict(ok=True, runtime=dict(cadquery=runtime[0], ocp=runtime[1]), axes_mm=axes, parts=parts,
                step_sha256=req["step_sha256"])


if __name__ == "__main__":
    try:
        result = run()
    except Exception as exc:
        result = dict(ok=False, error=str(exc)[:400])
    print(json.dumps(result, allow_nan=False, separators=(",", ":")))
