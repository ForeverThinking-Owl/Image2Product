"""Local numerical tools. No service discovery, native code or project storage."""
from . import box_motion, interface_envelope, layers, member_layout, nesting, panels
from . import rigid_stability, spatial, structural_load, sweep_matrix, topology
from .contracts import exact, finite_tree, require


def _contacts(parts):
    require(isinstance(parts, list) and 1 <= len(parts) <= 16, "Expected 1 to 16 parts")
    for part in parts:
        exact(part, ("id", "origin_mm", "size_mm"), "box")
    return spatial.contact_rectangles({"parts": parts})


def _nest(verify, inputs):
    pieces = inputs["pieces"]
    require(isinstance(pieces, list) and 1 <= len(pieces) <= 16, "Expected 1 to 16 blanks")
    if verify:
        sheets = inputs["sheets"]
        require(isinstance(sheets, list) and 1 <= len(sheets) <= len(pieces), "Invalid sheet count")
        return nesting.verify_nesting(inputs)
    return dict(nesting.nesting_optimize(inputs), production_release="NONE", authority="ENGINEERING_DRAFT")


TOOLS = {
    "engineering.beam_sizing_ratios": structural_load.sizing_ratios,
    "engineering.floor_equilibrium": lambda **v: dict(rigid_stability.floor_equilibrium(**v), production_release="NONE"),
    "engineering.interface_envelope": interface_envelope.solve,
    "engineering.shelf_beam": panels.beam,
    "geometry.box_motion": box_motion.solve,
    "geometry.centered_row": panels.row,
    "geometry.contact_graph": topology.graph,
    "geometry.even_openings": panels.openings,
    "geometry.face_contacts": _contacts,
    "geometry.member_layout": member_layout.solve,
    "geometry.rounded_sweep": box_motion.rounded_sweep,
    "geometry.sweep_matrix": sweep_matrix.solve,
    "manufacturing.layered_assembly": layers.solve,
    "manufacturing.nesting_optimize": lambda **v: _nest(False, v),
    "manufacturing.nesting_verify": lambda **v: _nest(True, v),
    "manufacturing.panel_blank": panels.blank,
    "manufacturing.panel_metrics": panels.metrics,
}


def evaluate(name, inputs, fields):
    exact(inputs, fields)
    finite_tree(inputs)
    result = TOOLS[name](**inputs)
    finite_tree(result)
    return result
