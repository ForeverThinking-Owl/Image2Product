"""Finite engineering design spaces, verified physical envelopes and Pareto decisions."""
from copy import deepcopy
from itertools import combinations, product
from math import fsum, prod
import re

from i2p_math import optimization
from i2p_math.contracts import exact, finite, require
from i2p_math.dynamics import check_curve
from i2p_math.execution import execute_standard
from . import verification
from .design import fingerprint
from .discovery import _items
from .material_plan import known_text

VERSION = "i2p-engineering-optimization/1.0"
BASE = dict(verification.BASE, schema_version=VERSION, algorithm=optimization.ALGORITHM,
            limitations=verification.BASE["limitations"]+[
                "Axis-aligned box solids only. Named face loads follow the part. Recheck real supports and clearances.",
                "Prescribed temperature only. No thermal contact, stress stiffening or temperature-dependent properties.",
                "Material and bond cost only. Results are conditional on the supplied samples and objectives."])
AXES = "xyz"
FIELDS = {prefix+"_"+k+"_mm" for prefix in ("size", "shift") for k in AXES}


def boxes(model):
    records = []
    for row in model["geometry"]["parts"]:
        lo, hi = row["bounds_mm"][:3], row["bounds_mm"][3:]
        size = [b-a for a, b in zip(lo, hi)]
        records.append(dict(id=row["id"], origin_mm=dict(zip(AXES, lo)), size_mm=dict(zip(AXES, size)),
                            volume_mm3=prod(size), profile=dict(type="box")))
    return records


def geometry_problem(parts):
    keys = []
    for row in parts:
        lo = tuple(row["origin_mm"][k] for k in AXES)
        hi = tuple(lo[i]+row["size_mm"][k] for i, k in enumerate(AXES))
        if min(lo) < -200000 or max(hi) > 200000:
            return "COORDINATE_LIMIT"
        keys.append(lo+hi)
    if keys != sorted(keys):
        return "PART_ORDER_CHANGED"
    for a, b in combinations(keys, 2):
        if all(min(a[i+3], b[i+3])-max(a[i], b[i]) > 1e-7 for i in range(3)):
            return "INTERFERENCE"
    return None


def rate(value):
    return finite(value, "unit cost", 0, 1e10)


def material_option(option, original, response):
    exact(option, ("material", "cost_per_kg", "fatigue"))
    rate(option["cost_per_kg"])
    row = exact(option["material"], original.keys(), "replacement material")
    known_text(row["source"])
    finite(row["elastic_modulus_MPa"], "modulus", 0.01, 1e7)
    finite(row["poisson_ratio"], "Poisson ratio", -0.8, 0.45)
    finite(row["density_kg_m3"], "density", 1e-5, 1e5)
    finite(row["max_von_mises_MPa"], "stress ceiling", 1e-8, 1e7)
    require(row["max_von_mises_MPa"] == original["max_von_mises_MPa"], "Keep the common stress ceiling")
    if "thermal" in original:
        thermal = exact(row["thermal"], original["thermal"].keys())
        require(all(thermal[k] == v for k, v in original["thermal"].items() if k != "expansion_per_K"),
                "Temperature conditions must stay fixed")
        finite(thermal["expansion_per_K"], "expansion", -0.01, 0.01)
    curve = option["fatigue"]
    if curve is not None:
        require(response and isinstance(curve, dict), "Unexpected fatigue curve")
        known_text(curve.get("source"))
        check_curve({k: v for k, v in curve.items() if k != "source"})


def options(variable, request, parts):
    require(isinstance(variable, dict), "Expected variable")
    key, field = variable.get("target"), variable.get("field")
    require(isinstance(key, str) and isinstance(field, str), "Expected target and field")
    scenario = request["scenario"]
    kind = {"material": "materials", "bond": "bonds"}.get(field, "values")
    exact(variable, ("target", "field", kind))
    values = _items(variable[kind], 7, "alternatives")
    require(values, "Empty variable")
    if field == "bond":
        row = scenario["interfaces"].get(key)
        require(row and row["method"] == "BOND", "Expected a declared bond")
        old = (row["normal_stiffness"], row["tangential_stiffness"])
        identities = [old]
        for opt in values:
            exact(opt, ("source", "normal_stiffness", "tangential_stiffness", "cost_per_mm2"))
            known_text(opt["source"])
            rate(opt["cost_per_mm2"])
            identities.append(tuple(finite(opt[k], k, 1e-10, 1e12) for k in ("normal_stiffness", "tangential_stiffness")))
    else:
        require(key in parts, "Unknown part")
        if field == "material":
            old = scenario["materials"][key]
            identities = [old]
            for opt in values:
                material_option(opt, old, "excitation" in request)
                previous = request.get("excitation", {}).get("fatigue", {}).get(key)
                if previous and opt["fatigue"]:
                    require(opt["fatigue"]["axis"] == previous["axis"], "Keep the fatigue assessment axis")
                identities.append(opt["material"])
        else:
            require(field in FIELDS, "Unknown engineering variable")
            size = field.startswith("size")
            identities = [parts[key]["size_mm"][field.split("_")[1]] if size else 0]
            for val in values:
                number = finite(val, field, 0.01 if size else -100000, 100000)
                require(round(number, 6) == number, "Use at most six decimal places for geometry")
                identities.append(number)
    require(all(a != b for a, b in combinations(identities, 2)), "Repeated variable choice")
    return [None]+values


def prepare(request, initial):
    space = exact(request["space"], ("source", "currency", "cost_per_kg", "cost_per_mm2", "variables",
                                     "bounds", "objectives"))
    known_text(space["source"])
    require(isinstance(space["currency"], str) and re.fullmatch("[A-Z]{3}", space["currency"]), "Currency code")
    scenario = request["scenario"]
    require(all(r["method"] == "BOND" for r in scenario["interfaces"].values()), "Use one body or bonded solids")
    for name, section in (("cost_per_kg", "materials"), ("cost_per_mm2", "interfaces")):
        for value in exact(space[name], scenario[section].keys(), name).values():
            rate(value)
    keys = {"mass_kg", "cost", "displacement_mm", "stress_MPa", "strain"}
    if scenario["interfaces"]:
        keys.add("bond_utilization")
    if "mode_count" in request:
        keys.add("first_Hz")
    if "excitation" in request:
        keys.add("acceleration_m_s2")
        if request["excitation"]["spectrum"]:
            keys.add("damage")
    limits, order = optimization.criteria(space["bounds"], space["objectives"])
    require((limits.keys() | order.keys()) <= keys, "Unsupported objective for this scope")
    require(all(sign == (-1 if key == "first_Hz" else 1) for key, sign in order.items()),
            "Maximize first_Hz and minimize other metrics")
    verification.validate_cases(request)
    variables = _items(space["variables"], 3, "variables")
    parts = {part["id"]: part for part in initial}
    axes = [options(row, request, parts) for row in variables]
    require(axes and len({(v["target"], v["field"]) for v in variables}) == len(axes), "Expected distinct variables")
    require(prod(map(len, axes)) <= (4 if "mode_count" in request else 8), "Reduce the Cartesian search space")
    trials = []
    for index, values in enumerate(product(*axes)):
        geometry = deepcopy(parts)
        sc = deepcopy(scenario)
        ex = deepcopy(request.get("excitation"))
        kg, area = space["cost_per_kg"].copy(), space["cost_per_mm2"].copy()
        for var, value in zip(variables, values):
            if value is None:
                continue
            pid, field = var["target"], var["field"]
            if field == "bond":
                sc["interfaces"][pid].update({k: v for k, v in value.items() if k != "cost_per_mm2"})
                area[pid] = value["cost_per_mm2"]
            elif field == "material":
                sc["materials"][pid] = value["material"]
                kg[pid] = value["cost_per_kg"]
                if ex:
                    ex["fatigue"][pid] = value["fatigue"]
            else:
                axis = field.split("_")[1]
                part = geometry[pid]
                if field.startswith("size"):
                    part["size_mm"][axis] = value
                    part["volume_mm3"] = prod(part["size_mm"].values())
                else:
                    part["origin_mm"][axis] = round(part["origin_mm"][axis]+value, 8)
        records = list(geometry.values())
        trials.append(dict(id="C%03d" % index, choices=list(values), parts=records, geometry=fingerprint(records),
                           scenario=sc, excitation=ex, kg=kg, area=area, problem=geometry_problem(records)))
    return trials


def diagnose(state):
    static = state["static"]["result"]
    scenario = state["scenario"]
    spots = []
    for pid, part in static["parts"].items():
        spots.append(dict(part_id=pid, element=part["critical_element"], point_mm=part["critical_cell_center_mm"],
                          stress_ratio=part["max_von_mises_MPa"]/scenario["materials"][pid]["max_von_mises_MPa"],
                          displacement_ratio=part["max_displacement_mm"]/scenario["max_displacement_mm"]))
    bonds = {key: max(row["points"], key=lambda p: p["utilization"]) for key, row in static["interfaces"].items()}
    result = dict(static=spots, bonds=bonds)
    if state["dynamic"] and "response" in state["dynamic"]:
        response = state["dynamic"]["response"]
        result["fatigue"] = {p: dict(status=r["status"], critical=r["critical"], damage=r["known_damage"])
                             for p, r in response["fatigue"].items()}
        for group, metric in (("harmonics", "stress_bound_MPa"), ("pulse_history", "von_mises_MPa")):
            if response[group]:
                result[group] = max(response[group], key=lambda r: r[metric])
    return result


def measures(state, scenario, trial):
    solids = state["model"]["geometry"]["parts"]
    masses = {p["id"]: p["cad_volume_mm3"]*scenario["materials"][p["id"]]["density_kg_m3"]/1e9 for p in solids}
    contacts = state["model"]["topology"]["interfaces"]
    raw = state["summary"]["metrics"]
    metrics = dict(mass_kg=fsum(masses.values()),
                   cost=fsum(m*trial["kg"][pid] for pid, m in masses.items())+
                   fsum(face["area_mm2"]*trial["area"][key] for key, face in contacts.items()),
                   strain=max(raw[p+":max_abs_strain"] for p in masses),
                   stress_MPa=max(raw[p+":max_von_mises_MPa"] for p in masses),
                   displacement_mm=max(raw[p+":max_displacement_mm"] for p in masses))
    if contacts:
        metrics["bond_utilization"] = max(raw[k+":utilization"] for k in contacts)
    dynamic = state["dynamic"]
    if dynamic:
        metrics["first_Hz"] = raw["first_Hz"]
    if dynamic and "response" in dynamic:
        response = dynamic["response"]
        metrics.update(acceleration_m_s2=raw["max_acceleration_m_s2"],
                       displacement_mm=max(metrics["displacement_mm"], raw["max_displacement_mm"]))
        for row in response["harmonics"]+response["pulse_history"]:
            metrics["stress_MPa"] = max(metrics["stress_MPa"], row.get("stress_bound_MPa", row.get("von_mises_MPa")))
            if contacts:
                metrics["bond_utilization"] = max(metrics["bond_utilization"], row.get(
                    "bond_utilization_bound", row.get("bond_utilization")))
        fatigue = response["fatigue"]
        if fatigue and all(r["status"] == "PASS" for r in fatigue.values()):
            metrics["damage"] = max(r["known_damage"] for r in fatigue.values())
    return metrics


def evaluate(request, state, trial, rebuild):
    inputs = dict(request, scenario=trial["scenario"])
    if trial["excitation"]:
        inputs["excitation"] = trial["excitation"]
    plan = verification.plan(state, inputs["criteria"])
    refinement, final = verification.refine(state, plan, inputs, rebuild)
    samples = {"BASELINE": measures(final, inputs["scenario"], trial)}
    names = iter(row["id"] for row in request["cases"])

    def observe(result, scenario):
        samples[next(names)] = measures(result, scenario, trial)

    review = verification.assess(inputs, refinement, final, observe=observe)
    worst, governing = {}, {}
    for key in sorted(set.intersection(*(set(row) for row in samples.values()))):
        pick = min if key == "first_Hz" else max
        governing[key] = pick(samples, key=lambda name: samples[name][key])
        worst[key] = samples[governing[key]][key]
    details = dict(refinement=refinement, assessment=review, samples=samples)
    return dict(status=review["grade"], metrics=worst, governing=governing, convergence=review["convergence"],
                issues=review["issues"], nominal=samples["BASELINE"], final_elements=final["summary"]["elements"],
                assessment_sha256=review["assessment_sha256"], next_actions=review["next_actions"]), details


def rank(rows, space):
    feasible = [dict(id=row["id"], metrics=row["metrics"]) for row in rows if row["status"] == "CONDITIONAL"]
    if not feasible:
        return dict(pareto=[], ranked=[], best=None, rejected={})
    decision = execute_standard(optimization.ALGORITHM, dict(rows=feasible, bounds=space["bounds"],
                                                            objectives=space["objectives"]))["result"]
    for row in rows:
        if row["id"] in decision["rejected"]:
            row.update(status="OUTSIDE_BOUNDS", violations=decision["rejected"][row["id"]])
    return decision
