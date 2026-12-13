"""Stock envelopes and additive edge builds for vertical profile extrusions."""
import math

from ..contracts import exact, finite, require, vector

ALGORITHM = "manufacturing.member_stock"
EDGES = ("uMin", "uMax", "vMin", "vMax")
AXES = ("x", "y", "z")


def mass_kg(volume_mm3, density_kg_m3):
    return volume_mm3 * density_kg_m3 * 1e-9


def solve(member, normal_axis, form, trim_mm, edge_build_mm):
    from ..execution import execute_standard

    exact(member, ("origin_mm", "size_mm", "profile"))
    exact(member["size_mm"], AXES)
    exact(member["origin_mm"], AXES)
    size = {k: finite(member["size_mm"][k], k, 0.1, 100000) for k in AXES}
    origin = {k: finite(member["origin_mm"][k], k, -1e-7, 100000) for k in AXES}
    shape = member["profile"]
    require(isinstance(shape, dict) and shape.get("type") in ("box", "cylinder", "rounded_rectangle", "polygon"),
            "Unsupported member profile")
    kind = shape["type"]
    fields = {"rounded_rectangle": ("radius_mm",), "polygon": ("points_mm",)}
    exact(shape, ("type", *fields.get(kind, ())), "member profile")
    require(form in ("PANEL", "ROUND_BAR") and normal_axis in AXES, "Unknown stock form or thickness axis")
    require(kind == "box" or normal_axis == "z", "Profile must be extruded along the stock normal")
    require(form != "ROUND_BAR" or kind == "cylinder", "Round bar requires a cylinder")
    trim = finite(trim_mm, "trim per side", 0, 1000)
    require(isinstance(edge_build_mm, dict), "Expected edge builds")
    edges = {k: finite(v, "edge build", 0.001, 20) for k, v in edge_build_mm.items()}
    u, v = [k for k in AXES if k != normal_axis]
    w, d = size[u], size[v]
    core_profile = dict(shape)
    if kind == "cylinder":
        require(w == d, "Cylinder diameter mismatch")
    if kind == "rounded_rectangle":
        radius = finite(shape["radius_mm"], "radius", 0.01)
        require(2*radius < min(w, d), "Invalid corner radius")
    if kind == "polygon":
        pts = shape.get("points_mm")
        require(isinstance(pts, list) and 3 <= len(pts) <= 32, "Invalid outline")
        coords = []
        for point in pts:
            x, y = vector(point, 2, "profile point", 0, max(w, d))
            require(x <= w and y <= d, "Outline exceeds member")
            coords.append((x, y))
        require(len(set(coords)) == len(coords) and
                all(min(values) == 0 and max(values) == span for values, span in zip(zip(*coords), (w, d))),
                "Polygon must span the member without duplicate points")
    lengths = {}
    if form == "ROUND_BAR" or kind == "polygon":
        require(not edges, "No additive bands on round bar or polygon stock")
    if kind == "box":
        require(edges.keys() <= set(EDGES), "Use local uMin, uMax, vMin or vMax edges")
        offsets = {k: edges.get(k, 0) for k in EDGES}
    else:
        require(edges.keys() <= {"perimeter"}, "Curved profiles require a single full perimeter band")
        build = edges.get("perimeter", 0)
        offsets = dict.fromkeys(EDGES, build)
        if build and kind == "cylinder":
            lengths["perimeter"] = math.pi*w
        elif build and kind == "rounded_rectangle":
            require(radius-build >= 0.01, "Band consumes corner radius")
            core_profile["radius_mm"] = radius-build
            lengths["perimeter"] = 2*(w+d-4*radius) + 2*math.pi*radius
    blank = execute_standard("manufacturing.panel_blank", {
        "finished_u_mm": w, "finished_v_mm": d, "bands": offsets})["result"]
    size[u], size[v] = blank["blank_u_mm"], blank["blank_v_mm"]
    require(min(size.values()) >= 0.1, "Core below CAD minimum")
    origin[u] += offsets["uMin"]
    origin[v] += offsets["vMin"]
    if kind == "box":
        # Apply v edges first. The u bands cover both of their exposed ends.
        lengths = {k: (d if k.startswith("u") else size[u]) for k in edges}
    rough = dict(size)
    if form == "ROUND_BAR":
        rough["z"] += 2*trim
    else:
        rough[u] += 2*trim
        rough[v] += 2*trim
    return {"axes": {"u": "+"+u, "v": "+"+v, "normal": "+"+normal_axis},
            "gauge_mm": w if form == "ROUND_BAR" else size[normal_axis],
            "core": {"origin_mm": origin, "size_mm": size, "profile": core_profile},
            "rough_size_mm": rough, "edge_runs_mm": lengths,
            "authority": "CONCEPT_ONLY", "production_release": "NONE"}
