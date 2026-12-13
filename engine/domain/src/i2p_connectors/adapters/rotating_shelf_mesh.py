"""Read back a fixed 90-degree display STL without welding, repair or CAD imports."""
import math
import struct
from collections import defaultdict

from i2p_domain.contracts import require
from i2p_domain.mesh_geometry import cross, dot, sub

FACET = struct.Struct("<12fH")
MAX_TRIANGLES = 100_000
MAX_BYTES = 84 + MAX_TRIANGLES * FACET.size
# Binary STL stores float32 vertices. Extrema lie on flat faces, while the
# volume includes approximations of curved faces by the fixed tessellator.
BOUND_TOL = 1e-6
VOLUME_REL = 5e-4


def _check_surface(links):
    """Check opposite directed edges, a single fan per vertex and connectivity."""
    for vertex, ring in links.items():
        require(all(vertex in links[v] for v in ring), "open shelf STL edge")
        # For a manifold vertex, rotating across incident facets must visit
        # every neighbour exactly once. Two closed fans can share a point.
        start = current = next(iter(ring))
        seen = set()
        while current is not None and current not in seen:
            seen.add(current)
            current = ring.get(current)
        require(current == start and len(seen) == len(ring), "nonmanifold shelf STL vertex")

    pending, reached = [next(iter(links))], set()
    while pending:
        vertex = pending.pop()
        if vertex not in reached:
            reached.add(vertex)
            pending.extend(links[vertex])
    require(len(reached) == len(links), "disconnected shelf STL components")


def validate_prototype(raw, model, scale, volume_mm3):
    """Compare the actual triangle surface to the scaled, fused display solid."""
    require(isinstance(model, dict) and model.get("profile_id") == "rotating_corner_shelf"
            and model.get("schema_version") == "i2p-rotating-corner-shelf/1.0", "invalid shelf STL model")
    require(type(scale) in (int, float) and 0.01 <= scale <= 1, "invalid shelf STL scale")
    require(type(volume_mm3) in (int, float) and math.isfinite(volume_mm3) and volume_mm3 > 0,
            "invalid shelf CAD volume")
    require(isinstance(raw, bytes) and 84 <= len(raw) <= MAX_BYTES, "invalid shelf STL size")
    count = struct.unpack_from("<I", raw, 80)[0]
    require(count > 0 and len(raw) == 84 + count * FACET.size, "invalid shelf STL framing")

    vertices, links, faces, contributions = {}, defaultdict(dict), set(), []
    for values in FACET.iter_unpack(memoryview(raw)[84:]):
        require(values[-1] == 0 and all(math.isfinite(v) for v in values[:12]), "invalid shelf STL facet")
        normal, a, b, c = values[:3], values[3:6], values[6:9], values[9:12]
        actual = cross(sub(b, a), sub(c, a))
        area2 = math.hypot(*actual)
        require(area2 > 0, "degenerate shelf STL triangle")
        require(abs(math.hypot(*normal) - 1) <= 1e-5 and dot(normal, actual) >= 0.999 * area2,
                "shelf STL facet normal disagrees with winding")
        contributions.append(dot(a, actual) / 6)
        i, j, k = (vertices.setdefault(p, len(vertices)) for p in (a, b, c))
        face = tuple(sorted((i, j, k)))
        require(face not in faces, "duplicate shelf STL triangle")
        faces.add(face)
        for u, v, w in ((i, j, k), (j, k, i), (k, i, j)):
            require(v not in links[u], "nonmanifold or inconsistently oriented shelf STL edge")
            links[u][v] = w

    _check_surface(links)
    measured = math.fsum(contributions)
    require(measured > 0, "inward shelf STL surface")
    require(math.isclose(measured, volume_mm3, rel_tol=VOLUME_REL), "shelf STL volume mismatch")
    params = model["nominal_inputs"]
    low = -params["wing_depth_mm"] / 2
    high = params["pivot_to_divider_mm"] + params["wing_depth_mm"]
    lo = [min(p[i] for p in vertices) for i in range(3)]
    hi = [max(p[i] for p in vertices) for i in range(3)]
    expected = (low, low, 0, high, high, params["height_mm"])
    require(all(math.isclose(actual, nominal * scale, rel_tol=BOUND_TOL, abs_tol=BOUND_TOL)
                for actual, nominal in zip(lo + hi, expected)), "shelf STL position or scale mismatch")
    return {"triangles": count, "vertices": len(vertices), "watertight": True,
            "winding_consistent": True, "outward": True, "connected_components": 1,
            "min_mm": lo, "max_mm": hi, "bbox_mm": [b - a for a, b in zip(lo, hi)],
            "volume_mm3": measured, "cad_volume_mm3": volume_mm3,
            "volume_relative_tolerance": VOLUME_REL}
