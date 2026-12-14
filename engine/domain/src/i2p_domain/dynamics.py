"""Read-only, source-bound modal, response and design alternative reviews."""
from copy import deepcopy

from i2p_math.contracts import exact, require
from i2p_math.dynamics import ALGORITHM
from i2p_math.execution import execute_standard
from . import contact
from .design import fingerprint
from .material_plan import known_text, text
from .process_plan import finding, verdict
from .vibration_plots import modes_svg, trace_svg

BASE = dict(contact.BASE, schema_version="i2p-dynamics/1.0", algorithm=ALGORITHM,
            limitations=contact.BASE["limitations"][:2]+[
                "Stationary restraints, linear elastic solids, lumped masses, unchanged bonds and no stress stiffening.",
                "Harmonics are separate blocks. Envelopes may overestimate peaks. Time and frequency samples may miss peaks.",
                "Fatigue covers one normal stress axis per part and harmonic blocks only. No shock or bond life.",
                "Verify mesh, damping, curves and physical response independently. No service life qualification."])


def numeric(excitation, parts):
    require(isinstance(excitation, dict), "Expected sourced excitation")
    known_text(excitation.get("source"))
    data = {k: v for k, v in excitation.items() if k != "source"}
    curves = exact(data.get("fatigue"), parts, "fatigue inventory")
    data["fatigue"] = {}
    for pid, row in curves.items():
        if row is not None:
            require(isinstance(row, dict), "Expected a sourced S-N curve or null")
            known_text(row.get("source"))
            row = {k: v for k, v in row.items() if k != "source"}
        data["fatigue"][pid] = row
    return data


def evaluate(model, scenario, count, excitation=None, pins=None):
    return from_static(model, scenario, count, excitation, pins, contact.evaluate(model, scenario))


def from_static(model, scenario, count, excitation, pins, baseline):
    """Continue from a freshly computed internal static result."""
    solution = baseline["solution_sha256"]
    if pins is not None:
        require(solution == pins["solution_sha256"], "Changed G22 solution")
    require(baseline["result"].get("balance", {}).get("passed"), "A balanced G22 solution is required")
    inputs = dict(model["inputs"], scenario=contact.scenario_inputs(scenario), mode_count=count,
                  excitation=None if excitation is None else numeric(excitation, scenario["materials"]))
    result = execute_standard(ALGORITHM, inputs)["result"]
    response = result.pop("response", None)
    topology = model["topology"]
    report = dict(BASE, mesh_sha256=model["mesh_sha256"], solution_sha256=solution,
                  step_sha256=baseline["step_sha256"], static_status=baseline["status"],
                  status=baseline["status"], issues=baseline["issues"], result=result,
                  nodes_mm=topology["nodes_mm"], owners=topology["owners"],
                  modes_svg=modes_svg(topology, result["modes"]))
    report["modes_sha256"] = fingerprint(report)
    if response is None:
        return report
    if pins is not None:
        require(report["modes_sha256"] == pins["modes_sha256"], "Changed modal study")
    issues = baseline["issues"][:]
    for code in response["failures"]:
        issues.append(finding("FAIL", code, "assembly", "Review load, restraints, damping and limits."))
    for code in response["unresolved"]:
        issues.append(finding("INCOMPLETE", code, "assembly", "Review resolution, envelopes and fatigue coverage."))
    report.update(status=verdict(issues), issues=issues, excitation_sha256=fingerprint(excitation),
                  response=response, fatigue_scope="HARMONIC_BLOCKS_ONLY" if response["harmonics"] else "NOT_RUN")
    if response["harmonics"]:
        report["sweep_svg"] = trace_svg(response["harmonics"], "frequency_Hz", "peak_amplitude_mm")
    if response["pulse_history"]:
        report["pulse_svg"] = trace_svg(response["pulse_history"], "time_s", "displacement_mm")
    report["response_sha256"] = fingerprint(report)
    return report


def summary(name, report):
    response = report["response"]
    return dict(id=name, status=report["status"], issues=report["issues"],
                first_Hz=report["result"]["modes"][0]["frequency_Hz"],
                max_displacement_mm=response["max_displacement_mm"],
                max_acceleration_m_s2=response["max_acceleration_m_s2"], fatigue=response["fatigue"],
                solution_sha256=report["solution_sha256"], modes_sha256=report["modes_sha256"],
                response_sha256=report["response_sha256"])


def study(model, request):
    scenario, count = request["scenario"], request["mode_count"]
    excitation = request.get("excitation")
    if "excitation" in request:
        require(excitation is not None, "Expected excitation")
    report = evaluate(model, scenario, count, excitation, request)
    if "alternatives" not in request:
        return report
    require(request["response_sha256"] == report["response_sha256"], "Changed dynamic response")
    variants = request["alternatives"]
    require(isinstance(variants, list) and 1 <= len(variants) <= 3, "Supply one to three alternatives")
    rows = [summary("BASELINE", report)]
    seen = set()

    def register(sc, ex):
        key = (ex["damping_ratio"], tuple((k, v["normal_stiffness"], v["tangential_stiffness"])
                                         for k, v in sorted(sc["interfaces"].items())))
        require(key not in seen, "Repeated physical alternative")
        seen.add(key)

    register(scenario, excitation)
    for variant in variants:
        exact(variant, ("id", "source", "stiffness", "damping_ratio"))
        name = text(variant["id"], 40)
        require(all(name != row["id"] for row in rows), "Repeated alternative ID")
        source = known_text(variant["source"])
        changes = variant["stiffness"]
        require(isinstance(changes, dict) and changes.keys() <= scenario["interfaces"].keys(), "Unknown bond")
        trial = deepcopy(scenario)
        for k, values in changes.items():
            exact(values, ("normal_stiffness", "tangential_stiffness"))
            trial["interfaces"][k].update(values, source=source)
        loads = dict(excitation, damping_ratio=variant["damping_ratio"], source=source)
        candidate = evaluate(model, trial, count, loads)
        register(trial, loads)
        rows.append(dict(summary(name, candidate), scenario=trial, excitation=loads))
    eligible = sorted((r for r in rows if r["status"] == "REVIEW"),
                      key=lambda r: (r["max_displacement_mm"], r["max_acceleration_m_s2"], r["id"]))
    ranking = [r["id"] for r in eligible]
    out = dict(BASE, baseline_sha256=report["response_sha256"], alternatives_sha256=fingerprint(variants),
               candidates=rows, ranking=ranking, recommendation=ranking[0] if ranking else None, applied=False,
               status="REVIEW" if ranking else "INCOMPLETE" if any(r["status"] == "INCOMPLETE" for r in rows) else "FAIL",
               objective=["max_displacement_mm", "max_acceleration_m_s2", "id"])
    out["comparison_sha256"] = fingerprint(out)
    return out
