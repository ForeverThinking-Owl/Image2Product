"""Read pinned component metadata and publish local surface study artifacts."""
import json
import math
from pathlib import Path
import re
from xml.etree import ElementTree as ET

from i2p_domain.mesh_formats import glb_panels
from i2p_domain.mesh_geometry import cross, dot, sub
from i2p_domain.soft_surface import LIMITS, study, targets
from i2p_math.contracts import require
from i2p_math.geometry.soft_surface import sample
from i2p_math.precision import format_number
from .cadquery_adapter import candidates, digest, parse_report, regular, run_process, write_json
from .structure_process import table
from .structure_cad import WORKER as GEOMETRY_WORKER

WORKER = Path(__file__).with_name("surface_engine.py").resolve()


def reference(folder, pin):
    if folder is None:
        require(pin is None, "Missing parent")
        return None
    root = Path(folder)
    require(root.is_absolute() and root.resolve(strict=True) == root and root.parent.name == "component-candidates"
            and re.fullmatch("[0-9a-f]{32}", root.name), "Expected a local G8 candidate")
    raw = regular(root, "receipt.json", 32768)
    require(digest(raw) == pin, "Changed component receipt")
    receipt = json.loads(raw)
    require(receipt["schema_version"] == "i2p-component-candidate/1.0" and receipt["preview_id"] == root.name
            and receipt["authority"] == "CONCEPT_ONLY" and receipt["production_release"] == "NONE", "Invalid G8 parent")

    def read(name):
        content = regular(root, name)
        require(receipt["files"][name] == digest(content), "Changed parent file " + name)
        return json.loads(content)

    return targets(read("geometry.json"), read("request.json")["recipe"])


def schedules(root, result):
    surface = result["surface"]
    w, d, _ = surface["size_mm"]
    n = surface["intervals"]
    free = sample((w, d), surface["free"]["heights_mm"])
    loaded = surface["compressed"]
    if loaded:
        pressed = sample((w, d), loaded["heights_mm"])
        pressure = surface["response"]["pressure_kpa"]
    rows = []
    for j, line in enumerate(free):
        for i, (height, _, _) in enumerate(line):
            rows.append([w*i/n, d*j/n, height, pressed[j][i][0] if loaded else "", pressure[j][i] if loaded else ""])
    table(root, "field.csv", "x_mm y_mm free_mm compressed_mm pressure_kpa", rows)
    pattern = result["pattern"]
    rows = []
    for strip in pattern["strips"]:
        for state, check in strip["checks"].items():
            rows.append([strip["id"], state, pattern["warp_axis"], *strip["seam_mm"], *strip["blank_mm"],
                         pattern["allowance_mm"], *(check["peaks"][k] for k in ("warp_extension", "weft_extension",
                                                                               "excess", "shear_deg")), check["status"]])
    table(root, "panels.csv", "strip state warp_axis seam_warp_mm seam_weft_mm blank_warp_mm blank_weft_mm "
          "allowance_mm warp_extension weft_extension excess shear_deg status", rows)


def drawing(pattern):
    """Separate blanks for review, never a fabric nesting or cutter path."""
    margin = pattern["allowance_mm"]
    width = pattern["strips"][0]["blank_mm"][0]
    font = width/50
    gap = 2.5*font
    height = math.fsum(p["blank_mm"][1]+gap for p in pattern["strips"])+gap
    svg = ET.Element("svg", xmlns="http://www.w3.org/2000/svg", width=f"{width}mm", height=f"{height}mm",
                     viewBox=f"0 0 {width} {height}", fill="#173e43")
    ET.SubElement(svg, "text", x="0", y=str(font), style=f"font-size:{font}px").text = (
        "TOP ONLY   /   WARP →   /   mm   /   REVIEW ONLY")
    y = gap
    for p in pattern["strips"]:
        a, b = p["blank_mm"]
        u, v = p["seam_mm"]
        color = "#973923" if p["id"] in pattern["failed_strips"] else "#126650"
        group = ET.SubElement(svg, "g", id=p["id"], transform=f"translate(0 {y})")
        ET.SubElement(group, "text", x="0", y=str(font), style=f"font-size:{font}px", fill=color).text = (
            f'{p["id"]}   {format_number(a)} × {format_number(b)} mm')
        ET.SubElement(group, "rect", x="0", y=str(1.5*font), width=str(a), height=str(b),
                      stroke=color, fill="#eef4f0", style=f"stroke-width:{width/800}")
        ET.SubElement(group, "rect", x=str(margin), y=str(margin+1.5*font), width=str(u), height=str(v),
                      stroke=color, fill="none", style=f"stroke-dasharray:{width/140};stroke-width:{width/900}")
        for t in pattern["warp_stations_mm"][::pattern["intervals"]//4]:
            for edge in (0, v):
                ET.SubElement(group, "circle", cx=str(margin+t), cy=str(1.5*font+margin+edge),
                              r=str(width/500), fill=color)
        y += b+gap
    return ET.tostring(svg, encoding="utf-8", xml_declaration=True)


def verify_mesh(raw, size, state):
    groups = glb_panels(raw, max_meshes=1, max_bytes=16*1024*1024, max_triangles=250000)
    require(len(groups) == 1, "Expected one surface solid")
    mesh = groups[0]
    volume = math.fsum(dot(a, cross(b, c)) for a, b, c in mesh)/6
    require(math.isclose(volume, state["volume_mm3"], rel_tol=0.002), "Surface mesh volume mismatch")
    for i, span in enumerate(size[:2]):
        values = [p[i] for tri in mesh for p in tri]
        require(abs(min(values)) < 0.01 and abs(max(values)-span) < 0.01, "Surface mesh span mismatch")
    z = [p[2] for tri in mesh for p in tri]
    require(abs(min(z)) < 0.01 and max(z) >= state["sampled_max_mm"]*0.998 and
            max(z) <= max(map(max, state["heights_mm"]))+0.01, "Surface mesh elevation mismatch")
    return dict(triangles=len(mesh), mesh_volume_mm3=volume)


def process(folder, pin, options, directory, configuration):
    result = study(options, reference(folder, pin))
    if directory is None:
        response = result.get("surface", {}).get("response", {})
        response.pop("pressure_kpa", None)
        return result
    require(options is not None, "Expected a surface study")
    root = Path(directory)
    require(root.is_absolute() and root.resolve(strict=True) == root and not any(root.iterdir())
            and root.parent.name == "surface-candidates" and re.fullmatch(r"[.]pending-[0-9a-f]{32}", root.name),
            "Expected an empty surface workspace")
    choices = candidates(configuration)
    require(choices, "Set I2P_CAD_PYTHON to a CadQuery interpreter")
    write_json(root / "study.json", result)
    out, _ = run_process(choices[0], WORKER, [], 300, cwd=root, isolated=True)
    report = parse_report(out)
    require(report.get("ok") is True, "Surface CAD failed")
    schedules(root, result)
    (root / "panels.svg").write_bytes(drawing(result["pattern"]))
    files = ["study.json", "panels.svg", "field.csv", "panels.csv", "report.json"]
    surface = result["surface"]
    for name in ("free", "compressed"):
        if surface[name] is None:
            continue
        step = regular(root, name+".step")
        require(step.startswith(b"ISO-10303-21;") and step.rstrip().endswith(b"END-ISO-10303-21;"), "Invalid STEP")
        report["states"][name].update(verify_mesh(regular(root, name+".glb"), surface["size_mm"], surface[name]))
        files.extend([name+".step", name+".glb"])
    exceeded = {p["id"]: {state: check["exceeded"] for state, check in p["checks"].items() if check["exceeded"]}
                for p in result["pattern"]["strips"] if p["id"] in result["pattern"]["failed_strips"]}
    report.update(**LIMITS, scope=result["scope"], pattern_status=result["pattern"]["status"], exceeded=exceeded,
                  response_status=surface["response"]["status"], parent_sha256=pin,
                  worker_sha256=digest(WORKER.read_bytes()), geometry_worker_sha256=digest(GEOMETRY_WORKER.read_bytes()),
                  checks=["STEP_CLOSURE", "STEP_INTERSECTION", "ANALYTIC_VOLUME", "GLB_VOLUME_AND_EXTENT"])
    write_json(root / "report.json", report)
    return dict(ok=True, files={name: digest(regular(root, name)) for name in files})
