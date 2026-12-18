"""Convert host assembly datums to local stock coordinates and screen the chosen route."""
from math import dist
from candidate_geometry import point
from panel_contract import require
from product_geometry import solid, dot, sub, transform, add

EPS = 1e-5


def local_point(p, world):
    delta = sub(world,p["origin_mm"])
    return [round(dot(axis,delta),9) for axis in p["axes"]]


def world_point(p, local):
    return list(add(p["origin_mm"],transform(p["axes"],local)))


def outside(p, local):
    return any(x < -EPS or x > size+EPS for x,size in zip(local,p["size_mm"],strict=True))


def normalize_joint(joint, shapes):
    """Resolve once, after all replacements. Downstream consumers only see local datums."""
    fit = joint["fit"]
    if "world_point_mm" not in fit:
        return
    require("points_mm" not in fit,"Choose world_point_mm or two local points_mm")
    world = point(fit.pop("world_point_mm"))
    points = []
    for key in joint["parts"]:
        p = solid(shapes[key])
        local = local_point(p,world)
        require(not outside(p,local),f"{joint['id']} world point outside {key} stock. Local {local}, size {p['size_mm']}. Inspect the part or bridge a real gap.")
        points.append(local)
    fit["points_mm"] = points


def datum_issues(geometry,key=None):
    parts = geometry["parts"]
    issues = []
    for name,j in geometry["connections"].items():
        if "fit" not in j or key and key not in j["parts"]:
            continue
        fit = j["fit"]
        ends = [(parts[k],p) for k,p in zip(j["parts"],fit["points_mm"],strict=True)]
        world = [world_point(p,v) for p,v in ends]
        bad = [p["id"] for p,v in ends if outside(p,v)]
        error = dist(*world)
        if bad or error > fit["tolerance_mm"]+EPS:
            issues.append(dict(id=name,parts=j["parts"],outside_stock=bad,world_points_mm=world,
                               mismatch_mm=round(error,6),tolerance_mm=fit["tolerance_mm"]))
    return issues


def freedoms(geometry):
    from design_integrity import protection_modes
    locks = protection_modes(geometry["basis"]["acceptance"])
    def freedom(p):
        rules = {locks[f] for f in p["features"] if f in locks}
        if p["fixed"] or "panel" in p or "EXACT" in rules or {"SHAPE","PLACEMENT"}<=rules:
            return "FIXED"
        if "PLACEMENT" in rules:
            return "PLACEMENT"
        if "PROFILE" in rules:
            return "AXIAL_FIT"
        return "REMOUNT" if "SHAPE" in rules else "EDITABLE"
    return {k:freedom(p) for k,p in geometry["parts"].items()}


def blocked_pairs(collisions,freedom):
    return [item["parts"] for item in collisions if all(freedom[k]=="FIXED" for k in item["parts"])]


def conflict_map(geometry, report, key=None):
    """Keep unverified interfaces distinct from failed contact, travel and storage."""
    freedom = freedoms(geometry)
    def relevant(ids):
        return key is None or key in ids
    collisions = [pair for pair in report["interference"] if relevant(pair["parts"])]
    failed = [j for j in report["interfaces"] if relevant(j["parts"]) and
              (j["status"] not in ("CHECK_FIT","DATUM_MET") or j.get("contact_mm2",0)<=EPS)]
    groups = [m for m in report["motions"] if m["status"] not in ("SAMPLED_CLEAR","SWEPT_BOX_CLEAR")
              and (relevant(m["parts"]) or relevant(m.get("pair",[])))]
    affected = {k for item in collisions+failed+groups for k in item["parts"]}
    affected.update(k for m in groups for k in m.get("pair",[]))
    blocked = [dict(part=o["part"],obstructions=o.get("obstructions",[])) for o in report["openings"]
               if o["status"]!="OPEN" and relevant([o["part"],*o.get("obstructions",[])])]
    for o in blocked:
        affected.update([o["part"],*o["obstructions"]])
    for cover in report["covers"]:
        if cover["status"]=="INCOMPLETE" and relevant([cover["part"]]):
            affected.add(cover["part"])
    return dict(freedom={k:freedom[k] for k in sorted(affected & freedom.keys())},
                blocked_pairs=blocked_pairs(collisions,freedom),
                interference_count=len(collisions),interference=collisions[:24],
                motion_failures=[{k:m[k] for k in ("id","parts","status","pair","fraction") if k in m} for m in groups],
                obstructed=blocked,failed_joints=[j["id"] for j in failed],
                instruction="Inspect each affected part. Keep fixed members and functional groups. Use refit with assembly points and linked replacements, or a fitted bridge for a gap. Verify both cover ends. Recheck before promotion.")
