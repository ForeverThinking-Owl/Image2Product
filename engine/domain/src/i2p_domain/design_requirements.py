"""Structured user intent, explicit metric bindings and traceable conflicts."""
from decimal import Decimal

from i2p_math.contracts import finite, integer, require
from i2p_math.optimization import identifier
from .design import fingerprint
from .design_search import CORE, DISCRETE, REDUCTIONS, wire
from .discovery import _fields, _items, _name

VERSION = "i2p-design-requirements/1.0"
BASE = dict(ok=True, schema_version=VERSION, authority="CONCEPT_ONLY", manufacturing_status="HOLD",
            machine_execution="DISABLED", production_release="NONE", next_call=None)
TOPICS = {
    "space": (["width_mm", "depth_mm", "height_mm"], "Confirm the usable envelope and required clearances."),
    "comfort": (["free_min_mm", "free_max_mm"], "Confirm ergonomic criteria and response data. Thickness alone cannot establish comfort."),
    "material": (["blank_area_mm2", "solid_volume_mm3"], "Choose a material scope. A nominal volume or strip area is not cost or waste."),
    "transport": ([], "Obtain the route, disassembly plan, largest packed module and handling limits."),
    "capacity": ([], "Specify the functional count and verify usable dimensions and load limits separately."),
    "motion": (["minimum_equal_wall_distance_for_path_mm"], "Specify travel, obstacles and placement for the supported path."),
    "appearance": ([], "Review appearance against references with the user."),
    "other": ([], "Identify an applicable verification method and its inputs."),
}
# Suggested evidence tasks are advisory. Only explicit numerical children enter ranking.
TASKS = {
    "space": ("overall envelope", "installed clearance", "access in the operating position"),
    "comfort": ("seating or sleeping dimensions", "material response under load", "user trial"),
    "material": ("material inventory", "nominal quantity", "allowances and cutting yield"),
    "transport": ("packed module envelopes", "door and lift clearances", "handling mass"),
    "capacity": ("number of usable places", "usable dimensions per place", "support and load verification"),
    "motion": ("permitted travel", "continuous swept clearance", "hardware limits"),
    "appearance": ("form and proportions", "finish and colour", "visual review"),
    "other": ("verification method", "acceptance evidence"),
}
SCALES = {"mm": {"mm": 1, "cm": 10, "m": 1000}, "mm2": {"mm2": 1, "cm2": 100, "m2": 1000000},
          "mm3": {"mm3": 1, "cm3": 1000, "m3": 1000000000}, "count": {"count": 1},
          "ratio": {"ratio": 1, "%": "0.01"}, "deg": {"deg": 1}}
KEYED = (*CORE, "radius_mm", "parameter_mm")
FIELDS = (*KEYED, *DISCRETE, *REDUCTIONS, "relief_scale", "crown_mm")
COMMON = ("id", "text", "source", "state", "kind")
NUMERIC = ("metric", "unit")


def unit(metric):
    if metric in KEYED or metric.endswith("_mm"):
        return "mm"
    if metric.endswith("_mm2"):
        return "mm2"
    if metric.endswith("_mm3"):
        return "mm3"
    if metric.endswith("_deg"):
        return "deg"
    if metric in ("warp_extension", "weft_extension", "excess", *REDUCTIONS, "relief_scale"):
        return "ratio"
    return "count"


def convert(value, supplied, canonical):
    finite(value, "Requirement", -1e15, 1e15)
    require(isinstance(supplied, str) and supplied in SCALES[canonical], "Expected units compatible with "+canonical)
    number = Decimal(str(value)) * Decimal(SCALES[canonical][supplied])
    require(abs(number) <= 2**53-1 and Decimal(str(float(number))) == number,
            "Supply a representable value in canonical units")
    if canonical == "count":
        return integer(float(number), "count", 0, 2**53-1)
    return wire(float(number))


def control(row):
    field = row["field"]
    require(field in FIELDS and ("key" in row) == (field in KEYED), "Unknown control or missing/unexpected key")
    return field, _name(row["key"], "control key") if "key" in row else None


def normalize(item):
    _fields(item, COMMON, ("parent", "topic", *NUMERIC, "min", "max", "parts", "direction",
                           "priority", "field", "key", "value"), "requirement")
    identifier(item["id"])
    for key, size in (("text", 500), ("source", 240)):
        _name(item[key], key, size)
    require(item["state"] in ("CONFIRMED", "PROPOSED"), "Supply the actual confirmation state")
    kind = item["kind"]
    if kind in ("goal", "preference", "unknown"):
        _fields(item, COMMON, ("parent", "topic"), kind)
        topic = _name(item.get("topic", "other"), "topic")
        require(topic in TOPICS, "Unknown topic")
        metrics, question = TOPICS[topic]
        return dict(item, suggested_metrics=metrics, review=question)
    require(kind in ("bound", "fixed", "objective"), "Unknown requirement kind")
    metric = identifier(item.get("metric"))
    extras = ["parent"]
    if metric == "control":
        require("field" in item, "Name the design control")
        field, _ = control(item)
        canonical = unit(field)
        extras.extend(("field", "key"))
    else:
        require(not (metric.startswith("v") and metric[1:].isdigit()), "Use a named control instead of a positional axis")
        canonical = unit(metric)
    if kind == "objective":
        _fields(item, (*COMMON, *NUMERIC, "priority", "direction"), extras, kind)
        integer(item["priority"], "priority", 1, 8)
        require(item["direction"] in ("min", "max"), "Expected min or max")
        require(item["unit"] == canonical, "Use canonical objective unit "+canonical)
        return dict(item)
    if kind == "fixed":
        _fields(item, (*COMMON, *NUMERIC, "value"), extras, kind)
        value = convert(item["value"], item["unit"], canonical)
        return dict(item, unit=canonical, min=value, max=value, value=value)
    _fields(item, (*COMMON, *NUMERIC), (*extras, "min", "max", "parts"), kind)
    require("min" in item or "max" in item or "parts" in item, "Missing bound")
    require(isinstance(item["unit"], str) and item["unit"] in SCALES[canonical], "Incompatible bound unit")
    row = dict(item, unit=canonical)
    for side in ("min", "max"):
        if side in row:
            row[side] = convert(row[side], item["unit"], canonical)
    if "parts" in item:
        # A declared serial span is a necessary lower bound, not a layout proof.
        parts = _items(item["parts"], 24, "span terms")
        require(parts and metric in ("width_mm", "depth_mm", "height_mm"), "Expected an overall linear span")
        total = Decimal(0)
        for term in parts:
            _fields(term, ("label", "count", "minimum", "unit"), (), "span term")
            _name(term["label"], "span label")
            size = convert(term["minimum"], term["unit"], "mm")
            require(size > 0, "Expected positive minimum span")
            total += Decimal(str(size))*integer(term["count"], "multiplicity", 1, 1000)
        require(total <= 1e15 and Decimal(str(float(total))) == total, "Span exceeds numeric precision")
        row["span_min_mm"] = wire(float(total))
        row["min"] = max(row.get("min", 0), row["span_min_mm"])
    return row


def index(items):
    require(_items(items, 48, "requirements"), "Supply at least one requirement")
    rows = {}
    for item in items:
        row = normalize(item)
        key = row["id"]
        require(key not in rows, "Duplicate requirement ID")
        if row["kind"] in ("bound", "fixed"):
            row["declared"] = {k: item[k] for k in ("unit", "value", "min", "max") if k in item}
        rows[key] = row
    for key, row in rows.items():
        seen = {key}
        while "parent" in row:
            parent = identifier(row["parent"])
            require(parent in rows and parent not in seen and rows[parent]["kind"] == "goal",
                    "Expected an acyclic parent goal")
            seen.add(parent)
            row = rows[parent]
    return rows


def requirements(request, source=None):
    _fields(request, ("target_id", "requirements"), ("previous",), "design requirements")
    target = _name(request["target_id"], "target")
    items = request["requirements"]
    rows = index(items)
    identity = dict(version=VERSION, target=target, source=source, requirements=items)
    result = dict(BASE, target_id=target, requirements_sha256=fingerprint(identity), normalized=list(rows.values()),
                  conflicts=[], unresolved=[], pending=[], breakdown={}, bounds=[], objectives=[])
    limits, priorities, directions = {}, {}, {}
    for key, row in rows.items():
        kind = row["kind"]
        if row["state"] == "PROPOSED":
            result["pending"].append(key)
        if kind in ("goal", "preference", "unknown"):
            children = [k for k, r in rows.items() if r.get("parent") == key]
            result["breakdown"][key] = dict(children=children, proposed_metrics=row["suggested_metrics"],
                                              evidence_tasks=list(TASKS[row.get("topic", "other")]),
                                              needs_review=row["review"])
            result["unresolved"].append(key)
            continue
        name = row["metric"]
        ref = dict(metric=name)
        if name == "control":
            field, label = control(row)
            ref.update(field=field)
            if label is not None:
                ref["key"] = label
        token = tuple(ref.items())
        if kind == "objective":
            priority = row["priority"]
            if priority in priorities or token in directions:
                related = (priorities.get(priority), directions.get(token), key)
                result["conflicts"].append(dict(code="AMBIGUOUS_PRIORITY_OR_METRIC",
                                                ids=list(dict.fromkeys(v for v in related if v))))
            priorities[priority] = directions[token] = key
            result["objectives"].append(dict(ref, priority=priority, direction=row["direction"], ids=[key]))
        else:
            bound = limits.setdefault(token, dict(ref, ids=[]))
            bound["ids"].append(key)
            for side, combine in (("min", max), ("max", min)):
                if side in row:
                    bound[side] = combine(bound.get(side, row[side]), row[side])
    for bound in limits.values():
        if "min" in bound and "max" in bound and bound["min"] > bound["max"]:
            result["conflicts"].append(dict(bound, code="EMPTY_INTERVAL",
                                            gap=wire(float(Decimal(str(bound["min"]))-Decimal(str(bound["max"]))))))
    result["bounds"] = list(limits.values())
    result["objectives"].sort(key=lambda item: item["priority"])
    if "previous" in request:
        old = index(request["previous"])
        changes = {k: [i for i in a if i not in b] for k, a, b in
                   (("added", rows, old), ("removed", old, rows))}
        changes["changed"] = [i for i in rows if i in old and rows[i] != old[i]]
        impacted = set(sum(changes.values(), []))
        for group in (old, rows):
            for key in list(impacted):
                while key in group and "parent" in group[key]:
                    key = group[key]["parent"]
                    impacted.add(key)
        for group in (old, rows):
            for key in group:
                node = key
                while "parent" in group[node]:
                    node = group[node]["parent"]
                    if node in impacted:
                        impacted.add(key)
        metrics = sorted({item["metric"] for group in (old, rows) for key, item in group.items()
                          if key in impacted and "metric" in item})
        result["impact"] = dict(changes, affected=sorted(impacted), affected_metrics=metrics,
                                replan=request["previous"] != items,
                                invalidated=["strategy", "ranking", "selection"] if request["previous"] != items else [])
    if result["conflicts"]:
        result["status"] = "CONFLICT"
    elif any(r["kind"] == "unknown" for r in rows.values()):
        result["status"] = "NEED_INPUTS"
    elif result["pending"]:
        result["status"] = "REVIEW_REQUIREMENTS"
    elif not priorities:
        result["status"] = "NEED_OBJECTIVE"
    else:
        result["status"] = "READY_WITH_GAPS" if result["unresolved"] else "READY"
    return result
