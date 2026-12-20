"""Bounded plate, spacing and simply supported beam calculations in millimetres."""
from .contracts import exact, finite, integer, require
from .units import count, mm


def openings(span_mm, thickness_mm, divider_count):
    span = mm(span_mm, "span_mm")
    thickness = mm(thickness_mm, "thickness_mm")
    n = count(divider_count, "divider_count")
    require(span > n * thickness, "dividers consume available span")
    return {"value_mm": (span - n * thickness) / (n + 1)}


def row(span_mm, pitch_mm, count):
    span = mm(span_mm, "span_mm")
    pitch = mm(pitch_mm, "pitch_mm")
    n = integer(count, "count", 1, 1000)
    require(span >= (n - 1) * pitch, "hole row does not fit span")
    first = (span - (n - 1) * pitch) / 2
    return {"positions_mm": [first + i * pitch for i in range(n)]}


def blank(finished_u_mm, finished_v_mm, bands):
    keys = ("uMin", "uMax", "vMin", "vMax")
    exact(bands, keys, "edge bands")
    u = mm(finished_u_mm, "finished_u_mm")
    v = mm(finished_v_mm, "finished_v_mm")
    left, right, bottom, top = (finite(bands[k], k, 0, 20) for k in keys)
    require(u > left + right and v > bottom + top, "edge bands consume panel")
    return dict(blank_u_mm=u - (left + right), blank_v_mm=v - (bottom + top),
                authority="CALCULATED", assumption="finished size includes additive bands, no trimming allowance; actual process profile required")


def metrics(u_mm, v_mm, thickness_mm, density_kg_m3):
    u, v = mm(u_mm, "u_mm"), mm(v_mm, "v_mm")
    volume = u * v * mm(thickness_mm, "thickness_mm")
    return dict(face_area_mm2=u*v, perimeter_mm=2*(u+v), volume_mm3=volume,
                mass_kg=volume * mm(density_kg_m3, "density_kg_m3") * 1e-9, authority="CALCULATED",
                note="Homogeneous rectangular panel; density must be supplied for actual material. Excludes hardware, machining and edging.")


def beam(span_mm, depth_mm, thickness_mm, total_load_N, elastic_modulus_MPa):
    span, depth, thickness = mm(span_mm, "span_mm"), mm(depth_mm, "depth_mm"), mm(thickness_mm, "thickness_mm")
    load = finite(total_load_N, "total_load_N", 0)
    modulus = finite(elastic_modulus_MPa, "elastic_modulus_MPa", 0)
    require(modulus > 0, "explicit positive elastic modulus required")
    inertia = depth * thickness**3 / 12
    uniform = load / span
    return dict(second_moment_mm4=inertia, uniform_load_N_per_mm=uniform,
                max_deflection_mm=5*uniform*span**4/(384*modulus*inertia),
                max_bending_stress_MPa=(uniform*span**2/8)*(thickness/2)/inertia,
                authority="ENGINEERING_ESTIMATE", release="NONE",
                assumptions=["simply supported", "uniform total load including relevant self-weight",
                             "linear elastic beam bending", "effective modulus along span", "no creep/shear/joint failure"])
