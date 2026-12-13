"""Bind a registered continuous motion check to a shelf job and its display poses."""
import hashlib
import json
import math
import re

from i2p_application.revisions import is_digest
from i2p_math.contracts import require
from i2p_math.execution import execute_standard
from i2p_math.industries.furniture.rotating_corner_shelf import GEOMETRY, MOTION, PROFILE_ID, WALL
from i2p_math.registry import lookup

BIND = 180


def _normalized(scenario):
    # JSON producers may spell the same input 90, 90.0 or 9e1.
    return {k: int(v) if type(v) is float and v.is_integer() else v for k, v in scenario.items()}


def scenario_bytes(scenario):
    """Canonical bytes for a validated flat scenario, independent of revision and job."""
    text = json.dumps(_normalized(scenario), sort_keys=True, separators=(",", ":"), allow_nan=False)
    return (text + "\n").encode("ascii")


def _turn(degrees):
    """Local XYZW rotation about the shared model +Z, before the glTF root transform."""
    half = math.radians(degrees) / 2
    return [0, 0, math.sin(half), math.cos(half)]


def _walls(model, scenario):
    if WALL not in scenario:
        return []
    width, depth, height = (v / 1000 for v in model["derived"]["straight_aligned_mm"])
    distance = scenario[WALL] / 1000
    # The model bisector faces glTF +Z. Each wall starts at the same corner,
    # extends beyond the swept wings and has an inward facing normal.
    span = distance + math.hypot(width, depth) / 2
    offset = span / (2 * math.sqrt(2))
    return [{"position_m": [side * offset, height / 2, offset - math.sqrt(2) * distance],
             "quaternion": [0, -side * math.sin(math.pi / 8), 0, math.cos(math.pi / 8)],
             "width_m": span, "height_m": height} for side in (-1, 1)]


def _frame(pose, bind, result):
    angle = pose["opening_deg"]
    in_range = angle <= result["opening_deg"]
    frame = {
        "opening_deg": angle, "in_range": in_range,
        "quaternions": {
            "L": _turn(pose["left_delta_deg"] - bind["left_delta_deg"]),
            "R": _turn(pose["right_delta_deg"] - bind["right_delta_deg"]),
            "C": [0, 0, 0, 1],
        },
        "pose_wall_check": "NOT_RUN", "path_wall_check": "NOT_RUN",
        "pose_required_mm": None, "path_required_mm": None,
    }
    if in_range and WALL in result:
        # Retain the analytical maximum at an interior extremum even when
        # converting its displayed angle back to radians would lose precision.
        if angle == result["max_at_opening_deg"]:
            frame["pose_required_mm"] = frame["path_required_mm"] = result["minimum_equal_wall_distance_for_path_mm"]
            frame["pose_wall_check"] = frame["path_wall_check"] = result["wall_check"]
        else:
            required = pose["end_pose_distance_required_mm"]
            frame.update(pose_required_mm=required, path_required_mm=pose["minimum_equal_wall_distance_for_path_mm"],
                         pose_wall_check="PASS" if result[WALL] >= required else "FAIL",
                         path_wall_check=pose["wall_check"])
    return frame


def motion_report(model, scenario, revision, job_id):
    """Issue an independent scenario receipt. Frames never determine path acceptance."""
    require(is_digest(revision) and isinstance(job_id, str)
            and re.fullmatch(r"[a-f0-9]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", job_id),
            "invalid shelf motion binding")
    parameters = model["nominal_inputs"]
    require(execute_standard(GEOMETRY, {"parameters": parameters})["result"] == model,
            "motion requires registered rotating shelf geometry")

    def solve(inputs):
        return execute_standard(MOTION, {"parameters": parameters, "scenario": inputs})["result"]

    result = solve(scenario)
    scenario = _normalized(scenario)
    end = result["opening_deg"]
    angles = sorted(set(range(90, 271)) | {end, result.get("max_at_opening_deg", end)})
    # The entire viewer range remains available even for a shorter checked path.
    # Do not assign room evidence to angles beyond that path.
    bind = next(p for p in model["pose_convention"]["presets"] if p["opening_deg"] == BIND)
    frames = []
    for angle in angles:
        options = dict(scenario, end_deg=angle)
        if angle > end:
            options.pop(WALL, None)
        frames.append(_frame(result if angle == end else solve(options), bind, result))
    return {
        "schema_version": "i2p-rotating-shelf-preview/1.0", "profile_id": PROFILE_ID,
        "job_id": job_id, "revision_sha256": revision, "scenario": scenario,
        "scenario_sha256": hashlib.sha256(scenario_bytes(scenario)).hexdigest(),
        "algorithm_id": MOTION, "algorithm_version": lookup(MOTION)["version"],
        "scope": result["scope"], "production_release": "NONE", "result": result,
        "bind_opening_deg": BIND,
        "groups": {g: [part["id"] for part in model["parts"] if part["rigid_group"] == g]
                   for g in ("L", "R", "C")},
        "frames": frames, "walls": _walls(model, scenario),
    }
