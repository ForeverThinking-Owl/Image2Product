"""Fixed STEP reader for the reviewed nominal rectangular cabinet profile."""
import hashlib
import itertools
import json
import math
import re
import sys
from pathlib import Path

import cadquery as cq
import OCP
from OCP.BRep import BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.Bnd import Bnd_Box
from OCP.IFSelect import IFSelect_RetDone
from OCP.Interface import Interface_CheckStatus
from OCP.STEPControl import STEPControl_Reader
from OCP.TColStd import TColStd_SequenceOfAsciiString
from OCP.TopAbs import TopAbs_COMPOUND, TopAbs_SOLID, TopAbs_VERTEX, TopAbs_EDGE, TopAbs_FACE
from OCP.TopoDS import TopoDS_Iterator

MAX_BYTES = 4 * 1024 * 1024
EPS = 1e-5
VERSIONS = {"cadquery": "2.8.0", "ocp": "7.9.3.1"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def versions():
    actual = {"cadquery": cq.__version__, "ocp": OCP.__version__}
    require(actual == VERSIONS, "STEP validator requires reviewed CadQuery/OCP versions")
    return actual


def solids_only(shape):
    result, pending, count = [], [shape], 0
    while pending:
        current = pending.pop()
        count += 1
        require(count <= 512 and not current.IsNull(), "invalid STEP assembly tree")
        if current.ShapeType() == TopAbs_SOLID:
            result.append(cq.Shape.cast(current))
            require(len(result) <= 55, "too many STEP solids")
        else:
            require(current.ShapeType() == TopAbs_COMPOUND, "non-solid STEP assembly member")
            iterator = TopoDS_Iterator(current)
            require(iterator.More(), "empty STEP compound")
            while iterator.More():
                pending.append(iterator.Value())
                require(len(pending) <= 512, "STEP assembly tree too large")
                iterator.Next()
    return result


def bounds(solid):
    box = Bnd_Box()
    BRepBndLib.AddOptimal_s(solid.wrapped, box, False, False)
    result = list(box.Get())
    require(all(math.isfinite(x) for x in result), "nonfinite STEP bounds")
    return result


def near(a, b):
    return abs(a - b) <= EPS


def match_box(solid, part):
    lo = [part["origin_mm"][k] for k in "xyz"]
    size = [part["size_mm"][k] for k in "xyz"]
    hi = [a + b for a, b in zip(lo, size)]
    require(all(math.isfinite(x) for x in lo + hi + size) and min(size) >= 100 * EPS,
            "nominal box too small or invalid for STEP validator")
    vertices, edges, faces, shells = solid.Vertices(), solid.Edges(), solid.Faces(), solid.Shells()
    require(solid.isValid() and len(shells) == 1 and BRep_Tool.IsClosed_s(shells[0].wrapped) and
            (len(vertices), len(edges), len(faces)) == (8, 12, 6), "invalid rectangular solid topology")
    require(all(BRep_Tool.MaxTolerance_s(solid.wrapped, kind) <= EPS for kind in
                (TopAbs_VERTEX, TopAbs_EDGE, TopAbs_FACE)), "STEP topology tolerance exceeds check limit")
    corners = set(itertools.product((0, 1), repeat=3))

    def corner(vertex):
        point = (vertex.X, vertex.Y, vertex.Z)
        result = tuple(0 if near(p, a) else 1 if near(p, b) else -1 for p, a, b in zip(point, lo, hi))
        require(result in corners, "STEP vertex differs from nominal corner")
        return result

    require({corner(v) for v in vertices} == corners, "STEP corner inventory mismatch")
    expected_edges = {frozenset((a, b)) for a, b in itertools.combinations(corners, 2)
                      if sum(x != y for x, y in zip(a, b)) == 1}
    actual_edges = set()
    for edge in edges:
        require(edge.geomType() == "LINE" and len(edge.Vertices()) == 2, "nonlinear or invalid panel edge")
        actual_edges.add(frozenset(corner(v) for v in edge.Vertices()))
    require(actual_edges == expected_edges, "STEP edge inventory mismatch")
    expected_faces = {frozenset(c for c in corners if c[axis] == side) for axis in range(3) for side in (0, 1)}
    actual_faces = set()
    for face in faces:
        require(face.geomType() == "PLANE" and len(face.Wires()) == 1 and len(face.Edges()) == 4 and
                len(face.Vertices()) == 4, "nonplanar or trimmed panel face")
        actual_faces.add(frozenset(corner(v) for v in face.Vertices()))
    require(actual_faces == expected_faces, "STEP face inventory mismatch")
    volume = solid.Volume()
    nominal = part["volume_mm3"]
    require(math.isfinite(volume) and volume > 0 and abs(volume - nominal) <= max(1e-8, 1e-8 * nominal),
            "STEP solid volume mismatch")
    return {"part_id": part["id"], "min_mm": [round(x, 8) for x in bounds(solid)[:3]],
            "max_mm": [round(x, 8) for x in bounds(solid)[3:]], "volume_mm3": round(volume, 8)}


def read_solids(file, digest):
    with file.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    require(0 < len(raw) <= MAX_BYTES and hashlib.sha256(raw).hexdigest() == digest,
            "STEP byte identity mismatch")
    # Conservative local Part 21 subset. No external-document/reference sections or compressed files.
    raw.decode("ascii")
    require(raw.strip().startswith(b"ISO-10303-21;") and raw.strip().endswith(b"END-ISO-10303-21;") and
            re.search(rb"\bHEADER\s*;", raw, re.I) and re.search(rb"\bDATA\s*;", raw, re.I) and
            not re.search(rb"\b(?:(?:REFERENCE|ANCHOR|SIGNATURE)\s*;|EXTERNAL[A-Z0-9_]*\s*\(|(?:APPLIED_)?DOCUMENT_[A-Z0-9_]*\s*\()", raw, re.I),
            "unsupported STEP framing or external reference")
    reader = STEPControl_Reader()
    require(reader.ReadFile(str(file)) == IFSelect_RetDone, "STEP parser rejected file")
    require(reader.Model().NbEntities() <= 200000 and 1 <= reader.NbRootsForTransfer() <= 55,
            "STEP entity or root limit exceeded")
    lengths, angles, solid_angles = (TColStd_SequenceOfAsciiString() for _ in range(3))
    reader.FileUnits(lengths, angles, solid_angles)
    units = [lengths.Value(i).ToCString().lower() for i in range(1, lengths.Length() + 1)]
    require(units and all(u == "millimetre" for u in units), "STEP must declare millimetres in all shape representations")
    reader.SetSystemLengthUnit(1.0)
    require(reader.WS().ModelCheckList(True).Status() != Interface_CheckStatus.Interface_CheckFail,
            "STEP model has load errors")
    require(reader.TransferRoots() == reader.NbRootsForTransfer() and reader.NbShapes() > 0 and
            reader.WS().TransferReader().LastCheckList().Status() != Interface_CheckStatus.Interface_CheckFail,
            "STEP root transfer incomplete or failed")
    return solids_only(reader.OneShape())


def validate(file, request):
    runtime = versions()
    actual = read_solids(file, request["source_sha256"])
    parts = request["parts"]
    require(4 <= len(parts) <= 55 and len(actual) == len(parts), "STEP solid inventory mismatch")
    remaining = [(solid, bounds(solid)) for solid in actual]
    matched = []
    for part in parts:
        lo = [part["origin_mm"][k] for k in "xyz"]
        hi = [lo[i] + part["size_mm"][k] for i, k in enumerate("xyz")]
        indices = [i for i, (_, box) in enumerate(remaining) if all(near(a, b) for a, b in zip(box, lo + hi))]
        require(len(indices) == 1, "STEP panel missing, misplaced or ambiguous: " + part["id"])
        solid, _ = remaining.pop(indices[0])
        matched.append(match_box(solid, part))
    require(not remaining, "unmatched STEP solids")
    require(hashlib.sha256(file.read_bytes()).hexdigest() == request["source_sha256"], "STEP bytes changed during validation")
    return {"ok": True, "runtime": runtime, "units": "mm", "source_sha256": request["source_sha256"],
            "revision_sha256": request["revision_sha256"], "parts": matched}


def main():
    try:
        if sys.argv[1:] == ["--probe"]:
            result = {"ok": True, "runtime": versions()}
        elif sys.argv[1:] == ["--validate"]:
            result = validate(Path("assembly.step"), json.loads(Path("request.json").read_text(encoding="utf-8")))
        else:
            raise ValueError("unknown STEP validation operation")
    except Exception as error:
        result = {"ok": False, "error": str(error)[:500]}
    print(json.dumps(result, ensure_ascii=True, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
