"""Scenario evidence, mesh diagnostics, critical element identification and refinement."""
from math import dist, isclose

from i2p_math.contact_fem import ALGORITHM
from i2p_math.contracts import exact, finite, require, vector
from i2p_math.execution import execute_standard
from .design import fingerprint
from .discovery import _items
from .material_plan import known_text
from .process_plan import LIMITS, finding, verdict

BASE = dict(LIMITS, schema_version="i2p-contact/1.0", algorithm=ALGORITHM,
            structural_qualification="NOT_RUN", limitations=[
                "Voxel approximation of STEP solids. Recheck thin features, gaps and all loads.",
                "Only listed opposing extreme faces are modeled. No general collision or moving contact.",
                "Small displacement, proportional loading, no history, preload, damage or buckling."])


def validate_grid(grid):
    exact(grid, ("pitch_mm", "planes_mm", "max_gap_mm", "max_volume_error", "max_sample_disagreement"))
    vector(grid["pitch_mm"], 3, "pitch", 0.001, 100000)
    finite(grid["max_gap_mm"], "search gap", 0, 100)
    for k in ("max_volume_error", "max_sample_disagreement"):
        finite(grid[k], k, 0, 1)
    for values in exact(grid["planes_mm"], "xyz").values():
        _items(values, 64, "planes")
        require(len(set(vector(values, len(values), "planes", -200000, 200000))) == len(values), "Repeated plane")
    return grid


def build(data, request):
    grid = request["grid"]
    rows = data.pop("parts")
    inputs = dict(axes_mm=data["axes_mm"], max_gap_mm=grid["max_gap_mm"],
                  bodies=[{k: row[k] for k in ("id", "cells", "faces")} for row in rows])
    topology = execute_standard(ALGORITHM, dict(inputs, scenario=None))["result"]
    issues = []
    for row in rows:
        if row["relative_volume_error"] > grid["max_volume_error"] or row["sampled_disagreement"] > grid["max_sample_disagreement"]:
            issues.append(finding("INCOMPLETE", "GEOMETRY_ERROR", row["id"], "Refine and check the STEP boundary."))
        if row["curved_faces"] and not row["mixed_cells"] and row["relative_volume_error"] > 1e-8:
            issues.append(finding("INCOMPLETE", "UNRESOLVED_CURVATURE", row["id"], "Review unresolved curved features."))
    data.update(parts=[{k: v for k, v in row.items() if k not in ("cells", "faces")} for row in rows],
                checkpoint=request.get("checkpoint"), source=request["source"])
    result = dict(BASE, geometry=data, grid=grid, inputs=inputs, topology=topology, issues=issues, status=verdict(issues))
    result["mesh_sha256"] = fingerprint(result)
    return result


def scenario_inputs(scenario):
    exact(scenario, ("source", "materials", "gravity_m_s2", "prescribed_mm", "forces_N", "interfaces", "max_displacement_mm"))
    known_text(scenario["source"])
    inputs = {k: v for k, v in scenario.items() if k != "source"}
    for k in ("materials", "interfaces"):
        require(isinstance(inputs[k], dict), "Expected material and interface maps")
        rows = {}
        for key, row in inputs[k].items():
            require(isinstance(row, dict), "Invalid declaration")
            known_text(row.get("source"))
            rows[key] = {n: v for n, v in row.items() if n != "source"}
        inputs[k] = rows
    return inputs


def evaluate(model, scenario):
    inputs = scenario_inputs(scenario)
    result = execute_standard(ALGORITHM, dict(model["inputs"], scenario=inputs))["result"]
    issues = model["issues"][:]
    for reason in result.get("failures", []):
        issues.append(finding("FAIL", reason, "assembly", "Review demand, interface, section and support limits."))
    for reason in result.get("unresolved", []) + ([result["reason"]] if "reason" in result else []):
        issues.append(finding("INCOMPLETE", reason, "assembly", "Review restraints and contact validity."))
    topology = model["topology"]
    for key, row in result.get("parts", {}).items():
        ids = topology["elements"][row["critical_element"]]["nodes"]
        row["critical_cell_center_mm"] = [sum(topology["nodes_mm"][i][j] for i in ids)/8 for j in range(3)]
    out = dict(BASE, status=verdict(issues), issues=issues, step_sha256=model["geometry"]["step_sha256"],
               mesh_sha256=model["mesh_sha256"], scenario_sha256=fingerprint(scenario), geometry=model["geometry"],
               topology=topology, result=result)
    if "parts" in result:
        out["stress_svg"] = stress_map(topology, result)
    out["solution_sha256"] = fingerprint(out)
    return out


def refined_grid(baseline, grid, spec):
    require("parts" in baseline["result"], "Resolve the baseline before refinement")
    known_text(spec["source"])
    finite(spec["max_change"], "fractional change", 0, 1)
    exact(spec["planes_mm"], "xyz")
    merged = {}
    for k, axis in enumerate("xyz"):
        old = baseline["geometry"]["axes_mm"][k]
        new = _items(spec["planes_mm"][axis], 64, "added planes")
        for value in new:
            finite(value, "plane", old[0], old[-1])
            require(not any(isclose(value, x, abs_tol=1e-8) for x in old), "Plane already exists")
        merged[axis] = grid["planes_mm"][axis]+new
    require(any(spec["planes_mm"].values()), "Add at least one plane")
    return validate_grid(dict(grid, planes_mm=merged))


def compare(first, second, spec, grid):
    a, b = first["result"], second["result"]
    issues = first["issues"]+second["issues"]
    changes = {}
    if "parts" in b:
        for key, row in b["parts"].items():
            for metric in ("max_von_mises_MPa", "max_displacement_mm"):
                v = row[metric]
                changes[key+":"+metric] = abs(a["parts"][key][metric]-v)/max(1e-10, v)
        for key, row in b["interfaces"].items():
            force = row["force_on_first_N"]
            changes[key+":force"] = dist(force, a["interfaces"][key]["force_on_first_N"])/max(1e-8, dist(force, (0, 0, 0)))
        for key, value in changes.items():
            if value > spec["max_change"]:
                issues.append(finding("INCOMPLETE", "MESH_SENSITIVITY", key, "Review the local grid and stress peaks."))
    out = dict(BASE, status=verdict(issues), issues=issues, baseline_sha256=first["solution_sha256"],
               refinement_sha256=fingerprint(spec), grid=grid, refined=second, fractional_changes=changes,
               original_elements=len(first["topology"]["elements"]), refined_elements=len(second["topology"]["elements"]))
    require(out["refined_elements"] > out["original_elements"], "Planes did not increase the occupied mesh")
    out["comparison_sha256"] = fingerprint(out)
    return out


def stress_map(topology, result):
    """Orthogonal maximum projections with one global color range and deterministic body IDs."""
    nodes = topology["nodes_mm"]
    values = result["elements_von_mises_MPa"]
    peak = max(values)
    colors = ("#193e70", "#176996", "#119d9a", "#8dc694", "#f6ce68", "#ed933b", "#c23128")
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 380" role="img">',
           '<title>Assembly stress projections</title><rect width="900" height="380" fill="white"/>',
           '<g font-family="sans-serif" font-size="15" fill="#143347">',
           '<text x="22" y="25">Peak von Mises stress (MPa) | maximum through depth | undeformed</text>']
    for col, (u, v, label) in enumerate(((0, 2, "XZ"), (0, 1, "XY"), (1, 2, "YZ"))):
        left, top = min(p[u] for p in nodes), max(p[v] for p in nodes)
        scale = 265/max(max(p[u] for p in nodes)-left, top-min(p[v] for p in nodes))
        offset = 15+300*col
        svg.append(f'<text x="{offset}" y="52">{label}</text>')
        for value, el in sorted(zip(values, topology["elements"]), key=lambda t: t[0]):
            p = nodes[el["nodes"][0]]
            x, y = offset+(p[u]-left)*scale, 60+(top-p[v])*scale
            w, h = (scale*el["spacing_mm"][i] for i in (u, v))
            color = colors[min(6, int(7*value/peak)) if peak else 0]
            svg.append(f'<rect x="{x:.6f}" y="{y-h:.6f}" width="{w:.6f}" height="{h:.6f}" fill="{color}" '
                       f'stroke="#fff" stroke-width=".35"><title>{el["part"]} {value:.6g} MPa</title></rect>')
    for i, color in enumerate(colors):
        svg.append(f'<rect x="{300+40*i}" y="345" width="40" height="14" fill="{color}"/>')
    svg.append(f'<text x="280" y="358">0</text><text x="590" y="358">{peak:.6g}</text></g></svg>')
    return "".join(svg)
