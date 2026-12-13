"""Reviewed revision-bound cabinet process planning and machine capability intake."""
import hashlib
import json
import re
from decimal import Decimal, InvalidOperation
from .contracts import require, trim, length
from .material_plan import exact, code, known_text, normalize_material_plan, inventory_status
from .gdt import unique, invalid_number
from .joinery import build_joinery_model
from .fit import build_fit_model
from .cutting_optimization import _stock_options as normalize_cut_stock_options
from i2p_math.manufacturing.nesting import verify_nesting
from i2p_math.manufacturing.fixtures import ALGORITHM as FIXTURE_ACCESS
from i2p_math.execution import execute_standard
from i2p_math.registry import lookup

TYPE = "cabinet_manufacturing_process_json"
MAX_BYTES = 1024 * 1024
AUTHORITY = "REVIEWED_MANUFACTURING_PROCESS_SCENARIO_NOT_MEASUREMENT"
ALGORITHM = "manufacturing.process_route_check"
AXES = ("u", "v", "n")
MACHINE_AXES = ("+X", "-X", "+Y", "-Y", "+Z", "-Z")
KINDS = ("PANEL_CUT", "EDGE_BAND", "DRILL_HOLE")
MACHINE_TYPES = ("panel_saw", "cnc_router", "edge_bander", "drilling_machine")
DECIMAL = re.compile(r"[0-9]{1,10}(?:\.[0-9]{1,8})?")
SCOPE = ("Reviewed cabinet panel blanks, declared edge-band and dowel-hole features, source-declared panel saw/CNC/edge-bander/drill "
         "capabilities, tools, workholding/datums and a finite precedence route. No CAM, fixture collision, cycle-time, machine "
         "connectivity, machine control, operator safety or production qualification.")


def describe():
    return {"artifact_type": TYPE, "tool": "i2p_external_artifact_import",
            "provider": {"id": "image2project.external_manufacturing_process", "version": "1.0.0", "transport": "file_exchange"},
            "capability_id": "validation.dfm", "profile_id": "frameless_open_equal_shelves", "max_bytes": MAX_BYTES,
            "input_directory": "work/external", "filename_pattern": r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.json$",
            "source_path": "inputs/external-manufacturing-process.json",
            "output_path": "engineering/manufacturing-process-scenario.json",
            "output_kind": "reviewed_manufacturing_process_scenario", "units": "mm",
            "requires": "Current reviewed cabinet Product IR and material plan, explicit panel process/stock rules, independently verified cutting_plan, sheet/panel fixture_plan, source-bound machine/tool/setup profiles and complete feature operations",
            "authority": "ENGINEERING_DRAFT", "production_release": "NONE"}


def decimal_value(value, label, low=Decimal(0), high=Decimal("1000000000"), positive=False):
    require(isinstance(value, str) and DECIMAL.fullmatch(value), label + " must be a decimal string")
    try:
        result = Decimal(value)
    except InvalidOperation:
        raise ValueError("invalid " + label) from None
    require(result.is_finite() and low <= result <= high and (not positive or result > 0),
            label + " outside range")
    return result


def _identifier(value, label):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,119}", value),
            "invalid " + label)
    return value


def _source(value, label):
    exact(value, ("type", "reference", "revision"), label + " source")
    require(value["type"] in ("MANUFACTURER", "OPERATOR_DECLARED", "CALIBRATED"),
            "invalid " + label + " source type")
    return {"type": value["type"], "reference": known_text(value["reference"]),
            "revision": known_text(value["revision"])}


def _decimal_map(value, keys, label, high=Decimal("1000000000")):
    exact(value, keys, label)
    return {key: decimal_value(value[key], label + "." + key, high=high) for key in keys}


def _machine_profiles(rows):
    require(isinstance(rows, list) and len(rows) <= 16, "machine profile inventory must contain at most 16 entries")
    result = []
    seen = set()
    limit_fields = {
        "panel_saw": ("max_sheet_u_mm", "max_sheet_v_mm", "min_part_u_mm", "min_part_v_mm",
                      "min_thickness_mm", "max_thickness_mm", "kerf_mm"),
        "cnc_router": ("travel_x_mm", "travel_y_mm", "travel_z_mm", "min_tool_diameter_mm", "max_tool_diameter_mm"),
        "edge_bander": ("min_panel_u_mm", "min_panel_v_mm", "min_thickness_mm", "max_thickness_mm",
                        "min_band_mm", "max_band_mm"),
        "drilling_machine": ("max_panel_u_mm", "max_panel_v_mm", "max_panel_thickness_mm",
                             "min_hole_diameter_mm", "max_hole_diameter_mm")
    }
    for row in rows:
        exact(row, ("machine_id", "device_type", "manufacturer", "model", "source", "limits",
                    "process_capabilities", "source_locator", "applicability"), "machine profile")
        mid = _identifier(row["machine_id"], "machine_id")
        require(mid not in seen, "duplicate machine profile " + mid)
        seen.add(mid)
        kind = row["device_type"]
        require(kind in MACHINE_TYPES, "unsupported machine type " + str(kind))
        source = _source(row["source"], mid)
        limits = _decimal_map(row["limits"], limit_fields[kind], mid + ".limits")
        for low, high in (("min_thickness_mm", "max_thickness_mm"),
                          ("min_band_mm", "max_band_mm"),
                          ("min_hole_diameter_mm", "max_hole_diameter_mm"),
                          ("min_tool_diameter_mm", "max_tool_diameter_mm")):
            if low in limits:
                require(limits[low] <= limits[high], mid + ": inverted " + low + "/" + high)
        if kind == "panel_saw":
            require(limits["kerf_mm"] > 0, mid + ": kerf must be positive")
        caps = row["process_capabilities"]
        exact(caps, ("supported_operations", "workholding_methods", "datum_schemes",
                     "supported_axes", "max_drilling_depth_mm"), mid + ".process_capabilities")
        ops = caps["supported_operations"]
        require(isinstance(ops, list) and len(ops) == len(set(ops)) and all(x in KINDS for x in ops),
                mid + ": invalid supported operation list")
        for key in ("workholding_methods", "datum_schemes"):
            values = caps[key]
            require(isinstance(values, list) and 1 <= len(values) <= 32 and len(values) == len(set(values)),
                    mid + ": invalid " + key)
            for value in values:
                known_text(value)
        axes = caps["supported_axes"]
        require(isinstance(axes, list) and len(axes) == len(set(axes)) and all(x in MACHINE_AXES for x in axes),
                mid + ": invalid supported axes")
        if kind in ("drilling_machine", "cnc_router"):
            require(axes and "DRILL_HOLE" in ops, mid + ": drilling capability must declare axes and DRILL_HOLE")
            max_depth = decimal_value(caps["max_drilling_depth_mm"], mid + ".max_drilling_depth_mm", positive=True)
        else:
            require(not axes and caps["max_drilling_depth_mm"] is None,
                    mid + ": drilling-only capability declared on non-drilling machine")
            max_depth = None
        result.append({"machine_id": mid, "device_type": kind, "limits": {k: float(v) for k, v in limits.items()},
                       "supported_operations": list(ops), "workholding_methods": list(caps["workholding_methods"]),
                       "datum_schemes": list(caps["datum_schemes"]), "supported_axes": list(axes),
                       "max_drilling_depth_mm": float(max_depth) if max_depth is not None else None,
                       "manufacturer": known_text(row["manufacturer"]), "model": known_text(row["model"]),
                       "source": source, "source_locator": known_text(row["source_locator"]),
                       "applicability": known_text(row["applicability"])})
    return result


def _tools(rows, machines):
    require(isinstance(rows, list) and len(rows) <= 128, "tool inventory must contain at most 128 entries")
    result = []
    seen = set()
    schemas = {"SAW_BLADE": ("kerf_mm", "max_cut_depth_mm"),
               "EDGE_BAND_HEAD": ("min_band_mm", "max_band_mm"),
               "DRILL_BIT": ("diameter_mm", "max_depth_mm"),
               "ROUTER_BIT": ("diameter_mm", "max_depth_mm")}
    for row in rows:
        exact(row, ("tool_id", "machine_id", "kind", "spec", "source_locator", "applicability"), "tool")
        tid = _identifier(row["tool_id"], "tool_id")
        require(tid not in seen, "duplicate tool " + tid)
        seen.add(tid)
        require(row["machine_id"] in machines, tid + ": unknown machine")
        require(row["kind"] in schemas, tid + ": unsupported tool type")
        spec = _decimal_map(row["spec"], schemas[row["kind"]], tid + ".spec")
        if row["kind"] == "SAW_BLADE":
            require(spec["kerf_mm"] > 0, tid + ": saw kerf must be positive")
        if row["kind"] == "EDGE_BAND_HEAD":
            require(spec["min_band_mm"] <= spec["max_band_mm"], tid + ": inverted band range")
        result.append({"tool_id": tid, "machine_id": row["machine_id"], "kind": row["kind"],
                       "spec": {k: float(v) for k, v in spec.items()},
                       "source_locator": known_text(row["source_locator"]),
                       "applicability": known_text(row["applicability"])})
    return result


def _setups(rows, machines, part_ids):
    require(isinstance(rows, list) and len(rows) <= 256, "setup inventory must contain at most 256 entries")
    result = []
    seen = set()
    for row in rows:
        exact(row, ("setup_id", "machine_id", "part_id", "datum_scheme", "workholding_method",
                    "axis_map", "source_locator", "applicability"), "setup")
        sid = _identifier(row["setup_id"], "setup_id")
        require(sid not in seen, "duplicate setup " + sid)
        seen.add(sid)
        require(row["machine_id"] in machines and row["part_id"] in part_ids, sid + ": unknown machine or part")
        exact(row["axis_map"], AXES, sid + ".axis_map")
        values = [row["axis_map"][a] for a in AXES]
        require(all(v in MACHINE_AXES for v in values) and len({v[1:] for v in values}) == 3,
                sid + ": axis map must be a signed permutation")
        result.append({"setup_id": sid, "machine_id": row["machine_id"], "part_id": row["part_id"],
                       "datum_scheme": known_text(row["datum_scheme"]),
                       "workholding_method": known_text(row["workholding_method"]),
                       "axis_map": dict(row["axis_map"]), "source_locator": known_text(row["source_locator"]),
                       "applicability": known_text(row["applicability"])})
    return result


def _stock_options(rows, material_by_code):
    require(isinstance(rows, list) and 1 <= len(rows) <= 64, "stock option inventory must contain 1..64 entries")
    result = {}
    sources = {}
    for row in rows:
        exact(row, ("stock_id", "material_id", "thickness_mm", "u_mm", "v_mm", "kerf_mm",
                    "trim_mm", "grain_axis", "source_locator", "applicability"), "stock option")
        sid = code(row["stock_id"])
        require(sid not in result, "duplicate stock option " + sid)
        mid = code(row["material_id"])
        require(mid in material_by_code, sid + ": stock material is not used by a reviewed panel")
        thickness = decimal_value(row["thickness_mm"], sid + ".thickness_mm", positive=True)
        require(thickness == Decimal(material_by_code[mid]["thickness_mm"]), sid + ": stock thickness/material mismatch")
        u = decimal_value(row["u_mm"], sid + ".u_mm", positive=True)
        v = decimal_value(row["v_mm"], sid + ".v_mm", positive=True)
        kerf = decimal_value(row["kerf_mm"], sid + ".kerf_mm", positive=True, high=Decimal(100))
        trim = _decimal_map(row["trim_mm"], ("uMin", "uMax", "vMin", "vMax"), sid + ".trim", Decimal(10000))
        usable_u = u - trim["uMin"] - trim["uMax"]
        usable_v = v - trim["vMin"] - trim["vMax"]
        require(usable_u > 0 and usable_v > 0, sid + ": trim consumes stock")
        grain = row["grain_axis"]
        require(grain in ("U", "V", "NONE"), sid + ": invalid grain axis")
        result[sid] = {"stock_id": sid, "material_id": mid, "thickness_mm": float(thickness),
                       "u_mm": float(u), "v_mm": float(v), "usable_u_mm": float(usable_u),
                       "usable_v_mm": float(usable_v), "kerf_mm": float(kerf), "grain_axis": grain}
        sources[sid] = {"source_locator": known_text(row["source_locator"]),
                        "applicability": known_text(row["applicability"])}
    return result, sources


def _panel_specs(rows, parts, material, stocks):
    exact(rows, [p["id"] for p in parts], "panel process specification inventory")
    features = []
    panel_sources = {}
    edge_items = [row for row in material["items"] if row["category"] == "edge_band"]
    blockers = []
    for part in sorted(parts, key=lambda p: p["id"]):
        pid = part["id"]
        row = rows[pid]
        exact(row, ("stock_id", "edge_band_mm", "grain_axis", "allow_rotate", "rotated",
                    "source_locator", "applicability"), "panel process specification")
        sid = code(row["stock_id"])
        require(sid in stocks, pid + ": unknown stock option")
        require(type(row["allow_rotate"]) is bool and type(row["rotated"]) is bool,
                pid + ": rotation decisions must be explicit booleans")
        require(not row["rotated"] or row["allow_rotate"], pid + ": forbidden blank rotation")
        grain = row["grain_axis"]
        require(grain in ("U", "V", "NONE"), pid + ": invalid panel grain axis")
        bands = _decimal_map(row["edge_band_mm"], ("uMin", "uMax", "vMin", "vMax"),
                             pid + ".edge_band_mm", Decimal(20))
        nominal = part["finished_panel_mm"]
        material_row = material["panels"][pid]
        stock = stocks[sid]
        require(stock["material_id"] == material_row["code"] and
                stock["thickness_mm"] == float(Decimal(material_row["thickness_mm"])),
                pid + ": stock material/thickness does not match panel")
        calc = execute_standard("manufacturing.panel_blank", {
            "finished_u_mm": float(nominal["u"]), "finished_v_mm": float(nominal["v"]),
            "bands": {k: float(v) for k, v in bands.items()}})
        require(calc.get("route") == "result", "registered panel blank algorithm blocked")
        blank_u = float(calc["result"]["blank_u_mm"])
        blank_v = float(calc["result"]["blank_v_mm"])
        grain_axis = grain
        if row["rotated"]:
            blank_u, blank_v = blank_v, blank_u
            grain_axis = {"U": "V", "V": "U", "NONE": "NONE"}[grain]
        if any(v > 0 for v in bands.values()):
            require(material["categories"]["edge_band"]["state"] == "DECLARED" and
                    any(pid in item["part_ids"] and item["unit"] == "m" for item in edge_items),
                    pid + ": edge-banded panel requires associated linear-metre edge-band BOM item")
        features.append({"feature_id": "blank:" + pid, "kind": "PANEL_CUT", "part_id": pid,
                         "dimensions": {"u_mm": blank_u, "v_mm": blank_v, "thickness_mm": float(stock["thickness_mm"]),
                                        "stock_u_mm": float(stock["u_mm"]), "stock_v_mm": float(stock["v_mm"]),
                                        "usable_stock_u_mm": float(stock["usable_u_mm"]),
                                        "usable_stock_v_mm": float(stock["usable_v_mm"]),
                                        "stock_kerf_mm": float(stock["kerf_mm"]),
                                        "grain_axis": grain_axis, "stock_grain_axis": stock["grain_axis"],
                                        "rotated": row["rotated"], "allow_rotate": row["allow_rotate"]}})
        for edge, band in bands.items():
            if band <= 0:
                continue
            edge_length = Decimal(str(nominal["v"] if edge in ("uMin", "uMax") else nominal["u"]))
            features.append({"feature_id": "edge:" + pid + ":" + edge, "kind": "EDGE_BAND", "part_id": pid,
                             "dimensions": {"panel_u_mm": float(nominal["u"]), "panel_v_mm": float(nominal["v"]),
                                            "panel_thickness_mm": float(nominal["thickness"]),
                                            "band_thickness_mm": float(band), "edge_length_mm": float(edge_length)}})
        required_edge_length = sum(float(nominal["v"]) for k in ("uMin", "uMax") if bands[k] > 0) + sum(float(nominal["u"]) for k in ("vMin", "vMax") if bands[k] > 0)
        panel_sources[pid] = {"stock_id": sid, "grain_axis": grain, "rotated": row["rotated"],
                              "allow_rotate": row["allow_rotate"], "edge_band_mm": {
                                  k: format(v.normalize(), "f") if v else "0" for k, v in bands.items()},
                              "source_locator": known_text(row["source_locator"]),
                              "applicability": known_text(row["applicability"])}
    if material["categories"]["finish"]["state"] == "DECLARED":
        blockers.append({"code": "FINISHING_PROCESS_NOT_MODELED",
                         "message": "Finish materials are declared but no sourced finishing route is implemented in this process profile."})
    return features, panel_sources, blockers


def _operations(rows):
    require(isinstance(rows, list) and len(rows) <= 2048, "operation inventory outside 0..2048")
    result = []
    seen = set()
    sources = {}
    for row in rows:
        exact(row, ("operation_id", "kind", "part_id", "feature_id", "machine_id", "setup_id",
                    "tool_id", "predecessors", "source_locator", "applicability"), "process operation")
        oid = _identifier(row["operation_id"], "operation_id")
        require(oid not in seen, "duplicate process operation " + oid)
        seen.add(oid)
        require(row["kind"] in KINDS, oid + ": unsupported operation kind")
        predecessors = row["predecessors"]
        require(isinstance(predecessors, list) and len(predecessors) <= 2048 and
                len(predecessors) == len(set(predecessors)), oid + ": invalid predecessor list")
        for pred in predecessors:
            _identifier(pred, oid + ".predecessor")
        result.append({"operation_id": oid, "kind": row["kind"], "part_id": _identifier(row["part_id"], "part_id"),
                       "feature_id": _identifier(row["feature_id"], "feature_id"),
                       "machine_id": _identifier(row["machine_id"], "machine_id"),
                       "setup_id": _identifier(row["setup_id"], "setup_id"),
                       "tool_id": _identifier(row["tool_id"], "tool_id"), "predecessors": list(predecessors)})
        sources[oid] = {"source_locator": known_text(row["source_locator"]),
                        "applicability": known_text(row["applicability"])}
    return result, sources


def _incomplete_report(revision, source_sha256, size, provenance, blockers):
    return {"schema_version": "i2p-external-artifact-validation/1.0", "artifact_type": TYPE,
            "validator": describe()["provider"], "revision_sha256": revision, "source_sha256": source_sha256,
            "size_bytes": size, "scenario_status": "INCOMPLETE", "blockers": blockers,
            "provenance": provenance, "provenance_authority": "HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED",
            "checks": [{"id": "external_digest", "status": "PASS", "method": "SHA256 and current revision binding", "scope": "Artifact identity only."},
                       {"id": "reviewed_material_joinery_fit", "status": "NOT_RUN", "method": "Missing reviewed prerequisites", "scope": SCOPE},
                       {"id": "required_process_feature_coverage", "status": "NOT_RUN", "method": "Missing reviewed prerequisites", "scope": SCOPE},
                       {"id": "machine_tool_setup_constraints", "status": "NOT_RUN", "method": "No complete machine route", "scope": SCOPE},
                       {"id": "fixture_collision_clearance", "status": "NOT_RUN", "method": "No fixture model", "scope": "Fixture clearance."},
                       {"id": "cam_postprocessor_validation", "status": "NOT_RUN", "method": "No CAM adapter", "scope": "No machine toolpath."},
                       {"id": "machine_execution_and_safety", "status": "NOT_RUN", "method": "Machine execution disabled", "scope": "No machine control or safety approval."}],
            "warnings": ["Missing reviewed prerequisites; no complete manufacturing process route is claimed."],
            "authority": "ENGINEERING_DRAFT", "production_release": "NONE"}


def validate(revision, product_ir, raw, source_sha256, provenance):
    require(0 < len(raw) <= MAX_BYTES and hashlib.sha256(raw).hexdigest() == source_sha256,
            "manufacturing process scenario size or digest mismatch")
    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_int=invalid_number,
                      parse_float=invalid_number, parse_constant=invalid_number)
    exact(data, ("schema_version", "revision_sha256", "units", "scenario_authority", "review",
                "panel_process_specs", "stock_options", "cutting_plan", "fixture_plan", "machine_profiles", "tools", "setups", "operations"),
          "manufacturing process scenario")
    require(data["schema_version"] == "i2p-cabinet-process/1.0" and data["revision_sha256"] == revision and
            data["units"] == "mm" and data["scenario_authority"] == AUTHORITY,
            "manufacturing process scenario identity/authority mismatch")
    review = data["review"]
    exact(review, ("confirmed", "user_answer"), "manufacturing process review")
    require(review["confirmed"] is True and isinstance(review["user_answer"], str) and trim(review["user_answer"]) and
            length(review["user_answer"]) <= 4000, "actual explicit process scenario review required")
    geometry = product_ir.get("nominal_geometry")
    require(isinstance(geometry, dict) and geometry.get("profile_id") == "frameless_open_equal_shelves",
            "unsupported cabinet profile")
    parts = geometry.get("parts")
    require(isinstance(parts, list) and 4 <= len(parts) <= 55, "invalid reviewed panel inventory")
    part_ids = {p["id"] for p in parts}
    require(len(part_ids) == len(parts), "duplicate reviewed panel identity")
    if "material_plan" not in product_ir:
        return _incomplete_report(revision, source_sha256, len(raw), provenance,
                                  [{"code": "REVIEWED_MATERIAL_PLAN_REQUIRED", "message": "A complete reviewed material plan is required."}])
    material = normalize_material_plan(parts, product_ir["material_plan"])
    require(material == product_ir["material_plan"], "reviewed material reconstruction mismatch")
    blockers = []
    if inventory_status(material) != "DECLARATION_COMPLETE":
        return _incomplete_report(revision, source_sha256, len(raw), provenance,
                                  [{"code": "MATERIAL_INVENTORY_INCOMPLETE", "message": "Every panel material and declared inventory category must be resolved."}])
    if material["categories"]["finish"]["state"] == "UNRESOLVED":
        blockers.append({"code": "FINISH_INVENTORY_UNRESOLVED", "message": "Finish material declaration is unresolved."})
    material_by_code = {v["code"]: v for v in material["panels"].values() if v is not None}
    if not data["stock_options"]:
        return _incomplete_report(revision, source_sha256, len(raw), provenance,
                                  [{"code": "STOCK_OPTIONS_REQUIRED", "message": "At least one sourced stock option is required."}])
    stocks, stock_sources = _stock_options(data["stock_options"], material_by_code)
    features, panel_sources, panel_blockers = _panel_specs(data["panel_process_specs"], parts, material, stocks)
    blockers.extend(panel_blockers)
    joinery_model = None
    fit_status = "NOT_REVIEWED"
    if all(key in product_ir for key in ("joinery_plan", "assembly")):
        rebuilt = build_joinery_model(geometry, product_ir["assembly"], material, product_ir["joinery_plan"])
        rebuilt_model = dict(rebuilt)
        rebuilt_plan = rebuilt_model.pop("plan")
        require(rebuilt_plan == product_ir["joinery_plan"] and rebuilt_model == product_ir.get("joinery_model"),
                "reviewed joinery reconstruction mismatch")
        joinery_model = rebuilt_model
        if joinery_model["status"] != "NOMINAL_CONNECTIONS_COMPLETE":
            blockers.append({"code": "JOINERY_INCOMPLETE", "message": "Reviewed nominal joinery is incomplete."})
        else:
            for hole in joinery_model["holes"]:
                part = next(p for p in parts if p["id"] == hole["part_id"])
                direction = hole["local_direction"]
                local_axis = next(a for a in AXES if direction[a] != 0)
                features.append({"feature_id": hole["hole_id"], "kind": "DRILL_HOLE", "part_id": hole["part_id"],
                                 "dimensions": {"panel_u_mm": float(part["finished_panel_mm"]["u"]),
                                                "panel_v_mm": float(part["finished_panel_mm"]["v"]),
                                                "panel_thickness_mm": float(part["finished_panel_mm"]["thickness"]),
                                                "hole_diameter_mm": float(hole["diameter_mm"]),
                                                "hole_depth_mm": float(hole["depth_mm"]),
                                                "hole_axis_local": local_axis,
                                                "hole_direction_sign": int(direction[local_axis]),
                                                "hole_u_mm": float(hole["local_entry_mm"]["u"]),
                                                "hole_v_mm": float(hole["local_entry_mm"]["v"])}})
    else:
        blockers.append({"code": "JOINERY_NOT_REVIEWED", "message": "A complete reviewed joinery plan is required to establish the drilling feature inventory."})
    if joinery_model and joinery_model["status"] == "NOMINAL_CONNECTIONS_COMPLETE":
        if "tolerance_plan" not in product_ir or "fit_model" not in product_ir:
            fit_status = "INCOMPLETE"
            blockers.append({"code": "FIT_TOLERANCE_NOT_REVIEWED",
                             "message": "Drilled process planning requires a reviewed tolerance plan and reconstructed fit model."})
        else:
            fit = build_fit_model(geometry, product_ir["joinery_plan"], joinery_model, product_ir["tolerance_plan"])
            fit_plan = fit.pop("plan")
            require(fit_plan == product_ir["tolerance_plan"] and fit == product_ir["fit_model"],
                    "reviewed fit model differs from reconstruction")
            fit_status = fit["status"]
            if fit_status != "PASS":
                blockers.append({"code": "DECLARED_FIT_NOT_PASSING", "message": "Declared fit status is " + fit_status})
    # Reconstruct the multi-stock guillotine plan from reviewed blanks; never trust supplied utilization.
    cutting = data["cutting_plan"]
    exact(cutting, ("stock_options", "sheets_json", "currency_code"), "integrated cutting plan")
    require(isinstance(cutting["currency_code"], str) and re.fullmatch(r"[A-Z]{3}", cutting["currency_code"]),
            "cutting plan currency must be an uppercase three-letter code")
    cut_options, cut_sources = normalize_cut_stock_options(cutting["stock_options"], material_by_code)
    cut_pieces = []
    panel_feature_map = {x["part_id"]: x for x in features if x["kind"] == "PANEL_CUT"}
    for part in parts:
        pid = part["id"]
        feature = panel_feature_map[pid]
        d = feature["dimensions"]
        cut_pieces.append({"id": pid, "u_mm": d["u_mm"], "v_mm": d["v_mm"],
                           "thickness_mm": d["thickness_mm"], "material_id": material["panels"][pid]["code"],
                           "allow_rotate": False, "grain_axis": d["grain_axis"]})
    require(isinstance(cutting["sheets_json"], str) and 0 < len(cutting["sheets_json"]) <= 768 * 1024,
            "integrated cutting sheet tree JSON outside size limit")
    cutting_sheets = json.loads(cutting["sheets_json"], object_pairs_hook=unique)
    require(isinstance(cutting_sheets, list), "integrated cutting sheets must be a JSON array")
    cut_verified = verify_nesting({"stock_options": cut_options, "pieces": cut_pieces,
                                   "sheets": cutting_sheets, "currency_code": cutting["currency_code"]})
    placement_map = cut_verified["report"]["piece_placements"]
    require(set(placement_map) == part_ids, "cutting plan does not cover the reviewed panel inventory")
    for pid, placement in placement_map.items():
        sid = panel_sources[pid]["stock_id"]
        require(placement["stock_id"] == sid and not placement["rotated"],
                "cutting stock/orientation differs from reviewed panel process specification: " + pid)
        cut_stock = cut_options[sid]["stock"]; process_stock = stocks[sid]
        require(abs(cut_stock["u_mm"]-process_stock["u_mm"]) <= 1e-7 and
                abs(cut_stock["v_mm"]-process_stock["v_mm"]) <= 1e-7 and
                abs(cut_stock["kerf_mm"]-process_stock["kerf_mm"]) <= 1e-7 and
                cut_options[sid]["grain_axis"] == process_stock["grain_axis"],
                "cutting stock dimensions/kerf/grain differ from machine process stock profile: " + sid)
    fixture_plan = data["fixture_plan"]
    exact(fixture_plan, ("sheet_fixtures", "panel_fixtures"), "fixture plan")
    sheet_fixture_rows = []
    for row in fixture_plan["sheet_fixtures"]:
        exact(row, ("sheet_id", "stock_id", "fixtures"), "sheet fixture declaration")
        stock_option = cut_options.get(row["stock_id"])
        require(stock_option is not None, "fixture references unknown stock option")
        sheet_fixture_rows.append({"sheet_id": str(row["sheet_id"]), "stock_id": row["stock_id"],
                                   "stock_u_mm": stock_option["stock"]["u_mm"],
                                   "stock_v_mm": stock_option["stock"]["v_mm"], "fixtures": row["fixtures"]})
    panel_fixture_rows = fixture_plan["panel_fixtures"]
    fixture_features = []
    for feature in features:
        d = feature["dimensions"]
        fixture_features.append({"feature_id": feature["feature_id"], "kind": feature["kind"],
                                  "part_id": feature["part_id"],
                                  "panel_u_mm": d.get("panel_u_mm", next(p for p in parts if p["id"] == feature["part_id"])["finished_panel_mm"]["u"]),
                                  "panel_v_mm": d.get("panel_v_mm", next(p for p in parts if p["id"] == feature["part_id"])["finished_panel_mm"]["v"]),
                                  "hole_u_mm": d.get("hole_u_mm", 0), "hole_v_mm": d.get("hole_v_mm", 0),
                                  "hole_diameter_mm": d.get("hole_diameter_mm", 0),
                                  "band_thickness_mm": d.get("band_thickness_mm", 0)})
    fixture_math_input = {"cutting_plan": {"cut_sequence": cut_verified["cut_sequence"],
                                           "piece_placements": list(placement_map.values()),
                                           "stock_options": cut_options},
                          "panel_features": fixture_features, "sheet_fixtures": sheet_fixture_rows,
                          "panel_fixtures": panel_fixture_rows}
    fixture_result = execute_standard(FIXTURE_ACCESS, fixture_math_input)
    require(fixture_result.get("route") == "result", "registered fixture access checker blocked")
    fixture_report = fixture_result["result"]
    if fixture_report["status"] != "PASS":
        blockers.extend({"code": issue["code"], "message": issue.get("message", issue["code"]),
                         "feature_id": issue.get("feature_id"), "fixture_id": issue.get("fixture_id")}
                        for issue in fixture_report["issues"])
    machines = _machine_profiles(data["machine_profiles"])
    machine_map = {m["machine_id"]: m for m in machines}
    tools = _tools(data["tools"], machine_map)
    setups = _setups(data["setups"], machine_map, part_ids)
    operations, operation_sources = _operations(data["operations"])
    normalized = {"machines": machines, "tools": tools, "setups": setups, "features": features, "operations": operations}
    checked = execute_standard(ALGORITHM, normalized)
    require(checked.get("route") == "result", "registered manufacturing process checker blocked")
    route = checked["result"]
    blockers.extend({"code": issue["code"], "message": issue.get("message", issue["code"]),
                     "operation_id": issue.get("operation_id"), "feature_id": issue.get("feature_id")}
                    for issue in route["issues"] if issue["status"] == "INCOMPLETE")
    status = "FAIL" if route["status"] == "FAIL" or fit_status == "FAIL" or fixture_report["status"] == "FAIL" else "INCOMPLETE" if blockers or route["status"] == "INCOMPLETE" or fixture_report["status"] == "INCOMPLETE" else "PASS"
    review_status = "FAIL" if fit_status == "FAIL" else "INCOMPLETE" if fit_status in ("INCOMPLETE", "NOT_REVIEWED") else "PASS"
    checks = [
        {"id": "external_digest", "status": "PASS", "method": "SHA256 and current revision binding", "scope": "Artifact identity only."},
        {"id": "reviewed_material_joinery_fit", "status": review_status,
         "method": "Product IR material, nominal joinery and declared fit reconstruction",
         "scope": "Reviewed nominal digital model; source applicability is retained, not independently authenticated."},
        {"id": "required_process_feature_coverage", "status": route["status"],
         "method": "One declared process operation per derived panel blank, banded edge and reviewed dowel hole",
         "scope": "Supported cabinet feature subset only."},
        {"id": "machine_tool_setup_constraints", "status": route["status"],
         "method": "Declared machine limits, tool limits, setup datum/workholding and operation precedence",
         "scope": "Profile declarations only; no live probe, calibration verification or machine control."},
        {"id": "fixture_access_exclusion", "status": fixture_report["status"], "method": "2D clamp/support footprints against verified cut corridors, panel blanks and nominal drill access circles",
         "scope": "Axis-aligned planar exclusion only; 3D collision, holding force, edge-bander restraint and operator safety remain NOT_RUN."},
        {"id": "cam_postprocessor_validation", "status": "NOT_RUN", "method": "No CAM/postprocessor adapter",
         "scope": "No executable machine toolpath or G-code."},
        {"id": "finishing_process", "status": "INCOMPLETE" if material["categories"]["finish"]["state"] == "DECLARED" else "PASS",
         "method": "Current route supports panel cutting, edge-banding and dowel drilling only",
         "scope": "Declared surface finishing operations are not modeled."},
        {"id": "machine_execution_and_safety", "status": "NOT_RUN", "method": "Machine execution is disabled",
         "scope": "No equipment connection, operation, interlock, guarding or operator safety validation."}
    ]
    report = {"schema_version": "i2p-manufacturing-process/1.0", "scenario_status": status,
              "revision_sha256": revision, "source_sha256": source_sha256, "size_bytes": len(raw),
              "material_inventory_status": inventory_status(material), "declared_fit_status": fit_status,
              "panel_count": len(parts), "feature_count": len(features), "stock_sources": stock_sources,
              "panel_process_sources": panel_sources, "operation_sources": operation_sources,
              "machine_profiles": machines, "tools": tools, "setups": setups,
              "algorithm": {"id": ALGORITHM, "version": lookup(ALGORITHM)["version"]},
              "tool_count": len(tools), "setup_count": len(setups), "process_route": route,
              "cutting_plan": {"report": cut_verified["report"], "cut_sequence": cut_verified["cut_sequence"],
                               "piece_placements": placement_map, "candidate_remnants": cut_verified["candidate_remnants"],
                               "source_locators": cut_sources},
              "fixture_access": fixture_report,
              "blockers": blockers, "provenance": provenance,
              "provenance_authority": "HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED",
              "checks": checks,
              "warnings": ["Machine profile and tool declarations are not independently authenticated or live-probed.",
                           "3D fixture collision, holding-force capacity, edge-bander workholding, guarding, operator reach, cycle time, CAM/postprocessor and machine execution are NOT_RUN.",
                           "Only panel cutting, declared edge-banding and reviewed cylindrical dowel drilling are modeled; finishing and other machining remain outside this route.",
                           "A PASS is a conditional digital process-route and declared capability-envelope check, not permission to manufacture."],
              "scope": SCOPE, "authority": "ENGINEERING_DRAFT", "production_release": "NONE"}
    return report
