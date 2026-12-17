"""Desktop project vocabulary and value constraints. No runtime or provider imports."""
import math
import re

from library import require

STOCK = ("stock", "cutting", "rates", "remnants")
AXES = {"width_mm":"x", "depth_mm":"y", "height_mm":"z"}
DIMS = ("width", "height", "depth")
UNITS = {k+"_mm": "mm" for k in (*DIMS, "thickness", "band", "back", "deflection_limit")}
UNITS.update({k+"_limit_mm": "mm" for k in DIMS})
UNITS.update(interior_supports="count",dividers="count", sides="count", top="flag", bottom="flag", load_N="N", payload_N="N",
             material="description", outside="finish", inside="finish", future="note", holes="features", members="panels", pin_fit="joint_spec", construction="feature",purpose="use")
UNITS.update(drawing_tolerances="mm_pm",finishes="surface",joint_service="per_position",joint_rules="overrides", movements="motion", slots="features", front="hinged_overlay",
             divider_mount="mount",installation="scenario",inspection_limits="mm_pm")
UNITS["workshop"] = "sourced_setup"
UNITS.update(design_constraints="requirements",stability="assembly_case",floor_contacts_mm="XY_mm")
UNITS["part_sizes"] = "mm_by_part"
UNITS.update(dict.fromkeys(STOCK,"planning"))
LIMITS = {k: (1, 10000) for k in UNITS if k.endswith("_mm")}
LIMITS.update(thickness_mm=(1, 150), back_mm=(0, 150), band_mm=(0, 20),
              load_N=(0.000001, 1e7), payload_N=(0.000001,1e7), deflection_limit_mm=(0.001, 1000))


OBSERVATIONS = set(UNITS) - set(STOCK) - {
    "workshop", "design_constraints", "stability", "floor_contacts_mm", "interior_supports",
    "part_sizes", "inspection_limits", "installation", "drawing_tolerances", "finishes",
    "holes", "slots", "joint_rules", "joint_service", "movements", "load_N", "payload_N",
    "deflection_limit_mm", "pin_fit",
}


def fields(value, required, optional, label):
    require(isinstance(value, dict) and set(required) <= value.keys() <= set(required) | set(optional),
            "Unexpected or missing fields in " + label)


def exact(value, keys, label="algorithm inputs"):
    require(isinstance(value, dict) and set(value) == set(keys), label + ": fields must match contract")
    return value


def name_text(value, label, limit):
    # Keep the historic UTF-16 code-unit limit used by the MCP boundary.
    require(isinstance(value, str) and value and value == value.strip() and value.isprintable()
            and len(value.encode("utf-16-le")) <= 2 * limit, "Invalid " + label)


def finite(value, label="number", low=-math.inf, high=math.inf):
    require(type(value) in (int, float), label + ": finite number required")
    try:
        number = float(value)
    except OverflowError:
        raise ValueError(label + ": finite number required") from None
    require(math.isfinite(number) and low <= number <= high, label + ": out of numeric domain")
    return number


def integer(value, label, low, high):
    number = finite(value, label, low, high)
    require(number.is_integer(), label + ": invalid count")
    return int(number)


def vector(value, size, label, low=-math.inf, high=math.inf):
    require(isinstance(value, list) and len(value) == size, label + ": invalid numeric array")
    return [finite(v, label, low, high) for v in value]


def identifier(value):
    require(isinstance(value, str) and re.fullmatch("[A-Za-z][A-Za-z0-9_]{0,39}", value)
            and value not in ("origin", "structure_assembly", "constructor", "prototype"), "Invalid component ID")
    return value


def scalar_or_feature(key, value):
    if key in LIMITS:
        return finite(value, key, *LIMITS[key])
    if key in ("top", "bottom"):
        require(isinstance(value, bool), "Expected a flag")
    elif key in ("dividers", "sides", "interior_supports"):
        return integer(value, key, 0, 10 if key == "dividers" else 2)
    elif key == "front":
        require(value in ("LEFT", "RIGHT", "NONE"), "Expected LEFT, RIGHT or NONE")
    elif key == "divider_mount":
        require(value in ("FIXED", "REMOVABLE"), "Expected FIXED or REMOVABLE")
    elif key == "construction":
        require(value in ("spans", "sheet"), "Expected spans or sheet")
    elif key == "pin_fit":
        fields(value, ("source","hole_mm","pin_mm","hole_pm_mm","pin_pm_mm","clearance_mm"), (), "pin limits")
        name_text(value["source"], "fit source", 240)
        for k in ("hole_mm","pin_mm","hole_pm_mm","pin_pm_mm"):
            finite(value[k],k,0,1000)
        limits = value["clearance_mm"]
        require(isinstance(limits,list) and len(limits)==2 and
                finite(limits[0]) <= finite(limits[1]), "Invalid fit limits")
    elif key == "holes":
        require(isinstance(value, list) and len(value) <= 64, "Expected up to 64 hole declarations")
        ids = set()
        for h in value:
            fields(h, ("id", "part", "u_mm", "v_mm", "diameter_mm", "depth_mm", "source"), (), "bore")
            for name in ("id", "part"):
                require(isinstance(h[name], str) and re.fullmatch("[A-Za-z][A-Za-z0-9_]{0,38}", h[name]),
                        "Invalid part or feature identifier")
            require(h["id"] not in ids, "Duplicate bore ID")
            ids.add(h["id"])
            name_text(h["source"], "hole source", 240)
            for name in ("u_mm", "v_mm", "diameter_mm", "depth_mm"):
                finite(h[name], name, 0 if name in ("u_mm", "v_mm") else 1e-6, 10000)
    else:
        name_text(value, key, 180)
    return value


def millimetres(value):
    from decimal import Decimal
    require(isinstance(value,str) and re.fullmatch(r"-?[0-9]{1,12}(?:[.][0-9]{1,24})?",value),
            "bounded decimal millimetre string required")
    result = Decimal(value)
    require(abs(result)<=10**9, "dimension outside linear chain range")
    return result
