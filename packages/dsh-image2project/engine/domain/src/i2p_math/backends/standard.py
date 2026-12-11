"""Small deterministic formulas and typed adapters for simple native operations.

Use binary64 arithmetic and preserve the existing public result shapes. The
native backend remains preferred for the registered existing operations.
"""
from ..contracts import exact, finite, finite_tree, integer, require, vector
from ..units import mm, count

AXES = ("x", "y", "z")
BANDS = ("uMin", "uMax", "vMin", "vMax")
BEAM_ASSUMPTIONS = ["simply supported", "uniform total load including relevant self-weight",
                    "linear elastic beam bending", "effective modulus along span", "no creep/shear/joint failure"]

STANDARD_IDS = {
    "geometry.planar_ratio", "geometry.shape_ratio_scale", "geometry.even_openings",
    "geometry.centered_row", "geometry.orthographic_box", "manufacturing.panel_blank",
    "manufacturing.panel_metrics", "engineering.shelf_beam"
}
TYPED_IDS = STANDARD_IDS | {"linear.solve_dense", "geometry.vector3_metrics"}


def prepare(algorithm, inputs):
    a = inputs
    if algorithm == "geometry.planar_ratio":
        return [mm(a["anchor_mm"], "anchor_mm"), mm(a["observed_px"], "observed_px", high=1e7),
                mm(a["anchor_px"], "anchor_px", high=1e7)]
    if algorithm == "geometry.shape_ratio_scale":
        return [mm(a["anchor_mm"], "anchor_mm"), finite(a["target_ratio"], "target_ratio", 1e-6, 1),
                finite(a["anchor_ratio"], "anchor_ratio", 1e-6, 1)]
    if algorithm == "geometry.even_openings":
        return [mm(a["span_mm"], "span_mm"), mm(a["thickness_mm"], "thickness_mm"),
                count(a["divider_count"], "divider_count")]
    if algorithm == "geometry.centered_row":
        return [mm(a["span_mm"], "span_mm"), mm(a["pitch_mm"], "pitch_mm"),
                count(a["count"], "count", 1, 1000)]
    if algorithm == "geometry.orthographic_box":
        origin = exact(a["origin_mm"], AXES, "origin")
        size = exact(a["size_mm"], AXES, "size")
        return [finite(origin[k], k, -100000, 100000) for k in AXES] + [mm(size[k], k) for k in AXES]
    if algorithm == "manufacturing.panel_blank":
        bands = exact(a["bands"], BANDS, "edge bands")
        return [mm(a["finished_u_mm"], "finished_u_mm"), mm(a["finished_v_mm"], "finished_v_mm")] + [
            mm(bands[k], k, 0, 20) for k in BANDS]
    if algorithm == "manufacturing.panel_metrics":
        return [mm(a[k], k) for k in ("u_mm", "v_mm", "thickness_mm", "density_kg_m3")]
    if algorithm == "engineering.shelf_beam":
        values = [mm(a[k], k) for k in ("span_mm", "depth_mm", "thickness_mm")]
        load = finite(a["total_load_N"], "total_load_N", 0)
        modulus = finite(a["elastic_modulus_MPa"], "elastic_modulus_MPa", 0)
        require(modulus > 0, "explicit positive elastic modulus required")
        return values + [load, modulus]
    if algorithm == "geometry.vector3_metrics":
        return vector(a["a"], 3, "a", -1e100, 1e100) + vector(a["b"], 3, "b", -1e100, 1e100)
    if algorithm == "linear.solve_dense":
        matrix = a["matrix"]
        require(isinstance(matrix, list) and 1 <= len(matrix) <= 16, "matrix order must be 1..16")
        n = len(matrix)
        return [n] + [value for row in matrix for value in vector(row, n, "matrix row", -1e100, 1e100)] + vector(
            a["rhs"], n, "rhs", -1e100, 1e100)
    raise ValueError("typed math adapter not implemented")


def calculate(algorithm, values):
    if algorithm in ("geometry.planar_ratio", "geometry.shape_ratio_scale"):
        anchor, target, reference = values
        return {"value_mm": anchor * target / reference}
    if algorithm == "geometry.even_openings":
        span, thickness, n = values
        clear = (span - n * thickness) / (n + 1)
        require(clear > 0, "dividers consume available span")
        return {"value_mm": clear}
    if algorithm == "geometry.centered_row":
        span, pitch, n = values
        first = (span - (n - 1) * pitch) / 2
        require(first >= 0, "hole row does not fit span")
        return {"positions_mm": [first + i * pitch for i in range(n)]}
    if algorithm == "geometry.orthographic_box":
        origin, size = values[:3], values[3:]
        def face(u, v):
            return {"u_mm": origin[u], "v_mm": origin[v], "width_mm": size[u], "height_mm": size[v]}
        return {"front": face(0, 2), "right": face(1, 2), "top": face(0, 1)}
    if algorithm == "manufacturing.panel_blank":
        u, v, umin, umax, vmin, vmax = values
        u, v = u - umin - umax, v - vmin - vmax
        require(u > 0 and v > 0, "edge bands consume panel")
        return {"blank_u_mm": u, "blank_v_mm": v}
    if algorithm == "manufacturing.panel_metrics":
        u, v, thickness, rho = values
        return {"face_area_mm2": u * v, "perimeter_mm": 2 * (u + v), "volume_mm3": u * v * thickness,
                "mass_kg": u * v * thickness * rho * 1e-9}
    if algorithm == "engineering.shelf_beam":
        span, depth, thickness, load, modulus = values
        second = depth * thickness ** 3 / 12
        w = load / span
        return {"second_moment_mm4": second, "uniform_load_N_per_mm": w,
                "max_deflection_mm": 5 * w * span ** 4 / (384 * modulus * second),
                "max_bending_stress_MPa": (w * span ** 2 / 8) * (thickness / 2) / second}
    raise ValueError("standard backend not registered")


def decorate(algorithm, result, inputs):
    require(isinstance(result, dict), "invalid calculation result")
    finite_tree(result)
    r = dict(result)
    if algorithm in ("geometry.planar_ratio", "geometry.shape_ratio_scale", "geometry.even_openings"):
        exact(r, ["value_mm"], "result")
        require(finite(r["value_mm"]) > 0, "nonpositive calculated dimension")
        if algorithm == "geometry.planar_ratio":
            r.update(authority="INFERRED", assumptions=["same plane", "perspective corrected", "uniform scale"], release="NONE")
        elif algorithm == "geometry.shape_ratio_scale":
            r.update(authority="GENERATED_SHAPE_NOMINAL_SUGGESTION",
                     assumptions=["reviewed generated-shape axes", "independent nominal or measured-reference anchor",
                                  "uniform scaling; not an original-object measurement"], production_release="NONE")
    elif algorithm == "geometry.centered_row":
        exact(r, ["positions_mm"], "result")
        vector(r["positions_mm"], int(inputs["count"]), "positions", 0)
    elif algorithm == "geometry.orthographic_box":
        exact(r, ["front", "right", "top"], "result")
        for face in r.values():
            exact(face, ["u_mm", "v_mm", "width_mm", "height_mm"], "projection")
            for key in face:
                finite(face[key], key)
            require(face["width_mm"] > 0 and face["height_mm"] > 0, "invalid projection extent")
        r.update(authority="CALCULATED", note="Axis-aligned orthographic projected bounds, not hidden-line removal or a released drawing.")
    elif algorithm == "manufacturing.panel_blank":
        exact(r, ["blank_u_mm", "blank_v_mm"], "result")
        require(all(finite(v) > 0 for v in r.values()), "invalid blank dimensions")
        r.update(authority="CALCULATED", assumption="finished size includes additive bands, no trimming allowance; actual process profile required")
    elif algorithm == "manufacturing.panel_metrics":
        exact(r, ["face_area_mm2", "perimeter_mm", "volume_mm3", "mass_kg"], "result")
        require(all(finite(v) > 0 for v in r.values()), "invalid panel quantities")
        r.update(authority="CALCULATED", note="Homogeneous rectangular panel; density must be supplied for actual material. Excludes hardware, machining and edging.")
    elif algorithm == "engineering.shelf_beam":
        exact(r, ["second_moment_mm4", "uniform_load_N_per_mm", "max_deflection_mm", "max_bending_stress_MPa"], "result")
        require(all(finite(v) >= 0 for v in r.values()) and r["second_moment_mm4"] > 0, "invalid beam estimate")
        r.update(authority="ENGINEERING_ESTIMATE", assumptions=list(BEAM_ASSUMPTIONS), release="NONE")
    elif algorithm == "geometry.vector3_metrics":
        exact(r, ["dot_product", "norm_a", "norm_b", "distance", "cross_product"], "result")
        for key in ("norm_a", "norm_b", "distance"):
            require(finite(r[key]) >= 0, "invalid vector norm")
        finite(r["dot_product"])
        vector(r["cross_product"], 3, "cross product")
        r.update(authority="CALCULATED")
    elif algorithm == "linear.solve_dense":
        exact(r, ["solution", "relative_backward_error"], "result")
        vector(r["solution"], len(inputs["rhs"]), "solution")
        finite(r["relative_backward_error"], "backward residual", 0, 1e-10)
        r.update(authority="CALCULATED", note="Backward residual checked; no condition-number or forward-error guarantee.")
    else:
        raise ValueError("unknown typed math result")
    return r
