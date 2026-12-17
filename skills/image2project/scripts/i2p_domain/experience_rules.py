"""Bounded, declarative design advisories. No code, file lookups or production decisions."""
import re
from decimal import Decimal
from .contracts import require
from .design import fingerprint

SCHEMA = "i2p-experience-rules/1.0"
POLICY = "panel-advisories/1"
METRICS = {"span_mm", "thickness_mm", "deflection_mm", "margin_mm"}
SCOPE = {"role", "material_id", "target"}
FIELDS = {"id","version","source","evidence","scope","metric","operator","threshold","unit","action"}


def token(value):
    return isinstance(value,str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}",value)


def validate(pack):
    if pack is None:
        pack = {"schema_version":SCHEMA,"rules":[]}
    require(isinstance(pack,dict) and set(pack)=={"schema_version","rules"} and pack["schema_version"]==SCHEMA
            and isinstance(pack["rules"],list) and len(pack["rules"])<=32,"Invalid engineering rule pack")
    ids = set()
    for r in pack["rules"]:
        require(isinstance(r,dict) and set(r)==FIELDS,"Unexpected or missing experience rule fields")
        require(token(r["id"]) and token(r["version"]) and r["id"] not in ids,"Invalid or duplicate rule identity")
        ids.add(r["id"])
        for name in ("source","evidence","action"):
            v = r[name]
            require(isinstance(v,str) and v.strip() and len(v)<=320 and v.isprintable(),"Missing rule "+name)
        scope = r["scope"]
        require(isinstance(scope,dict) and scope and set(scope)<=SCOPE and all(token(v) for v in scope.values())
                and scope.get("material_id")!="PENDING","Invalid or empty rule scope")
        require(isinstance(r["metric"],str) and r["metric"] in METRICS and r["unit"]=="mm"
                and r["operator"] in ("<","<=",">",">="),"Invalid rule metric, unit or comparison")
        n = r["threshold"]
        require(type(n) in (int,float) and -1e9<=n<=1e9 and (r["metric"]=="margin_mm" or n>=0),
                "Invalid rule threshold")
    return pack


def match(rule,parts,loads):
    hits,missing,checked = [],[],0
    for key,p in sorted(parts.items()):
        material = p["material"]["id"]
        context = dict(target=key,role=p["role"],material_id=material)
        if any(context[k]!=v for k,v in rule["scope"].items()):
            continue
        load = loads.get(key)
        metric = rule["metric"]
        if metric=="thickness_mm":
            value = p["finished_mm"][2]
        elif load is None:
            # Vertical pieces do not have a supported beam model.
            if p["normal"]!="z":
                continue
            value = None
        elif metric=="span_mm":
            value = load["span_mm"]
        elif load.get("missing"):
            value = None
        else:
            value = load.get("result_mm" if metric=="deflection_mm" else "margin_mm")
        if value is None:
            missing.append(key)
            continue
        checked += 1
        a,b = Decimal(str(value)),Decimal(str(rule["threshold"]))
        if {"<":a<b,"<=":a<=b,">":a>b,">=":a>=b}[rule["operator"]]:
            hits.append(dict(target=key,value=value))
    state = "TRIGGERED" if hits else "INCOMPLETE" if missing else "CLEAR" if checked else "OUT_OF_SCOPE"
    return dict(rule=rule,status=state,checked=checked,hits=hits,missing=missing)


def evaluate(ir,pack=None):
    """Match project-specific policies without promoting them to engineering limits."""
    pack = validate(pack)
    parts = ir.get("parts",{})
    loads = {r["target"]:r for r in ir.get("loads",[])}
    advice = []

    def remind(code,targets,source,action):
        if targets:
            advice.append(dict(id=code,version=POLICY,targets=sorted(targets),source=source,action=action))

    remind("payload_basis",[k for k,r in loads.items() if r.get("load_basis")=="PAYLOAD_ONLY"],
           "engineering.shelf_beam:total_load_N","Confirm the total load including self weight on each span.")
    remind("candidate_stock",[k for k,p in parts.items() if p["material"]["basis"]=="CATALOG_CANDIDATE"],
           "project_engineering.material","Confirm actual stock grade and orientation before relying on catalog properties.")
    remind("open_joint",[k for k,j in ir.get("connections",{}).items() if j["status"] in ("PROPOSED","UNRESOLVED")],
           "project_audit.connection_selection","Review the proposed joining method at the named interfaces.")
    local = [match(r,parts,loads) for r in pack["rules"]]
    return dict(policy=POLICY,pack_sha256=fingerprint(pack),builtin=advice,workspace=local,
                authority="ADVISORY_ONLY",triggered=sum(row["status"]=="TRIGGERED" for row in local))
