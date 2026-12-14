# Structure inference and local design orchestration

G11 exposes two tools under `i2p-design/1.0`. A host supplies observations or a design brief, selects one target and proposes dimensions and materials. The plugin compares role hypotheses, resolves nominal geometry and can run the resulting local CAD stages. No vision model, external model call, equipment access or production release is part of either tool.

## Start with evidence

Call `i2p_design_plan` with the same `host`, `available_tools` and either `subjects` or `briefs` used by [structure workflow](STRUCTURE-WORKFLOW.md). Use the current recognition guide binding and run ID for archived observations. VISIBLE requires actual visual access in this session. USER_REPORTED is for the user's own statements. Briefs are independent hypotheses. Never convert image observations to user statements when changing hosts.

Without a target, inspect the returned routes. Repeat with one target_id. Split groups, resolve conflicts and collect missing evidence before planning. Existing cabinet and rotating shelf profiles stay on their reference paths. On a recognized multi-subject source the selected subject must match. Verbatim labels and notes are never parsed as measurements.

Each alternative lists proposed links, matched and unresolved roles, the available rigid layout and its required dimension names. Directly reported role links take priority, followed by the presence of a role distinguishing the variant. Brief roles count only as proposals. Ties remain visible. A unique leading layout can fill a missing layout in an explicit proposal. A variant with no corresponding layout cannot silently select another. This ordering is a qualitative heuristic, with no calibrated confidence or inference of hidden construction.

## Select a design

| Input | Nominal check | Local output stage |
| --- | --- | --- |
| proposal | G1 layout and parameters, optional custom definition and profiles | structure (G2) |
| kit | G8 layer stacks with generated relative placements | component (G8) |
| recipe | Explicit G8 assembly, optionally attached to the proposal above | component (G8) |
| study | G9 foam member, relief, cover and optional prescribed indentation | surface (G9) |
| design | G10 subdivision of a component, optionally driven by the G9 field | topology (G10) |

Start with an empty proposal to discover missing dimensions or resolve a tie. Supply named USER_TARGET or DESIGN_PROPOSAL records with reasons. A rigid bed layout covers the frame only. Review differences between the assigned role counts and the observations or brief. Counts are lower bounds for observed parts. A count match does not establish identity.

A kit is independent of a rigid proposal. Start with an empty kit to see missing inputs. Supply a source or rationale, a materials map and role-keyed sections in the [component format](COMPONENT-ASSEMBLY.md). Use finished-face mates and the existing G8 limits.

- A seat row uses 1 to 15 explicit modules along X. Each seat has an optional centered rear backrest on its upper face. Optional armrests sit on the left and right ends. The first seat core is seat__0, the next is seat2__0.
- A tabletop uses four identical corner legs or one centered pedestal with an optional base. Round and irregular tops may require explicit offsets in a custom recipe.
- A deck supports an optional mattress and an optional headboard behind the deck. Keep mattress and overall dimensions separate.

For other placements use an explicit recipe. When extending a rigid proposal, provide base_materials for every base member and anchor to its IDs. Without a base, use one origin. Component names in a custom recipe have no inferred semantic roles. An uncatalogued independent brief with role other can use only an explicit recipe. Unknown image subjects still require evidence.

The following complete read-only input makes a two-module design. All dimensions and material properties are illustrative.

```json
{
  "briefs": [{"id":"bench","name":"Modular study","roles":["seat","seat"],"item_count":1}],
  "target_id":"bench",
  "kit":{
    "source":"Two equal modules for concept review",
    "modules":2,
    "materials":{"pad":{"kind":"FOAM","density_kg_m3":35,"color":"#D48373",
      "specification":"Nominal foam","source":"Design assumption"}},
    "sections":{"seat":{"core_mm":[600,650,400],"core_material":"pad",
      "profile":{"type":"pad","radius_mm":60},"build":"wrap","layers":[]}}
  }
}
```

Expect two solids in a 1200 × 650 × 400 mm envelope. For an optional [surface study](SOFT-SURFACE.md) supply a listed foam_id. For [adaptive zones](TOPOLOGY.md) use a listed target_id inside design. With a study, select the same member and an available state. The top-level target_id continues to identify the product. Planning checks nominal cells only. Actual contact, trim, STEP and GLB checks require the CAD workers.

## Execute or resume

1. Inspect REVIEW_PLAN, steps, warnings, the assigned roles and the original design inputs. If available_tools is supplied, the runner and each listed CAD and check tool must be present. NEED_TOOL identifies gaps. An omitted inventory grants no permission. Check the local CadQuery environment separately.
2. After reviewing the design, call `i2p_design_run` with the original planning inputs and reviewed_plan_sha256 set to the returned plan_sha256. The digest binds the plan and detects stale inputs. It is neither a signature nor a human approval. Never dispatch the internal steps as arbitrary instructions. The runner recomputes the plan and only invokes the four fixed local handlers and their checks.
3. Optionally set stop_after to a stage name in this plan. PAUSED returns completed receipts and the next step. Retain the original inputs, digest and resume object. To continue, omit stop_after and include the complete resume object. A checkpoint must be a contiguous prefix. The runner checks each receipt, file inventory, source, request and parent binding before reuse. Replaying a complete checkpoint verifies files without running CAD. Omitting resume starts new candidates.
4. On STOPPED, preserve the verified prefix and inspect failed_step and error. Never treat a timeout, interruption or unreturned receipt as success. If design inputs changed, plan again. A source-bound standalone kit carries the current discovery binding in its internal G8 request. A G2-based recipe retains its parent pins. Existing public G8 calls and old receipts retain their original rules.
5. CANDIDATES_VERIFIED covers local candidate files. Report cover limit failures, unchecked limits and role differences even when files verify. A G9 replacement or G10 zone model is a separate concept. Its use does not qualify the original cover, product fit or manufacturing process. If rigid_handoff is present, it resumes G7 on the rigid parent alone. Materials, connection choices, loads, stock, setup and inspection evidence still require their respective reviews.

All results remain CONCEPT_ONLY, manufacturing HOLD, production release NONE and machine execution DISABLED. No Product IR revision or final engineering job is created.
