"""Explicit, persistent requirements for a panel study. No permissions inferred from text."""
from decimal import Decimal
from panel_contract import finite, require
from . import project_cost
from .discovery import _fields

KEY = "design_constraints"
LOCKS = {"width_mm","height_mm","depth_mm","material","thickness_mm","dividers","interior_supports","divider_mount"}
DEFAULTS = dict(interior_supports=0,divider_mount="FIXED")
OBJECTIVES = {"deflection","cost","net_yield","features","hardware","balanced"}


def validate(value):
    _fields(value,(),("locked","min_clear_width_mm","min_clear_height_mm","budget","objective"),KEY)
    require(value,"Supply constraints or use null to clear them")
    result = dict(value)
    if "locked" in value:
        items = value["locked"]
        require(isinstance(items,list) and len(items)<=len(LOCKS) and
                all(isinstance(k,str) and k in LOCKS for k in items),"Invalid locked fields")
        result["locked"] = sorted(set(items))
    for k in ("min_clear_width_mm","min_clear_height_mm"):
        if k in value:
            result[k] = finite(value[k],k,0.001,10000)
    if "budget" in value:
        b = value["budget"]
        _fields(b,("amount","currency"),(),"budget")
        project_cost.price(b["amount"])
        project_cost.currency(b["currency"])
    if "objective" in value:
        require(value["objective"] in OBJECTIVES,"Unknown design priority")
    return result


def preserve(previous,facts):
    old = previous.get(KEY,{}).get("value",{}).get("locked",[])
    new = facts.get(KEY,{}).get("value",{}).get("locked",[])
    for key in sorted(set(old)|set(new)):
        value = previous.get(key,{}).get("value",DEFAULTS.get(key))
        if previous and value is not None:
            require(facts.get(key,{}).get("value",DEFAULTS.get(key))==value,
                    "Locked field "+key+". Revise the lock separately before editing.")


def checks(ir):
    record = ir["facts"].get(KEY)
    if not record or ir["required"]:
        return
    req = record["value"]
    def row(metric,value,limit,unit,action):
        ceiling = metric=="budget"
        margin = None if value is None else (Decimal(limit)-Decimal(value) if ceiling else value-limit)
        return dict(area="cost" if ceiling else "geometry",target="project",metric=metric,value=value,
                    status="INCOMPLETE" if margin is None else "FAIL" if margin<0 else "WITHIN_ASSUMPTIONS",
                    unit=unit,operator="<=" if ceiling else ">=",limit=limit,source=record.get("sources",{}).get(metric,record["source"]),
                    margin=str(margin) if ceiling and margin is not None else margin,action=action,
                    missing=(["complete_prices_in_"+unit] if ceiling else ["supported_openings"]) if value is None else [])
    panel = "members" not in ir["facts"] and ir["facts"].get("sides",{}).get("value")==2
    if "min_clear_width_mm" in req:
        widths = [p["size_mm"]["x"] for p in ir["parts"].values() if p["role"] in ("divider","upper_span","lower_span")]
        yield row("min_clear_width_mm",min(widths,default=None) if panel else None,req["min_clear_width_mm"],"mm",
                  "Preserve usable width when selecting spans and upright count.")
    if "min_clear_height_mm" in req:
        gaps = ir.get("openings_mm")
        yield row("min_clear_height_mm",(min(gaps) if gaps else ir["clear_height_mm"]) if panel else None,req["min_clear_height_mm"],"mm",
                  "Review opening height and shelf spacing.")
    if "budget" in req:
        b,c = req["budget"],ir["materials"]["cost"]
        amount = c["total"] if c["currency"]==b["currency"] and not c["missing"] else None
        yield row("budget",amount,b["amount"],b["currency"],"Use a complete direct estimate in the specified currency.")
