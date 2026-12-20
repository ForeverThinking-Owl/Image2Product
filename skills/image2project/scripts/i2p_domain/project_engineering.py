"""Part-level evidence for the furniture project. Candidate stock cannot authorize a load rating."""
from . import process_plan, supply
from .design import fingerprint
from .project_appearance import appearance
from . import project_drawings, project_stock, project_installation, project_quality
from .project_features import generate, link_operations
from .project_structure import compose, layout, openings, XYZ
from library import require
from panel_policy import EVIDENCE, edges_and_faces, joint_options, material, missing_layout
from model_calculations import PanelCalculations
from calculations import BEAM, FIT, METRICS, STRUCTURE, LAYERS, VERSION, VERSIONS

MODEL = "i2p-product/2.0"
LIMITATIONS = ["Nominal feature study. Fitting envelopes omit threads, driving details and moving mechanisms.",
               "Appearance colors are illustrative. Match physical samples separately.",
               "No load rating, joint qualification, stability proof or machine authorization."]


def guidance(calculations):
    """Design rules belong to the project. Only a receipt supplies method assumptions."""
    receipts = {row["algorithm"]: row for row in calculations.results.values()}
    stages = (
        ("structure", STRUCTURE, "Keep user targets fixed. Review member contacts and all unassigned roles."),
        ("component", LAYERS, "Use finished faces for mates. Recheck layer order, profile radii and interference."),
    )
    return [dict(stage=stage, tool="i2p_project_continue", rule=rule, algorithm=method,
                 version=VERSIONS.get(method, VERSION), assumptions=receipts.get(method, {}).get("assumptions", []))
            for stage, method, rule in stages]


def manufacturing(parts, envelope, v, calculations):
    bands, stock = {}, []
    for k,p in parts.items():
        bands[k] = edges_and_faces(p,v)
        stock.append(dict(id=k,form="panel",material_id=p["material"]["id"],
                          size_mm=p["finished_mm"],source="Product IR finished dimensions"))
        p["holes"] = []
    features = []
    for h in v.get("holes",[]):
        pid = h["part"]
        require(pid in parts, "Review the hole on missing part "+pid)
        parts[pid]["holes"].append(h)
        features.append(dict(id=h["id"],part_id=pid,kind="DRILL",source=h["source"],
                             values={k:h[k] for k in ("u_mm","v_mm","diameter_mm","depth_mm")}))
    for slot in v.get("slots",[]):
        features.append(dict(id=slot["id"],part_id=slot["part"],kind="MILL",source=slot["source"],
                             values={k:slot[k] for k in ("u_mm","v_mm","width_mm","length_mm","depth_mm","radius_mm")}))
    study = dict(parts=stock,assembly_mm=[envelope[a] for a in XYZ],bands=bands,features=features)
    route = process_plan.panel_route(study, calculations)
    for row in route["parts"]:
        p = parts[row["id"]]
        p["core_mm"] = row["blank_mm"]
        p["operations"] = route["by_part"][p["id"]]
    # These are homogeneous substrate estimates. Never fill an absent density.
    jobs = []
    for key, part in parts.items():
        blank = part["core_mm"]
        density = part["material"].get("density_kg_m3")
        if blank and density is not None:
            jobs.append((key, METRICS, dict(u_mm=blank[0], v_mm=blank[1], thickness_mm=blank[2],
                                           density_kg_m3=density)))
    calculations.run(jobs)
    return route


def interfaces(contacts, parts, v, calculations):
    joints, fits = {}, []
    for c in contacts:
        a,b = sorted((c["from"],c["to"]))
        axis = c["normal_axis"]
        key = ".".join(("J",a,b,axis))
        side, options = joint_options(a, b, axis, parts)
        # Failed machining can skip fitting selection. Keep an explicit empty set
        # so that structural review records the missing distribution.
        proposal = dict(id=key,parts=[a,b],axis=axis,face_bounds=c["face_bounds"],area_mm2=c["area_mm2"],fittings=[],
                        options=options,status="PROPOSED",joint_type=None,source="G19 nominal interface")
        if side and "pin_fit" in v:
            rule = v["pin_fit"]
            proposal.update(joint_type="DOWEL",source=rule["source"])
            inputs = dict(first=dict(nominal_mm=rule["hole_mm"],plus_minus_mm=rule["hole_pm_mm"]),
                      second=dict(nominal_mm=rule["pin_mm"],plus_minus_mm=rule["pin_pm_mm"]),
                      limits_mm=rule["clearance_mm"],forces_N=[],capacity_N=None)
            fit, = calculations.run([(key,FIT,inputs)])
            fits.append(dict(target=key,metric="diametral_clearance",unit="mm",limits=rule["clearance_mm"],
                             interval=fit["difference_mm"],margin=fit["fit_margin_mm"],status=fit["fit"],
                             source=rule["source"],scope="Conditional dowel option. No installed hardware inferred."))
        joints[key] = proposal
    return joints, fits


def beams(parts, joints, v, catalog, calculations):
    checks, jobs, cases = [], [], []
    for key,p in parts.items():
        if p["normal"]!="z" or (p["role"] in ("upper_span","lower_span") and "dividers" in v and v["dividers"]):
            continue
        links = [j for j in joints.values() if key in j["parts"] and j["axis"]=="x"
                 and j.get("relation") not in ("FREE","CLEARANCE","SLIDE","UNSUPPORTED")
                 and j.get("status")!="UNRESOLVED" and not j.get("temporary")]
        supports = [parts[next(k for k in j["parts"] if k!=key)] for j in links]
        x = p["origin_mm"]["x"]
        bearing = [r for r in supports if r["normal"]=="x" and
                   r["origin_mm"]["y"] <= p["origin_mm"]["y"] and
                   r["origin_mm"]["y"]+r["size_mm"]["y"] >= p["origin_mm"]["y"]+p["size_mm"]["y"]]
        paired = any(r["origin_mm"]["x"] < x for r in bearing) and any(r["origin_mm"]["x"] > x for r in bearing)
        length,depth,t = p["finished_mm"]
        modulus = p["material"].get("modulus_mpa")
        load = v.get("load_N",v.get("payload_N"))
        row = dict(target=key,metric="max_deflection",unit="mm",limit=v.get("deflection_limit_mm"),
                   boundary="Trial simple supports, uniform loading",
                   load_basis="TOTAL_WITH_SELF_WEIGHT" if "load_N" in v else "PAYLOAD_ONLY" if load else "MISSING",
                   basis="CONDITIONAL",span_mm=length,load_N=load,modulus_MPa=modulus,
                   material=p["material"]["id"],supports=[s["id"] for s in bearing],
                   algorithm="engineering.shelf_beam",status="INCOMPLETE")
        if "level" in p:
            row.update(level=p["level"],bay=p["bay"],
                       boundary="Simple supports. Full declared load on each bay separately. Uprights and load path unverified.")
        missing = [label for label,ok in (("paired_supports",paired),("modulus_MPa",modulus),
                   ("total_load_N",v.get("load_N")),("deflection_limit_mm",row["limit"])) if not ok]
        if paired and modulus and load:
            inputs = dict(span_mm=length, depth_mm=depth, thickness_mm=t,
                          total_load_N=load, elastic_modulus_MPa=modulus)
            jobs.append((key, BEAM, inputs))
            cases.append((row, inputs, None))
            for sku in p["material"]["alternatives"]:
                e = catalog[sku]["properties"].get("modulus_mpa")
                if e:
                    trial = dict(inputs, elastic_modulus_MPa=e)
                    jobs.append((key + "/" + sku, BEAM, trial))
                    cases.append((row, trial, sku))
        row["missing"] = missing
        checks.append(row)

    for (row, inputs, sku), result in zip(cases, calculations.run(jobs)):
        if sku is not None:
            row["alternatives"].append(dict(id=sku, modulus_MPa=inputs["elastic_modulus_MPa"],
                                             result_mm=result["max_deflection_mm"], source=catalog[sku]["source"]))
            continue
        row.update(result_mm=result["max_deflection_mm"], stress_MPa=result["max_bending_stress_MPa"],
                   assumptions=result["assumptions"], alternatives=[])
        if "level" in row:
            row["assumptions"] = [*row["assumptions"], row["boundary"]]
        if row["limit"]:
            margin = row["limit"]-row["result_mm"]
            row.update(margin_mm=margin, status="FAIL" if margin<0 else
                       "INCOMPLETE" if row["missing"] else "WITHIN_ASSUMPTIONS")
    return checks


def build(facts, previous_look=None, *, calculations=None):
    # Trial optimization and historical audit replays have no live project session.
    if calculations is None:
        calculations = PanelCalculations()
    v = {k:f["value"] for k,f in facts.items()}
    needed = missing_layout(facts)
    base = dict(schema_version=MODEL,category="furniture",facts=facts,required=needed,
                production_release="NONE",machine_execution="DISABLED",limitations=LIMITATIONS)
    if needed:
        require("part_sizes" not in v,"Reset local sizes before removing geometry inputs.")
        return dict(base,parts={},engineering_status="INCOMPLETE",blockers=["geometry"])
    parts, clear = compose(v, calculations)
    records,catalog = supply.snapshot()
    for p in parts.values():
        p["material"] = material(p,v.get("material"),records)
    recipe,envelope,origin,contacts = layout(parts,v,calculations)
    for name,axis in zip(("width","depth","height"),XYZ):
        if name+"_mm" in v:
            require(abs(v[name+"_mm"]-envelope[axis]) < 1e-6, "Review "+name+" against the explicit geometry")
        require(envelope[axis] <= v.get(name+"_limit_mm",1e5), "Available space exceeded")
    route = manufacturing(parts,envelope,v,calculations)
    joints, fits = interfaces(contacts,parts,v,calculations)
    plan = generate(parts,joints,v,any(r["status"]=="FAIL" for r in route["issues"]),calculations)
    plan["origin_mm"] = origin
    plan["bands"] = {k:p["edges"]["vMin"]["band_mm"] for k,p in parts.items() if p["edges"]["vMin"]["band_mm"]}
    if v.get("workshop",{}).get("edge_bands_mm"):
        plan["edge_bands_mm"] = {k:{e:r["band_mm"] for e,r in p["edges"].items() if r["band_mm"]}
                                 for k,p in parts.items()}
    if any(c["sku"]=="BLUM_71B3550" for c in plan["bom"]):
        for card in plan["bom"]:
            if card["sku"]=="BLUM_71B3550":
                card["article_source"] = records[card["sku"]]["source"]
    # Retire inherited overrides only when their surface has gone away. Reject new unknown targets.
    if previous_look and v.get("finishes"):
        current = {face["id"] for p in parts.values() for face in p["surfaces"].values()}
        current.update(k+".band" for k in plan["bands"])
        current.update(k+"."+edge+".band" for k,edges in plan.get("edge_bands_mm",{}).items()
                       for edge in edges if edge!="vMin")
        removed = previous_look["faces"].keys()-current
        old = previous_look.get("overrides",{})
        kept = {k:patch for k,patch in v["finishes"].items() if k not in removed or patch!=old.get(k)}
        if kept!=v["finishes"]:
            v["finishes"] = kept
            base["facts"] = dict(facts,finishes=dict(facts["finishes"],value=kept))
    look = appearance(parts,plan,v)
    setup = v.get("workshop",{})
    operations,sequence = link_operations(route,parts,plan,setup)
    fits = [f for f in fits if joints[f["target"]].get("relation","DOWEL")=="DOWEL"]
    loads = beams(parts,joints,v,records,calculations)
    missing = {x for r in loads for x in r["missing"]}
    if joints:
        missing.add("stability")
        if any(j["status"] in ("UNRESOLVED","PROPOSED") for j in joints.values()):
            missing.add("connection_selection")
        if len(fits)<len(joints):
            missing.add("fit_limits")
    if any(p["material"]["basis"]=="MISSING" for p in parts.values()):
        missing.add("stock_specification")
    if not loads:
        missing.add("service_model")
    if any(p["material"].get("density_kg_m3") is None for p in parts.values()):
        missing.add("density_for_mass")
    if setup:
        missing.add("workshop_validation")
        if setup.get("supports"):
            missing.update(("fixture_restraint","stability","fitting_qualification"))
    if plan["movements"]:
        missing.add("mechanism")
    if plan["hardware"]:
        missing.add("fitting_qualification")
    screens = fits+loads+route["issues"]+plan["issues"]+plan["motion_checks"]+plan["qualification"]
    fails = [r for r in screens if r["status"]=="FAIL"]
    checked = {r["target"] for r in fits}
    unresolved = [dict(target=k,metric="interface_variation",status="INCOMPLETE",
                       missing=["selected_method_and_limits"]) for k in joints if k not in checked]
    criteria = screens+unresolved
    actions = []
    for row in screens:
        if row["status"]=="FAIL":
            metric = row.get("metric",row.get("code"))
            remedy = {"SWEPT_BOX":"Reduce travel or clear the obstructing panel.",
                      "SAMPLED_REAR_EDGE_PIVOT_0_TO_90_DEG":"Review the pivot edge and obstacles.",
                      "max_deflection":"Review unsupported span or change section. Preserve the stated service limit.",
                      "diametral_clearance":"Check the specified hole and pin intervals against the cited mating limits."}
            actions.append(dict(target=row.get("target",row.get("id")),reason=metric,
                                recommendation=remedy.get(metric,row.get("action","Review the operation."))))
    drawings = project_drawings.register(parts,plan,operations,v,look)
    ir = dict(base,drawings=drawings,appearance=look,parts=parts,actions=actions,evidence_needed=[],recipe=recipe,origin_mm=origin,envelope_mm=envelope,clear_height_mm=clear,
                catalog_sha256=catalog,connections=joints,tolerances=fits+unresolved,loads=loads,
                operations=operations,sequence=sequence,criteria=criteria,fabrication=plan,
                process_sha256=fingerprint([route["route_sha256"],operations,plan]),engineering_status="PENDING",
                blockers=sorted(missing),failed=len(fails),guidance=guidance(calculations),
                derivation=dict(clear_height_mm="geometry.even_openings",core_mm="manufacturing.panel_blank",
                                placement="manufacturing.layered_assembly",contact="geometry.face_contacts"),
                scope="Design calculations only. No physical inspection or production authority.")
    if "part_sizes" in v and "members" not in v and v["sides"]:
        ir["openings_mm"] = openings(parts,v["height_mm"])
        ir["derivation"]["clear_height_mm"] = "Fixed span origins with local finished sizes"
    ir["materials"] = project_stock.plan_for(ir,calculations)
    assembly = ir["installation"] = project_installation.plan_for(ir,calculations)
    ir["quality"] = project_quality.plan_for(ir)
    if setup:
        # Planning geometry does not qualify a feature solid or a machine setup.
        plan["workshop_preview"] = plan["exportable"]
        plan["exportable"] = False
        ir["process_sha256"] = fingerprint([route["route_sha256"],operations,plan,setup])
        ir["actions"].append(dict(target="workshop",reason="PREVIEW_ONLY",
                recommendation="Confirm the machining datum, temporary restraints and hardware. No fixture removal or export."))
    if assembly["status"]!="ROUTE_FOUND":
        missing.add("assembly_path")
        ir["actions"].append(dict(target="installation",reason=assembly["status"],
                                  recommendation="Review pending panels, approach constraints and fixture clearances."))
    if "design_constraints" in facts:
        from .project_constraints import checks
        for row in checks(ir):
            ir["criteria"].append(row)
            if row["status"]=="FAIL":
                ir["failed"] += 1
                ir["engineering_status"] = "FAIL"
                ir["actions"].append(dict(target="project",reason=row["metric"],recommendation=row["action"]))
    if "stability" in facts or "joint_service" in facts:
        from .structural_reasoning import assess
        study = assess(ir,calculations)
        if study["stability"]["status"] in ("PASS","WITHIN_ASSUMPTIONS"):
            missing.discard("stability")
        failures = [(b["joint"],"distributed_joint_force","Review rated fittings under the calculated reaction.")
                    for path in study["paths"] for b in path["branches"] if b["status"]=="FAIL"]
        for key,case in study["stability"].get("load_cases",{}).items():
            for metric in ("tipping","sliding"):
                if case[metric]=="FAIL":
                    failures.append((key,metric,"Review the declared floor load case and support conditions."))
        for target,reason,action in failures:
            ir["failed"] += 1
            ir["engineering_status"] = "FAIL"
            ir["actions"].append(dict(target=target,reason=reason,recommendation=action))
    ir["blockers"] = sorted(missing)
    ir["evidence_needed"] = [dict(item=k,owner=EVIDENCE[k][0],action=EVIDENCE[k][1]) for k in sorted(missing)]
    gap = (missing or not plan["exportable"] or ir["materials"]["status"]!="PLANNED"
           or any(r["status"] in ("INCOMPLETE","REVIEW") for r in ir["criteria"]))
    ir["engineering_status"] = "FAIL" if ir["failed"] else "INCOMPLETE" if gap else "VERIFIED_WITHIN_SCOPE"
    return ir


def differences(before, after):
    def delta(field):
        a,b = before.get(field,{}),after.get(field,{})
        return sorted(k for k in set(a)|set(b) if a.get(k)!=b.get(k))
    def values(ir):
        return {k:f["value"] for k,f in ir.get("facts",{}).items()}
    a,b = values(before), values(after)
    changed = sorted(k for k in set(a)|set(b) if a.get(k)!=b.get(k))
    affected = [k for k in ("recipe","operations","loads","tolerances","connections","criteria","fabrication","appearance","drawings","materials","installation","quality")
                if before.get(k)!=after.get(k)]
    if delta("parts"):
        affected.extend(["material_schedule","cost_review"])
    if "band_mm" in changed or "workshop" in changed:
        affected.extend(["bore_datums","nesting"])
    sizes = {}
    for k in set(before.get("parts",{})) & set(after.get("parts",{})):
        diff = {f:[before["parts"][k][f],after["parts"][k][f]] for f in ("core_mm","finished_mm")
                if before["parts"][k][f]!=after["parts"][k][f]}
        if diff:
            sizes[k] = diff
    def feature_map(ir,group,key):
        return {r[key]:r for r in ir.get("fabrication",{}).get(group,[])}
    fabrication = {}
    for group,key in (("hardware","id"),("features","hole_id")):
        old,new = (feature_map(ir,group,key) for ir in (before,after))
        fabrication[group] = dict(added=sorted(new.keys()-old.keys()),removed=sorted(old.keys()-new.keys()),
                                 modified=sorted(k for k in new.keys() & old.keys() if new[k]!=old[k]))
    changed_parts = set(delta("parts"))
    touched = set(delta("connections"))
    for ir in (before,after):
        for group,key in (("hardware","id"),("features","hole_id")):
            differences = fabrication[group]
            affected_ids = set(differences["added"]+differences["removed"]+differences["modified"])
            for feature in ir.get("fabrication",{}).get(group,[]):
                if feature[key] in affected_ids:
                    if group=="hardware":
                        changed_parts.update(feature["parts"])
                        touched.add(feature["joint"])
                    else:
                        changed_parts.add(feature["part_id"])
    if changed_parts and "cost_review" not in affected:
        affected.append("cost_review")
    old_look,new_look = [ir.get("appearance",{}).get("faces",{}) for ir in (before,after)]
    surfaces = sorted(k for k in set(old_look)|set(new_look) if old_look.get(k)!=new_look.get(k))
    old_scopes,new_scopes = [ir.get("appearance",{}).get("scopes",{}) for ir in (before,after)]
    scopes = sorted(k for k in set(old_scopes)|set(new_scopes) if old_scopes.get(k)!=new_scopes.get(k))
    routes = [[(s["part"],s["side"]) for s in ir.get("installation",{}).get("steps",[])] for ir in (before,after)]
    old_ids,new_ids = set(before.get("parts",{})),set(after.get("parts",{}))
    colors = {k:[old_look[k]["color"],new_look[k]["color"]] for k in surfaces
              if k in old_look and k in new_look and old_look[k]["color"]!=new_look[k]["color"]}
    return dict(added_parts=sorted(new_ids-old_ids),removed_parts=sorted(old_ids-new_ids),colors=colors,
                installation_change=routes if routes[0]!=routes[1] else [],material_plan=project_stock.difference(before,after),drawing_parts=project_drawings.changed(before,after),surfaces=surfaces,finish_scopes=scopes,parameters=changed,parts=sorted(changed_parts),sizes=sizes,connections=sorted(touched),fabrication=fabrication,
                affected=affected,design_sha256=fingerprint(after))
