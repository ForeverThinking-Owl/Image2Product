"""A single moving box against stationary boxes. Boundary contact is allowed."""
from fractions import Fraction
from math import atan2, cos, degrees, hypot, radians, sin
from .contracts import exact, finite, require
from .assembly_motion import swept_overlap
from .assembly_pose import UNIT, add, box, rotate, rotation, separated, sub


def rounded_sweep(x_mm, y_mm, radius_mm, end_deg):
    """Maximum projection of a rotating rounded support over [0, end_deg]."""
    x = finite(x_mm, "x_mm", 0, 100000)
    y = finite(y_mm, "y_mm", 0, 100000)
    radius = finite(radius_mm, "radius_mm", 0, 100000)
    end = radians(finite(end_deg, "end_deg", 0, 90))
    peak = min(atan2(x, y), end)
    endpoint = (x if end_deg == 90 else x*sin(end) + y*cos(end)) + radius
    return dict(endpoint_mm=endpoint, maximum_mm=hypot(x, y) + radius if peak < end else endpoint,
                peak_deg=degrees(peak) if peak < end else end_deg)


def scalar(value, low=-100000):
    finite(value, "box dimension", low, 100000)
    return Fraction(str(value))


def bounds(row):
    exact(row, ("origin_mm", "size_mm"))
    for field in row.values():
        require(isinstance(field, list) and len(field) == 3, "Expected XYZ coordinates")
    lo = tuple(scalar(x) for x in row["origin_mm"])
    size = tuple(scalar(x, 1e-6) for x in row["size_mm"])
    return lo, add(lo, size)


def oriented(pair):
    lo, hi = pair
    half = tuple(x/2 for x in sub(hi, lo))
    return box(add(lo, half), UNIT, half)


def solve(boxes, motion):
    require(isinstance(boxes, list) and 2 <= len(boxes) <= 16, "Expected 2 to 16 boxes")
    mover, *fixed = map(bounds, boxes)
    require(isinstance(motion, dict), "Expected a translation or turn")
    if "axis" in motion:
        exact(motion, ("axis", "travel_mm"))
        distance = scalar(motion["travel_mm"])
        require(distance and motion["axis"] in ("x", "y", "z"), "Invalid axial travel")
        delta = tuple(distance if k == motion["axis"] else 0 for k in "xyz")
        hits = [i for i, other in enumerate(fixed, 1) if swept_overlap(mover, other, delta) is not None]
        return dict(obstructions=hits, poses=1, travel_mm=list(map(float,delta)))

    exact(motion, ("x_edge", "y_edge", "direction"))
    require(all(type(x) is int and x in (-1, 1) for x in motion.values()), "Expected signed edges and direction")
    center, _, half, *_ = oriented(mover)
    pivot = (center[0]+motion["x_edge"]*half[0], center[1]+motion["y_edge"]*half[1], center[2])
    poses = []
    for i in range(9):
        rot = rotation(["8", "0", "0", str(i*motion["direction"])])
        axes = tuple(rotate(rot, v) for v in UNIT)
        poses.append(box(add(pivot, rotate(rot, sub(center,pivot))), axes, half))
    hits = [i for i, other in enumerate(map(oriented,fixed), 1) if any(not separated(p,other) for p in poses)]
    return dict(obstructions=hits, poses=len(poses), pivot_mm=list(map(float,pivot)), angle_deg=90*motion["direction"])
