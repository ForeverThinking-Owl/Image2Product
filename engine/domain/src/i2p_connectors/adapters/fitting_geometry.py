"""Expand the reviewed project-only machining plan into individual GLB and STEP members."""
from copy import deepcopy
from .cadquery_adapter import digest, require


def expand(model, plan):
    require(plan["schema_version"]=="i2p-fittings/1.0" and plan["exportable"],"Review fabrication issues")
    require(not model["base_count"] and all(not m["layer"] and m["profile"]["type"]=="box"
            for m in model["members"]),"Expected single-layer panels")
    plan = deepcopy(plan)
    model["fabrication"] = plan
    origin = plan["origin_mm"]
    for cut in plan["features"]:
        cut["entry_mm"] = {k:x-origin[k] for k,x in cut["entry_mm"].items()}
    panels = {p["instance"]:p for p in model["members"]}
    for part,width in plan["bands"].items():
        p = panels[part]
        band = deepcopy(p)
        require(0<width<p["size_mm"]["y"],"Invalid band thickness")
        p["size_mm"]["y"] -= width
        p["origin_mm"]["y"] += width
        band.update(id=part+"__band",layer=1,material="@edge",color="#d89b4b",thickness_mm=width,role="EDGE")
        band["size_mm"]["y"] = width
        band["explode_mm"][1] -= 40
        model["members"].append(band)
    for item in plan["hardware"]:
        if not item["solid"]:
            continue
        key = "F_"+digest(item["id"].encode())[:16]
        axis = item["axis"]
        point = {k:x-origin[k] for k,x in item["start_mm"].items()}
        size = {k:(item["head_mm"] or item["diameter_mm"]) for k in "xyz"}
        size[axis] = item["length_mm"]
        lo = {k:x-size[k]/2 if k!=axis else min(x,x+item["sign"]*size[k]) for k,x in point.items()}
        offset = list(panels[item["parts"][0]]["explode_mm"])
        offset["xyz".index(axis)] -= item["sign"]*55
        model["members"].append(dict(id=key,role="FITTING",kind="block",instance=item["id"],layer=0,
            axis=axis,start_mm=point,sign=item["sign"],diameter_mm=item["diameter_mm"],head_mm=item["head_mm"],
            profile=dict(type=item["method"]),material="@"+item["sku"],color="#da9b53" if item["method"]=="DOWEL" else "#417781",
            origin_mm=lo,size_mm=size,explode_mm=offset,thickness_mm=0))
    require(len(model["members"])<=96 and len(plan["features"])<=256,"Feature budget exceeded")


def cards(recipe, model):
    result = dict(recipe["materials"])
    if "fabrication" in model:
        result["@edge"] = dict(kind="EDGE",specification="Nominal band",source="Project allowance",density_kg_m3=None)
        for h in model["fabrication"]["bom"]:
            result["@"+h["sku"]] = dict(kind=h["method"],specification=h["brand"]+" "+h["article"],
                                         source=h["source"]["locator"],density_kg_m3=None)
    return result
