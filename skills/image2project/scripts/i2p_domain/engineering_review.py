"""Design-only review. No journal, host callbacks, approval, network or presentation."""
from collections import Counter
from copy import deepcopy
from . import experience_rules, project_audit, structural_reasoning
from library import require
from .design import fingerprint
from .project_engineering import build, MODEL
from calculations import FIT

SCHEMA = "i2p-engineering-review/1.0"
AREAS = ("geometry","structure","material","manufacturing","assembly","cost","inspection","evidence")
STATES = ("FAIL","INCOMPLETE","REVIEW","WITHIN_ASSUMPTIONS","NOT_APPLICABLE")
QUANTITATIVE_SCHEMA = "i2p-quantitative-review/1.0"

# Trace fields describe relevant inputs. A match alone does not establish causality.
_SPAN = ("width_mm","depth_mm","thickness_mm","material","interior_supports","part_sizes","load_N","payload_N")
_JOINT = ("joint_service","joint_rules","divider_mount","pin_fit")
_STOCK = ("stock","remnants","cutting","material","part_sizes","thickness_mm","band_mm")
CHECK_INPUTS = {
    "envelope":("width_mm","height_mm","depth_mm","members","part_sizes"),
    "max_deflection":_SPAN+("deflection_limit_mm",),
    "min_clear_width_mm":("design_constraints","width_mm","thickness_mm","interior_supports","part_sizes"),
    "min_clear_height_mm":("design_constraints","height_mm","thickness_mm","dividers","top","bottom","part_sizes"),
    "budget":("design_constraints","rates","stock","remnants","cutting","material","joint_rules"),
    "distributed_joint_force":_SPAN+_JOINT,
    "per_position_force_N":_JOINT,
    "diametral_clearance":_JOINT,
    "interface_variation":_JOINT,
    "tipping":("stability","floor_contacts_mm"),
    "sliding":("stability","floor_contacts_mm"),
    "stock_match":("material","thickness_mm","members"),
    "features_exportable":("holes","slots","movements","members")+_JOINT,
    "installation_route":("installation","members","part_sizes")+_JOINT,
    "stock_layout":_STOCK,
    "estimate":_STOCK+("rates","joint_rules"),
    "inspection_plan":("inspection_limits","drawing_tolerances","holes","slots","pin_fit")
}


def check(area,target,metric,status,*,value=None,unit=None,operator=None,limit=None,margin=None,
          algorithm=None,source=None,assumptions=(),missing=(),action=None):
    require(area in AREAS and status in STATES,"Invalid engineering decision")
    return dict(area=area,target=target,metric=metric,status=status,value=value,unit=unit,
                operator=operator,limit=limit,margin=margin,algorithm=algorithm,source=source,
                assumptions=list(assumptions),missing=list(missing),action=action)


def criterion(ir,row,actions):
    if row.get("metric") in ("budget","min_clear_width_mm","min_clear_height_mm"):
        return check(**row,algorithm="project_constraints.checks")
    metric = row.get("metric") or row.get("code") or "process_check"
    target = row.get("target") or row.get("id") or "project"
    raw = row["status"]
    status = "WITHIN_ASSUMPTIONS" if raw=="PASS" else raw if raw in STATES else "REVIEW"
    data = dict(action=actions.get((target,metric),row.get("action")),missing=row.get("missing",[]),
                source=row.get("source"),algorithm=row.get("algorithm"),
                assumptions=[row["scope"]] if row.get("scope") else [])
    area = "manufacturing"
    if metric=="max_deflection":
        area = "structure"
        facts = ir["facts"]
        data.update(value=row.get("result_mm"),unit="mm",operator="<=",limit=row["limit"],
                    margin=row.get("margin_mm"),assumptions=row.get("assumptions",[row["boundary"]]),
                    source=dict(load_basis=row["load_basis"],material=row["material"],
                                limit=facts.get("deflection_limit_mm",{}).get("source"),
                                load=facts.get("load_N",facts.get("payload_N",{})).get("source")))
    elif metric=="diametral_clearance":
        area = "assembly"
        data.update(value=row["interval"],unit="mm",operator="within",limit=row["limits"],
                    margin=row["margin"],algorithm=FIT)
    elif metric=="interface_variation":
        area = "assembly"
    elif metric=="per_position_force_N":
        area = "assembly"
        data.update(value=row["force_N"],unit="N",margin=row["reserve_N"],source=row["demand_source"],
                    algorithm="project_features.generate",limit=row["rating"])
    elif "obstructions" in row:
        area = "assembly"
        data.update(value=len(row["obstructions"]),unit="count",operator="==",limit=0,algorithm=metric)
    return check(area,target,metric,status,**data)


def decisions(ir):
    required = ir["required"]
    yield check("geometry","project","envelope","INCOMPLETE" if required else "WITHIN_ASSUMPTIONS",
                value=ir.get("envelope_mm"),unit="mm",missing=required,algorithm="project_structure.layout")
    if required:
        yield check("evidence","project","required_inputs","INCOMPLETE",missing=required,
                    action="Complete the geometry before evaluating dependent checks.")
        return
    actions = {(r["target"],r["reason"]):r["recommendation"] for r in ir.get("actions",[])}
    for row in ir["criteria"]:
        yield criterion(ir,row,actions)
    for name,part in sorted(ir["parts"].items()):
        material = part["material"]
        missing = material["basis"]=="MISSING"
        yield check("material",name,"stock_match","INCOMPLETE" if missing else "WITHIN_ASSUMPTIONS",
                    value=material["id"],source=material["locator"],algorithm="project_engineering.material",
                    missing=["stock_specification"] if missing else [],assumptions=["Design stock specification only"])
    fab = ir["fabrication"]
    yield check("manufacturing","project","features_exportable",
                "WITHIN_ASSUMPTIONS" if fab["exportable"] else "FAIL",value=fab["exportable"],
                algorithm="project_features.generate",assumptions=["Nominal design only"])
    path = ir["installation"]
    yield check("assembly","project","installation_route",
                "WITHIN_ASSUMPTIONS" if path["status"]=="ROUTE_FOUND" else "INCOMPLETE",
                value=path["status"],missing=path["pending"],algorithm="project_installation.plan_for",
                assumptions=["Nominal geometry only"])
    stock = ir["materials"]
    yield check("manufacturing","project","stock_layout",
                "INCOMPLETE" if stock["status"]!="PLANNED" else "REVIEW" if stock["basis"]=="TRIAL"
                else "WITHIN_ASSUMPTIONS",value=(stock["metrics"] or {}).get("net_yield"),unit="ratio",
                algorithm="project_stock.plan_for",source=stock["basis"])
    cost = stock["cost"]
    if cost["status"]!="NOT_REQUESTED":
        yield check("cost","project","estimate","INCOMPLETE" if cost["missing"] or cost["total"] is None
                else "WITHIN_ASSUMPTIONS",value=cost["total"],unit=cost["currency"],
                missing=cost["missing"],algorithm="project_cost.estimate")
    quality = ir["quality"]
    yield check("inspection","project","inspection_plan","INCOMPLETE" if quality["missing_limits"] else "WITHIN_ASSUMPTIONS",
                value=quality["status"],missing=quality["missing_limits"],algorithm="project_quality.plan_for",
                assumptions=["Plan only. Specimen evidence is reviewed separately."])
    for item in ir["evidence_needed"]:
        yield check("evidence","project",item["item"],"INCOMPLETE",missing=[item["item"]],
                    source=item["owner"],action=item["action"])


def review(ir,rules=None,*,calculations=None):
    """Review a trusted Core Product IR. Do not pass a host-authored set of computed results."""
    require(ir.get("schema_version")==MODEL,"Unsupported Product IR")
    rows = list(decisions(ir))
    study = structural_reasoning.assess(ir,calculations)
    for path in study["paths"]:
        for b in path["branches"]:
            if "reserve_N" in b:
                rows.append(check("structure",b["joint"],"distributed_joint_force",b["status"],
                                  value=b["demand_N"],unit="N",margin=b["reserve_N"],operator="<=",
                                  limit=b["capacity_N"],source=b["rating_source"],assumptions=[study["scope"]]))
    floor = study["stability"]
    for key,c in floor.get("load_cases",{}).items():
        distance = c["minimum_edge_distance_mm"]
        rows.append(check("structure",key,"tipping","FAIL" if c["tipping"]=="FAIL" else "WITHIN_ASSUMPTIONS",
                          value=distance,unit="mm",limit=floor["limit_mm"],operator=">=",
                          margin=None if distance is None else distance-floor["limit_mm"],
                          source=floor["source"],algorithm=floor["algorithm"],assumptions=[floor["scope"]]))
        rows.append(check("structure",key,"sliding","WITHIN_ASSUMPTIONS" if c["sliding"]=="PASS" else c["sliding"],
                          margin=c.get("sliding_reserve_N"),unit="N",missing=floor["missing"],source=floor["source"],
                          assumptions=["Net translation only, uniform friction, no yaw equilibrium."]))
    guidance = experience_rules.evaluate(ir,rules)
    audit = project_audit.review(ir,"PENDING",project_audit.conflicts(ir,project_audit.trace(ir)))
    groups = {}
    for area in AREAS:
        if area=="cost" and not any(r["area"]==area for r in rows):
            continue
        counts = Counter(row["status"] for row in rows if row["area"]==area)
        state = next((s for s in STATES if counts[s]),"INCOMPLETE" if ir["required"] else "NOT_APPLICABLE")
        if area=="structure" and "service_model" in ir["blockers"] and not counts:
            state = "INCOMPLETE"
        groups[area] = dict(status=state,counts=dict(counts))
    # Advisory rules cannot change the mathematical decision or an approval.
    result = dict(schema_version=SCHEMA,scope="DESIGN_ONLY",status=ir["engineering_status"],
                  model_sha256=fingerprint(ir),facts_sha256=fingerprint(ir["facts"]),
                  catalog_sha256=ir.get("catalog_sha256"),areas=groups,checks=rows,
                  blockers=ir["blockers"],risks=audit["risks"],risk_counts=audit["counts"],
                  experience=guidance,structural_reasoning=study,production_release="NONE",machine_execution="DISABLED")
    return dict(result,report_sha256=fingerprint(result))


def calculate(facts,rules=None,previous_look=None,*,calculations=None):
    """Deterministic calculation for normalized facts. The caller owns the resulting revision."""
    model = build(facts,previous_look,calculations=calculations)
    return model,review(model,rules,calculations=calculations)


def quantitative_review(report,ir=None,*,expected_sha256=None):
    """Project a trusted design report into checks without a project or stage verdict.

    For archives the caller verifies file ownership and supplies the digest from
    the matching revision. A self-contained checksum cannot establish authorship.
    """
    require(isinstance(report,dict) and report.get("schema_version")==SCHEMA
            and report.get("scope")=="DESIGN_ONLY" and isinstance(report.get("checks"),list),
            "Unsupported engineering report")
    digest = report.get("report_sha256")
    require((expected_sha256 is None or expected_sha256==digest)
            and digest==fingerprint({k:v for k,v in report.items() if k!="report_sha256"}),
            "Engineering report digest mismatch")
    facts = {}
    if ir is not None:
        require(isinstance(ir,dict) and ir.get("schema_version")==MODEL and isinstance(ir.get("facts"),dict)
                and fingerprint(ir)==report.get("model_sha256")
                and fingerprint(ir["facts"])==report.get("facts_sha256"),
                "Engineering report does not match the supplied model or facts")
        facts = ir["facts"]
    rows,inputs = [],{}
    for i,row in enumerate(report["checks"],1):
        require(isinstance(row,dict) and row.get("area") in AREAS and row.get("status") in STATES
                and isinstance(row.get("metric"),str),"Invalid engineering check")
        if row["area"]=="evidence":
            continue
        names = [name for name in CHECK_INPUTS.get(row["metric"],()) if name in facts]
        for name in names:
            if name in inputs:
                continue
            fact = facts[name]
            item = {k:deepcopy(fact[k]) for k in ("unit","basis","revision","source","sources") if k in fact}
            value = fact["value"]
            if isinstance(value,(list,dict)):
                item["entries"] = len(value)
            else:
                item["value"] = value
            inputs[name] = item
        # IDs refer to positions in the bound report, including skipped evidence rows.
        rows.append(dict(deepcopy(row),id="V%03d"%i,inputs=names))
    return dict(schema_version=QUANTITATIVE_SCHEMA,scope="DESIGN_ONLY",report_sha256=digest,
                model_sha256=report["model_sha256"],facts_sha256=report["facts_sha256"],
                checks=rows,inputs=inputs,counts=dict(Counter(r["status"] for r in rows)))


def summary(report):
    """Bounded handoff. Full report retains every row, source and applicability result."""
    ex = report["experience"]
    triggered = [r for r in ex["workspace"] if r["status"]=="TRIGGERED"]
    signals = [dict(id=r["rule"]["id"],version=r["rule"]["version"],action=r["rule"]["action"],
                    targets=[h["target"] for h in r["hits"][:6]]) for r in triggered[:6]]
    rows = sorted(report["checks"],key=lambda row:(STATES.index(row["status"]),row["value"] is None))
    short = {}
    if "structural_reasoning" in report:
        study = report["structural_reasoning"]
        floor = study["stability"]
        short["structural_reasoning"] = dict(strategy=study["strategy"],objective=study["objective"],
            missing=study["missing"],scope=study["scope"],path_count=len(study["paths"]),
            paths=sorted(study["paths"],key=lambda p:p["status"]!="FAIL")[:2],minimum_reserve_N=min(study["reserves_N"].values(),default=None),
            stability={k:v for k,v in floor.items() if k not in ("load_cases","support_polygon_mm")})
    return dict(**short,schema_version=SCHEMA,scope=report["scope"],status=report["status"],
                report_sha256=report["report_sha256"],model_sha256=report["model_sha256"],
                areas=report["areas"],blockers=report["blockers"],check_count=len(rows),priority=rows[:5],
                risk_counts=report["risk_counts"],production_release="NONE",machine_execution="DISABLED",
                experience=dict(authority=ex["authority"],pack_sha256=ex["pack_sha256"],
                                builtin=[r["id"] for r in ex["builtin"]],triggered=ex["triggered"],
                                incomplete=sum(bool(r["missing"]) for r in ex["workspace"]),signals=signals))
