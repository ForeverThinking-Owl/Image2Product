"""Read-only setup, tooling, worst-case fit and first-article screens."""
import hashlib
import json
from decimal import localcontext

from i2p_math.contracts import exact, finite, require, vector
from i2p_math.execution import execute_standard
from i2p_math.manufacturing import fixtures
from i2p_math.tolerance import mm
from .fit import band, chain, contained, decimal_text, nominal, solve_dowel_fit, wire
from .material_plan import known_text
from .structure_package import drawing_views
from .structure_process import LIMITS

BASE = dict(LIMITS, ok=True, schema_version="i2p-structure-preflight/1.0",
            manufacturing_status="HOLD", physical_qualification="NOT_ESTABLISHED")
COMMON = ("machine_id", "source_locator", "applicability", "materials", "capacity_mm", "fixtures")
TOOL = ("tool_id", "source_locator", "diameter_mm", "usable_depth_mm", "access_diameter_mm",
        "bore_deviation", "depth_deviation", "axis_error_mm")


def fingerprint(value):
    data = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(data.encode()).hexdigest()


def requirements(study, options, checked):
    stocks = {o["stock_id"]: o["stock"] for o in options}
    members = {m["part_id"]: m for m in study["members"]}
    sheets, faces = {}, {}
    for p in checked["report"]["piece_placements"].values():
        s = stocks[p["stock_id"]]
        sheets[str(p["sheet_id"])] = dict(stock_id=p["stock_id"], material=s["material_id"],
            form=members[p["piece_id"]]["form"], span_mm=[s["u_mm"], s["v_mm"], s["thickness_mm"]],
            kerf_mm=s["kerf_mm"])
    joints = study["joinery"]
    pins = {h: pin for pin in joints["connectors"] for h in pin["hole_ids"]}
    for v in drawing_views(study):
        if not v["holes"]:
            continue
        key = v["part_id"]
        member = members[key]
        span = member["core"]["size_mm"][v["face"][0]]
        holes = []
        for h in v["holes"]:
            pin = pins[h["hole_id"]]
            holes.append({**h, "sku": pin["hardware_item_id"], "connector_id": pin["connector_id"],
                          "side": "from" if key == pin["part_ids"][0] else "to"})
        faces[key + ":" + v["face"]] = dict(part_id=key, axes=v["axes"], drawing=v["file"],
            material=member["material"], span_mm=[*v["span_mm"], span], holes=holes)
    contacts = [{k: c[k] for k in ("from", "to")} | {"spec": None}
                for c in joints["plan"]["contacts"] if c["state"] == "DOWEL_ROW"]
    return sheets, faces, contacts


def check_setup(key, setup, target, extra, issues):
    exact(setup, (*COMMON, *extra), key)
    for name in ("machine_id", "source_locator", "applicability"):
        known_text(setup[name])
    materials = setup["materials"]
    require(isinstance(materials, list) and 1 <= len(materials) <= 64, "Declare supported material codes")
    for material in materials:
        known_text(material)
    if target["material"] not in materials:
        issues.append(dict(setup=key, code="UNSUPPORTED_MATERIAL", required=target["material"]))
    capacity = vector(setup["capacity_mm"], 3, key, 0.001, 1000000)
    if any(a > b for a, b in zip(target["span_mm"], capacity)):
        issues.append(dict(setup=key, code="MACHINE_ENVELOPE", required_mm=target["span_mm"], available_mm=capacity))
    rows = setup["fixtures"]
    require(isinstance(rows, list) and 2 <= len(rows) <= 16, key + ": provide clamp and support footprints")
    for row in rows:
        require(isinstance(row, dict), "Invalid fixture")
        known_text(row.get("source_locator"))
        known_text(row.get("applicability"))
        require(isinstance(row.get("footprint"), dict), "Expected a fixture rectangle")
        for x in row["footprint"].values():
            finite(x, "fixture coordinate", 0, 1000000)
        finite(row.get("clearance_mm"), "fixture clearance", 0, 1000000)


def tool_check(key, tool, hole, fit, issues):
    exact(tool, TOOL, "drilling tool")
    known_text(tool["source_locator"])
    known_text(tool["tool_id"])
    diameter = finite(tool["diameter_mm"], "tool diameter", 0.001, 100000)
    access = finite(tool["access_diameter_mm"], "swept access diameter", diameter, 100000)
    depth = finite(tool["usable_depth_mm"], "tool reach", 0.001, 100000)
    offset = mm(tool["axis_error_mm"])
    require(0 <= offset <= 100000, "Invalid axis error")
    bore, reach = band(tool["bore_deviation"]), band(tool["depth_deviation"])
    require(mm(hole["diameter_mm"]) + bore[0] > 0 and mm(hole["depth_mm"]) + reach[0] > 0,
            "Invalid process deviation")
    failures = []
    # The projected envelope must cover the entire declared off-axis sweep.
    if nominal(access) < max(nominal(diameter), mm(hole["diameter_mm"]) + bore[1]) + 2*offset:
        failures.append("ACCESS_ENVELOPE")
    if nominal(diameter) != mm(hole["diameter_mm"]):
        failures.append("DRILL_DIAMETER")
    if nominal(depth) < mm(hole["depth_mm"]) + max(0, reach[1]):
        failures.append("TOOL_REACH")
    if fit:
        fields = fit["input_intervals_mm"]
        for field, declared, dim in (("bore_diameter", bore, "diameter_mm"), ("depth", reach, "depth_mm")):
            target = limits(fields[hole["side"] + "_" + field])
            center = mm(hole[dim])
            if not contained(chain(((center, center), 1), (declared, 1)), target):
                failures.append("PROCESS_" + field.upper())
    if failures:
        issues.append(dict(setup=key, hole_id=hole["hole_id"], tool_id=tool["tool_id"], codes=failures))
    return access, offset


def screens(profile, sheets, faces, checked, options, fit):
    results = {r["connector_id"]: r for r in fit["results"]}
    issues, missing, stock_rows, face_rows, features = [], [], [], [], []
    offsets = {}
    for sid, target in sheets.items():
        setup = profile["sheets"][sid]
        if setup is None:
            missing.append("sheet:" + sid)
            continue
        check_setup(sid, setup, target, ("kerf_mm", "form"), issues)
        require(setup["form"] in ("PANEL", "ROUND_BAR"), "Invalid cutting process")
        if target["form"] != setup["form"]:
            issues.append(dict(setup=sid, code="STOCK_FORM"))
        if finite(setup["kerf_mm"], "blade kerf", 0.000001, 1000) != target["kerf_mm"]:
            issues.append(dict(setup=sid, code="KERF_MISMATCH", required_mm=target["kerf_mm"]))
        if target["kerf_mm"] == 0:
            missing.append("positive kerf required for sheet:" + sid)
            continue
        stock_rows.append(dict(sheet_id=sid, stock_id=target["stock_id"], stock_u_mm=target["span_mm"][0],
                               stock_v_mm=target["span_mm"][1], fixtures=setup["fixtures"]))
    for key, target in faces.items():
        setup = profile["faces"][key]
        if setup is None:
            missing.append(key)
            continue
        check_setup(key, setup, target, ("tools",), issues)
        exact(setup["tools"], {h["sku"] for h in target["holes"]}, key + " tools by SKU")
        u, v, _ = target["span_mm"]
        face_rows.append(dict(part_id=key, panel_u_mm=u, panel_v_mm=v, fixtures=setup["fixtures"]))
        for h in target["holes"]:
            cid = h["connector_id"]
            tool = setup["tools"][h["sku"]]
            access, offset = tool_check(key, tool, h, results.get(cid), issues)
            offsets.setdefault(cid, []).append(offset)
            x, y = h["point_mm"]
            features.append(dict(feature_id=h["id"], part_id=key, kind="DRILL_HOLE", panel_u_mm=u,
                panel_v_mm=v, hole_u_mm=x, hole_v_mm=y, hole_diameter_mm=access, band_thickness_mm=0))
    for cid, errors in offsets.items():
        if cid in results and len(errors) == 2 and sum(errors) > mm(results[cid]["max_relative_axis_offset_mm"]):
            issues.append(dict(connector_id=cid, code="RELATIVE_AXIS_BUDGET", required_mm=decimal_text(sum(errors))))
    covered = {s["sheet_id"] for s in stock_rows}
    cuts = [c for c in checked["cut_sequence"] if str(c["sheet_id"]) in covered]
    placements = [p for p in checked["report"]["piece_placements"].values() if str(p["sheet_id"]) in covered]
    inputs = dict(cutting_plan=dict(stock_options=options, cut_sequence=cuts, piece_placements=placements),
                  sheet_fixtures=stock_rows, panel_fixtures=face_rows, panel_features=features)
    access = execute_standard(fixtures.ALGORITHM, inputs)["result"]
    access["feature_holes"] = {h["id"]: h["hole_id"] for face in faces.values() for h in face["holes"]}
    if missing and access["status"] == "PASS":
        access["status"] = "INCOMPLETE"
    return dict(status="FAIL" if issues else "INCOMPLETE" if missing else "PASS", issues=issues,
                missing_setups=missing, sheets_checked=len(stock_rows), faces_checked=len(face_rows),
                holes_checked=len(features)), access


def hardware_screen(lots, study, fit):
    items = study["hardware"]
    skus = {p["hardware_item_id"] for p in study["joinery"]["connectors"]}
    exact(lots, skus, "hardware lots")
    material = {m["part_id"]: m["material"] for m in study["members"]}
    results = {r["connector_id"]: r for r in fit["results"]}
    missing, issues, ranges = [], [], {}
    for sku in sorted(skus):
        lot = lots[sku]
        if lot is None:
            missing.append(sku)
            continue
        labels = ("manufacturer", "part_number", "lot_id", "source_locator", "applicability")
        exact(lot, (*labels, "available", "materials", "diameter", "length"), sku)
        for label in labels:
            known_text(lot[label])
        require(type(lot["available"]) is int and 0 <= lot["available"] <= 1000000, "Invalid lot quantity")
        if lot["available"] < items[sku]["quantity"]:
            issues.append(dict(sku=sku, code="LOT_SHORTAGE", required=items[sku]["quantity"]))
        codes = lot["materials"]
        require(isinstance(codes, list) and 1 <= len(codes) <= 64, "Declare lot compatibility")
        for code in codes:
            known_text(code)
        if any(material[p] not in codes for p in items[sku]["part_ids"]):
            issues.append(dict(sku=sku, code="LOT_MATERIAL"))
        ranges[sku] = {name: band(lot[name]) for name in ("diameter", "length")}
        require(all(v[0] > 0 for v in ranges[sku].values()), "Positive hardware dimensions required")
    for pin in study["joinery"]["connectors"]:
        cid, sku = pin["connector_id"], pin["hardware_item_id"]
        if sku in ranges and cid in results:
            for dim, interval in ranges[sku].items():
                target = results[cid]["input_intervals_mm"]["pin_" + dim]
                if not contained(interval, limits(target)):
                    issues.append(dict(sku=sku, connector_id=cid, code="LOT_" + dim.upper(), required_mm=target))
    return dict(status="FAIL" if issues else "INCOMPLETE" if missing or fit["missing_connector_ids"] else "PASS",
                missing_lots=missing, issues=issues, lots_checked=len(ranges))


def limits(row):
    return mm(row["lower_mm"]), mm(row["upper_mm"])


def trial_targets(study, fit):
    pins = {p["connector_id"]: p for p in study["joinery"]["connectors"]}
    targets = {}
    for row in fit["results"]:
        cid = row["connector_id"]
        spans = row["input_intervals_mm"]
        for dim in ("diameter", "length"):
            targets[cid + "/pin_" + dim] = spans["pin_" + dim]
        for side, hid in zip(("from", "to"), pins[cid]["hole_ids"]):
            for dim in ("bore_diameter", "depth"):
                targets[hid + "/" + dim] = spans[side + "_" + dim]
    return targets


def inspect(trial, targets, binding):
    if trial is None:
        return {"status": "NOT_RUN", "required": len(targets)}
    labels = ("specimen_id", "setup_id", "source_locator", "instrument_id", "calibration_ref", "applicability")
    exact(trial, ("binding_sha256", "readings", *labels), "trial")
    require(trial["binding_sha256"] == binding, "Trial belongs to a different package or setup profile")
    for field in labels:
        known_text(trial[field])
    readings = trial["readings"]
    require(isinstance(readings, dict) and readings and readings.keys() <= targets.keys(),
            "Provide measured dimensions keyed by current trial targets")
    results = {}
    for key, reading in readings.items():
        exact(reading, ("value_mm", "error_bound_mm"), key)
        value, error = mm(reading["value_mm"]), mm(reading["error_bound_mm"])
        require(0 < error < value <= 200000, "Provide a positive measurement and justified positive error bound")
        interval = chain(((value, value), 1), ((-error, error), 1))
        target = limits(targets[key])
        if contained(interval, target):
            status = "PASS"
        elif interval[0] > target[1] or interval[1] < target[0]:
            status = "FAIL"
        else:
            status = "INDETERMINATE"
        results[key] = dict(status=status, guarded_mm=wire(interval))
    missing = sorted(targets.keys() - readings.keys())
    states = {v["status"] for v in results.values()}
    status = next((s for s in ("FAIL", "INDETERMINATE") if s in states), "INCOMPLETE" if missing else "PASS")
    return dict(status=status, results=results, missing=missing, required=len(targets),
                evidence_sha256=fingerprint(trial), **{k: trial[k] for k in labels})


def assess(study, options, checked, blockers, package_sha256, profile, trial):
    sheets, faces, contacts = requirements(study, options, checked)
    requirements_map = dict(sheets=sheets, faces=faces, hardware=study["hardware"],
                            connectors=study["joinery"]["connectors"], cuts=checked["cut_sequence"],
                            placements=checked["report"]["piece_placements"])
    base = {**BASE, "package_sha256": package_sha256, "inherited_holds": blockers,
            "requirements": requirements_map, "unassessed": [
                "Core shaping, trimming, banding and accessories", "3D motion, holding force and process safety",
                "Actual hardware identity, material lots, assembly, strength and production authorization"]}
    if profile is None:
        require(trial is None, "Trial needs an evaluated setup profile")
        return dict(base, status="NEED_PROFILE", template=dict(sheets=dict.fromkeys(sheets),
                    faces=dict.fromkeys(faces), contacts=contacts,
                    lots={p["hardware_item_id"]: None for p in study["joinery"]["connectors"]}))
    exact(profile, ("sheets", "faces", "contacts", "lots"), "preflight profile")
    exact(profile["sheets"], sheets, "all sheet decisions")
    exact(profile["faces"], faces, "all drill face decisions")
    joints = study["joinery"]
    parts = [dict(id=m["part_id"], size_mm=m["core"]["size_mm"]) for m in study["members"]]
    with localcontext() as ctx:
        ctx.prec = 64
        fit = solve_dowel_fit(parts, joints["plan"], joints, {"contacts": profile["contacts"]})
        for row in fit["plan"]["contacts"]:
            require(row["spec"] is None or "size_inspection" not in row["spec"], "Use the separate cabinet intake")
        hardware = hardware_screen(profile["lots"], study, fit)
        setups, access = screens(profile, sheets, faces, checked, options, fit)
        binding = fingerprint([BASE["schema_version"], package_sha256, profile])
        targets = trial_targets(study, fit)
        require(trial is None or fit["evaluated_count"] == fit["connector_count"],
                "Resolve all contact tolerances before comparing measurements")
        sample = inspect(trial, targets, binding)
    states = {s["status"] for s in (fit, setups, access, hardware, sample)}
    status = next((s for s in ("FAIL", "INDETERMINATE", "INCOMPLETE") if s in states),
                  "NEED_TRIAL" if trial is None else "REVIEW_REQUIRED")
    return dict(base, status=status, binding_sha256=binding, setups=setups, fixture_access=access,
                fit=fit, hardware=hardware, trial_targets_mm=targets, trial=sample)
