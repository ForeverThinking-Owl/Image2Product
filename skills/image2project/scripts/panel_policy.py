"""Desktop choices for provisional stock, finishes, connections and evidence."""
EDGES = ("uMin", "uMax", "vMin", "vMax")
KINDS = {"particleboard":"EGGER_P2_", "MDF":"EGGER_MDF_", "plywood":"METSA_BIRCH_"}


def material(part, requested, catalog):
    gauge = part["finished_mm"][2]
    rows = [r for r in catalog.values() if r["family"] == "panel"
            and r["properties"]["thickness_mm"] == gauge and
            (not requested or r["id"] == requested or r["id"].startswith(KINDS.get(requested,"!")))]
    # Prefer a documented stiffness for an exploratory span check. Never infer density.
    rows.sort(key=lambda r: (-r["properties"].get("modulus_mpa",0), r["id"]))
    if not rows:
        return dict(id="PENDING", label="Unmatched panel stock", locator="No matching catalog record",
                    basis="MISSING", gauge_mm=gauge, requested=requested, alternatives=[])
    record = rows[0]
    return dict(id=record["id"], label=record["specification"], locator=record["source"]["locator"],
                source=record["source"], basis="CATALOG_CANDIDATE", grade=record["grade"],
                decision="Match gauge and requested stock. Prefer highest documented modulus for trial screening.",
                alternatives=[r["id"] for r in rows[1:]], **record["properties"])


def edges_and_faces(p, v):
    key = p["id"]
    band = v["band_mm"] if p["normal"] == "z" else 0
    band = v.get("workshop",{}).get("front_bands_mm",{}).get(key,band)
    widths = dict(vMin=band)
    widths.update(v.get("workshop",{}).get("edge_bands_mm",{}).get(key,{}))
    p["edges"] = {k:dict(id=key+"."+k, band_mm=widths.get(k,0)) for k in EDGES}
    p["surfaces"] = {}
    for side in ("min","max"):
        # Side normals are ordered from left to right. A free sheet has two visible faces.
        exposed = p["role"]=="explicit" or (p["role"]=="overlay" and side=="max") or (p["role"],side) in (
            ("moving_overlay","min"),("upper_span","max"),("lower_span","min")) or (
            p["role"] == "support" and (key=="S01") == (side=="min"))
        scope = "outside" if exposed else "inside"
        p["surfaces"][side] = dict(id=key+"."+p["normal"]+"_"+side, scope=scope,
                                   finish=v.get(scope), sample="UNVERIFIED")
    return {k:r["band_mm"] for k,r in p["edges"].items()}


def joint_options(a, b, axis, parts):
    roles = [parts[k]["role"] for k in (a,b)]
    side = axis == "x" and {parts[k]["normal"] for k in (a,b)} == {"x","z"}
    if "overlay" in roles:
        options = ["FREE","SCREW","BOND"]
    elif side:
        options = ["DOWEL","SCREW","TENON"]
    elif axis == "z":
        options = ["REST","BOND","SCREW"]
    else:
        options = ["FREE","BOND"]
    return side, options


EVIDENCE = {
    "fixture_restraint": ("Design","Specify a restraint and verify the setup. Do not remove the fixture."),
    "workshop_validation": ("Design","Check setup geometry, datum and operation order against the chosen process. Keep this study separate from machine instructions."),
    "mechanism": ("Design","Select a mechanism and sweep its travel against nearby parts. Adjust motion or mounting if clearance is unverified."),
    "fitting_qualification": ("Engineer","Verify engagement, capacity, substrate compatibility and retention."),
    "connection_selection": ("Joinery designer","Select a method, hardware specification and installation detail per interface."),
    "assembly_path": ("Assembly planner","Check insertion clearance and tool access before assembly."),
    "stability": ("Engineer","Check support and anchorage under relevant loading."),
    "fit_limits": ("Design","Derive mating tolerances from the joint specification and check the fit interval. Change the joint if the fit is unresolved."),
    "stock_specification": ("Design","Specify substrate, grade, grain and gauge. Match a technical record or revise the gauge before relying on material properties."),
    "density_for_mass": ("Design","Use a cited bulk density or screen a declared range. Leave mass and dead load conditional until supported."),
    "paired_supports": ("Engineer","Establish the support conditions before screening bending."),
    "total_load_N": ("Engineer","Establish distributed total load including self weight."),
    "modulus_MPa": ("Design","Use a cited modulus along the span, screen a conservative range or shorten the span. Deflection remains conditional."),
    "deflection_limit_mm": ("Engineer","Establish the service deflection criterion for this use."),
    "service_model": ("Engineer","Select a service model applicable to this structure.")
}


def missing_layout(facts):
    """Report unbound fields of the selected layout before attempting geometry."""
    if "members" in facts:
        return [] if "band_mm" in facts else ["band_mm"]
    needed = [k for k in ("width_mm","height_mm") if k not in facts]
    if not any(k in facts for k in ("construction","sides","top","bottom","dividers","back_mm",
                                     "divider_mount","front")):
        return needed+["construction"]
    fields = ("sides","depth_mm","thickness_mm","top","bottom","back_mm","band_mm")
    gaps = [k for k in fields if k not in facts]
    if "dividers" not in facts:
        gaps.append("dividers")
    return needed+gaps
