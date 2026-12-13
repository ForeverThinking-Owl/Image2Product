"""Read-only engineering screens for pinned, unapproved structure studies."""
from decimal import Decimal

from i2p_math import rigid_stability, structural_load
from i2p_math.contracts import exact, require
from i2p_math.execution import execute_standard
from i2p_math.geometry import assembly_sequence
from i2p_math.geometry.assembly_pose import JOINT_MINIMA, MAX_PARTS, vec
from i2p_math.manufacturing.member_stock import mass_kg
from i2p_math.tolerance import decimal_text
from .material_plan import known_text
from .structure_process import LIMITS

SCHEMA = "i2p-structure-verification/1.0"
BASE = {"ok": True, "schema_version": SCHEMA, **LIMITS, "structural_qualification": "NOT_RUN"}
ZERO = ["0"] * 3


def number(x):
    # Normalize floating CAD noise before the exact decimal solvers.
    return decimal_text(Decimal(str(round(x, 8))))


def xyz(values):
    return [number(values[k]) for k in "xyz"]


def joint_inputs(study):
    joints = study["joinery"]
    holes = {h["hole_id"]: h for h in joints["holes"]}
    for row in joints["connectors"]:
        a, b = (holes[k] for k in row["hole_ids"])
        spec = joints["plan"]["connector_specs"][row["hardware_item_id"]]
        yield {"id": row["connector_id"], "part_ids": row["part_ids"],
               "from_entry_mm": xyz(a["entry_mm"]), "to_entry_mm": xyz(b["entry_mm"]),
               "from_direction": xyz(a["direction"]), "to_direction": xyz(b["direction"]),
               "pin_diameter_mm": row["diameter_mm"], "pin_length_mm": row["length_mm"],
               "from_embed_mm": row["embed_mm"][a["part_id"]],
               "from_bore_diameter_mm": a["diameter_mm"], "to_bore_diameter_mm": b["diameter_mm"],
               "from_depth_mm": a["depth_mm"], "to_depth_mm": b["depth_mm"],
               **{k: spec[k] for k in JOINT_MINIMA}, "gap_limits_mm": ["0", "0"],
               "from_clearance_limits_mm": ["0", "0"], "to_clearance_limits_mm": ["0", "0"],
               "max_entry_offset_mm": "0", "max_axis_sine_squared": "0"}


def boxes(rows):
    return [{"id": p["id"], "origin_mm": xyz(p["origin_mm"]), "size_mm": xyz(p["size_mm"])} for p in rows]


def guide(model, study):
    return {**BASE, "status": "NEED_SCENARIO", "members": model["members"],
            "floor_candidates": [p["part_id"] for p in study["members"] if p["core"]["origin_mm"]["z"] == 0],
            "connectors": study["joinery"]["connectors"],
            "template": {"assembly": {"anchor_part_id": None, "route_policy": "DIRECT_AND_AXIS_ORDER",
                                      "initial_translations_mm": {p["id"]: None for p in model["members"]},
                                      "workspace_mm": {"lower_mm": None, "upper_mm": None},
                                      "max_search_checks": "128"},
                         "stability": {"source": None, "gravity_m_s2": None, "min_tipping_margin_mm": None,
                                       "supports": [], "load_cases": []}},
            "instructions": ["Submit assembly, stability or both. Replace placeholders with declared inputs.",
                             "Use signed decimal strings for mm, N and gravity. Use actual core contact points.",
                             "Optional resistance requires stability, sourced limits and per-case reactions."]}


def assembly(model, study, config):
    exact(config, ("anchor_part_id", "route_policy", "initial_translations_mm", "workspace_mm", "max_search_checks"))
    parts = boxes(model["members"])
    require(len(parts) <= MAX_PARTS, "Assembly search supports up to 16 members")
    goal = {p["id"]: ZERO for p in parts}
    initial = config["initial_translations_mm"]
    exact(initial, goal, "initial translations")
    for key, value in initial.items():
        require(any(vec(value)) == (key != config["anchor_part_id"]), "Stage every non-anchor member away from final")
    params = {**config, "parts": parts, "joints": list(joint_inputs(study)), "final_translations_mm": goal,
              "fixtures": [], "precedence": [], "tool_access": []}
    result = execute_standard(assembly_sequence.ALGORITHM, params)["result"]
    witness = result["witness"]
    return {"algorithm": assembly_sequence.ALGORITHM, "status": result["motion_status"],
            "search_status": result["search_status"], "final_static_status": result["final_static_status"],
            "initial_status": result["initial"]["status"], "endpoint_status": result["endpoint_status"],
            "initial_pin_contacts": [r["joint_id"] for r in result["initial"]["receiving_bore_checks"]],
            "order": witness["order"] if witness else None, "statistics": result["statistics"],
            "steps": [{k: step[k] for k in ("part_id", "start_translation_mm", "end_translation_mm")}
                      for group in witness["placements"] for step in group["steps"]] if witness else [],
            "diagnostics": result["diagnostics"][:8], "initial_conflicts": result["initial"]["conflicts"][:8],
            "tool_access": "NOT_RUN", "scope": result["search_scope"],
            "no_witness_does_not_prove_general_infeasibility": True}


def load_path(study, parts, config, ratings):
    exact(ratings, ("source", "joint_limits", "support_limits", "reactions"), "resistance")
    known_text(ratings["source"])
    exact(ratings["joint_limits"], study["joinery"]["plan"]["connector_specs"], "limits by connector code")
    exact(ratings["support_limits"], [s["id"] for s in config["supports"]], "support limits")
    exact(ratings["reactions"], [c["id"] for c in config["load_cases"]], "reaction cases")
    require(len(parts) <= structural_load.MAX_PARTS, "Load paths support up to 55 members")
    supports, joints = [], []
    for row in config["supports"]:
        limits = ratings["support_limits"][row["id"]]
        exact(limits, ("friction_coefficient", "normal_allowable_N"), "support limits")
        supports.append({**row, **limits})
    for link, row in zip(joint_inputs(study), study["joinery"]["connectors"]):
        cap = ratings["joint_limits"][row["hardware_item_id"]]
        exact(cap, structural_load.CAPACITY_FIELDS, "joint allowables")
        joints.append({"id": link["id"], "part_ids": link["part_ids"], "capacity": cap,
                       "center_mm": link["from_entry_mm"], "from_to_direction": link["to_direction"]})
    cases, unresolved = [], {}
    for case in config["load_cases"]:
        key = case["id"]
        ledger = ratings["reactions"][key]
        if ledger is None:
            if any(any(Decimal(x) for x in p["force_N"][:2]) for p in case["point_loads"]):
                unresolved[key] = {"status": "INCOMPLETE", "reason": "LATERAL_REACTION_LEDGER_REQUIRED"}
                continue
            if len(joints)+len(supports) > structural_load.MAX_UNKNOWNS:
                unresolved[key] = {"status": "INCOMPLETE", "reason": "REACTION_SOLVE_LIMIT"}
                continue
            jf = {j["id"]: ZERO for j in joints}
            sr = {s["id"]: ZERO for s in supports}
            ledger = {"joint_forces_on_from_N": jf, "support_reactions_N": sr,
                      "solve_vertical_reactions": {"joint_ids": list(jf), "support_ids": list(sr)}}
        else:
            exact(ledger, ("joint_forces_on_from_N", "support_reactions_N"), "force ledger")
        cases.append({**case, **ledger, "uniform_vertical_load_N": {p["id"]: "0" for p in parts}})
    result = {}
    if cases:
        params = {"parts": parts, "supports": supports, "joints": joints, "load_cases": cases,
                  "gravity_m_s2": config["gravity_m_s2"], "min_tipping_margin_mm": config["min_tipping_margin_mm"]}
        result = execute_standard(structural_load.ALGORITHM, params)["result"]["load_cases"]
    else:
        # Validate even unused declarations when no reaction ledger can be solved.
        for row in supports:
            structural_load.scalar(row["friction_coefficient"], high=10)
            structural_load.scalar(row["normal_allowable_N"], positive=True)
        for joint in joints:
            for value in joint["capacity"].values():
                structural_load.scalar(value, positive=True)
    result.update(unresolved)
    return {"algorithm": structural_load.ALGORITHM, "source": ratings["source"], "load_cases": result,
            "status": structural_load.aggregate([c["status"] for c in result.values()])}


def evaluate(model, study, plan, scenario, measured=None):
    require(isinstance(scenario, dict) and set(scenario) <= {"assembly", "stability", "resistance"}
            and ("assembly" in scenario or "stability" in scenario)
            and ("stability" in scenario or "resistance" not in scenario), "Invalid verification scenario")
    report = {**BASE, "status": "REVIEW_REQUIRED", "assembly": {"status": "NOT_RUN"},
              "stability": {"status": "NOT_RUN"}, "load_path": {"status": "NOT_RUN"},
              "unmodelled_accessories": study["unmodelled_accessories"],
              "limitations": ["Fixed-orientation finished bounding boxes and ideal zero-clearance preinstalled pins.",
                              "Only bored homogeneous substrates contribute mass. Bands, accessories and pins excluded.",
                              "Load paths transfer point forces through dowels only. No distributed face bearing or moments.",
                              "CAD mass, centers and nominal coordinates are normalized to eight decimal places.",
                              "No stiffness, net-section strength, tolerance, tooling, impact or physical qualification."]}
    if "assembly" in scenario:
        report["assembly"] = assembly(model, study, scenario["assembly"])
    if "stability" in scenario:
        config = scenario["stability"]
        exact(config, ("source", "gravity_m_s2", "min_tipping_margin_mm", "supports", "load_cases"))
        known_text(config["source"])
        require(measured is not None, "STEP readback required")
        parts, bodies = [], []
        for p in study["members"]:
            key = p["part_id"]
            density = plan["materials"][p["material"]]["density_kg_m3"]
            row = measured[key]
            body = {"id": key, "mass_kg": number(mass_kg(row["volume_mm3"], density)),
                    "center_of_mass_mm": [number(v) for v in row["center_mm"]]}
            bodies.append(body)
            parts.append({**body, "origin_mm": xyz(p["core"]["origin_mm"]), "size_mm": xyz(p["core"]["size_mm"]),
                          "density_kg_m3": number(density), "beam_required": False,
                          "beam_mass_uniform": False, "beam_properties": None})
        args = {k: v for k, v in config.items() if k != "source"}
        report["stability"] = {**execute_standard(rigid_stability.ALGORITHM, dict(args, bodies=bodies))["result"],
                               "algorithm": rigid_stability.ALGORITHM, "source": config["source"], "bodies": bodies}
        report["load_path"] = (load_path(study, parts, config, scenario["resistance"]) if "resistance" in scenario
                               else {"status": "INCOMPLETE", "reason": "DECLARED_RESISTANCE_REQUIRED"})
    return report
