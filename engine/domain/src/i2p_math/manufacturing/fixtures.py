"""Conservative 2D fixture/workholding exclusion checks for guillotine and panel features."""
import math
import re
from ..contracts import exact, require

ALGORITHM = "manufacturing.fixture_access_check"
MAX_SHEETS, MAX_FIXTURES, MAX_FEATURES = 12000, 2048, 2048
EPS = 1e-7
SCOPE = ("Axis-aligned rectangular clamp/support footprints on declared stock or panel-local datum planes; check against verified "
         "full-length guillotine kerf corridors and declared panel feature access circles. This is a 2D exclusion screen, not "
         "3D fixture collision, structural holding-force, vacuum, stability, operator-safety or machine qualification.")


def _id(value, label):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,119}", value),
            "invalid " + label)
    return value


def _n(value, label, positive=False):
    if isinstance(value, str):
        require(re.fullmatch(r"[0-9]{1,10}(?:\\.[0-9]{1,8})?", value) is not None,
                "invalid decimal string " + label)
        value = float(value)
    require(type(value) in (int, float) and math.isfinite(value) and value >= 0 and
            (not positive or value > 0) and value <= 1000000, "invalid " + label)
    return float(value)


def _rect(row, label):
    exact(row, ("u_min_mm", "u_max_mm", "v_min_mm", "v_max_mm"), label)
    u0, u1 = _n(row["u_min_mm"], label + ".u_min"), _n(row["u_max_mm"], label + ".u_max")
    v0, v1 = _n(row["v_min_mm"], label + ".v_min"), _n(row["v_max_mm"], label + ".v_max")
    require(u0 < u1 and v0 < v1, label + ": rectangle must have positive area")
    return (u0, u1, v0, v1)


def _overlap(a, b):
    return min(a[1], b[1]) - max(a[0], b[0]) > EPS and min(a[3], b[3]) - max(a[2], b[2]) > EPS


def _expanded(rect, clearance):
    return (rect[0] - clearance, rect[1] + clearance, rect[2] - clearance, rect[3] + clearance)


def _circle_rect(cx, cy, radius, rect):
    x = min(max(cx, rect[0]), rect[1])
    y = min(max(cy, rect[2]), rect[3])
    return (cx-x)*(cx-x) + (cy-y)*(cy-y) < radius*radius - EPS


def _inventory(rows, label, maximum, key="fixture_id"):
    require(isinstance(rows, list) and len(rows) <= maximum, label + " inventory outside limit")
    result = {}
    for row in rows:
        require(isinstance(row, dict), label + " row must be an object")
        ident = _id(row.get(key), label + " " + key)
        require(ident not in result, "duplicate fixture " + ident)
        result[ident] = row
    return result


def _fixtures(rows, sheet_u, sheet_v, label):
    fixtures = _inventory(rows, label, MAX_FIXTURES)
    normalized = []
    for ident, row in fixtures.items():
        exact(row, ("fixture_id", "kind", "footprint", "clearance_mm", "source_locator", "applicability"), label + " fixture")
        require(row["kind"] in ("CLAMP", "SUPPORT"), ident + ": kind must be CLAMP or SUPPORT")
        rect = _rect(row["footprint"], ident + ".footprint")
        clearance = _n(row["clearance_mm"], ident + ".clearance_mm")
        require(rect[0] >= -EPS and rect[2] >= -EPS and rect[1] <= sheet_u + EPS and rect[3] <= sheet_v + EPS,
                ident + ": fixture footprint outside declared sheet/panel")
        for key in ("source_locator", "applicability"):
            require(isinstance(row[key], str) and row[key].strip() and len(row[key]) <= 1000,
                    ident + ": source and applicability required")
        normalized.append({"fixture_id": ident, "kind": row["kind"], "rect": rect,
                           "clearance_mm": clearance, "source_locator": row["source_locator"],
                           "applicability": row["applicability"]})
    return normalized


def validate_inputs(inputs):
    exact(inputs, ("cutting_plan", "panel_features", "sheet_fixtures", "panel_fixtures"),
          "fixture access inputs")
    plan = inputs["cutting_plan"]
    exact(plan, ("cut_sequence", "piece_placements", "stock_options"), "verified cutting plan")
    options = _inventory(plan["stock_options"], "stock option", 12, "stock_id")
    sheets = _inventory(inputs["sheet_fixtures"], "sheet fixture", MAX_SHEETS, "sheet_id")
    require(isinstance(plan["cut_sequence"], list) and len(plan["cut_sequence"]) <= 8192 * 12,
            "cut sequence outside bound")
    require(isinstance(plan["piece_placements"], list) and len(plan["piece_placements"]) <= 512,
            "piece placement inventory outside bound")
    features = _inventory(inputs["panel_features"], "panel feature", MAX_FEATURES, "feature_id")
    panel_fixtures = _inventory(inputs["panel_fixtures"], "panel fixture group", 256, "part_id")
    sheet_fixture_map = {}
    for sid, row in sheets.items():
        exact(row, ("sheet_id", "stock_id", "stock_u_mm", "stock_v_mm", "fixtures"), "sheet fixture group")
        require(row["stock_id"] in options, sid + ": unknown stock option")
        u, v = _n(row["stock_u_mm"], sid + ".stock_u", True), _n(row["stock_v_mm"], sid + ".stock_v", True)
        stock = options[row["stock_id"]]
        require(abs(u - stock["stock"]["u_mm"]) <= EPS and abs(v - stock["stock"]["v_mm"]) <= EPS,
                sid + ": sheet dimensions differ from verified stock")
        sheet_fixture_map[sid] = _fixtures(row["fixtures"], u, v, sid)
        require(any(x["kind"] == "CLAMP" for x in sheet_fixture_map[sid]) and
                any(x["kind"] == "SUPPORT" for x in sheet_fixture_map[sid]),
                sid + ": at least one clamp and one support footprint must be declared")
    panel_fixture_map = {}
    for pid, row in panel_fixtures.items():
        exact(row, ("part_id", "panel_u_mm", "panel_v_mm", "fixtures"), "panel fixture group")
        require(pid == row["part_id"] and any(f["part_id"] == pid for f in features.values()), "panel fixture group does not match a panel feature")
        u, v = _n(row["panel_u_mm"], pid + ".panel_u", True), _n(row["panel_v_mm"], pid + ".panel_v", True)
        panel_fixture_map[pid] = _fixtures(row["fixtures"], u, v, pid)
        require(any(x["kind"] == "CLAMP" for x in panel_fixture_map[pid]) and
                any(x["kind"] == "SUPPORT" for x in panel_fixture_map[pid]),
                pid + ": at least one clamp and one support footprint must be declared")
    for fid, feature in features.items():
        exact(feature, ("feature_id", "kind", "part_id", "panel_u_mm", "panel_v_mm",
                        "hole_u_mm", "hole_v_mm", "hole_diameter_mm", "band_thickness_mm"), "panel feature")
        require(fid == feature["feature_id"] and feature["kind"] in ("PANEL_CUT", "EDGE_BAND", "DRILL_HOLE"),
                "invalid panel feature")
        _id(feature["part_id"], fid + ".part_id")
        for key in ("panel_u_mm", "panel_v_mm"):
            _n(feature[key], fid + "." + key, True)
        _n(feature["band_thickness_mm"], fid + ".band_thickness_mm")
        if feature["kind"] == "DRILL_HOLE":
            for key in ("hole_u_mm", "hole_v_mm", "hole_diameter_mm"):
                _n(feature[key], fid + "." + key, key == "hole_diameter_mm")
    return options, sheets, sheet_fixture_map, features, panel_fixture_map


def check_fixture_access(inputs):
    options, sheet_rows, sheet_fixtures, features, panel_fixtures = validate_inputs(inputs)
    issues = []
    checks = []
    cut_by_sheet = {}
    for cut in inputs["cutting_plan"]["cut_sequence"]:
        exact(cut, ("sequence_no", "sheet_id", "stock_id", "axis", "kerf_start_mm", "kerf_end_mm",
                    "span_start_mm", "span_end_mm", "parent_rectangle_mm"), "cut sequence row")
        require(cut["axis"] in ("U", "V") and type(cut["sequence_no"]) is int and cut["sequence_no"] >= 1,
                "invalid cut sequence")
        rect = cut["parent_rectangle_mm"]
        exact(rect, ("x_mm", "y_mm", "u_mm", "v_mm"), "cut parent rectangle")
        for k, v in rect.items():
            _n(v, "cut parent " + k)
        corridor = ((cut["kerf_start_mm"], cut["kerf_end_mm"], cut["span_start_mm"], cut["span_end_mm"])
                    if cut["axis"] == "U" else
                    (cut["span_start_mm"], cut["span_end_mm"], cut["kerf_start_mm"], cut["kerf_end_mm"]))
        require(corridor[0] < corridor[1] and corridor[2] < corridor[3], "invalid cut corridor")
        cut_by_sheet.setdefault(str(cut["sheet_id"]), []).append((cut, corridor))
    placement_ids = set()
    used_sheet_ids = {str(row["sheet_id"]) for row in inputs["cutting_plan"]["piece_placements"]}
    require(used_sheet_ids.issubset(set(sheet_rows)), "missing sheet fixture plan for one or more nested sheets")
    for placement in inputs["cutting_plan"]["piece_placements"]:
        exact(placement, ("piece_id", "sheet_id", "stock_id", "rotated", "x_mm", "y_mm", "u_mm", "v_mm"),
              "piece placement")
        pid = _id(placement["piece_id"], "piece_id")
        require(pid not in placement_ids, "duplicate piece placement")
        placement_ids.add(pid)
        require(type(placement["rotated"]) is bool and str(placement["sheet_id"]) in sheet_rows,
                pid + ": invalid sheet placement")
        for key in ("x_mm", "y_mm", "u_mm", "v_mm"):
            _n(placement[key], pid + "." + key, key in ("u_mm", "v_mm"))
        piece_rect = (placement["x_mm"], placement["x_mm"] + placement["u_mm"],
                      placement["y_mm"], placement["y_mm"] + placement["v_mm"])
        for fixture in sheet_fixtures.get(str(placement["sheet_id"]), []):
            if fixture["kind"] != "CLAMP":
                continue
            if _overlap(piece_rect, _expanded(fixture["rect"], fixture["clearance_mm"])):
                issues.append({"status": "FAIL", "code": "CLAMP_OVERLAPS_NESTED_PANEL",
                               "fixture_id": fixture["fixture_id"], "piece_id": pid,
                               "message": "Clamp footprint/clearance overlaps a nested panel blank."})
    for sid, cuts in cut_by_sheet.items():
        require(sid in sheet_rows, "cut sequence references an undeclared fixture sheet")
        for cut, corridor in cuts:
            for fixture in sheet_fixtures[sid]:
                if _overlap(corridor, _expanded(fixture["rect"], fixture["clearance_mm"])):
                    issues.append({"status": "FAIL", "code": "FIXTURE_BLOCKS_GUILLOTINE_CUT",
                                   "fixture_id": fixture["fixture_id"], "sheet_id": sid,
                                   "sequence_no": cut["sequence_no"],
                                   "message": "Fixture footprint intersects the saw kerf corridor or declared clearance."})
    for fid, feature in features.items():
        fixtures = panel_fixtures.get(feature["part_id"])
        if fixtures is None:
            issues.append({"status": "INCOMPLETE", "code": "PANEL_FIXTURE_PLAN_MISSING",
                           "feature_id": fid, "part_id": feature["part_id"],
                           "message": "No reviewed fixture plan for this drilled panel."})
            continue
        for fixture in fixtures:
            if feature["kind"] == "DRILL_HOLE" and _circle_rect(feature["hole_u_mm"], feature["hole_v_mm"],
                            feature["hole_diameter_mm"] / 2 + fixture["clearance_mm"], fixture["rect"]):
                issues.append({"status": "FAIL", "code": "FIXTURE_BLOCKS_DRILL_ACCESS",
                               "fixture_id": fixture["fixture_id"], "feature_id": fid,
                               "message": "Fixture footprint/clearance overlaps the nominal drill access circle."})
            elif feature["kind"] == "EDGE_BAND":
                edge = fid.rsplit(":", 1)[-1]
                u, v, t = feature["panel_u_mm"], feature["panel_v_mm"], feature["band_thickness_mm"]
                strip = {"uMin": (0, t, 0, v), "uMax": (u-t, u, 0, v),
                         "vMin": (0, u, 0, t), "vMax": (0, u, v-t, v)}.get(edge)
                require(strip is not None, "unknown edge-band feature suffix")
                if _overlap(strip, _expanded(fixture["rect"], fixture["clearance_mm"])):
                    issues.append({"status": "FAIL", "code": "FIXTURE_BLOCKS_EDGE_BANDING_ACCESS",
                                   "fixture_id": fixture["fixture_id"], "feature_id": fid,
                                   "message": "Fixture footprint/clearance overlaps the declared edge-band access strip."})
    for sid in sheet_rows:
        if sid not in sheet_fixture_map:
            issues.append({"status": "INCOMPLETE", "code": "SHEET_FIXTURE_PLAN_MISSING", "sheet_id": sid,
                           "message": "No clamp/support plan for this nested sheet."})
    for pid in {f["part_id"] for f in features.values()}:
        if pid not in panel_fixtures:
            issues.append({"status": "INCOMPLETE", "code": "PANEL_FIXTURE_PLAN_MISSING", "part_id": pid,
                           "message": "No clamp/support plan for this panel operation."})
    statuses = [x["status"] for x in issues]
    status = "FAIL" if "FAIL" in statuses else "INCOMPLETE" if "INCOMPLETE" in statuses else "PASS"
    return {"status": status, "checks": checks, "issues": issues,
            "sheet_fixture_count": len(sheet_fixtures), "panel_fixture_count": len(panel_fixtures),
            "cut_count": sum(len(x) for x in cut_by_sheet.values()), "placement_count": len(placement_ids),
            "scope": SCOPE, "three_dimensional_collision": "NOT_RUN", "holding_force_capacity": "NOT_RUN",
            "edge_bander_workholding": "NOT_RUN", "operator_safety": "NOT_RUN",
            "machine_execution": "DISABLED", "production_release": "NONE"}


def execute(inputs):
    return check_fixture_access(inputs)
