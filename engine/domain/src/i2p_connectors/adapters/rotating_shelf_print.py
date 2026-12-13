"""Build or replay a fixed 90-degree display solid from the checked shelf STEP."""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile

import cadquery as cq


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_file(path, limit):
    require(path.resolve(strict=True) == path and path.is_file(), "expected local " + path.name)
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    require(0 < len(data) <= limit, "invalid size for " + path.name)
    return data


def display_solid(step, model, scale):
    """Leave the engineering assembly untouched. Fuse on an isolated copy."""
    parts = model["parts"]
    count = len(parts)
    require(15 <= count == model["derived"]["solids"] <= 43, "invalid shelf inventory")
    solids = cq.importers.importStep(str(step)).solids().vals()
    require(len(solids) == count, "incorrect 90-degree assembly inventory")
    params = model["nominal_inputs"]
    shaft, = (p for p in parts if p["id"] == "C-01")
    length, diameter = shaft["extrude_z_mm"], shaft["diameter_mm"]
    bore = params["bore_diameter_mm"]
    require(shaft["role"] == "SHAFT" and 0 < diameter == params["shaft_diameter_mm"] < bore,
            "invalid shelf shaft or bore")

    # Overlap the existing shaft. Only the annulus between shaft and bore
    # adds material, including along the exposed portions between boards.
    core = cq.Solid.makeCylinder(bore / 2, length, (0, 0, shaft["base_z_mm"]))
    added = math.pi * (bore**2 - diameter**2) * length / 4
    expected = math.fsum(s.Volume() for s in solids) + added
    fused = core.fuse(*solids).clean()
    require(fused.isValid() and len(fused.Solids()) == len(fused.Shells()) == 1,
            "shelf display fusion did not produce one valid closed solid")
    scaled = fused.Solids()[0].scale(scale)
    require(scaled.isValid() and math.isclose(scaled.Volume(), expected * scale**3, rel_tol=1e-8),
            "shelf display fill or volume mismatch")
    bounds = scaled.BoundingBox()
    low = -params["wing_depth_mm"] / 2
    high = params["pivot_to_divider_mm"] + params["wing_depth_mm"]
    nominal = (low, low, 0, high, high, params["height_mm"])
    actual = (bounds.xmin, bounds.ymin, bounds.zmin, bounds.xmax, bounds.ymax, bounds.zmax)
    require(all(abs(x - y * scale) <= 1e-5 for x, y in zip(actual, nominal)),
            "shelf display pose or scale mismatch")
    return scaled, added


def main(args):
    job = Path.cwd()
    request_path = job / "inputs/request.json"
    require(args and Path(args[0]) == request_path and args[1:] in ([], ["--verify"]),
            "expected job inputs/request.json and optional --verify")
    verify = len(args) == 2
    request = json.loads(read_file(request_path, 16 * 1024 * 1024))
    ir, scale = request["product_ir"], request["print_scale"]
    model = ir["nominal_geometry"]
    require(re.fullmatch(r"[a-f0-9]{64}", request["revision_sha256"]) and request["job_id"] == job.name
            and ir["profile_id"] == model["profile_id"] == "rotating_corner_shelf"
            and model["schema_version"] == "i2p-rotating-corner-shelf/1.0"
            and model["pose_convention"]["reference_deg"] == 90
            and type(scale) in (float, int) and 0.01 <= scale <= 1, "invalid shelf prototype request")
    assembly = read_file(job / "engineering/assembly-90.step", 4 * 1024 * 1024)
    require(assembly.isascii() and assembly.startswith(b"ISO-10303-21;")
            and assembly.rstrip().endswith(b"END-ISO-10303-21;") and not re.search(
                rb"\b(?:(?:REFERENCE|ANCHOR|SIGNATURE)\s*;|EXTERNAL\w*\s*\(|(?:APPLIED_)?DOCUMENT_\w*\s*\()",
                assembly, re.I), "unsupported shelf STEP framing or external reference")

    # Even when tempfile needs to fall back to the working directory,
    # recomputation must not write inside an archived job.
    os.chdir(job.parent)
    with tempfile.TemporaryDirectory(prefix="i2p-shelf-") as scratch:
        step = Path(scratch) / "assembly.step"
        step.write_bytes(assembly)
        shape, added = display_solid(step, model, scale)
        volume = shape.Volume()
        target = Path(scratch) / "prototype.stl"
        require(shape.exportStl(str(target), tolerance=0.05 * scale, angularTolerance=0.06,
                                ascii=False, relative=False, parallel=False), "shelf STL export failed")
        data = read_file(target.resolve(), 16 * 1024 * 1024)
    output = job / "print/prototype.stl"
    if not verify:
        output.parent.mkdir()
        with output.open("xb") as stream:
            stream.write(data)
    require(read_file(output, 16 * 1024 * 1024) == data,
            "shelf prototype differs from the regenerated 90-degree display mesh")
    return {"ok": True, "schema_version": "i2p-shelf-print-build/1.0", "version": cq.__version__,
            "revision_sha256": request["revision_sha256"], "job_id": request["job_id"],
            "print_scale": scale, "opening_deg": 90, "part_count": len(model["parts"]),
            "volume_mm3": volume, "unscaled_fill_mm3": added, "production_release": "NONE",
            "assembly_sha256": hashlib.sha256(assembly).hexdigest(),
            "stl_sha256": hashlib.sha256(data).hexdigest()}


if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1:]), separators=(",", ":"), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:500]}))
        sys.exit(2)
