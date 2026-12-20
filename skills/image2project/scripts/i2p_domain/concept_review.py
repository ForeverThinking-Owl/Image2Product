"""Review one proposed service surface and its supports without selecting a design."""
from functools import lru_cache
from math import fsum, prod

from panel_contract import exact, finite, integer, require
from core_client import BEAM, STRUCTURE, compute, configured


BEAM_INPUTS = ("load_N", "elastic_modulus_MPa", "deflection_limit_mm")
LIMITS = ("min_opening_mm", "min_clear_width_mm", "min_clear_height_mm", "max_parts", "screen")
DIMENSIONS = ("width_mm", "depth_mm", "height_mm")
FACES = ("front", "back", "left", "right")
ENDS = {"x": ("left", "right"), "y": ("front", "back")}
LIMITATIONS = (
    "Nominal face contacts and paths to ground only. Deck seams transfer no assumed bending moment.",
    "Each simply supported deck carries an equal share of the uniform total deck load including deck self-weight.",
    "Full member lengths and one effective elastic modulus along all spans. Linear elastic bending only.",
    "No joint capacity, local bearing, buckling, bracing, tipping, shear deformation, creep or fabrication review.",
)


def validate_surface(spec, req):
    require(isinstance(spec, dict) and spec.get("support") in ("web", "trestle", "hybrid"), "Invalid bearing system")
    section = {"web": ("web_mm",), "trestle": ("post_mm", "rail_height_mm"),
               "hybrid": ("web_mm", "post_mm", "rail_height_mm")}[spec["support"]]
    extra = ("closed_face",) if spec["support"] == "hybrid" else ()
    exact(spec, ("support", "span_axis", "bays", "deck_mm", *section, *extra), "concept")
    require(spec["span_axis"] in ("x", "y"), "Unknown span axis")
    if "closed_face" in spec:
        require(spec["closed_face"] in ENDS[spec["span_axis"]], "Closed face must be a span end")
    bays = integer(spec["bays"], "bays", 1, 3)
    for key in ("deck_mm", *section):
        finite(spec[key], key, 1e-6, 100000)
    require(isinstance(req, dict) and set(req) - set(LIMITS + BEAM_INPUTS) == {*DIMENSIONS, "access"},
            "Invalid concept requirements")
    if "screen" in req:
        require(req["screen"] in FACES, "Invalid screen face")
    faces = req["access"]
    require(isinstance(faces, list) and len(faces) <= 4 and all(f in FACES for f in faces)
            and len(set(faces)) == len(faces), "Use distinct access faces")
    require(faces or "min_opening_mm" not in req, "Specify an access face for the opening")
    for key in (*DIMENSIONS, "min_opening_mm", "min_clear_width_mm", "min_clear_height_mm", "deflection_limit_mm"):
        if key in req:
            finite(req[key], key, 1e-6, 100000)
    for key in ("load_N", "elastic_modulus_MPa"):
        if key in req:
            finite(req[key], key, 1e-9, 1e9)
    if "max_parts" in req:
        integer(req["max_parts"], "max_parts", 1, 100000)
    return bays


def _geometry(spec, req, bays):
    axis = spec["span_axis"]
    cross = "y" if axis == "x" else "x"
    transverse = "depth" if axis == "x" else "width"
    ends = ENDS[axis]
    dims = dict(width=req["width_mm"], depth=req["depth_mm"], height=req["height_mm"],
                deck=spec["deck_mm"])
    dims["bay"] = dims["width" if axis == "x" else "depth"] / bays
    if "web_mm" in spec:
        dims["web"] = spec["web_mm"]
    if "post_mm" in spec:
        dims.update(post=spec["post_mm"], rail=spec["rail_height_mm"])
    if bays > 1:
        dims["half"] = dims["post" if "post" in dims else "web"] / 2
    members, links, gaps = [], [], []

    def xyz(along, across, vertical):
        return [along, across, vertical] if axis == "x" else [across, along, vertical]

    def add(key, kind, role, size, offset, end="min", side="min", level="min", dz="0"):
        members.append(dict(id=key, kind=kind, role=role, size=xyz(*size), relative_to="envelope",
                            align=xyz(end, side, level), offset=xyz(offset, "0", dz)))

    def link(a, b, relation="supported_by"):
        links.append({"from": a, "to": b, "relation": relation})

    def gap(a, b, direction):
        gaps.append({"from": a, "to": b, "axis": direction, "minimum": "0"})

    # End bearings are flush with the outer edges. Interior bearings straddle each seam.
    bearings = []
    for i in range(bays + 1):
        end = "max" if i == bays else "min"
        offset = "+".join(["bay"] * i) + "-half" if 0 < i < bays else "0"
        face = ends[0] if i == 0 else ends[1] if i == bays else None
        web = spec["support"] == "web" or (face is not None and face == spec.get("closed_face"))
        bearing = ("web" if web else "rail") + str(i)
        if web:
            add(bearing, "panel", "web", ("web", transverse, "height-deck"), offset, end)
        else:
            add(bearing, "rail", "bearing", ("post", transverse, "rail"), offset, end, level="max", dz="-deck")
            for side in ("min", "max"):
                post = f"post{i}_{side}"
                add(post, "post", "leg", ("post", "post", "height-deck-rail"), offset, end, side)
                link(bearing, post)
            gap(f"post{i}_min", f"post{i}_max", cross)
        if bearings:
            gap(bearings[-1], bearing, axis)
        bearings.append(bearing)
    for i in range(bays):
        deck = f"deck{i}"
        add(deck, "panel", "deck", ("bay", transverse, "deck"), "+".join(["bay"] * i) or "0", level="max")
        link(deck, bearings[i])
        link(deck, bearings[i + 1])
        if i:
            link(f"deck{i-1}", deck, "attached_to")
    definition = dict(members=members, connections=links, clearances=gaps)
    return dict(definition=definition, values_mm=dims)


class Study:
    """One pinned Core instance per search. Replays start with a fresh study."""

    def __init__(self):
        self.client = configured()
        self.beam = lru_cache(maxsize=64, typed=True)(self._beam)
        self.ratios = lru_cache(maxsize=128, typed=True)(self._ratios)

    def measure(self, name, inputs):
        row, = self.client.calculate([(name, inputs)])
        return row["result"]

    def _beam(self, span, depth, thickness, load, modulus):
        args = dict(span_mm=span, depth_mm=depth, thickness_mm=thickness,
                    total_load_N=load, elastic_modulus_MPa=modulus)
        return args, self.measure(BEAM, args)["max_deflection_mm"]

    def _ratios(self, deflection, limit):
        return sizing(deflection, limit, self.measure)


def _bending(members, req, bays, axis, study):
    if "load_N" not in req or "elastic_modulus_MPa" not in req:
        return [], None, None
    cases = []
    peak = {"deck": 0.0, "bearing": 0.0}
    for p in members:
        if p["role"] not in peak:
            continue
        deck = p["role"] == "deck"
        span, depth, thickness = p["size_mm"]
        if deck != (axis == "x"):
            span, depth = depth, span
        # End rails collect one half-bay reaction. Shared rails collect two.
        load = req["load_N"] / bays
        if not deck and p["id"] in ("rail0", f"rail{bays}"):
            load /= 2
        args, sag = study.beam(span, depth, thickness, load, req["elastic_modulus_MPa"])
        peak[p["role"]] = max(peak[p["role"]], sag)
        cases.append(dict(target=p["id"], algorithm=BEAM, inputs=args.copy(), deflection_mm=sag))
    return cases, peak["deck"], peak["bearing"]


def assess_layout(definition, values_mm, study):
    """Map design connections to arcs and interpret measured geometry on the desktop."""
    members = definition["members"]
    labels = {m["id"]: (m["kind"], m["role"]) for m in members}
    links = definition["connections"]
    arcs = []
    for link in links:
        a, b = link["from"], link["to"]
        require(link["relation"] in ("attached_to", "supported_by"), "Invalid connection relation")
        arcs.append([b, a])
        if link["relation"] == "attached_to":
            arcs.append([a, b])
    numeric = [{k: m[k] for k in ("id", "size", "relative_to", "align", "offset")} for m in members]
    model = dict(members=numeric, arcs=arcs, clearances=definition["clearances"])
    measured = study.measure(STRUCTURE, dict(definition=model, values_mm=values_mm))
    if "missing_parameters" in measured:
        return dict(status="NEED_PARAMETERS", missing=measured["missing_parameters"])
    if "geometry_error" in measured:
        return dict(status="REVISE", issue=measured["geometry_error"])
    parts = {p["id"]: dict(p, kind=labels[p["id"]][0], role=labels[p["id"]][1]) for p in measured["parts"]}
    faces = {frozenset((c["from"], c["to"])): c for c in measured["contacts"]}
    for link in links:
        a, b = link["from"], link["to"]
        face = faces.pop(frozenset((a, b)), None)
        if not face:
            return dict(status="REVISE", issue=f"Missing face contact: {a} / {b}")
        if link["relation"] == "supported_by" and (face["normal_axis"] != "z" or
                parts[a]["origin_mm"]["z"] <= parts[b]["origin_mm"]["z"]):
            return dict(status="REVISE", issue=f"Support must be directly below {a}: {b}")
    if len(measured["components"]) != 1:
        return dict(status="REVISE", issue="Disconnected assembly")
    if set(measured["reachable_ids"]) != parts.keys():
        return dict(status="REVISE", issue="No declared connection path to ground")
    for gap in measured["clearances"]:
        if gap["minimum_mm"] < 0 or gap["actual_mm"] + 1e-7 < gap["minimum_mm"]:
            return dict(status="REVISE", issue="Invalid or insufficient gap: " + gap["from"] + " / " + gap["to"])
    return dict(status="REVIEW_CONTACTS" if faces else "READY_FOR_REVIEW", parts=list(parts.values()),
                connections=links, ground_ids=measured["ground_ids"], clearances=measured["clearances"],
                undeclared_contacts=list(faces.values()))


def evaluate(spec, requirements, study):
    """Check declared dimensions, face access and conditional surface deflection."""
    req = requirements
    bays = validate_surface(spec, req)
    parametric = _geometry(spec, req, bays)
    geometry = assess_layout(**parametric, study=study)
    checks = []
    metrics = dict(volume_mm3=None, part_count=None, openings_mm={}, opening_mm=None, clear_height_mm=None,
                   deflection_mm=None, deck_deflection_mm=None, rail_deflection_mm=None)
    review = dict(status="FAIL", geometry_status=geometry["status"], members=[], connections=[], checks=checks,
                  metrics=metrics, missing=[k for k in BEAM_INPUTS if k not in req], limitations=list(LIMITATIONS),
                  load_paths=[], beam_cases=[], parametric=parametric, authority="CONCEPT_ONLY", production_release="NONE")

    def check(metric, value, limit, unit, target="assembly", ceiling=False):
        status = "INCOMPLETE"
        if value is not None and limit is not None:
            ok = value <= limit if ceiling else value >= limit
            status = "PASS" if ok else "FAIL"
        margin = None if status == "INCOMPLETE" else limit - value if ceiling else value - limit
        checks.append(dict(metric=metric, status=status, value=value, limit=limit, unit=unit, target=target,
                           operator="<=" if ceiling else ">=", margin=margin))

    fits = geometry["status"] == "READY_FOR_REVIEW"
    check("fit", int(fits), 1, "boolean")
    if geometry["status"] == "NEED_PARAMETERS":
        review["missing"].extend(geometry["missing"])
        review["issue"] = "Missing geometry parameters"
        return review
    if not fits:
        review["issue"] = geometry.get("issue", "Unexpected contact between adjacent supports")
        return review

    members = [dict(id=p["id"], kind=p["kind"], role=p["role"],
                    origin_mm=[p["origin_mm"][a] for a in "xyz"], size_mm=[p["size_mm"][a] for a in "xyz"])
               for p in geometry["parts"]]
    links = geometry["connections"]
    review.update(members=members, connections=links)
    supports = {p["id"]: [] for p in members}
    for link in links:
        if link["relation"] == "supported_by":
            supports[link["from"]].append(link["to"])
    for p in members:
        if p["role"] == "deck":
            for bearing in supports[p["id"]]:
                path = [p["id"], bearing]
                review["load_paths"].extend([path + [leg] for leg in supports[bearing]] or [path])

    axis = spec["span_axis"]
    gaps = geometry["clearances"]
    along = max(g["actual_mm"] for g in gaps if g["axis"] == axis)
    across = next((g["actual_mm"] for g in gaps if g["axis"] != axis), 0)
    ends = ENDS[axis]
    screens = [face for face, i in zip(ends, (0, bays)) if f"web{i}" in supports]
    openings = {face: 0 if face in screens else across if face in ends else along for face in FACES}
    metrics["screen_faces"] = screens
    if "screen" in req:
        check("screen", int(req["screen"] in screens), 1, "boolean", req["screen"])
    metrics.update(volume_mm3=fsum(prod(p["size_mm"]) for p in members), part_count=len(members),
                   openings_mm=openings, opening_mm=min((openings[f] for f in req["access"]), default=None),
                   clear_height_mm=min(p["size_mm"][2] for p in members if p["id"] in geometry["ground_ids"]))
    for face in req["access"]:
        check("access", int(openings[face] > 0), 1, "boolean", face)
    # A usable entrance can be the largest gap on a face. A recorded clear
    # width applies to every front bay, including the narrower end bays.
    if "min_clear_width_mm" in req:
        front = [g["actual_mm"] for g in gaps if g["axis"] == "x"] if axis == "x" else [openings["front"]]
        metrics["front_bays_mm"] = front
        check("min_clear_width_mm", min(front), req["min_clear_width_mm"], "mm", "front")
    if "min_opening_mm" in req:
        check("opening_mm", metrics["opening_mm"], req["min_opening_mm"], "mm")
    if "min_clear_height_mm" in req:
        check("clear_height_mm", metrics["clear_height_mm"], req["min_clear_height_mm"], "mm")
    if "max_parts" in req:
        check("part_count", len(members), req["max_parts"], "count", ceiling=True)

    cases, deck, rail = _bending(members, req, bays, axis, study)
    review["beam_cases"] = cases
    if spec["support"] != "web":
        review["limitations"].append("Rail reactions are spread uniformly. Rail self-weight is excluded. "
                                     "The surface estimate sums peak deck and peak rail deflection.")
    if cases:
        metrics.update(deck_deflection_mm=deck, rail_deflection_mm=rail, deflection_mm=deck + rail)
    check("deflection_mm", metrics["deflection_mm"], req.get("deflection_limit_mm"), "mm", ceiling=True)
    states = {c["status"] for c in checks}
    review["status"] = "FAIL" if "FAIL" in states else "INCOMPLETE" if "INCOMPLETE" in states else "WITHIN_ASSUMPTIONS"
    return review


def sizing(deflection, limit, measure=compute):
    return measure("engineering.beam_sizing_ratios",dict(deflection_mm=deflection,limit_mm=limit))


def beam_bounds(span, depth, thickness, deflection, limit, ratios=sizing):
    """Invert a reviewed shelf_beam case one variable at a time, holding total load and E fixed."""
    if limit <= 0 or deflection <= 0:
        return None
    factors = ratios(deflection, limit)
    factor = factors["thickness_factor"]
    ratio = factors["depth_factor"]
    return dict(min_thickness_mm=thickness * factor, max_span_mm=span / factor,
                min_depth_mm=depth * ratio, allowance_mm=limit)


def section_estimator(req, study):
    """Order single-bay sections. Every shortlisted layout still requires evaluate()."""
    def estimate(spec):
        require(validate_surface(spec, req) == 1, "Only single-bay section estimates are supported")
        width, depth, height = (req[k] for k in DIMENSIONS)
        span, cross = (width, depth) if spec["span_axis"] == "x" else (depth, width)
        deck, post, rail = spec["deck_mm"], spec.get("post_mm", 0), spec.get("rail_height_mm", 0)
        webs = {"web": 2, "trestle": 0, "hybrid": 1}[spec["support"]]
        frames = 2 - webs
        legs = height - deck - rail
        volume = (span * cross * deck + webs * spec.get("web_mm", 0) * cross * (height - deck)
                  + frames * post * (cross * rail + 2 * post * legs))
        along = span - webs * spec.get("web_mm", 0) - frames * post
        across = cross - 2 * post
        ends = ENDS[spec["span_axis"]]
        openings = {face: (0 if webs == 2 or face == spec.get("closed_face") else across)
                    if face in ends else along for face in FACES}
        result = dict(clear_height_mm=legs, part_count=1 + webs + 3 * frames, volume_mm3=volume,
                      opening_mm=min((openings[f] for f in req["access"]), default=None),
                      front_mm=openings["front"],
                      deck=None, bearing=None, deflection_mm=None)
        if all(key in req for key in BEAM_INPUTS):
            load, limit = req["load_N"], req["deflection_limit_mm"]
            modulus = req["elastic_modulus_MPa"]
            a = study.beam(span, cross, deck, load, modulus)[1]
            b = study.beam(cross, post, rail, load / 2, modulus)[1] if frames else 0
            result.update(deck=beam_bounds(span, cross, deck, a, limit - b, study.ratios),
                          bearing=beam_bounds(cross, post, rail, b, limit - a, study.ratios) if frames else None,
                          deck_deflection_mm=a, rail_deflection_mm=b, deflection_mm=a + b)
        return result

    return estimate
