"""Isolated CAD worker for a separate, dimensionally screened pivot assembly."""
import importlib.util
import json
import math
from pathlib import Path
import re
import sys

STEP = "engineering/pivot-stack.step"
ROLES = {"C-01": "SHAFT", "C-02": "LOWER_CAP", "C-03": "UPPER_CAP",
         "W-01": "LOWER_WASHER", "W-02": "THRUST_WASHER", "W-03": "UPPER_WASHER"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def inventory(model, stack):
    """Only the adapter's computed component list crosses the CAD boundary."""
    n = model["nominal_inputs"]["opening_count"]
    require(type(n) is int and 1 <= n <= 8 and stack["status"] == "PASS", "invalid pivot stack")
    arms = {p["id"]: p for p in model["parts"] if p.get("footprint") == "arm"}
    require(set(arms) == {f"{wing}-A{i}" for wing in "LR" for i in range(n + 1)}, "invalid arm set")
    roles = {**ROLES, **{"S-" + name: "SLEEVE" for name in arms}}
    components = stack["components"]
    require(isinstance(components, list) and len(components) == len(roles)
            and {p["id"] for p in components} == set(roles), "invalid pivot component set")
    for p in components:
        name = p["id"]
        require(p["role"] == roles[name] and all(
            type(p[k]) in (float, int) and math.isfinite(p[k]) and 0 <= p[k] <= 100000
            for k in ("id_mm", "od_mm", "length_mm", "z_mm"))
            and p["length_mm"] > 0 and p["id_mm"] < p["od_mm"]
            and (p["id_mm"] == 0) == name.startswith("C-"), "invalid pivot component " + name)
    return arms, components


def export_stack(cq, root, model, stack, parts):
    arms, components = inventory(model, stack)
    target = root / STEP
    require(not target.exists() and not target.is_symlink(), "pivot STEP already exists")
    assembly = cq.Assembly(name="pivot_stack_90")
    colors = {"C": cq.Color(0.24, 0.29, 0.32), "S": cq.Color(0.82, 0.55, 0.23),
              "W": cq.Color(0.13, 0.51, 0.50), "L": cq.Color(0.66, 0.39, 0.18),
              "R": cq.Color(0.74, 0.46, 0.23)}
    for name in arms:
        assembly.add(parts[name], name=name, color=colors[name[0]])
    for p in components:
        name = p["id"]
        profile = cq.Workplane("XY").circle(p["od_mm"] / 2)
        if p["id_mm"]:
            profile = profile.circle(p["id_mm"] / 2)
        solid = profile.extrude(p["length_mm"]).val().translate((0, 0, p["z_mm"]))
        require(solid.isValid() and len(solid.Solids()) == 1 and solid.Volume() > 0,
                "invalid pivot solid " + name)
        assembly.add(solid, name=name, color=colors[name[0]])
    assembly.export(str(target))


def verify_stack(root, model, stack, validator):
    """Match masses and centres, then inspect each actual face, circle and axial limit."""
    arms, components = inventory(model, stack)
    count = len(arms) + len(components)
    path = root / STEP
    remaining = [(s, s.Center(), s.Volume()) for s in validator.read_solids(path, count)]
    # Check the fixed exporter's identifiers against the register as well.
    # Geometry is matched independently of the names or OCCT iteration order.
    with path.open("rb") as stream:
        data = stream.read(validator.MAX_BYTES + 1)
    products = re.findall(rb"\bPRODUCT\s*\(\s*'([^']*)'\s*,\s*'([^']*)'", data)
    labels = re.findall(rb"\bNEXT_ASSEMBLY_USAGE_OCCURRENCE\s*\(\s*'[^']*'\s*,\s*'([^']*)'", data)
    names = [n.encode("ascii") for n in [*arms, *(p["id"] for p in components)]]
    require(len(data) <= validator.MAX_BYTES and labels == names
            and products == [(n, n) for n in [b"pivot_stack_90", *names]],
            "pivot STEP product labels differ from inventory")
    eps = validator.EPS_MM

    def take(name, z, height, area, center, edges):
        hits = [i for i, (_, c, v) in enumerate(remaining)
                if abs(validator.xy(c) - center) <= eps and abs(c.z - z - height / 2) <= eps
                and v > 0 and math.isclose(v, area * height, rel_tol=validator.VOLUME_REL)]
        require(len(hits) == 1, "pivot STEP mass or position mismatch " + name)
        solid, _, _ = remaining.pop(hits[0])
        validator.check_solid(solid, edges, z, height, name)

    for name, arm in arms.items():
        take(name, arm["base_z_mm"], arm["extrude_z_mm"], *validator.section(model, arm, 90))
    for p in components:
        outer, inner = p["od_mm"] / 2, p["id_mm"] / 2
        edges = [(r, 0j, math.tau * r) for r in (outer, inner) if r]
        area = math.pi * (outer - inner) * (outer + inner)
        take(p["id"], p["z_mm"], p["length_mm"], area, 0j, edges)
    require(not remaining, "unexpected pivot STEP solid")
    return {"status": "PASS", "solids": count, "arms": len(arms), "components": len(components),
            "units": "mm", "opening_deg": 90, "production_release": "NONE"}


def installed(name):
    """Load only fixed, installed siblings. Archived workers are evidence only."""
    spec = importlib.util.spec_from_file_location(name, Path(__file__).resolve().with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main(args):
    root = Path.cwd()
    path = root / "inputs/request.json"
    require(len(args) == 3 and Path(args[0]) == path and args[1] in ("--build", "--validate")
            and len(args[2]) <= 16384 and path.resolve(strict=True) == path and path.is_file()
            and path.stat().st_size <= 16 * 1024 * 1024, "invalid pivot worker arguments")
    request = json.loads(path.read_bytes())
    model = request["product_ir"]["nominal_geometry"]
    require(re.fullmatch(r"[a-f0-9]{64}", request["revision_sha256"]) and request["job_id"] == root.name
            and model["profile_id"] == "rotating_corner_shelf"
            and model["schema_version"] == "i2p-rotating-corner-shelf/1.0", "invalid shelf request")
    stack = json.loads(args[2])
    arms, _ = inventory(model, stack)
    if args[1] == "--build":
        import cadquery as cq
        engine = installed("rotating_shelf_engine")
        result = engine.main([str(path)])
        parts = engine.reference_parts(cq, {**model, "parts": list(arms.values())})
        export_stack(cq, root, model, stack, parts)
        return result
    validator = installed("rotating_shelf_validation")
    result = validator.validate(request)
    result["pivot_stack"] = verify_stack(root, model, stack, validator)
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1:]), separators=(",", ":"), allow_nan=False))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)[:500]}))
        sys.exit(2)
