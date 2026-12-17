"""Bind returned meshes and solid artifacts to the checked desktop geometry."""
import math
import xml.etree.ElementTree as ET

from i2p_domain.mesh_formats import MAX_BYTES, glb_panels, parse_glb
from i2p_domain.mesh_geometry import cross, dot, sub
from library import require
from cad_tools import regular

AXES = "xyz"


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
    return dict(zip((p["id"] for p in parts),reversed(groups),strict=True))


def verify_files(root, model, report, **options):
    check_glb(regular(root, "model.glb"), model, report, **options)
    step = regular(root, "assembly.step")
    require(step.startswith(b"ISO-10303-21;") and step.rstrip().endswith(b"END-ISO-10303-21;"), "Invalid STEP framing")
    svg = ET.fromstring(regular(root, "exploded.svg", 16*1024*1024))
    require(svg.tag == "{http://www.w3.org/2000/svg}svg" and any(node.get("d") for node in svg.iter("{http://www.w3.org/2000/svg}path")),
            "Empty exploded view")
