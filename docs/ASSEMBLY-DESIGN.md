# G19 component connections and assembly

The three read-only tools extend a [G18 process study](PROCESS-ROUTING.md). They use sourced parts or replay a [G17 inventory](SUPPLY.md) and its G16 geometry. Each tool takes the previous **inputs** plus the current digest and new declarations. Preserve archived run_id and source_binding_sha256 at the outer level on every call. Keep any verified component checkpoint in study.bom. Do not pass generated results, file paths or replacement geometry.

| Call | Add | Review |
| --- | --- | --- |
| i2p_assembly_model | study, route_sha256, anchor_part_id and any placements or interfaces | Contacts, declared gaps, options and issues |
| i2p_assembly_design | model_sha256 and decisions | Attachment graph, layouts, BOM allocation and design_sha256 |
| i2p_assembly_check | design_sha256 and scenario | Endpoint checks, continuous placement paths, access, numbered SVG and guide |

A digest binds inputs and results, including upstream evidence. Changes to inventory, placement or joints require replay. The tool does not alter a design, write a revision, execute machinery or issue a production release. The [reviewed cabinet motion route](ASSEMBLY-SEQUENCE-SEARCH.md) retains its strict connected dowel requirements.

## Model the relationships

Use 2–16 parts and one fixed anchor. For independent parts, placements maps every G18 part ID to origin_mm (three numeric coordinates) and axes. The three letters in axes assign the stock dimensions to world axes in order. For example yzx maps the first dimension to Y, second to Z and third to X. Origins denote lower corners. Use a permutation of xyz. G17 geometry keeps its original placements. Check actual formed or developed geometry separately.

The registered face calculation identifies positive-area contacts, excluding isolated edges and points. Positive interior overlaps of rectangular members are conflicts. Curved and nested-layer envelopes require separate review. The contact tolerance is 1e-7 mm. Contact does not establish the assembly method. For a separated hinge or slide, optionally list interfaces with from, to, axis, max_gap_mm and source. The parts must have a positive gap on that axis and positive common projection on both other axes.

Review each contact ID. Copy decision_template and replace known null entries with method and source plus the fields below. Leave uncertain decisions open. Geometric contact alone never selects a fastener. Only FREE omits the pair from the attachment graph. REST represents bearing contact without retention.

## Design connections

| Method | Additional fields and scope |
| --- | --- |
| FREE, REST, BOND | No extra fields. Bond suitability requires external evidence. |
| WELD, SEW | A corresponding G18 joining operation must reference the same parts. |
| DOWEL | count, row_axis, pitch_mm, embed_from_mm, embed_to_mm, depth_from_mm, depth_to_mm, min_embed_mm, min_axial_clearance_mm, min_edge_web_mm, min_bottom_web_mm and min_between_holes_mm |
| SCREW | count, entry_part_id, row_axis, pitch_mm, min_embed_mm, min_edge_web_mm and min_bottom_web_mm |
| TENON | entry_part_id, width_mm, height_mm, depth_mm, min_edge_web_mm and min_bottom_web_mm |
| HINGE | count, axis and numeric travel in degrees. Compare against opening_deg. |
| SLIDE | count, axis, numeric travel and sourced numeric travel_limit_mm in mm. |

Use positive decimal strings for joint dimensions and margins except the numeric mechanism fields. Use a whole count of 1–16. A hardware method can specify item_id from the G17 accessory lines. If omitted, the tool selects only a unique eligible item based on family, associations, listed material compatibility and quantity. Supported record families are dowel, cylindrical_dowel, screw, hinge, overlay_hinge, slide and linear_slide. Review actual interface details before selecting. Reconcile quantities across all contacts. Other accessory families remain outside this connection allocation.

The dowel row reuses the paired-hole solver, including local frames, embedment, spacing, edge and bottom web. The first contact part owns the preinstalled dowels. The screw screen assumes a straight through path across the entire entry part and checks nominal penetration into the receiver. The tenon is a centered footprint in the returned in_plane_axes order. The entry part carries the tenon. No machining geometry is created. Positive edge builds need a separate substrate check. Hinge and slide limits describe intended motion only. No rotational sweep, thread engagement, press fit, strength, bending, flexible contact, adhesive or joint retention analysis is implied.

## Search and interpret a placement sequence

Supply a scenario with source, initial_translations_mm, workspace_mm, fixtures, tool_access, precedence, route_policy and max_search_checks. Use signed decimal strings for motion coordinates. Origins and dimensions from the nominal model are normalized to eight fractional places for the existing exact motion solver. Check all declared dimensions and physical clearances independently.

- Supply an initial XYZ translation for every part. Only the anchor starts at zero. All parts remain present and end at zero. Each move must join an already placed neighbour and respect all before/after precedence pairs between moving parts.
- Define workspace_mm with lower_mm and upper_mm. Each stationary fixture needs id, origin_mm and size_mm. Use an explicit empty list only when the scenario has no fixtures.
- Tool checks take id, checkpoint, part_id, face_axis, face_side (min or max), target_mm on the nominal face in world coordinates, envelope_size_mm and positive approach_mm. Use INITIAL, FINAL or AFTER:part_id. Only the listed stationary normal approaches are checked. Missing tool checks leave overall review incomplete.
- DIRECT_ONLY tries a single translation. DIRECT_AND_AXIS_ORDER also tries monotone axis permutations. The string max_search_checks ranges from "1" to "128". A budget stop and exhaustion of the declared family are distinct. Neither proves general impossibility.

The registered engineering.component_sequence_search operation shares the existing exact swept-box and preinstalled-dowel checks. States are sets of placed parts. Search keeps the first witness. Boundary contact is allowed. Other joint geometry, changing orientation, simultaneous motion, flexible deformation, support during staging, grasping and installer access remain outside the model. A route can be geometrically clear while the overall result stays INCOMPLETE.

Inspect search.initial, final_static_verification, diagnostics, tool results and the ordered placements. The numbered exploded_svg shows the declared staging positions. Its projected envelopes can obscure each other. Guide steps give translation waypoints and relationship IDs. A reverse envelope path is suppressed for bonds, welds, seams, dowels and tenons. For other joints, verify release and support before using any reverse-path proposal. No reverse tool sequence is certified.

## Small reproducible study

Run from the repository root. This synthetic bearing contact deliberately omits tools. Expect a placement witness and an incomplete tool review.

```sh
python3 - <<'PY'
import json, subprocess
def call(name, q):
    return json.loads(subprocess.check_output(
        ["node", "skills/image2project/scripts/image2project.mjs", "call", "i2p_"+name, "--input", "-"],
        text=True, input=json.dumps(q)))
study = dict(parts=[dict(id=k, material_id="wood", form="block", size_mm=[100,100,30],
                         source="Illustrative drawing") for k in ("base","cap")], assembly_mm=[100,100,60])
plan = call("process_plan", study)
q = dict(study=study, route_sha256=plan["route_sha256"], anchor_part_id="base",
         placements={k:dict(origin_mm=[0,0,z], axes="xyz") for k,z in (("base",0),("cap",30))})
graph = call("assembly_model", q)
q.update(model_sha256=graph["model_sha256"], decisions={"C001":dict(method="REST",source="Example intent")})
design = call("assembly_design", q)
scenario = dict(source="Illustrative free space", initial_translations_mm={"base":["0"]*3,"cap":["0","0","80"]},
                workspace_mm=dict(lower_mm=["-10"]*3, upper_mm=["200"]*3), fixtures=[], tool_access=[],
                precedence=[], route_policy="DIRECT_ONLY", max_search_checks="16")
result = call("assembly_check", dict(q, design_sha256=design["design_sha256"], scenario=scenario))
print(result["search_status"], result["status"], result["guide"]["steps"])
PY
```
