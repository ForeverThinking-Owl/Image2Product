# Structure workflow and agent handoff

Use `i2p_structure_workflow` to route a collection, draft one proposal or continue a local study. The host interprets images, makes design proposals, obtains permissions and chooses which calls to execute. The workflow never issues a write call on the host's behalf. It can run a local readback against the existing drilled STEP for G4. It publishes no files, revisions, external uploads or machine instructions.

## Route a collection

Supply current [host capabilities](PRODUCT-DISCOVERY.md#adapt-to-the-session) and exactly one of the following collections, each containing 1 to 16 unique IDs.

- **subjects** follows the G0 evidence contract. For an archived image, supply run_id and the current source_binding_sha256 from i2p_recognition_guide. VISIBLE requires an archived image and declared visual access. After recognition of several products, obtain one confirmed selection before proposing a design. Refresh the guide after any source change.
- **briefs** contains independent design hypotheses. Use these to explore ideas without an archived raster. Each entry has id, name, roles from the discovery catalog, item_count and optional notes. A brief cannot carry image evidence or a run binding. Keep unverified label text in notes. No note sets a dimension, scale, material, selection or measured fact.

For example, submit this request using MCP or `image2project call i2p_structure_workflow --input /absolute/path/request.json`.

```json
{
  "briefs": [
    {"id":"pair","name":"Two tables","roles":["tabletop","tabletop"],"item_count":2},
    {"id":"single","name":"Round table idea","roles":["tabletop","pedestal","base"],"item_count":1},
    {"id":"seat","name":"Upholstered chair","roles":["seat","backrest","cushion"],"item_count":1}
  ]
}
```

Read each route before choosing a target. Split groups into distinct items and assign labels individually. Multiple directly reported tabletops also trigger SPLIT_GROUP. Missing evidence and mixed families remain unresolved. Follow the G0 reference action for registered cabinet and rotating shelf profiles. Upholstery remains outside the rigid workflow. When component_option is available, the host can choose a separate [component study](COMPONENT-ASSEMBLY.md). At the G2 checkpoint this option carries the original base pins. For independent seating ideas start with a new explicit recipe, without a run binding or inherited evidence. An unknown object never defaults to a cabinet.

## Propose one structure

Set target_id and submit a proposal containing layout, optional parameters, optional profiles and definition only for custom designs. For the example, select single and use the complete [round table proposal](STRUCTURE-CAD.md#generate-a-candidate). Start with just the layout to discover missing parameters. Use explicit USER_TARGET values or reasoned DESIGN_PROPOSAL records. An overall bed height including a headboard is unsuitable for a platform height.

The shared catalog defines the supported scope. A rigid table needs one tabletop. FRAME_ONLY covers a single deck and rigid bed members, excluding mattresses, soft coverings and headboards. A [custom definition](PARAMETRIC-STRUCTURE.md) may rearrange the permitted roles without changing plugin code. The workflow checks the G4 limit of 16 members before proposing CAD. Existing direct G1 and G2 calls remain available outside this narrower workflow.

G1 returns the draft, the scope and the distinction between observations and proposals. Review the dimensions and geometry before calling the proposed CAD tool. next_call contains the tool name, initial arguments and fields to fill. An empty fill list grants no permission. Optional available_tools lists the current session's relevant tool names. If a required call is absent the workflow returns NEED_TOOL and pending_status. If the list is omitted, listed_by_host stays null. Neither a declaration nor a listed tool proves provider readiness.

## Continue across hosts

Save the original target_id and the pairs below from actual write results. The next host must have authorized access to the same local snapshots. Put the contiguous pairs in resume. Pass target_id, the original run_id when applicable, and current host capabilities at the top level. Never resubmit subjects, a proposal or a new source binding when resuming.

| Last saved output | Add to resume | Read-only result | Host action |
|---|---|---|---|
| G2 CAD | preview_id and receipt_sha256 | NEED_PLAN with members and ordered contacts | Complete [plan](STRUCTURE-PROCESS.md) and call i2p_structure_process |
| G3 study | study_id and study_sha256 | NEED_SCENARIO with verification and stock templates | Fill assembly and stability, optionally resistance, and call this workflow with scenario |
| G4 screen | No new pins | REVIEW_FOR_PACKAGE, checks and holds | Review failures. Fill stock and pass the same scenario to [i2p_structure_package](STRUCTURE-PACKAGE.md) for diagnostic files |
| G5 package | package_id and package_sha256 | G6 preflight with inherited holds and setup requirements | Supply [profile and optional trial](STRUCTURE-PREFLIGHT.md) using the unchanged package pins |

Each successful continuation includes a reusable resume_request. Add the new session's host and available_tools declarations separately. Retain scenario, profile and measurement records with their exact bindings. Read-only checks create no checkpoint of their own. A handoff uses the original proposal and evidence even when the next host has no visual access. It verifies the current source and every pinned snapshot before and after evaluation. It rejects unrelated IDs, altered files and incomplete pairs. Legacy anonymous designs remain available through their original tools. For revisions, return to the earliest affected inputs and regenerate dependent snapshots.

All results remain CONCEPT_ONLY, HOLD, production_release NONE and machine_execution DISABLED. A successful handoff cannot resolve missing material tests, validate an assumption, approve a profile, or turn a failed structural case into a passing design.
