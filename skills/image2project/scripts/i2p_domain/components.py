"""Reusable, explicitly specified design components independent of product family."""
import hashlib
import json
import re
from panel_contract import exact, finite, require, vector
from copy import deepcopy
from core_checks import PanelCalculations
from core_client import LAYERS as ALGORITHM
from .material_plan import code, known_text

AXES = tuple("xyz")
FACES = [a+suffix for a in AXES for suffix in ("_min","_max")]

LIMITS = dict(schema_version="i2p-component-assembly/1.0", authority="CONCEPT_ONLY",
              manufacturing_status="HOLD", production_release="NONE", machine_execution="DISABLED")
SHAPES = {
    "box": "Rectangular core. Any face stack or square-corner wrap.",
    "pad": "All edges filleted by radius_mm. Concentric wrap only.",
    "rounded_rectangle": "Vertical extrusion with radius_mm in XY. Wrap or Z stack.",
    "cylinder": "Equal X/Y diameters. Wrap or Z stack.",
    "taper": "Circular frustum, equal X/Y base and top_ratio below one. Bare only.",
    "bezier": "Closed XY cubic outline. Normalized path of 1 + 3n points. Bare or Z stack."
}
KINDS = ("RIGID", "FOAM", "FABRIC", "FINISH")


def materials(rows):
    require(isinstance(rows, dict) and 1 <= len(rows) <= 64, "Expected 1 to 64 materials")
    for key, row in rows.items():
        code(key)
        require(isinstance(row, dict), "Expected a material record")
        fields = ["kind", "specification", "source", "density_kg_m3", "color"]
        if "stripes" in row:
            fields.append("stripes")
            rule = exact(row["stripes"], ("axis", "pitch_mm", "color"), "stripes")
            require(rule["axis"] in AXES, "Invalid stripe axis")
            finite(rule["pitch_mm"], "pitch", 1, 10000)
        exact(row, fields, "material")
        for item in [row] + ([row["stripes"]] if "stripes" in row else []):
            require(isinstance(item["color"], str) and re.fullmatch("#[a-fA-F0-9]{6}", item["color"]), "Expected #RRGGBB")
        require(row["kind"] in KINDS, "Invalid material type")
        for attr in ("specification", "source"):
            known_text(row[attr])
        if row["density_kg_m3"] is not None or row["kind"] != "RIGID":
            finite(row["density_kg_m3"], "nominal density", 0.001, 100000)


def validate_profile(profile, size, build, layered):
    require(isinstance(profile, dict) and isinstance(profile.get("type"), str)
            and profile["type"] in SHAPES, "Unknown component shape")
    kind = profile["type"]
    extra = {"pad": ["radius_mm"], "rounded_rectangle": ["radius_mm"], "taper": ["top_ratio"], "bezier": ["path"]}
    exact(profile, ["type", *extra.get(kind, [])], "profile")
    if layered and kind != "box":
        allowed = {"pad": ["wrap"], "bezier": ["z_min", "z_max"], "taper": []}
        require(build in allowed.get(kind, ["wrap", "z_min", "z_max"]), "Unsupported layer direction for " + kind)
    if "radius_mm" in profile:
        radius = finite(profile["radius_mm"], "fillet", 0.01)
        require(2*radius < min(size if kind == "pad" else size[:2]), "Fillet consumes the core")
    if kind in ("taper", "cylinder"):
        require(size[0] == size[1], "Circular core requires equal XY spans")
    if kind == "taper":
        finite(profile["top_ratio"], "top ratio", 0.01, 0.999)
    if kind == "bezier":
        path = profile["path"]
        require(isinstance(path, list) and 7 <= len(path) <= 49 and len(path) % 3 == 1, "Expected 2 to 16 cubics")
        points = [tuple(vector(pt, 2, "normalized XY", 0, 1)) for pt in path]
        ends = points[::3]
        require(ends[0] == ends[-1] and len(set(ends)) == len(ends)-1, "Expected a simple closed path")
        require(all(min(seq) == 0 and max(seq) == 1 for seq in zip(*ends)), "Endpoints must span XY")


def component_groups(recipe):
    """Match identical declarations even when instance names and placement differ."""
    groups = {}
    for key, spec in recipe["components"].items():
        codes = [spec["core_material"], *(v["material"] for v in spec["layers"])]
        record = dict(component=spec, materials={sku: recipe["materials"][sku] for sku in codes})
        payload = json.dumps(record, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
        fingerprint = hashlib.sha256(payload).hexdigest()
        group = groups.setdefault(fingerprint, dict(definition_sha256=fingerprint, definitions=[], instances=[]))
        group["definitions"].append(key)
        group["instances"].extend(v["id"] for v in recipe["instances"] if v["component"] == key)
    return list(groups.values())


def assemble(base, recipe, calculations=None):
    exact(recipe, ("materials", "base_materials", "components", "instances"), "recipe")
    stock = recipe["materials"]
    materials(stock)
    used = set()

    def kind(sku):
        require(code(sku) in stock, "Unknown material " + sku)
        used.add(sku)
        return stock[sku]["kind"]

    bases, components = recipe["base_materials"], recipe["components"]
    exact(bases, [p["id"] for p in base], "base materials")
    require(all(kind(v) == "RIGID" for v in bases.values()), "G2 base requires rigid materials")
    require(isinstance(components, dict) and 1 <= len(components) <= 32, "Expected 1 to 32 components")
    sections = {}
    for key, spec in components.items():
        exact(spec, ("profile", "core_material", "core_mm", "build", "layers"), "component")
        size = vector(spec["core_mm"], 3, "core", 0.1, 100000)
        layers = spec["layers"]
        require(isinstance(layers, list) and len(layers) <= 6, "Expected up to six layers")
        validate_profile(spec["profile"], size, spec["build"], layers)
        prev = kind(spec["core_material"])
        require(prev in ("RIGID", "FOAM"), "Expected a rigid or foam core")
        for layer in layers:
            exact(layer, ("material", "thickness_mm"), "layer")
            current = kind(layer["material"])
            # A planar sandwich may have a rigid skin over a foam core.
            skin = spec["build"] != "wrap" and prev == "FOAM" and current == "RIGID"
            require(prev != "FINISH" and (skin or KINDS.index(current) >= KINDS.index(prev)), "Invalid layer order")
            prev = current
        sections[key] = dict(core_mm=size, build=spec["build"],
                             thicknesses_mm=[s["thickness_mm"] for s in layers])
    require(used == stock.keys(), "Unused material")
    # Bind the anonymous placement receipt before restoring local identifiers.
    instances = recipe["instances"]
    ids = [p["id"] for p in [*base,*instances]]
    require(len(ids)==len(set(ids)) and "origin" not in ids,"Duplicate or reserved part name")
    alias = {k:f"P{i:03}" for i,k in enumerate(sorted(ids))}
    alias["origin"] = "origin"
    types = {k:f"S{i:03}" for i,k in enumerate(sorted(sections))}
    labels = {v:k for k,v in alias.items()}
    codes = {v:k for k,v in types.items()}
    def instance(row):
        exact(row,("id","component","relative_to","align","offset_mm"),"placement")
        return dict(id=alias[row["id"]],component=types[row["component"]],relative_to=alias[row["relative_to"]],
                    align=row["align"],offset_mm=row["offset_mm"])
    inputs = dict(base=[dict(id=alias[p["id"]],origin_mm=p["origin_mm"],size_mm=p["size_mm"]) for p in base],
                  sections={types[k]:v for k,v in sections.items()},instances=list(map(instance,instances)))
    raw, = (calculations or PanelCalculations()).run([("assembly",ALGORITHM,inputs)])
    result = deepcopy(raw)
    for row in result["instances"]:
        row.update(id=labels[row["id"]],component=codes[row["component"]],relative_to=labels[row["relative_to"]])
    for row in result["contacts"]:
        row["from"],row["to"] = labels[row["from"]],labels[row["to"]]
    # A box contact on a curved corner is only a possibility. Preserve every
    # original base contact and require a real planar face for each declared mate.
    anchors = {p["id"]: p["relative_to"] for p in result["instances"]}
    for row in result["contacts"]:
        a, b = row["from"], row["to"]
        row["optional"] = not ((a in bases and b in bases) or anchors.get(b) == a or anchors.get(a) == b)
    members = []

    def add(part, sku, owner, index, direction=None):
        mat = stock[sku]
        explode = [(part["origin_mm"][k]+part["size_mm"][k]/2-result["origin_mm"][k]
                    -result["envelope_mm"][k]/2)*0.6 for k in AXES]
        if index:
            axis = 2 if direction == "wrap" else AXES.index(direction[0])
            explode[axis] += index*max(result["envelope_mm"].values())*0.25*(-1 if direction.endswith("_min") else 1)
        members.append(dict(part, instance=owner, layer=index, material=sku, color=mat["color"],
                            stripes=mat.get("stripes"), explode_mm=explode))

    for p in base:
        add(p, bases[p["id"]], p["id"], 0)
    for item in result["instances"]:
        key = item["id"]
        spec = components[item["component"]]
        mode = spec["build"]
        for i, layer in enumerate(item["layers"]):
            profile = dict(spec["profile"])
            if mode == "wrap" and "radius_mm" in profile:
                profile["radius_mm"] += layer["offset_mm"]
            sku = spec["layers"][i-1]["material"] if i else spec["core_material"]
            part = dict(layer, id=key+"__"+str(i), kind="block", profile=profile,
                        inner=members[-1]["id"] if i and mode == "wrap" else None)
            add(part, sku, key, i, mode)
    require(len({p["id"] for p in members}) == len(members), "Conflicting solid names")
    return dict(result, **LIMITS, algorithm=ALGORITHM, members=members, base_count=len(base),
                component_groups=component_groups(recipe),
                checks_pending=["PROFILE_VALIDITY", "NET_VOLUMES", "ACTUAL_CONTACTS", "STEP", "GLB"])
