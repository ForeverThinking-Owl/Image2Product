"""Reproducible nominal shelf inventories and Web artifact readback."""
import csv
from io import StringIO
from pathlib import Path

from i2p_math.precision import format_number
from .rotating_shelf_engine import read_appearance, require


def glb_report(path, geometry, articulated=False):
    """Recheck the on-disk appearance without importing the CAD runtime."""
    target = Path(path).absolute()
    require(target.resolve(strict=True) == target and target.is_file(), "unsafe shelf GLB path")
    return read_appearance(target, geometry, articulated)


def _csv(header, rows):
    stream = StringIO(newline="")
    output = csv.writer(stream, lineterminator="\r\n")
    output.writerow(header)
    for row in rows:
        output.writerow(format_number(v) if type(v) in (int, float) else v for v in row)
    return stream.getvalue().encode("utf-8-sig")


def _outline_dimensions(name, outline):
    """Wing-local bounds before the right-hand mirror. These are not cut sizes."""
    points = [outline["start"]] + [s["to"] for s in outline["segments"]]
    arc = next((s for s in outline["segments"] if s["kind"] == "ARC_CCW"), None)
    # Back and sector arcs are monotone along U and V. Only the arm's
    # semicircular nose has an interior extremum in this profile.
    if name == "arm":
        u, v = arc["center"]
        points.append([u - arc["radius"], v])
    us, vs = zip(*points)
    return max(us) - min(us), max(vs) - min(vs), arc["radius"] if arc else None


def schedules(geometry):
    """One row per physical ID. The three assemblies reuse the same parts."""
    require(geometry["schema_version"] == "i2p-rotating-corner-shelf/1.0"
            and geometry["profile_id"] == "rotating_corner_shelf", "unexpected schedule profile")
    common = ("part_id", "rigid_group", "quantity", "reference_pose_deg", "base_z_mm", "extrude_z_mm")
    panels, axis = [], []
    for part in geometry["parts"]:
        base = (part["id"], part["rigid_group"], 1, geometry["pose_convention"]["reference_deg"],
                part["base_z_mm"], part["extrude_z_mm"])
        if part["kind"] == "CYLINDER_PLACEHOLDER":
            axis.append((*base, part["role"], part["diameter_mm"], "PLACEHOLDER_NOT_SPECIFIED_HARDWARE"))
            continue
        require(part["kind"] == "PANEL", "unsupported shelf schedule part")
        name = part["footprint"]
        outline = geometry["footprints_mm"][name]
        u, v, radius = _outline_dimensions(name, outline)
        holes = outline.get("through_holes", [])
        require(len(holes) <= 1, "unsupported shelf bore inventory")
        panels.append((*base, name, part.get("role", "UPRIGHT"), part.get("level"),
                       part["panel_mm"], u, v, radius, len(holes), holes[0]["diameter"] if holes else None,
                       "NOMINAL_NOT_CUT_LIST"))
    require(len(panels) == geometry["derived"]["panels"] and len(axis) == 3,
            "shelf inventory count mismatch")
    return {
        "engineering/panel-schedule.csv": _csv(
            (*common, "footprint", "role", "level", "panel_mm", "local_u_span_mm", "local_v_span_mm",
             "outline_arc_radius_mm", "through_bores", "bore_diameter_mm", "status"), panels),
        "engineering/axis-placeholders.csv": _csv(
            (*common, "role", "diameter_mm", "status"), axis),
    }
