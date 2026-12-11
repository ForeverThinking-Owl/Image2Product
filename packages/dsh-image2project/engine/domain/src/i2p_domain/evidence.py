"""Validate declared host/user annotations against the archived raster."""
from .contracts import require, trim, length, same_number


def normalize_annotations(value, binding, info):
    fields = {"origin", "image_sha256", "image_width_px", "image_height_px", "coordinate_space", "limitations"}
    require(isinstance(value, dict) and set(value) == fields, "host annotation context: fields must match contract")
    require(value["origin"] in ("HOST_MODEL", "USER"), "annotation origin must be HOST_MODEL or USER")
    require(value["image_sha256"] == binding["image_sha256"] and
            same_number(value["image_width_px"], info["width"]) and same_number(value["image_height_px"], info["height"]),
            "host annotation image identity or raster dimensions mismatch")
    require(value["coordinate_space"] == "ORIGINAL_RASTER_PIXELS", "annotations must use original raster pixel coordinates")
    limits = value["limitations"]
    require(isinstance(limits, list) and len(limits) <= 32 and
            all(isinstance(s, str) and trim(s) and length(s) <= 1000 for s in limits),
            "invalid annotation limitations")
    return dict(value)
