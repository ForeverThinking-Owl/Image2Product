"""G20. Bind nominal assembly and sourced scenarios to registered static screens."""
from decimal import Decimal as D, localcontext
from fractions import Fraction as F
from itertools import product
from math import prod

from i2p_math import rigid_stability, structural_load as load, vertical_strength as column
from i2p_math.contracts import exact, require
from i2p_math.execution import execute_standard
from i2p_math.geometry.assembly_pose import ident, vec, rational
from i2p_math.tolerance import decimal_text as dec, mm
from .design import fingerprint
from .discovery import _items
from .material_plan import known_text
from .process_plan import LIMITS, finding, verdict
from .structure_verify import xyz, ZERO

BASE = dict(LIMITS, schema_version="i2p-mechanics/1.0", structural_qualification="NOT_RUN",
            limitations=["Uniform gross boxes and declared force-only transfers in the G19 frame.",
                         "No net sections, stiffness sharing, dynamic loads, fatigue or physical qualification.",
                         "Only listed masses and demands. Confirm omitted finishes, machining and accessories."])
AXES = "xyz"


def decimal(value):
    return dec(D(str(value)))


def build(design, records):
    parts, links, items = {}, {}, {}
    issues = list(design["issues"])
    for pid, p in sorted(design["parts"].items()):
        record = records.get(p["material_id"], {})
        props = record.get("properties", {})
        o, s = xyz(p["origin_mm"]), xyz(p["size_mm"])
        center = [dec(D(a)+D(b)/2) for a, b in zip(o, s)]
        parts[pid] = dict(origin_mm=o, size_mm=s, center_of_mass_mm=center, material_id=p["material_id"],
                          form=p["form"], profile=p["profile"], material_source=record.get("source"),
                          density_kg_m3=props.get("density_kg_m3"), modulus_mpa=props.get("modulus_mpa"))
        if p["form"] not in ("block", "panel", "sheet_metal") or p["profile"] != "box":
            issues.append(finding("INCOMPLETE", "UNSUPPORTED_BODY", pid, "Review actual geometry and mass model."))
    floor = min(D(p["origin_mm"][2]) for p in parts.values())
    faces = {c["id"]: c for c in design["contacts"]}
    pins = (design["dowel_study"] or {}).get("connectors", [])
    for link in design["connections"]:
        key, method = link["id"], link["method"]
        if method == "FREE":
            continue
        face = faces[key]
        if method not in ("REST", "BOND", "WELD", "DOWEL", "SCREW", "TENON") or face["basis"] != "NOMINAL_FACE":
            issues.append(finding("INCOMPLETE", "UNSUPPORTED_JOINT", key, "Review moving, flexible or separated joint."))
            continue
        a, b = link["part_ids"]
        k = AXES.index(face["normal_axis"])
        sign = 1 if D(parts[a]["origin_mm"][k]) < D(parts[b]["origin_mm"][k]) else -1
        fixed = None
        if method == "DOWEL":
            fixed = [xyz(p["interface_center_mm"]) for p in pins if set(p["part_ids"]) == {a, b}]
        if method == "SCREW":
            fixed = [xyz(pt) for pt in link.get("layout", {}).get("interface_centers_mm", [])]
        if fixed is not None and (not fixed or len(fixed) != link.get("count")):
            issues.append(finding("INCOMPLETE", "UNRESOLVED_PATTERN", key, "Resolve G19 connector locations."))
        links[key] = dict(method=method, part_ids=[a, b], face=face,
                          from_to_direction=[str(sign if i == k else 0) for i in range(3)],
                          fixed_points_mm=fixed)
    for key, item in design["hardware"].items():
        items[key] = dict(count=item["count"], attached_to=item["attached_to"], record_id=item["record_id"],
                          unit_mass_kg=item["record"]["properties"].get("mass_kg"))
    return dict(BASE, design_sha256=design["design_sha256"], upstream=design["upstream"],
                status=verdict(issues), issues=issues, parts=parts, transfers=links, hardware=items,
                floor_z_mm=dec(floor), floor_parts=[k for k, p in parts.items() if D(p["origin_mm"][2]) == floor],
                scenario_template=dict(source=None, gravity_m_s2=None, min_tipping_margin_mm=None,
                                       members=dict.fromkeys(parts), hardware=dict.fromkeys(items),
                                       transfers=dict.fromkeys(links), supports=[], load_cases=[]))


def property_value(value, catalog, label):
    if value == "G17":
        require(catalog is not None, "Missing G17 " + label)
        return decimal(catalog)
    if catalog is not None:
        require(mm(value) == D(str(catalog)), "Changed G17 " + label)
    return value


def bodies(model, scenario, issues):
    parts, columns, hardware = [], {}, []
    for pid, p in model["parts"].items():
        row = scenario["members"][pid]
        if row is None:
            issues.append(finding("INCOMPLETE", "MEMBER_BASIS", pid, "Supply mass and member model."))
            continue
        exact(row, ("source", "kind", "density_kg_m3", "properties"), "member basis")
        known_text(row["source"])
        kind, props = row["kind"], row["properties"]
        require(kind in ("RIGID", "BEAM_X", "COLUMN_Z"), "Unsupported member model")
        density = property_value(row["density_kg_m3"], p["density_kg_m3"], "density")
        mass = mm(density)*prod(map(D, p["size_mm"]))/D(10**9)
        load.scalar(dec(mass), positive=True, high=1000000)
        if kind == "RIGID":
            require(props is None, "Unexpected rigid member properties")
        elif props is not None:
            require(isinstance(props, dict), "Expected member properties")
            if props.get("elastic_modulus_MPa") == "G17":
                props = dict(props, elastic_modulus_MPa=property_value("G17", p["modulus_mpa"], "modulus"))
            (load.beam_values if kind == "BEAM_X" else column.properties)(props)
        if kind == "COLUMN_Z":
            columns[pid] = props
        beam = kind == "BEAM_X"
        parts.append(dict(id=pid, origin_mm=p["origin_mm"], size_mm=p["size_mm"],
                          center_of_mass_mm=p["center_of_mass_mm"], mass_kg=dec(mass), density_kg_m3=density,
                          beam_required=beam, beam_mass_uniform=beam, beam_properties=props if beam else None))
    for i, (key, item) in enumerate(sorted(model["hardware"].items())):
        row = scenario["hardware"][key]
        if row is None:
            issues.append(finding("INCOMPLETE", "HARDWARE_MASS", key, "Declare installed mass and load location."))
            continue
        exact(row, ("source", "part_id", "point_mm", "unit_mass_kg"), "hardware mass")
        known_text(row["source"])
        pid = ident(row["part_id"])
        require(pid in item["attached_to"] and pid in model["parts"], "Hardware owner mismatch")
        p = model["parts"][pid]
        require(load.within(vec(row["point_mm"]), vec(p["origin_mm"]), vec(p["size_mm"])), "Hardware location")
        unit = property_value(row["unit_mass_kg"], item["unit_mass_kg"], "hardware mass")
        mass = mm(unit)*D(item["count"])
        load.scalar(dec(mass), positive=True, high=1000000)
        hardware.append(dict(id="hardware:"+str(i+1), item_id=key, part_id=pid, point_mm=row["point_mm"],
                             mass_kg=dec(mass), weight_N=dec(mass*mm(scenario["gravity_m_s2"]))))
    return parts, columns, hardware


def joints(model, scenario, issues):
    result, methods = [], {}
    for key, link in model["transfers"].items():
        row = scenario["transfers"][key]
        if row is None:
            issues.append(finding("INCOMPLETE", "TRANSFER_BASIS", key, "Provide force transfer locations."))
            continue
        fixed = link["fixed_points_mm"]
        exact(row, ("source", "capacity") if fixed is not None else ("source", "capacity", "points_mm"), "transfer")
        known_text(row["source"])
        points = fixed if fixed is not None else row["points_mm"]
        require(_items(points, 64, "transfer points") and len(set(map(vec, points))) == len(points),
                "Expected distinct transfer points per interface")
        cap = row["capacity"]
        if cap is not None:
            fields = ("compression_allowable_N",) if link["method"] == "REST" else load.CAPACITY_FIELDS
            exact(cap, fields, "per-point capacity")
            for value in cap.values():
                load.scalar(value, positive=True)
        for i, point in enumerate(points, 1):
            jid = key+":"+str(i)
            for pid in link["part_ids"]:
                part = model["parts"][pid]
                require(load.within(vec(point), vec(part["origin_mm"]), vec(part["size_mm"])),
                        "Transfer point must lie on the common face")
            methods[jid] = (link["method"], cap)
            result.append(dict(id=jid, center_mm=point, part_ids=link["part_ids"],
                               from_to_direction=link["from_to_direction"],
                               capacity=None if link["method"] == "REST" else cap))
    require(len(result) <= 128, "Transfer point budget exceeded")
    if not result:
        issues.append(finding("INCOMPLETE", "NO_TRANSFERS", "graph", "Review the connection graph."))
    return result, methods


def shift(point, floor):
    return [*point[:2], dec(mm(point[2])-floor)]


def prepare(model, scenario, parts, hardware, links):
    floor = D(model["floor_z_mm"])
    masses = [dict(id=p["id"], mass_kg=p["mass_kg"], center_of_mass_mm=shift(p["center_of_mass_mm"], floor))
              for p in parts]
    masses.extend(dict(id=h["id"], mass_kg=h["mass_kg"], center_of_mass_mm=shift(h["point_mm"], floor))
                  for h in hardware)
    supports, contacts = [], []
    for row in _items(scenario["supports"], 32, "supports"):
        exact(row, ("id", "source", "part_id", "point_mm", "friction_coefficient", "normal_allowable_N"))
        known_text(row["source"])
        pid = ident(row["part_id"])
        require(pid in model["floor_parts"], "Support owner must touch floor")
        p = model["parts"][pid]
        require(load.within(vec(row["point_mm"]), vec(p["origin_mm"]), vec(p["size_mm"])), "Off-part support")
        load.scalar(row["friction_coefficient"], high=10)
        load.scalar(row["normal_allowable_N"], positive=True)
        supports.append({k: v for k, v in row.items() if k != "source"})
        contacts.append(dict(id=row["id"], part_id=pid, point_mm=shift(row["point_mm"], floor)))
    cases, static, pending = [], [], {}
    for row in _items(scenario["load_cases"], 8, "load cases"):
        exact(row, ("id", "source", "point_loads", "uniform_vertical_load_N", "reactions"))
        cid = ident(row["id"])
        known_text(row["source"])
        points = _items(row["point_loads"], 16, "loads")
        lateral = False
        for point in points:
            exact(point, ("id", "part_id", "point_mm", "force_N"))
            require(not ident(point["id"]).startswith(("hardware:", "udl:")), "Reserved load identifier")
            pid = ident(point["part_id"])
            require(pid in model["parts"], "Unknown load owner")
            p = model["parts"][pid]
            require(load.within(vec(point["point_mm"]), vec(p["origin_mm"]), vec(p["size_mm"])), "Off-part load")
            lateral |= any(load.force_vec(point["force_N"])[:2])
        uniform = row["uniform_vertical_load_N"]
        exact(uniform, model["parts"], "one UDL total per part")
        ext = [dict(pt, point_mm=shift(pt["point_mm"], floor)) for pt in points]
        for i, p in enumerate(parts):
            value = load.scalar(uniform[p["id"]])
            if value:
                require(p["beam_required"], "UDL requires BEAM_X")
                ext.append(dict(id="udl:"+str(i), part_id=p["id"], point_mm=shift(p["center_of_mass_mm"], floor),
                                force_N=["0", "0", dec(-mm(uniform[p["id"]]))]))
        static.append(dict(id=cid, point_loads=ext))
        ledger = row["reactions"]
        if ledger is None:
            if lateral or len(links)+len(supports) > load.MAX_UNKNOWNS:
                pending[cid] = "LATERAL_LEDGER_REQUIRED" if lateral else "VERTICAL_SOLVE_LIMIT"
                continue
            jf = {j["id"]: ZERO for j in links}
            sr = {s["id"]: ZERO for s in supports}
            ledger = dict(joint_forces_on_from_N=jf, support_reactions_N=sr,
                          solve_vertical_reactions=dict(joint_ids=list(jf), support_ids=list(sr)))
        else:
            exact(ledger, ("joint_forces_on_from_N", "support_reactions_N"), "reaction ledger")
        extra = [dict(id=h["id"], part_id=h["part_id"], point_mm=h["point_mm"], force_N=["0", "0", "-"+h["weight_N"]])
                 for h in hardware]
        cases.append(dict(id=cid, point_loads=points+extra, uniform_vertical_load_N=uniform, **ledger))
    shared = {k: scenario[k] for k in ("gravity_m_s2", "min_tipping_margin_mm")}
    stability = execute_standard(rigid_stability.ALGORITHM,
                                dict(shared, bodies=masses, supports=contacts, load_cases=static))["result"]
    stability["floor_z_mm"] = dec(floor)
    path = execute_standard(load.ALGORITHM, dict(shared, parts=parts, joints=links, supports=supports,
                                                load_cases=cases))["result"] if cases else None
    return stability, path, cases, supports, pending


def section(pid, part, props, case, row, links, supports, weight):
    if props is None or row["parts"][pid]["equilibrium_status"] != "PASS":
        return dict(status="INCOMPLETE", reason="NEED_PROPERTIES_AND_EQUILIBRIUM")
    forces = [dict(point_mm=p["point_mm"], force_N=p["force_N"]) for p in case["point_loads"] if p["part_id"] == pid]
    for link in links:
        if pid in link["part_ids"]:
            force = row["joints"][link["id"]]["force_on_from_N"]
            if pid == link["part_ids"][1]:
                force = [rational(-F(x)) for x in force]
            forces.append(dict(point_mm=link["center_mm"], force_N=force))
    for support in supports:
        if pid == support["part_id"]:
            force = row["supports"][support["id"]]["reaction_N"]
            forces.append(dict(point_mm=support["point_mm"], force_N=force))
    return execute_standard(column.ALGORITHM, dict(origin_mm=part["origin_mm"], size_mm=part["size_mm"],
                            uniform_self_weight_N=weight, point_forces=forces, properties=props))["result"]


def assess(model, path, cases, supports, columns, links, methods, issues):
    for case in cases:
        cid = case["id"]
        row = path["load_cases"][cid]

        def report(status, code, target, action):
            if status in ("FAIL", "INCOMPLETE"):
                issues.append(finding(status, code, target, action, case_id=cid))

        if "parts" not in row:
            report(row["status"], row["reaction_solution"]["status"], "reactions",
                   "Review G19 restraints or provide a justified reaction ledger for this case.")
            continue
        for jid, joint in row["joints"].items():
            method, cap = methods[jid]
            joint.update(method=method, capacity=cap)
            if method == "REST":
                # Unbonded frictionless bearing can neither pull nor transmit tangential force.
                compression = -F(joint["axial_N"])
                contact = compression >= 0 and not F(joint["shear_squared_N2"])
                joint["contact_status"] = load.passed(contact)
                if cap:
                    ratio = compression / F(cap["compression_allowable_N"])
                    joint["compression_utilization"] = rational(max(F(0), ratio))
                    joint["status"] = load.passed(contact and ratio <= 1)
                elif not contact:
                    joint["status"] = "FAIL"
            report(joint["status"], "TRANSFER", jid, "Review G17 allowables and G19 connection method and pattern.")
        row["joint_capacity_status"] = load.aggregate([j["status"] for j in row["joints"].values()])
        for sid, support in row["supports"].items():
            report(support["status"], "SUPPORT", sid, "Review floor contact, location, capacity and friction.")
        for pid, part in row["parts"].items():
            report(part["equilibrium_status"], "BALANCE", pid, "Check load locations and signed reactions.")
            report(part["beam_status"], "BEAM", pid, "Review G16 span, support eccentricity and G17 section data.")
        row["columns"] = {}
        for pid, props in columns.items():
            result = section(pid, model["parts"][pid], props, case, row, links, supports,
                             path["mass_summary"][pid]["self_weight_N"])
            row["columns"][pid] = result
            report(result["status"], "COLUMN", pid, "Review G16 section, G17 properties and restraint evidence.")
        row["status"] = load.aggregate([row[k] for k in ("equilibrium_status", "joint_capacity_status",
                                       "floor_support_status", "tipping_margin_status", "beam_status")]
                                       + [r["status"] for r in row["columns"].values()])
    path["status"] = load.aggregate([r["status"] for r in path["load_cases"].values()])


def evaluate(model, scenario):
    exact(scenario, ("source", "gravity_m_s2", "min_tipping_margin_mm", "members", "hardware",
                     "transfers", "supports", "load_cases"), "static scenario")
    known_text(scenario["source"])
    for field, table in (("members", "parts"), ("hardware", "hardware"), ("transfers", "transfers")):
        exact(scenario[field], model[table], field)
    issues = list(model["issues"])
    report = dict(BASE, mechanics_sha256=model["mechanics_sha256"], scenario_sha256=fingerprint(scenario),
                  design_sha256=model["design_sha256"], issues=issues, stability=None, load_path=None,
                  rigid_only=[], scope="STATIC_CASES_AND_EXPLICIT_MEMBER_CHECKS")
    if not issues:
        with localcontext() as ctx:
            ctx.prec = 100
            parts, columns, hardware = bodies(model, scenario, issues)
            links, methods = joints(model, scenario, issues)
            if not issues:
                stability, path, cases, supports, pending = prepare(model, scenario, parts, hardware, links)
                for cid, result in stability["load_cases"].items():
                    if result["status"] != "PASS":
                        issues.append(finding(result["status"], result["reason"], "floor",
                                              "Review the support footprint and G16 mass distribution.", case_id=cid))
                for cid, code in pending.items():
                    issues.append(finding("INCOMPLETE", code, "reactions", "Supply independent reactions.", case_id=cid))
                if path:
                    assess(model, path, cases, supports, columns, links, methods, issues)
                    for cid, row in path["load_cases"].items():
                        if "parts" in row:
                            stable = stability["load_cases"][cid]
                            require(row["required_floor_center_of_pressure_mm"] == stable["center_of_pressure_mm"]
                                    and row["tipping_margin_status"] == stable["status"],
                                    "Inconsistent independent load and stability results")
                    if pending:
                        path["status"] = load.aggregate([path["status"], "INCOMPLETE"])
                    path["mass_scope"] = "MEMBERS_ONLY_HARDWARE_APPLIED_AS_POINT_LOADS"
                for link in links:
                    link.update(method=methods[link["id"]][0], capacity=methods[link["id"]][1])
                report.update(stability=stability, load_path=path, hardware_loads=hardware, transfers=links,
                              rigid_only=[pid for pid, m in scenario["members"].items() if m["kind"] == "RIGID"],
                              pending_cases=pending)
    report["status"] = verdict(issues)
    report["member_models"] = {k: m["kind"] if isinstance(m, dict) and "kind" in m else None
                               for k, m in scenario["members"].items()}
    report["check_sha256"] = fingerprint(report)
    return report


def search(model, scenario, baseline, options):
    """Try only declared support positions. Re-solve all cases, keeping each load and limit fixed."""
    exact(options, ("source", "positions_mm"), "support search")
    known_text(options["source"])
    require(baseline["stability"] and not baseline["pending_cases"] and
            all(c["reactions"] is None for c in scenario["load_cases"]), "Require automatic vertical cases")
    supports = {s["id"]: s for s in scenario["supports"]}
    pools = options["positions_mm"]
    require(isinstance(pools, dict) and pools and pools.keys() <= supports.keys(), "Unknown support search domain")
    keys = sorted(pools)
    for k in keys:
        points = _items(pools[k], 32, "candidate positions")
        require(points and len(set(map(vec, points))) == len(points), "Expected distinct candidate positions")
    require(prod(len(v) for v in pools.values()) <= 32, "Search exceeds 32 combinations")
    trials, best, best_key = [], None, None
    for positions in product(*(pools[k] for k in keys)):
        moved = dict(zip(keys, positions))
        changed = [k for k in keys if vec(moved[k]) != vec(supports[k]["point_mm"])]
        rows = [dict(s, point_mm=moved[s["id"]], source=options["source"]) if s["id"] in changed else s
                for s in scenario["supports"]]
        candidate = dict(scenario, supports=rows)
        trial = dict(positions_mm=moved, changed=changed)
        trials.append(trial)
        try:
            result = evaluate(model, candidate)
        except ValueError as error:
            trial.update(status="INVALID", reason=str(error))
            continue
        trial.update(status=result["status"], check_sha256=result["check_sha256"],
                     findings=sorted({i["code"] for i in result["issues"]}))
        if result["status"] != "REVIEW":
            continue
        reserve = min(F(edge["distance_squared_mm2"]) for case in result["load_path"]["load_cases"].values()
                      for edge in case["support_polygon_edges"])
        trial["minimum_edge_distance_squared_mm2"] = rational(reserve)
        rank = (-reserve, len(changed), tuple(map(vec, positions)))
        if best_key is None or rank < best_key:
            best_key = rank
            best = dict(scenario=candidate, result=result, trial_index=len(trials)-1)
    output = dict(BASE, baseline_sha256=baseline["check_sha256"], search_sha256=fingerprint(options),
                  baseline_status=baseline["status"], issues=baseline["issues"], trials=trials, proposal=best,
                  status="REVIEW" if best else "NO_WITNESS_IN_DOMAIN", applied=False,
                  ranking="MAX_MIN_EDGE_DISTANCE_THEN_FEWEST_MOVES_THEN_XYZ")
    output["feedback_sha256"] = fingerprint(output)
    return output
