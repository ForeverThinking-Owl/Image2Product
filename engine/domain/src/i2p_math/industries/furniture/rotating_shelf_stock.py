"""Stock and edge compensation for the two-wing shelf in the reviewed 90 degree pose."""
import math

from ...contracts import exact, require
from ...units import mm
from .rotating_corner_shelf import CAP_DIAMETER, PROFILE_ID, _footprints, derive
from .rotating_shelf_joinery import _q, _screen, _validate as _joinery
from .rotating_shelf_materials import get_material

ALGORITHM = "furniture.rotating_shelf_stock"
FIELDS = ("material_id", "band_mm", "trim_mm", "band_trim_mm", "grain", "source")
# In-plane axes, then the positive broad-face normal in the wing frame.
FRAMES = {"arm": "UVZ", "sector": "UVZ", "divider": "VZU", "back": "UZV"}
BANDS = {"arm": "BOTH_SIDES_AND_NOSE", "sector": "OUTER_ARC", "divider": "FRONT", "back": "NONE"}


def _validate(spec):
    exact(spec, FIELDS, "stock_spec")
    source = exact(spec["source"], ("locator", "applicability"), "stock source")
    for key, value in source.items():
        require(isinstance(value, str) and 0 < len(value) <= 500 and value.strip() and value.isprintable(),
                "invalid stock " + key)
    grain = exact(spec["grain"], FRAMES, "panel grain")
    for name, axes in FRAMES.items():
        require(grain[name] in (*axes[:2], "NONE"), "invalid grain axis for " + name)
    require(isinstance(spec["material_id"], str), "expected material ID")
    material = get_material(spec["material_id"])
    band = _q(mm(spec["band_mm"], "band_mm"))
    trim = _q(mm(spec["trim_mm"], "trim_mm", 0))
    ends = _q(mm(spec["band_trim_mm"], "band_trim_mm", 0))
    return material, band, trim, ends


def check_joinery(parameters, stock_spec, joinery_spec):
    """Keep nominal stations fixed. Screen both the original pattern and the reduced edges."""
    p = derive(parameters)["nominal_inputs"]
    _, band, _, _ = _validate(stock_spec)
    sizes, rows, bounds = _joinery(joinery_spec)
    problems, _ = _screen(p, sizes, rows, bounds)
    d, t = _q(p["wing_depth_mm"]), _q(p["panel_mm"])
    radius = bounds["hole_diameter_mm"][1] / 2
    web = sizes["min_web_mm"]
    arm, sector, back = rows
    # The arm recedes on both sides. Its front edge also bounds the divider.
    if min(arm[0], d - arm[1]) < band + radius + web:
        problems.append("Arm hole lacks web at a banded side.")
    # These two radial bounds also protect the divider front edge. The back
    # fillet and arm pivot strip remain covered by the original checks.
    limit = d - band - max(web, sizes["min_cover_mm"])
    extent = t + bounds["edge_depth_mm"][1]
    for label, row in (("Sector-to-divider", sector), ("Sector-to-back", back)):
        if limit <= 0 or extent**2 + (row[1] + radius)**2 > limit**2:
            problems.append(label + " bore lacks cover at the banded arc.")
    return problems


def _panel(part, p, spec, material, band, trim, ends, failures):
    name, wing = part["footprint"], part["rigid_group"]
    grain = spec["grain"][name]
    axes, normal = FRAMES[name][:2], FRAMES[name][2]
    d, t, length = (_q(p[k]) for k in ("wing_depth_mm", "panel_mm", "pivot_to_divider_mm"))
    height = _q(p["height_mm"]) - (_q(p["level_offset_mm"]) if wing == "L" else 0)
    basis, drawing_grain = ",".join(axes), grain
    if name in ("arm", "sector"):
        basis = "X,Y"
        if grain != "NONE":
            drawing_grain = ("XY" if wing == "L" else "YX")[axes.index(grain)]

    if name == "arm":
        nose = d/2 - band
        finished = [length + d/2, d]
        substrate = [length + nose, 2*nose]
        if wing == "R":
            finished.reverse()
            substrate.reverse()
        net = 2*length + math.pi*nose
    elif name == "sector":
        # Keep both straight seams at t from the circle center. The arc
        # ends move along each seam, so the sweep changes with the radius.
        radius = d - band
        finished = [math.sqrt(d*d - t*t) - float(t)] * 2
        substrate = [math.sqrt(radius*radius - t*t) - float(t)] * 2
        net = radius * (math.pi/2 - 2*math.asin(t/radius))
    elif name == "divider":
        finished, substrate = [d, height], [d - band, height]
        net = height
    else:
        finished = substrate = [d - t, height]
        net = 0

    # Dimensions are in drawing order. A directional sheet has its grain
    # along the length. A square part still has a meaningful orientation.
    rough = [side + 2*trim for side in substrate]
    sheet = (_q(material["sheet_length_mm"]), _q(material["sheet_width_mm"]))

    def fits(angle):
        if drawing_grain != "NONE" and drawing_grain != basis.split(",")[angle//90]:
            return False
        limits = sheet if angle == 0 else sheet[::-1]
        if name == "sector":
            # Compare the radical without rounding at a contact boundary.
            bound = min(limits) - 2*trim + t
            return bound > 0 and radius*radius - t*t <= bound*bound
        return all(value <= limit for value, limit in zip(rough, limits))

    rotation = next((angle for angle in (0, 90) if fits(angle)), None)
    if rotation is None:
        failures.append(part["id"] + " rough blank does not fit the sheet with the selected grain.")
    return {
        "id": part["id"], "wing": wing, "footprint": name, "material_id": spec["material_id"],
        "basis": basis, "grain_axis": grain, "grain_on_drawing": drawing_grain,
        "face_a": "+" + normal, "face_b": "-" + normal, "thickness_mm": p["panel_mm"],
        "finished_mm": list(map(float, finished)), "substrate_mm": list(map(float, substrate)),
        "rough_mm": list(map(float, rough)), "sheet_rotation_deg": rotation,
        "band_path": BANDS[name], "band_net_mm": float(net),
        "band_blank_mm": float(net + 2*ends) if net else 0,
    }


def solve(parameters, stock_spec):
    """Screen one sheet material and a continuous strip on each selected exposed edge."""
    model = derive(parameters)
    p = model["nominal_inputs"]
    material, band, trim, ends = _validate(stock_spec)
    d, t = _q(p["wing_depth_mm"]), _q(p["panel_mm"])
    failures, panels, paths, totals = [], [], {}, {}
    if _q(material["thickness_mm"]) != t:
        failures.append("Sheet thickness differs from the reviewed panel thickness.")
    for name in FRAMES:
        if material["directional"] != (stock_spec["grain"][name] != "NONE"):
            failures.append(name + " grain declaration conflicts with the material directionality.")
    if d - 2*band < CAP_DIAMETER:
        failures.append("Arm substrate must retain the pivot cap footprint.")
    if d <= band or (d - band)**2 <= 2*t*t:
        failures.append("Sector substrate must retain both straight seams and a positive arc.")
    if not failures:
        paths = _footprints(p["wing_depth_mm"], p["pivot_to_divider_mm"], p["panel_mm"],
                            p["bore_diameter_mm"], float(band))
        panels = [_panel(part, p, stock_spec, material, band, trim, ends, failures)
                  for part in model["parts"] if part["kind"] == "PANEL"]
    if not failures:
        totals = {
            "panels": len(panels), "band_runs": sum(row["band_path"] != "NONE" for row in panels),
            "band_net_mm": math.fsum(row["band_net_mm"] for row in panels),
            "band_blank_mm": math.fsum(row["band_blank_mm"] for row in panels),
            "rough_area_m2": math.fsum(math.prod(row["rough_mm"]) for row in panels) / 1_000_000,
        }
    return {
        "schema_version": "i2p-shelf-stock/1.0", "profile_id": PROFILE_ID, "units": "mm",
        "authority": "ENGINEERING_DRAFT", "production_release": "NONE", "machine_execution": "DISABLED",
        "candidate": stock_spec, "material": material, "status": "FAIL" if failures else "PASS",
        "failures": failures, "panels": [] if failures else panels, "totals": totals,
        "substrate_footprints_mm": {} if failures else paths,
        "assumptions": [
            "Each pair is width and height in the drawing basis. Face normals use wing-local U, V and Z.",
            "Sheet rotation aligns the drawing with sheet length then width. Directional grain follows length.",
            "The installed band includes the bond line. The back keeps its original round without banding.",
            "Rough rectangles include trim on every side. Net band follows the substrate contact path.",
            "Each band blank includes trim at both ends of one continuous run.",
        ],
        "unresolved": [
            "Confirm actual sheet size, thickness limits, face finish and grain matching.",
            "Check bend radius, bonding, end cuts, trim and the unbanded back edge on a sample.",
            "Individual sheet fit does not establish nesting, kerf allowance, sheet count or tool access.",
            "Verify joint clearances and pivot support separately before fabrication.",
        ],
    }
