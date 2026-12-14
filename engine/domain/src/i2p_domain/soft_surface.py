"""Proposal-only surface studies, isolated from the G8 parent geometry."""
from i2p_math.contracts import exact, require
from i2p_math.execution import execute_standard
from i2p_math.geometry.soft_surface import ALGORITHM as SURFACE
from i2p_math.manufacturing.cover import ALGORITHM as COVER
from .material_plan import known_text

LIMITS = dict(schema_version="i2p-soft-surface/1.0", authority="CONCEPT_ONLY", manufacturing_status="HOLD",
              production_release="NONE", machine_execution="DISABLED")
SCOPE = ["Local rectangular replacement design using reference spans only. Parent outlines, wraps and mates do not transfer.",
         "Independent foam columns under prescribed indentation. No shear coupling, body contact solve or load rating.",
         "Sampled top cover only. No side panels, wrinkles, sewing process, nesting or cutting approval."]


def targets(geometry, recipe):
    cards = recipe["materials"]
    result = {}
    for part in geometry["members"]:
        if cards[part["material"]]["kind"] == "FOAM" and not part.get("inner"):
            result[part["id"]] = dict(instance=part["instance"], material=part["material"],
                                      specification=cards[part["material"]]["specification"],
                                      profile=part["profile"]["type"], size_mm=[part["size_mm"][k] for k in "xyz"])
    return result


def study(options, parent):
    if options is None:
        return dict(ok=True, **LIMITS, scope=SCOPE, algorithms=[SURFACE, COVER],
                    foam_members=parent, dimension_input="foam_id" if parent is not None else "size_mm",
                    instructions="Supply source, relief_mm (4 Y rows of 4 X poles) and cover. Omit compression without data.")
    dimension = "foam_id" if parent is not None else "size_mm"
    require(isinstance(options, dict), "Expected study")
    keys = [dimension, "source", "relief_mm", "cover"]
    compression = None
    if "compression" in options:
        keys.append("compression")
        spec = exact(options["compression"], ("source", "indent_mm", "curve"), "compression")
        known_text(spec["source"])
        compression = {k: spec[k] for k in ("indent_mm", "curve")}
    exact(options, keys, "study")
    known_text(options["source"])
    if parent is None:
        reference = None
        size = options["size_mm"]
    else:
        key = options["foam_id"]
        require(isinstance(key, str) and key in parent, "Select one listed non-shell foam solid")
        reference = dict(parent[key], foam_id=key)
        size = reference["size_mm"]
    require(isinstance(options["cover"], dict), "Expected cover")
    cover = dict(options["cover"])
    cover.setdefault("limits", None)
    exact(cover, ("source", "warp_axis", "strips", "allowance_mm", "reduction", "limits"), "cover")
    known_text(cover["source"])
    surface = execute_standard(SURFACE, dict(size_mm=size, relief_mm=options["relief_mm"], compression=compression))["result"]
    deformed = surface["compressed"]
    pattern = execute_standard(COVER, dict(span_mm=size[:2], free_mm=surface["free"]["heights_mm"],
                               compressed_mm=deformed["heights_mm"] if deformed else None,
                               pattern={k: v for k, v in cover.items() if k != "source"}))["result"]
    return dict(ok=True, **LIMITS, scope=SCOPE, algorithms=[SURFACE, COVER], reference=reference,
                surface=surface, pattern=pattern, status="REVIEW_SURFACE")
