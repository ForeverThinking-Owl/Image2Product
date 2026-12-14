"""Replay one component's static evidence and compare two 3D finite element grids."""
from decimal import Decimal, localcontext
from fractions import Fraction as F
from math import isclose, prod

from i2p_math import solid_fem as fem, structural_load as loads
from i2p_math.contracts import exact, require
from i2p_math.execution import execute_standard
from i2p_math.geometry.assembly_pose import ident
from i2p_math.tolerance import decimal_text, mm
from .design import fingerprint
from .discovery import _items
from .material_plan import known_text
from .mechanics import BASE as STATIC, property_value
from .process_plan import finding, verdict
from .simulation_view import plot

BASE = dict(STATIC, schema_version="i2p-simulation/1.0", algorithm=fem.ALGORITHM,
            limitations=["Single homogeneous gross box. Linear, small-strain, ideal restraints.",
                         "Uniform resultants replace local contact. No holes, joint stress or instability.",
                         "Two-grid sensitivity is not an error bound. Full integration can stiffen bending.",
                         "One-way thermal response. No material degradation or strength qualification."])
LIMITS = ("max_displacement_mm", "max_von_mises_MPa", "max_strain",
          "max_mesh_displacement_change", "max_mesh_stress_change", "max_reference_error")


def number(x):
    return float(mm(x))


def column_force(pid, p, report, row, case):
    """Only replace a centered, downward top resultant. Reject interior and eccentric loading."""
    top = F(p["origin_mm"][2])+F(p["size_mm"][2])
    forces = [(v["point_mm"], v["force_N"]) for v in case["point_loads"] if v["part_id"] == pid]
    for h in report["hardware_loads"]:
        if h["part_id"] == pid:
            forces.append((h["point_mm"], ["0", "0", "-"+h["weight_N"]]))
    for link in report["transfers"]:
        if pid in link["part_ids"]:
            sign = 1 if link["part_ids"][0] == pid else -1
            f = row["joints"][link["id"]]["force_on_from_N"]
            forces.append((link["center_mm"], [sign*F(x) for x in f]))
    resultant = F(0)
    for pos, f in forces:
        x, y, z = map(F, f)
        if x == y == z == 0:
            continue
        require(x == y == 0 and F(pos[2]) in (top, F(p["origin_mm"][2])), "Axial end loads only")
        if F(pos[2]) == top:
            require(z <= 0, "Top compression only")
            resultant += z
        else:
            require(z >= 0, "Bottom compression support only")
    return float(resultant)


def build(model, report, scenario, analysis, verified=None):
    exact(analysis, ("part_id", "case_id", "source", "poisson_ratio", "divisions", "thermal", "isolated", "limits"))
    pid, cid = ident(analysis["part_id"]), ident(analysis["case_id"])
    known_text(analysis["source"])
    path = report["load_path"]
    require(pid in model["parts"] and path and cid in path["load_cases"], "Resolve G20 part and case first")
    row = path["load_cases"][cid]
    require(row["equilibrium_status"] == "PASS", "Resolve G20 equilibrium first")
    p, member = model["parts"][pid], scenario["members"][pid]
    case = next(c for c in scenario["load_cases"] if c["id"] == cid)
    kind, isolated = member["kind"], analysis["isolated"]
    limits = exact(analysis["limits"], LIMITS, "simulation limits")
    for k in LIMITS:
        value = number(limits[k])
        require(value > 0 and (k not in LIMITS[3:] or value < 1), "Positive limits and fractional tolerances required")
    nu = number(analysis["poisson_ratio"])
    require(-0.8 <= nu <= 0.45, "Poisson ratio outside model")
    thermal = analysis["thermal"]
    if thermal is not None:
        exact(thermal, ("axis", "source", "reference_C", "low_face_C", "high_face_C", "conductivity_W_mK", "expansion_per_K"))
        known_text(thermal["source"])
        thermal = {k: (v if k == "axis" else number(v)) for k, v in thermal.items() if k != "source"}
    require((kind == "RIGID") == (isolated is not None), "Only rigid members need a separate isolated load declaration")
    reference = props = None
    issues = []
    if isolated is not None:
        exact(isolated, ("source", "elastic_modulus_MPa", "face_force_N"))
        known_text(isolated["source"])
        kind = "CLAMP_Z"
        modulus = isolated["elastic_modulus_MPa"]
        vector_raw = isolated["face_force_N"]
        require(isinstance(vector_raw, list) and len(vector_raw) == 3, "Top force vector")
        force = list(map(number, vector_raw))
    else:
        props = member["properties"]
        require(props is not None, "Resolve G20 member properties")
        modulus = props["elastic_modulus_MPa"]
        if kind == "BEAM_X":
            beam = row["parts"][pid].get("beam")
            require(beam, "G20 simple beam reference unavailable")
            reference = beam["elastic_total_deflection_mm"]
            force = [0., 0., -number(case["uniform_vertical_load_N"][pid])]
        else:
            col = row["columns"][pid]
            require("peaks" in col and F(col["peaks"]["bending_MPa"]["value"]) == 0,
                    "Need a G20 axial column without bending")
            reference = col["first_order_signed_end_shortening_mm"]
            force = [0., 0., column_force(pid, p, report, row, case)]
    if modulus == "G17":
        modulus = property_value(modulus, p["modulus_mpa"], "modulus")
    if kind == "BEAM_X":
        props = dict(props, elastic_modulus_MPa=modulus)
        if F(modulus) != 2*F(props["shear_modulus_MPa"])*(1+F(analysis["poisson_ratio"])):
            issues.append(finding("INCOMPLETE", "ISOTROPY_MISMATCH", pid,
                                  "G20 shear modulus disagrees with E and nu. Review directional properties."))
    args = dict(size_mm=list(map(number, p["size_mm"])), kind=kind, elastic_modulus_MPa=number(modulus),
                poisson_ratio=nu, self_weight_N=float(F(path["mass_summary"][pid]["self_weight_N"])),
                face_force_N=force, thermal=thermal)
    geometry = dict(basis="G19_NOMINAL_BOX", volume_mm3=prod(args["size_mm"]))
    if verified is not None:
        record = next(r for r in verified["report"]["members"] if r["id"] == pid)
        require(isclose(record["volume_mm3"], geometry["volume_mm3"], rel_tol=1e-7, abs_tol=1e-6),
                "CAD checkpoint volume disagrees with gross box")
        geometry.update(basis="CHECKPOINT_VOLUME_AND_G19_BOX", cad_volume_mm3=record["volume_mm3"])
    coarse = fem.validate(**args, divisions=analysis["divisions"])[0]
    fine = fem.grid(args["size_mm"], [2*n for n in coarse["divisions"]])
    data = dict(BASE, check_sha256=report["check_sha256"], analysis_sha256=fingerprint(analysis), part_id=pid,
                case_id=cid, geometry=geometry, case_status=row["status"], upstream_status=report["status"], upstream_issues=report["issues"],
                checkpoint=(model["upstream"] or {}).get("checkpoint"), origin_mm=p["origin_mm"], size_mm=p["size_mm"],
                status=verdict(issues), issues=issues, inputs=args, coarse=coarse, fine=fine,
                uniform_vertical_load_N=case["uniform_vertical_load_N"][pid],
                reference_mm=reference, beam_properties=props if kind == "BEAM_X" else None,
                gravity_m_s2=scenario["gravity_m_s2"], density_kg_m3=property_value(member["density_kg_m3"], p["density_kg_m3"], "density"),
                limits=limits, scope="ISOLATED_FIXED_BASE" if isolated else "G20_MEMBER")
    data["simulation_sha256"] = fingerprint(data)
    return data


def relative(a, b, floor):
    return abs(a-b)/max(abs(b), floor)


def analyze(model, args, reference, *, details):
    limits = {k: number(v) for k, v in model["limits"].items()}
    issues = list(model["issues"])
    pid = model["part_id"]

    def run(mesh):
        return execute_standard(fem.ALGORITHM, dict(args, divisions=mesh["divisions"]))["result"]

    coarse, fine = run(model["coarse"]), run(model["fine"])
    def summary(r):
        return dict(displacement_mm=r["response"]["max_displacement_mm"], von_mises_MPa=r["fields"]["max_von_mises_MPa"],
                    strain=r["fields"]["max_abs_strain_component"], mechanical_mm=r["mechanical_only_response_mm"])
    a, b = summary(coarse), summary(fine)
    change = {}
    for key, limit, floor in (("displacement_mm", "max_mesh_displacement_change", 1e-10),
                              ("von_mises_MPa", "max_mesh_stress_change", 1e-9)):
        delta = relative(a[key], b[key], floor)
        change[key] = delta
        if delta > limits[limit]:
            issues.append(finding("INCOMPLETE", "MESH_SENSITIVITY", pid, "Review refinement and locking.", metric=key))
    if reference is not None:
        error = relative(b["mechanical_mm"], float(F(reference)), 1e-10)
        change["reference"] = error
        if abs(F(reference)) > F(model["limits"]["max_displacement_mm"]):
            issues.append(finding("FAIL", "REFERENCE_DISPLACEMENT", pid,
                                  "The analytical mechanical response exceeds the displacement limit."))
        if error > limits["max_reference_error"]:
            issues.append(finding("INCOMPLETE", "REFERENCE_MISMATCH", pid, "Check support and material idealizations."))
    for key in ("displacement_mm", "von_mises_MPa", "strain"):
        if max(a[key], b[key]) > limits["max_"+key]:
            issues.append(finding("FAIL", "LIMIT_EXCEEDED", pid, "Review section and load path.", metric=key))
    if max(a["strain"], b["strain"]) > 0.02:
        issues.append(finding("INCOMPLETE", "LARGE_STRAIN", pid, "Review nonlinear behavior."))
    result = dict(local_status=verdict(issues), issues=issues, coarse_summary=a, fine_summary=b,
                  fractional_difference=change, reference_mm=reference)
    if details:
        result.update(result=fine, plots_svg=plot(fine, args["kind"]))
    return result


def evaluate(model):
    analysis = analyze(model, model["inputs"], model["reference_mm"], details=True)
    issues = list(analysis["issues"])
    if model["upstream_status"] != "REVIEW":
        issues.append(finding(model["upstream_status"], "UPSTREAM_G20", model["part_id"],
                              "Resolve the original assembly findings separately."))
    report = dict(BASE, model=model, **analysis)
    report.update(issues=issues, status=verdict(issues))
    report["solution_sha256"] = fingerprint(report)
    return report


def optimize(report, alternatives):
    exact(alternatives, ("source", "thickness_mm"))
    known_text(alternatives["source"])
    model = report["model"]
    require(model["inputs"]["kind"] == "BEAM_X", "Only simple beams support thickness studies")
    values = _items(alternatives["thickness_mm"], 6, "thickness values")
    require(values and len(set(map(mm, values))) == len(values), "Supply distinct thicknesses")
    L, b, h = model["size_mm"]
    trials = []
    for t in sorted(values, key=mm):
        require(0 < mm(t) <= 100000 and mm(t) != mm(h), "Invalid or unchanged thickness")
        with localcontext() as ctx:
            ctx.prec = 120
            mass = mm(L)*mm(b)*mm(t)*mm(model["density_kg_m3"])/Decimal(10**9)
            weight = mass*mm(model["gravity_m_s2"])
            total = weight+mm(model["uniform_vertical_load_N"])
        trial = dict(thickness_mm=t, mass_kg=decimal_text(mass))
        trials.append(trial)
        try:
            beam = execute_standard(loads.BEAM, dict(model["beam_properties"], span_mm=L, width_mm=b,
                                    thickness_mm=t, total_load_N=decimal_text(total)))["result"]
            args = dict(model["inputs"], size_mm=list(map(number, (L, b, t))), self_weight_N=float(weight))
            result = analyze(model, args, beam["elastic_total_deflection_mm"], details=False)
            trial.update(result, analytic=beam)
            trial["status"] = verdict(result["issues"]+([] if beam["status"] == "PASS" else [beam]))
        except ValueError as exc:
            trial.update(status="INVALID", reason=str(exc))
    best = next((t for t in trials if t["status"] == "REVIEW"), None)
    out = dict(BASE, solution_sha256=report["solution_sha256"], search_sha256=fingerprint(alternatives),
               upstream_status=model["upstream_status"], status="REVIEW" if best else "NO_WITNESS_IN_DOMAIN",
               trials=trials, lightest_listed_thickness_mm=best["thickness_mm"] if best else None,
               scope="LOCAL_BEAM_ONLY", applied=False, assembly_recheck="REQUIRED",
               next_step="Rebuild G16 through G20 with the revised section, contact geometry and reactions.")
    out["optimization_sha256"] = fingerprint(out)
    return out
