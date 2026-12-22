"""Discover and run local engineering operations without initializing a project."""
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
import re

import calculations
from engineering import (assembly_motion, assembly_pose, rigid_stability, structural_load,
                         structural_stiffness, tolerance, vertical_strength)
from library import decode, encode, read, require, sha

MECHANICS = {
    "mechanics.beam": structural_load.beam,
    "mechanics.vertical_strength": vertical_strength.solve,
    "mechanics.structural_load": structural_load.solve,
    "mechanics.structural_stiffness": structural_stiffness.solve,
    "mechanics.rigid_stability": lambda data: rigid_stability.solve(**data),
    "assembly.pose": assembly_pose.solve,
    "assembly.motion": assembly_motion.solve,
    "tolerance.linear_chain": tolerance.linear_chain,
}
PANEL = {
    "panel.analyze": (),
    "panel.parts": ("parts", "drawings"),
    "panel.connections": ("connections", "tolerances"),
    "panel.assembly": ("sequence", "operations", "installation"),
    "panel.materials": ("materials",),
    "panel.structure": ("loads", "connections"),
    "panel.cost": ("materials",),
    "panel.quality": ("quality", "criteria"),
}
CAD = ("cad.panel", "cad.profile")
NAMES = sorted([*calculations.METHODS, *MECHANICS, *PANEL, *CAD, "profile.design"])
LIMITS = {
    "geometry.face_contacts": {"parts": (1,16)},
    "geometry.box_motion": {"boxes": (2,16)},
    "geometry.contact_graph": {"nodes": (1,64), "edges": (0,2016)},
    "engineering.interface_envelope": {"forces_N": (0,64)},
    "manufacturing.layered_assembly": {"base": (0,63), "instances": (1,32)},
    "manufacturing.nesting_optimize": {"pieces": (1,16), "stock_options": (1,12)},
    "manufacturing.nesting_verify": {"pieces": (1,16), "stock_options": (1,12), "sheets": (1,16)},
}
from workspace_input import SEARCH

TAGS = {
    "engineering.shelf_beam": "shelf deflection stress",
    "engineering.beam_sizing_ratios": "thickness span sizing deflection",
    "engineering.floor_equilibrium": "support equilibrium tipping",
    "engineering.interface_envelope": "joint fit",
    "geometry.face_contacts": "contact area",
    "geometry.contact_graph": "contact topology",
    "geometry.box_motion": "motion collision",
    "geometry.centered_row": "equal spacing",
    "geometry.even_openings": "equal openings",
    "geometry.member_layout": "member layout",
    "geometry.rounded_sweep": "rotation projection",
    "geometry.sweep_matrix": "sweep collision",
    "manufacturing.layered_assembly": "layered assembly",
    "manufacturing.nesting_optimize": "nesting optimization",
    "manufacturing.nesting_verify": "nesting verification",
    "manufacturing.panel_blank": "blank edge banding",
    "manufacturing.panel_metrics": "panel area volume mass",
    "panel.analyze": "panel furniture cabinet analysis",
    "panel.parts": "parts panels",
    "panel.connections": "connections",
    "panel.assembly": "assembly",
    "panel.structure": "structure",
    "panel.cost": "cost",
    "panel.materials": "materials",
    "panel.quality": "quality",
    "mechanics.beam": "beam deflection shear",
    "mechanics.structural_stiffness": "stiffness",
    "mechanics.structural_load": "force load",
    "mechanics.vertical_strength": "post strength",
    "mechanics.rigid_stability": "stability",
    "assembly.pose": "assembly pose",
    "assembly.motion": "assembly motion",
    "profile.design": "mortise tenon dowel joint machining profile drawings DXF STEP GLB",
    "tolerance.linear_chain": "tolerance chain",
    "cad.panel": "panel STEP GLB",
    "cad.profile": "profile STEP GLB"
}
HERE = Path(__file__).resolve().parent


@lru_cache(maxsize=1)
def _examples():
    return decode(read(HERE/"tool_examples.json"))


def example(name):
    require(name in NAMES,"UNKNOWN_METHOD")
    return deepcopy(_examples()["panel.analyze" if name in PANEL else name])


def _units(field):
    for tail,label in (("_kg_m3","kg/m³"),("_m_s2","m/s²"),("_mm","mm"),("_deg","deg"),
                       ("_MPa","MPa"),("_N","N"),("_kg","kg"),("bands","mm")):
        if field.endswith(tail):
            return label
    return None


def shape(value,key=""):
    if isinstance(value,dict):
        spec = dict(type="object",properties={k:shape(v,k) for k,v in value.items()})
    elif isinstance(value,list):
        variants = []
        for item in value:
            schema = shape(item)
            if schema not in variants:
                variants.append(schema)
        spec = dict(type="array",items=variants[0] if len(variants)==1 else dict(anyOf=variants) if variants else {})
    elif value is None:
        spec = {}
    else:
        spec = dict(type={str:"string",bool:"boolean",int:"number",float:"number"}[type(value)])
    if _units(key):
        spec["unit"] = _units(key)
    return spec


def describe(name):
    inputs = example(name)
    spec = calculations.METHODS.get(name,{})
    schema = shape(inputs)
    props = schema["properties"]
    schema.update(required=spec.get("inputs",list(inputs)),additionalProperties=False)
    for field,(low,high) in LIMITS.get(name,{}).items():
        props[field].update(minItems=low,maxItems=high)
    if name in PANEL or name=="profile.design":
        props["fits"] = dict(type="object",description="By connection ID or part:operation (one-based). Supply source, conditions, unit mm, independent true, values {dimension:[nominal,plus_minus]}, limits {check:[min,max_or_null]}. Inspect fits for required fields.")
    if name in PANEL:
        from panel_contract import UNITS, LIMITS as bounds
        for key,label in UNITS.items():
            props.setdefault(key,{}).update(unit=label)
            if key in bounds:
                props[key].update(minimum=bounds[key][0],maximum=bounds[key][1])
        for field in bounds.keys() & props.keys():
            props[field].setdefault("type","number")
        props["cutting"].update(type="object",properties=dict(
            objective=dict(type="string",enum=["YIELD","COST"],default="YIELD"),
            estimate=dict(type="boolean",default=False),
            kerf_mm=dict(type="number",minimum=0,maximum=100,unit="mm"),
            trim_mm=dict(type="number",minimum=0,maximum=100,unit="mm")))
        props["stock"].update(type="object",required=["source","options"],properties=dict(
            source=dict(type="string"),currency=dict(type="string",description="Only required for prices"),
            options=dict(type="array",maxItems=12,items=dict(type="object",
                required=["id","material","thickness_mm","u_mm","v_mm","available","grain_axis"]))))
        def vector(low):
            return dict(type="array",minItems=3,maxItems=3,unit="mm",items=dict(type="number",minimum=low,maximum=10000))
        props["members"].update(type="array",minItems=1,maxItems=16,items=dict(type="object",
            required=["id","origin_mm","size_mm","normal"],additionalProperties=False,
            properties=dict(id=dict(type="string"),origin_mm=vector(-10000),size_mm=vector(0.1),
                            normal=dict(type="string",enum=["x","y","z"]))))
        props["dividers"].update(type="integer",minimum=0,maximum=10)
        props["sides"].update(type="integer",minimum=0,maximum=2)
        schema["required"] = ["band_mm"]
        schema["anyOf"] = [dict(required=["members"]),dict(required=[
            "width_mm","depth_mm","height_mm","thickness_mm","top","bottom","sides","back_mm","dividers"])]
        scope = "Use a complete layout or explicit members. Shared panel solver. Trial sheets are provisional. Pricing only for panel.cost, cutting.estimate, an explicit cost objective or a budget. Use rebuild with panel.analyze for design files."
    elif name=="profile.design":
        schema["required"] = ["parts","connections"]
        props["parts"] = dict(type="object",minProperties=1,maxProperties=64,additionalProperties=dict(
            type="object",required=["id","axes","size_mm","origin_mm","profile","material","process","role"],
            description="Right-handed local axes in world XYZ. Profile type box, cylinder, polygon, bezier or shell. Optional stock {thickness_axis:x/y/z,datum:local_min,flip:about_u/about_v,source:cut,rotations:[0,180]} or {source:purchased}. Up to 16 operations per part including joints. Optional features (IDs) and machining (hole, slot, mortise, tenon)."))
        props["connections"] = dict(type="object",maxProperties=128,additionalProperties=dict(
            type="object",required=["id","method","parts"],description="contact, datum with fit, mortise_tenon or dowel. Anchor XY on first local Z face. For dowels declare preinstall {part,exposed_mm} and position_error_mm [first,second] as radial bounds. See example for joint tolerances."))
        scope = "Local CAD required. Check nominal fit and declared motion. Use rebuild with profile.design to capture sources and generate part drawings."
    elif name in MECHANICS:
        scope = "Bounded mechanical model. Keep exact decimal inputs as strings where shown. Preserve all applicability and missing-input decisions."
    elif name in CAD:
        scope = "Local CAD interpreter required. Supported panel or profile solids only. Input limit 256 KiB. No machine execution."
    else:
        scope = "Local numerical result under the listed assumptions."
    if name in ("geometry.centered_row","geometry.even_openings"):
        field = "count" if name.endswith("row") else "divider_count"
        props[field].update(type="integer",minimum=1 if field=="count" else 0,maximum=1000 if field=="count" else 50)
    if name in (calculations.BEAM,"geometry.centered_row","geometry.even_openings",
                "manufacturing.panel_metrics","manufacturing.panel_blank"):
        for key,val in props.items():
            if key.endswith("_mm") or key=="density_kg_m3":
                val.update(minimum=1e-6,maximum=100000)
    if name=="engineering.beam_sizing_ratios":
        for val in props.values():
            val.update(minimum=1e-100,maximum=1e100)
    if name=="manufacturing.panel_blank":
        edge = props["bands"]
        edge.update(required=list(edge["properties"]),additionalProperties=False)
        for val in edge["properties"].values():
            val.update(minimum=0,maximum=20,unit="mm")
    if name in (calculations.NEST,calculations.REPLAY):
        schema["required"] = [k for k in schema["required"] if k!="currency_code"]
        props["cost_objective"] = dict(type="boolean",default=False)
        scope += " Physical planning ignores rates by default. Only set cost_objective=true with a currency_code and per-sheet prices for requested pricing."
    if name=="manufacturing.nesting_optimize":
        props["max_search_evaluations"].update(type="integer",minimum=1,maximum=100000)
    if name==calculations.BEAM:
        props["total_load_N"].update(minimum=0)
        props["elastic_modulus_MPa"].update(exclusiveMinimum=0)
    if name=="geometry.rounded_sweep":
        props["end_deg"].update(minimum=0,maximum=90)
    if name=="geometry.sweep_matrix":
        scope += " Use one consistent integer tick scale for every coordinate."
    return dict(method=name,version=spec.get("version","1"),input_schema=schema,example=inputs,
                scope=scope,assumptions=spec.get("assumptions",[]),output_units=spec.get("units",{}),
                source=spec.get("source"),keywords=TAGS[name])


def discover(query="",method=None,industry=None):
    if method is not None:
        return describe(method)
    require(isinstance(query,str) and len(query)<=160 and industry in (None,"panel_furniture","general"),
            "INVALID_DISCOVERY")
    words = query.casefold().split()
    entries = calculations.knowledge_catalog()["entries"]
    items = []
    for name in NAMES:
        links = [e["id"] for e in entries if name in e["algorithms"]]
        if industry=="general" and name in PANEL:
            continue
        if all(w in (name+" "+TAGS[name]+" "+SEARCH[name]+" "+" ".join(links)).casefold() for w in words):
            items.append(dict(method=name,keywords=TAGS[name],knowledge_ids=links))
    return dict(methods=items,count=len(items),instruction="Describe one method for its schema, example, units and applicability.")


def panel_model(inputs):
    from i2p_domain import design_facts, engineering_review
    from model_calculations import PanelCalculations
    require(isinstance(inputs,dict),"PANEL_INPUTS_REQUIRED")
    inputs = {k:v for k,v in inputs.items() if k!="fits"}
    from panel_contract import OBSERVATIONS
    proposed = {k:v for k,v in inputs.items() if k in OBSERVATIONS and v is not None}
    reported = {k:v for k,v in inputs.items() if k not in proposed}
    facts = design_facts.apply_facts({}, {}, reported, proposed, 1)
    from panel_policy import missing_layout
    missing = missing_layout(facts)
    require(not missing,"MISSING_PANEL_FIELDS "+", ".join(missing))
    calc = PanelCalculations()
    model,report = engineering_review.calculate(facts,calculations=calc)
    return model,report,calc


def analyze_panel(inputs):
    """Return the complete model, review, calculations and target bindings to SDK users."""
    model,report,calc = panel_model(inputs)
    from fit_review import panel
    fits = panel(inputs,model)
    return dict(product_ir=model,report=report,fits=fits,results=calc.results,bindings=calc.links)


def _panel(name,inputs):
    if name=="panel.cost":
        inputs = dict(inputs,cutting=dict(inputs.get("cutting",{}),estimate=True))
    full = analyze_panel(inputs)
    ir,report = full["product_ir"],full["report"]
    from production_design import progress
    result = dict(completion=progress(ir),fits=full["fits"],status="FAIL" if full["fits"]["status"]=="CONFLICT" else report["status"],areas=report["areas"],blockers=report["blockers"],
                  counts={key:len(ir.get(key,{})) for key in ("parts","connections","loads","operations","criteria")},
                  calculations=len(full["results"]),applications=len(full["bindings"]),
                  checks=len(report["checks"]),model_sha256=report["model_sha256"],report_sha256=report["report_sha256"])
    if name=="panel.analyze":
        result["review"] = report["checks"]
    elif name=="panel.cost":
        result["cost"] = ir.get("materials",{}).get("cost")
    else:
        result.update({key:ir.get(key) for key in PANEL[name]})
    return result


def cad(name,inputs):
    """Return (report, file bytes by name, measurements) without publishing files."""
    from solid_cad import generate, PANEL as board, PROFILE
    require(name in CAD,"UNKNOWN_CAD_METHOD")
    if name=="cad.panel":
        return generate(board,inputs)
    from geometry_review import classify_assembly, solid_inputs
    report,files,evidence = generate(PROFILE,solid_inputs(inputs))
    classify_assembly(report)
    return report,files,evidence


def nesting_receipt(name,inputs):
    data = deepcopy(inputs)
    priced = data.pop("cost_objective",False)
    require(type(priced) is bool,"INVALID_COST_OBJECTIVE")
    if not priced:
        data["currency_code"] = "XXX"
        for row in data["stock_options"]:
            row["cost_per_sheet"] = "0" if row["kind"]=="REMNANT" else "1"
    record = calculations.receipt(name,data)
    result = record["result"]
    if not priced:
        summary = result.get("report",{})
        for item in [summary,*summary.get("stock_option_usage",{}).values()]:
            for key in ("cost_per_sheet","total_cost","currency_code","total_material_cost"):
                item.pop(key,None)
        result["cost_estimation"] = "NOT_REQUESTED"
    return dict(record,input_sha256=calculations.digest(inputs),result_sha256=calculations.digest(result),
                solver_input_sha256=record["input_sha256"],solver_result_sha256=record["result_sha256"])


def receipt(name,inputs):
    require(isinstance(name,str) and name in NAMES,"UNKNOWN_METHOD")
    require(isinstance(inputs,dict) and len(encode(inputs))<=1024*1024,"INVALID_TOOL_INPUT")
    if name in (calculations.NEST,calculations.REPLAY):
        return nesting_receipt(name,inputs)
    if name in calculations.METHODS:
        return calculations.receipt(name,inputs)
    data = decode(encode(inputs))
    if name=="profile.design":
        from profile_design import evaluate
        result = evaluate(data)[3]
    elif name in MECHANICS:
        result = MECHANICS[name](data)
    elif name in PANEL:
        result = _panel(name,data)
    else:
        report,files,evidence = cad(name,data)
        result = dict(report=report,measurements=evidence["measurements"],
                      artifacts={key:sha(body) for key,body in files.items()})
    description = describe(name)
    return dict(algorithm=name,version=description["version"],input_sha256=calculations.digest(inputs),
                result_sha256=calculations.digest(result),result=result,units=description["output_units"],
                assumptions=[description["scope"]],source="local",backend=dict(kind="local"))


def compute(method,**inputs):
    return receipt(method,inputs)["result"]
