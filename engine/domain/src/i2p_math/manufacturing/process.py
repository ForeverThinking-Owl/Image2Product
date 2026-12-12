"""Bounded revision-neutral process-route and declared machine-envelope checker."""
import math
import re
from ..contracts import exact, require

ALGORITHM = "manufacturing.process_route_check"
SCOPE = ("Declared cabinet panel cutting, edge-banding and cylindrical-hole drilling routes; source-declared machine envelopes, "
         "tool limits, setup datum/workholding compatibility and a finite operation-precedence DAG. No CAM, fixture collision, "
         "cycle-time, live machine state, safety, execution or production qualification.")
AXES = ("u", "v", "n")
MACHINE_AXES = ("+X", "-X", "+Y", "-Y", "+Z", "-Z")
KINDS = ("PANEL_CUT", "EDGE_BAND", "DRILL_HOLE")
MAX_MACHINES, MAX_TOOLS, MAX_SETUPS, MAX_FEATURES, MAX_OPERATIONS = 16, 128, 256, 2048, 2048
EPS = 1e-7


def _id(value, label):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,119}", value),
            label + ": invalid identifier")
    return value


def _number(value, label, low=0.0, high=1000000.0, positive=False):
    require(type(value) in (int, float) and math.isfinite(value) and low <= value <= high and
            (not positive or value > 0), label + ": numeric value outside range")
    return float(value)


def _strings(value, label, allowed=None, maximum=64):
    require(isinstance(value, list) and len(value) <= maximum and len(set(value)) == len(value) and
            all(isinstance(x, str) and x for x in value), label + ": invalid list")
    if allowed is not None:
        require(all(x in allowed for x in value), label + ": unsupported value")
    return value


def _maps(rows, key, label, maximum):
    require(isinstance(rows, list) and len(rows) <= maximum, label + ": inventory outside limit")
    result = {}
    for row in rows:
        require(isinstance(row, dict), label + ": row must be an object")
        ident = _id(row.get(key), label + " id")
        require(ident not in result, label + ": duplicate " + ident)
        result[ident] = row
    return result


def _validate_machines(rows):
    machines = _maps(rows, "machine_id", "machine", MAX_MACHINES)
    for mid, row in machines.items():
        exact(row, ("machine_id", "device_type", "limits", "supported_operations",
                    "workholding_methods", "datum_schemes", "supported_axes", "max_drilling_depth_mm"), "machine")
        require(row["device_type"] in ("panel_saw", "edge_bander", "drilling_machine", "cnc_router"),
                "unsupported machine type: " + mid)
        _strings(row["supported_operations"], "supported operations", KINDS)
        _strings(row["workholding_methods"], "workholding methods")
        _strings(row["datum_schemes"], "datum schemes")
        _strings(row["supported_axes"], "supported axes", MACHINE_AXES)
        if row["device_type"] in ("drilling_machine", "cnc_router"):
            _number(row["max_drilling_depth_mm"], mid + ".max_drilling_depth_mm", positive=True)
            require(row["supported_axes"], "drilling machine requires declared supported axes")
        else:
            require(row["max_drilling_depth_mm"] is None and not row["supported_axes"],
                    "non-drilling machine cannot declare drilling-only limits")
        limits = row["limits"]
        require(isinstance(limits, dict), mid + ": limits must be an object")
        schemas = {
            "panel_saw": ("max_sheet_u_mm", "max_sheet_v_mm", "min_part_u_mm", "min_part_v_mm",
                          "min_thickness_mm", "max_thickness_mm", "kerf_mm"),
            "edge_bander": ("min_panel_u_mm", "min_panel_v_mm", "min_thickness_mm", "max_thickness_mm",
                            "min_band_mm", "max_band_mm"),
            "drilling_machine": ("max_panel_u_mm", "max_panel_v_mm", "max_panel_thickness_mm",
                                 "min_hole_diameter_mm", "max_hole_diameter_mm"),
            "cnc_router": ("travel_x_mm", "travel_y_mm", "travel_z_mm",
                           "min_tool_diameter_mm", "max_tool_diameter_mm")
        }
        exact(limits, schemas[row["device_type"]], mid + ".limits")
        for name, value in limits.items():
            _number(value, mid + "." + name, positive=True)
        for low, high in (("min_thickness_mm", "max_thickness_mm"),
                          ("min_band_mm", "max_band_mm"),
                          ("min_hole_diameter_mm", "max_hole_diameter_mm"),
                          ("min_tool_diameter_mm", "max_tool_diameter_mm")):
            if low in limits:
                require(limits[low] <= limits[high], mid + ": inverted " + low + "/" + high)
        if row["device_type"] == "panel_saw":
            _number(limits["kerf_mm"], mid + ".kerf_mm", low=0.0, positive=True)
    return machines


def _validate_tools(rows, machines):
    tools = _maps(rows, "tool_id", "tool", MAX_TOOLS)
    schemas = {
        "SAW_BLADE": ("kerf_mm", "max_cut_depth_mm"),
        "EDGE_BAND_HEAD": ("min_band_mm", "max_band_mm"),
        "DRILL_BIT": ("diameter_mm", "max_depth_mm"),
        "ROUTER_BIT": ("diameter_mm", "max_depth_mm")
    }
    for tid, row in tools.items():
        exact(row, ("tool_id", "machine_id", "kind", "spec"), "tool")
        require(row["machine_id"] in machines, tid + ": unknown machine")
        require(row["kind"] in schemas, tid + ": unsupported tool kind")
        exact(row["spec"], schemas[row["kind"]], tid + ".spec")
        for name, value in row["spec"].items():
            _number(value, tid + "." + name, positive=True)
        if row["kind"] == "SAW_BLADE":
            require(row["spec"]["kerf_mm"] > 0, tid + ": saw kerf must be positive")
        if row["kind"] == "EDGE_BAND_HEAD":
            require(row["spec"]["min_band_mm"] <= row["spec"]["max_band_mm"], tid + ": inverted band range")
    return tools


def _validate_setups(rows, machines):
    setups = _maps(rows, "setup_id", "setup", MAX_SETUPS)
    for sid, row in setups.items():
        exact(row, ("setup_id", "machine_id", "part_id", "datum_scheme", "workholding_method", "axis_map"),
              "setup")
        require(row["machine_id"] in machines, sid + ": unknown machine")
        _id(row["part_id"], sid + ".part_id")
        _id(row["datum_scheme"], sid + ".datum_scheme")
        _id(row["workholding_method"], sid + ".workholding_method")
        mapping = row["axis_map"]
        exact(mapping, AXES, sid + ".axis_map")
        _strings([mapping[a] for a in AXES], sid + ".axis_map", MACHINE_AXES, 3)
        require(len({mapping[a][1:] for a in AXES}) == 3, sid + ": axis map must be a signed permutation")
    return setups


def _validate_features(rows):
    features = _maps(rows, "feature_id", "feature", MAX_FEATURES)
    schemas = {
        "PANEL_CUT": ("u_mm", "v_mm", "thickness_mm", "stock_u_mm", "stock_v_mm",
                      "usable_stock_u_mm", "usable_stock_v_mm", "stock_kerf_mm",
                      "grain_axis", "stock_grain_axis", "rotated", "allow_rotate"),
        "EDGE_BAND": ("panel_u_mm", "panel_v_mm", "panel_thickness_mm", "band_thickness_mm", "edge_length_mm"),
        "DRILL_HOLE": ("panel_u_mm", "panel_v_mm", "panel_thickness_mm", "hole_diameter_mm",
                       "hole_depth_mm", "hole_axis_local", "hole_direction_sign")
    }
    for fid, row in features.items():
        exact(row, ("feature_id", "kind", "part_id", "dimensions"), "feature")
        require(row["kind"] in KINDS, fid + ": unsupported feature kind")
        _id(row["part_id"], fid + ".part_id")
        d = row["dimensions"]
        exact(d, schemas[row["kind"]], fid + ".dimensions")
        for name, value in d.items():
            if name in ("grain_axis", "stock_grain_axis"):
                require(value in ("U", "V", "NONE"), fid + ": invalid grain axis")
            elif name in ("rotated", "allow_rotate"):
                require(type(value) is bool, fid + ": boolean required for " + name)
            elif name == "hole_axis_local":
                require(value in AXES, fid + ": invalid local hole axis")
            elif name == "hole_direction_sign":
                require(value in (-1, 1), fid + ": hole direction sign must be -1 or 1")
            else:
                _number(value, fid + "." + name, positive=True)
        if row["kind"] == "PANEL_CUT":
            require(not d["rotated"] or d["allow_rotate"], fid + ": forbidden blank rotation")
            require(d["u_mm"] <= d["usable_stock_u_mm"] + EPS and
                    d["v_mm"] <= d["usable_stock_v_mm"] + EPS, fid + ": blank does not fit trimmed stock")
        if row["kind"] == "DRILL_HOLE":
            require(d["hole_depth_mm"] <= d["panel_thickness_mm"] + EPS,
                    fid + ": hole depth exceeds panel thickness")
    return features


def _validate_operations(rows, features, machines, tools, setups):
    operations = _maps(rows, "operation_id", "operation", MAX_OPERATIONS)
    by_feature = {}
    for oid, row in operations.items():
        exact(row, ("operation_id", "kind", "part_id", "feature_id", "machine_id",
                    "setup_id", "tool_id", "predecessors"), "operation")
        require(row["kind"] in KINDS, oid + ": unsupported operation kind")
        _id(row["part_id"], oid + ".part_id")
        _id(row["feature_id"], oid + ".feature_id")
        _id(row["machine_id"], oid + ".machine_id")
        _id(row["setup_id"], oid + ".setup_id")
        _id(row["tool_id"], oid + ".tool_id")
        predecessors = _strings(row["predecessors"], oid + ".predecessors", maximum=MAX_OPERATIONS)
        require(oid not in predecessors, oid + ": self dependency")
        require(row["feature_id"] in features, oid + ": unknown feature")
        feature = features[row["feature_id"]]
        require(feature["kind"] == row["kind"] and feature["part_id"] == row["part_id"],
                oid + ": operation/feature identity mismatch")
        require(row["feature_id"] not in by_feature, "duplicate operation for feature " + row["feature_id"])
        by_feature[row["feature_id"]] = oid
    for oid, row in operations.items():
        for predecessor in row["predecessors"]:
            require(predecessor in operations, oid + ": unknown predecessor " + predecessor)
    issues = []
    for fid, feature in features.items():
        if fid not in by_feature:
            issues.append({"status": "INCOMPLETE", "code": "MISSING_REQUIRED_OPERATION",
                           "feature_id": fid, "message": "No operation covers required feature " + fid})
    for fid in set(by_feature) - set(features):
        issues.append({"status": "FAIL", "code": "UNSUPPORTED_OPERATION_FEATURE",
                       "feature_id": fid, "message": "Operation references an unsupported feature"})
    for oid, row in operations.items():
        if row["kind"] in ("EDGE_BAND", "DRILL_HOLE"):
            cut_id = by_feature.get("blank:" + row["part_id"])
            if cut_id and cut_id not in row["predecessors"]:
                issues.append({"status": "FAIL", "code": "CUT_PRECEDENCE_MISSING",
                               "operation_id": oid, "message": "Panel cutting must precede edge-banding and drilling"})
    return operations, by_feature, issues


def _topological_order(operations):
    indegree = {oid: 0 for oid in operations}
    children = {oid: [] for oid in operations}
    for oid, row in operations.items():
        for predecessor in row["predecessors"]:
            indegree[oid] += 1
            children[predecessor].append(oid)
    ready = sorted(oid for oid, degree in indegree.items() if degree == 0)
    order = []
    while ready:
        oid = ready.pop(0)
        order.append(oid)
        for child in sorted(children[oid]):
            indegree[child] -= 1
            if indegree[child] == 0:
                ready.append(child)
                ready.sort()
    if len(order) != len(operations):
        return [], [{"status": "FAIL", "code": "PROCESS_PRECEDENCE_CYCLE",
                     "message": "Operation precedence contains a directed cycle"}]
    return order, []


def _machine_check(operation, feature, machine, tool, setup):
    issues = []
    oid, kind, d = operation["operation_id"], operation["kind"], feature["dimensions"]
    mtype, limits = machine["device_type"], machine["limits"]
    expected_machine = {
        "PANEL_CUT": ("panel_saw",),
        "EDGE_BAND": ("edge_bander",),
        "DRILL_HOLE": ("drilling_machine", "cnc_router")
    }[kind]
    if mtype not in expected_machine:
        issues.append({"status": "FAIL", "code": "MACHINE_TYPE_MISMATCH", "operation_id": oid,
                       "message": "Machine type cannot perform " + kind})
        return issues
    if kind not in machine["supported_operations"]:
        issues.append({"status": "FAIL", "code": "OPERATION_NOT_SUPPORTED", "operation_id": oid,
                       "message": "Machine profile does not declare support for " + kind})
    if setup["workholding_method"] not in machine["workholding_methods"]:
        issues.append({"status": "FAIL", "code": "WORKHOLDING_NOT_SUPPORTED", "operation_id": oid,
                       "message": "Setup workholding is not declared by the machine profile"})
    if setup["datum_scheme"] not in machine["datum_schemes"]:
        issues.append({"status": "FAIL", "code": "DATUM_NOT_SUPPORTED", "operation_id": oid,
                       "message": "Setup datum scheme is not declared by the machine profile"})
    if kind == "PANEL_CUT":
        tool = tool["spec"]
        for name, actual, limit, passed in (
            ("stock_u", d["stock_u_mm"], limits["max_sheet_u_mm"], d["stock_u_mm"] <= limits["max_sheet_u_mm"]),
            ("stock_v", d["stock_v_mm"], limits["max_sheet_v_mm"], d["stock_v_mm"] <= limits["max_sheet_v_mm"]),
            ("min_part_u", d["u_mm"], limits["min_part_u_mm"], d["u_mm"] >= limits["min_part_u_mm"]),
            ("min_part_v", d["v_mm"], limits["min_part_v_mm"], d["v_mm"] >= limits["min_part_v_mm"]),
            ("thickness", d["thickness_mm"], [limits["min_thickness_mm"], limits["max_thickness_mm"]],
             limits["min_thickness_mm"] <= d["thickness_mm"] <= limits["max_thickness_mm"]),
            ("machine_kerf", d["stock_kerf_mm"], limits["kerf_mm"], abs(d["stock_kerf_mm"] - limits["kerf_mm"]) <= EPS),
            ("blade_kerf", d["stock_kerf_mm"], tool["kerf_mm"], abs(d["stock_kerf_mm"] - tool["kerf_mm"]) <= EPS),
            ("blade_depth", d["thickness_mm"], tool["max_cut_depth_mm"], d["thickness_mm"] <= tool["max_cut_depth_mm"])
        ):
            if not passed:
                issues.append({"status": "FAIL", "code": "PANEL_SAW_LIMIT_EXCEEDED", "operation_id": oid,
                               "constraint": name, "actual": actual, "limit": limit})
        if d["grain_axis"] != "NONE" and d["stock_grain_axis"] == "NONE":
            issues.append({"status": "INCOMPLETE", "code": "STOCK_GRAIN_UNRESOLVED", "operation_id": oid,
                           "message": "Stock grain direction is not established"})
        elif d["grain_axis"] != "NONE" and d["stock_grain_axis"] != d["grain_axis"]:
            issues.append({"status": "FAIL", "code": "GRAIN_DIRECTION_MISMATCH", "operation_id": oid,
                           "message": "Panel grain does not align with stock grain"})
    elif kind == "EDGE_BAND":
        tool = tool["spec"]
        tests = (
            ("panel_u", d["panel_u_mm"] >= limits["min_panel_u_mm"], d["panel_u_mm"], limits["min_panel_u_mm"]),
            ("panel_v", d["panel_v_mm"] >= limits["min_panel_v_mm"], d["panel_v_mm"], limits["min_panel_v_mm"]),
            ("thickness", limits["min_thickness_mm"] <= d["panel_thickness_mm"] <= limits["max_thickness_mm"],
             d["panel_thickness_mm"], [limits["min_thickness_mm"], limits["max_thickness_mm"]]),
            ("machine_band", limits["min_band_mm"] <= d["band_thickness_mm"] <= limits["max_band_mm"],
             d["band_thickness_mm"], [limits["min_band_mm"], limits["max_band_mm"]]),
            ("head_band", tool["min_band_mm"] <= d["band_thickness_mm"] <= tool["max_band_mm"],
             d["band_thickness_mm"], [tool["min_band_mm"], tool["max_band_mm"]])
        )
        for name, passed, actual, limit in tests:
            if not passed:
                issues.append({"status": "FAIL", "code": "EDGE_BANDER_LIMIT_EXCEEDED", "operation_id": oid,
                               "constraint": name, "actual": actual, "limit": limit})
    else:
        tool = tool["spec"]
        if d["hole_axis_local"] not in AXES:
            issues.append({"status": "FAIL", "code": "INVALID_HOLE_AXIS", "operation_id": oid,
                           "message": "Hole axis is not in the panel local frame"})
        mapping = setup["axis_map"][d["hole_axis_local"]]
        axis = mapping[1]
        sign = (1 if mapping[0] == "+" else -1) * d["hole_direction_sign"]
        machine_axis = ("+" if sign > 0 else "-") + axis
        if machine_axis not in machine["supported_axes"]:
            issues.append({"status": "FAIL", "code": "DRILL_AXIS_NOT_SUPPORTED", "operation_id": oid,
                           "actual": machine_axis, "limit": machine["supported_axes"]})
        if mtype == "drilling_machine":
            tests = (
                ("panel_u", d["panel_u_mm"] <= limits["max_panel_u_mm"], d["panel_u_mm"], limits["max_panel_u_mm"]),
                ("panel_v", d["panel_v_mm"] <= limits["max_panel_v_mm"], d["panel_v_mm"], limits["max_panel_v_mm"]),
                ("panel_thickness", d["panel_thickness_mm"] <= limits["max_panel_thickness_mm"],
                 d["panel_thickness_mm"], limits["max_panel_thickness_mm"]),
                ("hole_diameter", limits["min_hole_diameter_mm"] <= d["hole_diameter_mm"] <= limits["max_hole_diameter_mm"],
                 d["hole_diameter_mm"], [limits["min_hole_diameter_mm"], limits["max_hole_diameter_mm"]])
            )
        else:
            extents = {"u": d["panel_u_mm"], "v": d["panel_v_mm"], "n": d["panel_thickness_mm"]}
            machine_extents = {setup["axis_map"][a][1].lower(): extents[a] for a in AXES}
            tests = tuple((axis_name, machine_extents[axis_name] <= limits["travel_" + axis_name.lower() + "_mm"],
                           machine_extents[axis_name], limits["travel_" + axis_name.lower() + "_mm"])
                          for axis_name in ("x", "y", "z")) + (
                ("tool_diameter", limits["min_tool_diameter_mm"] <= d["hole_diameter_mm"] <= limits["max_tool_diameter_mm"],
                 d["hole_diameter_mm"], [limits["min_tool_diameter_mm"], limits["max_tool_diameter_mm"]]),)
        tests += (
            ("machine_drilling_depth", d["hole_depth_mm"] <= machine["max_drilling_depth_mm"],
             d["hole_depth_mm"], machine["max_drilling_depth_mm"]),
            ("tool_diameter", abs(tool["diameter_mm"] - d["hole_diameter_mm"]) <= EPS,
             d["hole_diameter_mm"], tool["diameter_mm"]),
            ("tool_depth", d["hole_depth_mm"] <= tool["max_depth_mm"], d["hole_depth_mm"], tool["max_depth_mm"])
        )
        for name, passed, actual, limit in tests:
            if not passed:
                issues.append({"status": "FAIL", "code": "DRILLING_LIMIT_EXCEEDED", "operation_id": oid,
                               "constraint": name, "actual": actual, "limit": limit})
    return issues


def validate_inputs(inputs):
    exact(inputs, ("machines", "tools", "setups", "features", "operations"), "process route inputs")
    machines = _validate_machines(inputs["machines"])
    tools = _validate_tools(inputs["tools"], machines)
    setups = _validate_setups(inputs["setups"], machines)
    features = _validate_features(inputs["features"])
    operations, by_feature, issues = _validate_operations(inputs["operations"], features, machines, tools, setups)
    order, cycles = _topological_order(operations)
    return machines, tools, setups, features, operations, by_feature, issues + cycles, order


def check_process_route(inputs):
    machines, tools, setups, features, operations, by_feature, issues, order = validate_inputs(inputs)
    checks = []
    for oid, operation in sorted(operations.items()):
        mid, tid, sid = operation["machine_id"], operation["tool_id"], operation["setup_id"]
        feature = features[operation["feature_id"]]
        if mid not in machines:
            issues.append({"status": "INCOMPLETE", "code": "MACHINE_PROFILE_MISSING", "operation_id": oid,
                           "message": "No reviewed machine profile for operation"})
            continue
        if tid not in tools:
            issues.append({"status": "INCOMPLETE", "code": "TOOL_PROFILE_MISSING", "operation_id": oid,
                           "message": "No reviewed tool profile for operation"})
            continue
        if sid not in setups:
            issues.append({"status": "INCOMPLETE", "code": "SETUP_PROFILE_MISSING", "operation_id": oid,
                           "message": "No reviewed setup profile for operation"})
            continue
        machine, tool, setup = machines[mid], tools[tid], setups[sid]
        if tool["machine_id"] != mid or setup["machine_id"] != mid or setup["part_id"] != operation["part_id"]:
            issues.append({"status": "FAIL", "code": "PROCESS_RESOURCE_BINDING_MISMATCH", "operation_id": oid,
                           "message": "Machine, tool, setup and part bindings do not agree"})
            continue
        expected_tool = {"PANEL_CUT": "SAW_BLADE", "EDGE_BAND": "EDGE_BAND_HEAD",
                         "DRILL_HOLE": "DRILL_BIT" if machine["device_type"] == "drilling_machine" else "ROUTER_BIT"}[operation["kind"]]
        if tool["kind"] != expected_tool:
            issues.append({"status": "FAIL", "code": "TOOL_TYPE_MISMATCH", "operation_id": oid,
                           "message": "Tool type is not compatible with the selected machine/operation"})
            continue
        op_issues = _machine_check(operation, feature, machine, tool, setup)
        issues.extend(op_issues)
        checks.append({"operation_id": oid, "feature_id": operation["feature_id"], "machine_id": mid,
                       "tool_id": tid, "setup_id": sid, "status": "FAIL" if any(x["status"] == "FAIL" for x in op_issues)
                       else "INCOMPLETE" if op_issues else "PASS", "constraints": op_issues})
    statuses = [row["status"] for row in issues]
    status = "FAIL" if "FAIL" in statuses else "INCOMPLETE" if "INCOMPLETE" in statuses else "PASS"
    sequence = [{"sequence_no": i + 1, "operation_id": oid, "kind": operations[oid]["kind"],
                 "part_id": operations[oid]["part_id"], "feature_id": operations[oid]["feature_id"]}
                for i, oid in enumerate(order)]
    return {"status": status, "operation_order": sequence, "operation_checks": checks, "issues": issues,
            "operation_count": len(operations), "feature_count": len(features), "machine_count": len(machines),
            "tool_count": len(tools), "setup_count": len(setups), "scope": SCOPE,
            "fixture_collision_clearance": "NOT_RUN", "cycle_time_estimation": "NOT_RUN",
            "cam_postprocessor_validation": "NOT_RUN", "machine_execution": "DISABLED",
            "production_release": "NONE"}


def execute(inputs):
    return check_process_route(inputs)
