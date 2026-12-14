"""Local concept CAD. Never submit a candidate to the reviewed provider gateway."""
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from i2p_domain.structure import structure_draft
from i2p_domain.mesh_formats import MAX_BYTES, glb_panels, parse_glb
from i2p_domain.mesh_geometry import cross, dot, sub
from i2p_math.contracts import exact, finite, require, vector
from .cadquery_adapter import candidates, digest, parse_report, regular, run_process, write_json

WORKER = Path(__file__).with_name("structure_engine.py").resolve()
AXES = "xyz"


def _profile(spec, w, d):
    require(isinstance(spec, dict), "Expected a member profile")
    kind = spec.get("type")
    if kind == "box":
        exact(spec, ["type"])
    elif kind == "cylinder":
        exact(spec, ["type"])
        require(w == d, "A circular member requires equal X and Y spans")
    elif kind == "rounded_rectangle":
        exact(spec, ["type", "radius_mm"])
        radius = finite(spec["radius_mm"], "corner radius", 0.01)
        require(2*radius < min(w, d), "Corner radius consumes the profile")
    else:
        require(kind == "polygon", "Unknown profile type")
        exact(spec, ["type", "points_mm"])
        points = spec["points_mm"]
        require(isinstance(points, list) and 3 <= len(points) <= 32, "Expected 3 to 32 local XY vertices")
        xy = [tuple(vector(v, 2, "vertex", 0, max(w, d))) for v in points]
        require(len(set(xy)) == len(xy), "Duplicate polygon vertex")
        for values, span in zip(zip(*xy), (w, d)):
            require(min(values) == 0 and max(values) == span, "Polygon does not span the local member")
        # OCCT checks wire simplicity and the resulting solid before export.
    return spec


def geometry(draft, profiles):
    require(draft["status"] == "READY_FOR_REVIEW", "Resolve the structure draft before CAD: " + draft["status"])
    parts = draft["parts"]
    require(isinstance(profiles, dict) and profiles.keys() <= {p["id"] for p in parts}, "Unknown profile member")
    extent = draft["envelope_mm"]
    span = max(extent.values())
    members = []
    for p in parts:
        require(p["id"] != "structure_assembly", "Reserved assembly name")
        size, origin = p["size_mm"], p["origin_mm"]
        require(min(size.values()) >= 0.1, "Member dimensions below the 0.1 mm CAD limit")
        profile = _profile(profiles.get(p["id"], {"type": "box"}), size["x"], size["y"])
        # Offset centres away from the envelope centre in the same local axes.
        # This preserves the separating axis of each nonintersecting box pair.
        offset = [(origin[k] + size[k]/2 - extent[k]/2) * (0.38 + 0.26*span/extent[k]) for k in AXES]
        members.append({**p, "profile": profile, "explode_mm": offset})
    return {"members": members, "contacts": draft["contacts"], "envelope_mm": extent}


def check_glb(raw, model, report, *, max_bytes=MAX_BYTES, max_triangles=100000):
    doc, _ = parse_glb(raw, max_bytes=max_bytes)
    parts = model["members"]
    root, *children = doc["nodes"]
    expected = [{"mesh": i, "name": p["id"]} for i, p in enumerate(parts)]
    require(doc["scenes"] == [{"nodes": [0]}] and root["children"] == list(range(1, len(parts)+1))
            and children == expected and len(doc["meshes"]) == len(parts)
            and set(root) == {"name", "children", "rotation"}
            and math.dist(root["rotation"], [-math.sqrt(0.5), 0, 0, math.sqrt(0.5)]) < 1e-7,
            "Unexpected CAD GLB hierarchy")
    groups = glb_panels(raw, max_meshes=96 if "fabrication" in model else 64, max_bytes=max_bytes, max_triangles=max_triangles)
    require(len(groups) == len(parts) == len(report["members"]) == report["step_solids"], "Part count mismatch")
    # glb_panels traverses this flat scene last child first. It applies Y-up and metre conversion.
    for p, row, triangles in zip(parts, report["members"], reversed(groups)):
        require(p["id"] == row["id"], "Part identity mismatch")
        anchor = triangles[0][0]
        volume = math.fsum(dot(sub(a, anchor), cross(sub(b, anchor), sub(c, anchor)))
                           for a, b, c in triangles) / 6
        require(volume > 0 and math.isclose(volume, row["volume_mm3"], rel_tol=0.002),
                "GLB volume differs from CAD: " + p["id"])
        coords = list(zip(*(point for triangle in triangles for point in triangle)))
        for axis, values in zip(AXES, coords):
            lo, width = p["origin_mm"][axis], p["size_mm"][axis]
            tolerance = max(0.01, width*0.0004)
            require(abs(min(values)-lo) <= tolerance and abs(max(values)-lo-width) <= tolerance,
                    "GLB placement mismatch: " + p["id"])
        row["triangles"] = len(triangles)
        row["mesh_volume_mm3"] = volume


def generate(directory, inputs, profiles, configuration):
    root = Path(directory)
    require(root.is_absolute() and root.resolve(strict=True) == root and not any(root.iterdir())
            and root.parent.name == "structure-candidates" and re.fullmatch(r"[.]pending-[0-9a-f]{32}", root.name),
            "Expected an empty local candidate workspace")
    draft = structure_draft(**inputs)
    model = geometry(draft, profiles)
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a CadQuery interpreter")
    write_json(root / "geometry.json", model)
    write_json(root / "draft.json", draft)
    out, _ = run_process(choices[0], WORKER, [], 210, cwd=root, isolated=True)
    report = parse_report(out)
    require(report.get("ok") is True, "CAD worker did not complete")
    verify_files(root, model, report)
    report.update(schema_version="i2p-structure-cad/1.0", authority="CONCEPT_ONLY", production_release="NONE",
                  machine_execution="DISABLED", worker_sha256=digest(WORKER.read_bytes()),
                  checks=["STEP_SOLIDS", "STEP_OVERLAP", "FACE_CONTACTS", "GLB_PARTS_BOUNDS_VOLUME"],
                  limitations=["No load, stability, joint or fabrication approval.",
                               "Exploded offsets illustrate separation only. Assembly paths were not checked."])
    write_json(root / "report.json", report)
    files = {name: digest(regular(root, name)) for name in
             ("geometry.json", "draft.json", "model.glb", "assembly.step", "exploded.svg", "report.json")}
    return {"ok": True, "files": files}


def verify_files(root, model, report, **options):
    check_glb(regular(root, "model.glb"), model, report, **options)
    step = regular(root, "assembly.step")
    require(step.startswith(b"ISO-10303-21;") and step.rstrip().endswith(b"END-ISO-10303-21;"), "Invalid STEP framing")
    svg = ET.fromstring(regular(root, "exploded.svg", 16*1024*1024))
    require(svg.tag == "{http://www.w3.org/2000/svg}svg" and any(node.get("d") for node in svg.iter("{http://www.w3.org/2000/svg}path")),
            "Empty exploded view")
