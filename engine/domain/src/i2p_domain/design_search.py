"""Bounded proposal edits. Never address arbitrary JSON paths or change acceptance criteria."""
from copy import deepcopy
from itertools import product
from math import prod

from i2p_math.contracts import finite, integer, require
from i2p_math.geometry.soft_surface import grid
from i2p_math.optimization import criteria
from .discovery import _fields, _items, _name

CORE = ("core_x_mm", "core_y_mm", "core_z_mm")
SHAPE = ("relief_scale", "crown_mm")
REDUCTIONS = ("warp_reduction", "weft_reduction")
DISCRETE = ("modules", "strips")
PEAKS = ("warp_extension", "weft_extension", "excess", "shear_deg")


def wire(value):
    # Portable clients re-encode whole JSON numbers without a decimal point.
    return int(value) if isinstance(value, float) and value.is_integer() else value


def binding(request, field, key):
    if field == "parameter_mm":
        item = request.get("proposal", {}).get("parameters", {}).get(key)
        require(isinstance(item, dict) and item.get("basis") == "DESIGN_PROPOSAL",
                "Only named DESIGN_PROPOSAL dimensions may vary")
        return item, "value_mm"
    if field in CORE or field == "radius_mm":
        parts = request["kit"]["sections"] if "kit" in request else request.get("recipe", {}).get("components", {})
        require(key in parts, "Unknown section")
        if field == "radius_mm":
            return parts[key]["profile"], field
        return parts[key]["core_mm"], CORE.index(field)
    if field == "modules":
        return request["kit"], field
    if field in REDUCTIONS:
        return request["study"]["cover"]["reduction"], REDUCTIONS.index(field)
    if field == "strips":
        return request["study"]["cover"], field
    raise ValueError("Unsupported design variable")


def metric_names(request):
    metrics = {"changes", "width_mm", "depth_mm", "height_mm", "solids"}
    if "study" in request:
        metrics.update((*PEAKS, "blank_area_mm2", "relief_change_mm", "free_min_mm", "free_max_mm"))
    if "design" in request:
        metrics.add("cells")
    return metrics


def controls(request):
    """Describe actual inputs without proposing ranges or interpreting evidence."""
    options, locked = [], []
    for key, item in request.get("proposal", {}).get("parameters", {}).items():
        if item["basis"] == "DESIGN_PROPOSAL":
            options.append(dict(field="parameter_mm", key=key, current=item["value_mm"]))
        else:
            locked.append(key)
    if "kit" in request:
        kit = request["kit"]
        sections = kit.get("sections", {})
        if "modules" in kit:
            options.append(dict(field="modules", current=kit["modules"]))
    else:
        sections = request.get("recipe", {}).get("components", {})
    for key, section in sections.items():
        for axis, value in zip(CORE, section["core_mm"]):
            options.append(dict(field=axis, key=key, current=value))
        if "radius_mm" in section["profile"]:
            options.append(dict(field="radius_mm", key=key, current=section["profile"]["radius_mm"]))
    if "study" in request:
        cover = request["study"]["cover"]
        for name, value in zip(REDUCTIONS, cover["reduction"]):
            options.append(dict(field=name, current=value))
        options.extend([dict(field="strips", current=cover["strips"]), dict(field="relief_scale", current=1),
                        dict(field="crown_mm", current=0)])
    return dict(variables=options, locked_parameters=locked, metrics=sorted(metric_names(request)),
                variable_metrics="v0 through v5 refer to the variables in the submitted order.",
                max_grid=96, max_refinements=3)


def variables(request, search):
    _fields(search, ("source", "variables", "bounds", "objectives"), ("refinements",), "search")
    _name(search["source"], "search rationale", 240)
    rounds = integer(search.get("refinements", 0), "refinements", 0, 3)
    rows, axes, original, seen = _items(search["variables"], 6, "variables"), [], [], set()
    require(rows, "Declare at least one adjustable variable")
    for row in rows:
        _fields(row, ("field", "values"), ("key",), "variable")
        field = _name(row["field"], "variable")
        require(("key" in row) == (field in (*CORE, "radius_mm", "parameter_mm")), "Unexpected or missing key")
        key = _name(row["key"], "variable key") if "key" in row else None
        require((field, key) not in seen, "Duplicate variable")
        seen.add((field, key))
        try:
            if field in SHAPE:
                grid(request["study"]["relief_mm"], "relief_mm", -10000, 10000)
                start = 1 if field == "relief_scale" else 0
            else:
                parent, index = binding(request, field, key)
                start = parent[index]
        except (KeyError, TypeError, IndexError):
            raise ValueError("Missing design input for "+field) from None
        values = _items(row["values"], 16, "candidate values")
        require(values, "Empty design variable")
        axis = []
        for value in [start, *values]:
            finite(value, field, -10000 if field == "crown_mm" else 0, 100000)
            if field in DISCRETE:
                integer(value, field, 1, 15 if field == "modules" else 8)
            if field in REDUCTIONS:
                finite(value, field, 0, 0.5)
            if value not in axis:
                axis.append(wire(value))
        axes.append(axis)
        original.append(axis[0])
    require(prod(map(len, axes)) <= 96, "At most 96 grid combinations including original values")
    limits, priorities = criteria(search["bounds"], search["objectives"])
    metrics = metric_names(request) | {"v"+str(i) for i in range(len(rows))}
    require((limits.keys() | priorities.keys()) <= metrics, "Unknown or unavailable design metric")
    return tuple(original), product(*axes), rounds


def edit(request, rows, point):
    result = deepcopy(request)
    shape = {}
    for row, value in zip(rows, point):
        field = row["field"]
        if field in SHAPE:
            shape[field] = value
        else:
            parent, index = binding(result, field, row.get("key"))
            parent[index] = value
    if shape:
        scale, crown = shape.get("relief_scale", 1), shape.get("crown_mm", 0)
        result["study"]["relief_mm"] = [
            [wire(z*scale+(crown if i in (1, 2) and j in (1, 2) else 0)) for i, z in enumerate(row)]
            for j, row in enumerate(request["study"]["relief_mm"])]
    return result


def neighbors(rows, points, winner):
    """Bisect the nearest tested interval on either side of each continuous coordinate."""
    for i, row in enumerate(rows):
        if row["field"] in DISCRETE:
            continue
        values = {p[i] for p in points if p[:i]+p[i+1:] == winner[:i]+winner[i+1:]}
        current = winner[i]
        for other in (max((x for x in values if x < current), default=None),
                      min((x for x in values if x > current), default=None)):
            if other is not None:
                mid = wire((current+other)/2)
                if mid not in values:
                    yield winner[:i]+(mid,)+winner[i+1:]


def measure(plan, observed, request, candidate, point, original):
    body = plan["assembly"] if "assembly" in plan else plan["draft"]
    size = body["envelope_mm"]
    solids = body["solid_count"] if "assembly" in plan else len(body["parts"])
    metrics = dict(width_mm=size["x"], depth_mm=size["y"], height_mm=size["z"], solids=solids,
                   changes=sum(x != y for x, y in zip(point, original)))
    metrics.update(("v"+str(i), x) for i, x in enumerate(point))
    if "zones" in plan:
        metrics["cells"] = plan["zones"]["nominal_cells"]
    if "surface" in observed:
        pattern = observed["surface"]["pattern"]
        free = observed["surface"]["surface"]["free"]
        peaks = [state["peaks"] for part in pattern["strips"] for state in part["checks"].values()]
        metrics.update({key: max(p[key] for p in peaks) for key in PEAKS})
        old, new = [data["study"]["relief_mm"] for data in (request, candidate)]
        metrics.update(blank_area_mm2=pattern["total_blank_area_mm2"], free_min_mm=free["sampled_min_mm"],
                       free_max_mm=free["sampled_max_mm"],
                       relief_change_mm=max(abs(x-y) for a, b in zip(old, new) for x, y in zip(a, b)))
    return metrics
