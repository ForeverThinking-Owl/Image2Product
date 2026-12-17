"""Guidance for the two supported desktop design stages."""
METHODS = {'furniture.parametric_structure': {'version': '1.0.0', 'assumptions': ['Axis-aligned solid boxes in millimetres, z up. The 1e-7 mm numerical boundary is shared with nominal face contacts.', 'Connections describe geometry only. No material, load, stability, joint strength, manufacturing tolerance or execution approval.']}, 'manufacturing.layered_assembly': {'version': '1.0.0', 'assumptions': ['Rigid nominal axis-aligned envelopes without compression or adhesive allowance.', 'Envelope interference is conservative. Actual profile contact requires CAD verification.']}}
GUIDE = {
    "structure": ("furniture.parametric_structure", "i2p_structure_draft",
                  "Keep user targets fixed. Review member contacts and all unassigned roles."),
    "component": ("manufacturing.layered_assembly", "i2p_component_assembly",
                  "Use finished faces for mates. Recheck layer order, profile radii and interference."),
}

def guide(stages=None):
    rows = []
    for stage, (key, tool, rule) in GUIDE.items():
        if stages is None or stage in stages:
            item = METHODS[key]
            rows.append(dict(stage=stage, tool=tool, rule=rule, algorithm=key, version=item["version"],
                             assumptions=item["assumptions"]))
    return rows
