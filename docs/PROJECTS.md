# Persistent panel projects

The project workflow provides a two-action path from an ordinary brief to a reviewed local CAD package. The initial application is panel furniture. The host interprets the conversation and images. Deterministic rules compose supports, horizontal spans, equal divisions, an optional rear overlay or an explicit connected set of rectangular panels. Product names never select a layout. The existing industry path remains available for plush and for detailed force paths.

[Material planning and costs](PROJECT-MATERIALS.md) run on each complete draft. Query `materials` without creating a revision. A stock or rate change follows the normal edit and review path.

[Assembly guidance](PROJECT-INSTALLATION.md) follows the same panels, joint choices and operations. Query `assembly` for step and conflict details or use Assemble in the local review. Edit installation constraints through the same project action.

[Dimensional inspection](PROJECT-QUALITY.md) is available through the same project actions. Query `quality` to see the plan and tracked cases. Submit `inspection` separately on a reviewed revision. Specimen evidence never changes design inputs or grants a release.

[Project audit](PROJECT-AUDIT.md) runs through `reply` set to `audit`. Summarize the affected stages, targets and next actions. Distinguish design consistency, valid delivery bytes and physical evidence. The current audit and the design snapshot in the delivery folder have different scopes.

[Guided mode](AGENT-PLUGIN.md) adds the local overview, automatic audit, capability check and revision-aware handoff. Use project_id set to environment or recent separately from actual project requests.

## A short session

Start a portable server with Node 20+, Python and a writable runs root. Set I2P_PROJECT_ONLY=1 in its environment to expose only the two actions. Native DSH and the default portable registry keep the full tool set. For local CAD use a configured CadQuery interpreter, optionally through I2P_CAD_PYTHON. Use a recent Python for CAD, including Python 3.10+ for the schedule writer. Starting runs a separate isolated test solid using the same interpreter selection as the component worker. A successful probe establishes availability only. Editing works without CadQuery.

```sh
I2P_PROJECT_ONLY=1 node skills/image2project/scripts/image2project.mjs mcp
```

Call i2p_project_start once. For example, the host can forward this brief.

```json
{"brief":"Storage, max width 1200 mm, max height 1800 mm, depth 350 mm, outside warm white, inside light wood."}
```

Keep project_id across sessions. Call i2p_project_continue with that ID and the current reply. The following are successive reply values.

| Reply | Effect |
|---|---|
| width 1160, height 1760, 3 shelves, thickness 18 mm, back panel 5 mm, edge band 1 mm, particleboard | Rebuild the graph and open a review |
| outside matte graphite, inside walnut | Preview the exterior and interior finish proposal |
| H03 | Inspect a part and its contact records |
| approve and export | Record explicit approval and verify a local CAD package |
| edge band 2 mm | Recompute net sizes, feature checks and operations. Retire the previous approval for new work |
| history | List revisions, changed fields and saved review pages |
| Omit reply | Restore the current state and verify available files |
| approve | Record approval without executing CAD |
| export or retry | Reuse the verified delivery or execute a reviewed revision |

Only relay approval actually given for the displayed design. The tool accepts a small English and Chinese vocabulary and exact action phrases. Edits and approval are separate. Unknown replies leave the revision unchanged. A structured edit can express facts the local parser cannot read. An invalid edit leaves the previous snapshot intact. A future intention stays outside the current geometry and procurement scope.

## Evidence and decisions

- Start accepts brief and optional image_path, observations, changes, reuse_project_id and request_id. For image-only input use an empty brief. A regular local PNG, JPEG or WebP with readable dimensions up to 20 MiB is copied and hash checked. The plugin reads the header only. An image supplies no physical scale. The host must actually inspect it before proposing observations.
- Continue accepts project_id and optional reply, observations, changes, expected_revision and request_id. Send the displayed revision number when clients can race. A request ID uniquely identifies a recorded change within a project. A start ID selects a stable local project. A repeated operation returns current state without applying the old edit to a newer version. Use a distinct ID to deliberately repeat a relative edit.
- Explicit entries take priority over host proposals. A reviewed source project may contribute provisional material, finish, thickness and band preferences with a pinned origin. Approval, geometry, external consent, service loads, fit limits and physical evidence never transfer. An explicit null in changes clears a value. Proposals are regenerated where applicable.
- Separate available limits from finished dimensions. Trial stock, depth and subdivision pitch are editable heuristics. The full space limit is a provisional envelope with no installation allowance. Inspect the assumptions and actual dimensions together. A missing geometric prerequisite triggers a single combined request. Engineering evidence is assigned to the relevant specialist in the report. It does not block a geometry study.
- G17 matches local catalog records by stock and thickness, preferring the highest documented modulus for the trial. The source includes its applicability. A mean property cannot establish allowable stress. Missing density suppresses the mass total. The current project action does no live purchasing, web lookup or standards certification.
- The [drawing register](PROJECT-DRAWINGS.md) links panel dimensions, positive-axis setups and process steps. Check environment.cad.drawings for the ezdxf and ReportLab imports required by new project exports.
- See [fitting selection and feature coverage](FITTINGS.md) for the current automatic path, motion limits and downloadable schedules.
- G18 derives net substrate size after edge build, screens holes on that substrate and orders operations. G19 identifies nominal face contacts. Contact IDs use the sorted part pair and normal axis. The fitting planner tests eligible joint rows against common substrate bounds and occupied space. A supplied dowel study runs the registered interface interval calculation on eligible lateral contacts. Other interfaces keep their individual evidence gaps.
- The beam screen assumes uniform loading and two lateral supports. A specified total includes self weight. Payload alone can expose a violation but cannot give a positive conclusion for total load. A result within assumptions remains conditional. The engine keeps detected failures visible alongside missing evidence. Counts include pending items. The evaluated field separately counts resolved screens.
- Changes are checked by rebuilding the model and comparing the results. The delta lists affected parts, old and new sizes, contacts and downstream work. Nesting, datum and cost review flags identify work to revisit. They are not new toolpaths or prices.

## Scoped edits

Forward the original turn in reply. For example, use `H03 thickness 25 mm` and then `H03 depth 330 mm` with the revision returned by the preceding response. Local sizes require an existing part and expected_revision in both views. For a structured single action use the following fields alongside the real project_id.

```json
{
  "expected_revision": 3,
  "changes": {
    "part_sizes": {
      "H03": {"thickness_mm": 25, "depth_mm": 330}
    }
  }
}
```

Use one named part and one dimension per natural language turn. The structured patch can address multiple existing parts and fields. If both forms are supplied they must agree. Keep observations and whole-project changes out of that action. A null dimension removes that override, a null part removes its overrides and a null part_sizes resets the map. Reset overrides before removing the affected parts.

- Depth is finished size along Y. The front datum stays fixed. Reducing depth may remove a rear contact. Thickness follows the panel normal. Span positions remain anchored, so unequal openings are reported individually from bottom to top.
- Generated horizontal spans support depth within the available space. Lower spans and dividers also support thickness. Changes requiring a new support arrangement or a new outer envelope are rejected. Explicit panels can use width_mm, depth_mm, height_mm or thickness_mm on independent axes subject to layout checks.
- Size patches persist across other edits and approval. Rebuild the fitting selection, holes, checks, drawings, material plan and installation sequence. The original fabrication approval applies only to its reviewed revision.
- The bounded parser accepts labelled millimetres, centimetres (including the common Chinese unit 公分) and metres. A recognized preservation instruction prevents the protected operation. Use explicit removal verbs to delete a component. Avoid compound or ambiguous instructions. The host should check the response against the original wording before offering review.

### Reading the result

`intent` records checks against recognized fields. CHECKED covers only inputs understood by the bounded parser and the staged size checks. UNASSESSED includes older revisions. UNCHANGED adds no revision. REJECTED retains the existing head. Read `direct_mm` as previous and requested sizes, `linked_parts` for affected neighbours and `changed_outputs` for downstream records. An unchanged or rejected turn is returned to its caller without replacing the stored review. An approved revision retains the last design edit.

`coverage` counts parts by evidence status for connections, load screening, interface tolerances, operation plans and dimensional inspection criteria. Query a part ID for its `part_coverage` or request audit in full view for all parts. NOT_MODELLED means no direct load screen on that part. A plan or nominal connection still needs physical evidence. Review the independent engineering_status, audit.consistency and audit.delivery values before using a verified file. A perfectly reproducible package may still contain a failed engineering check.

### Optional host fields

Use observations only for provisional features. Use changes for explicit data. Internal coordinates are X width, Y depth, Z height in mm. The part-local finished and core triples use the axes recorded on each part.

| Fields | Meaning |
|---|---|
| width_mm, height_mm, depth_mm and corresponding width_limit_mm, height_limit_mm, depth_limit_mm | Finished dimensions and independent space limits |
| construction, sides, top, bottom, dividers | spans or sheet, 0–2 side supports, two flags, 0–10 internal spans |
| thickness_mm, back_mm, band_mm | Stock, rear overlay and front band on horizontal panels |
| part_sizes | Revision-bound local size patch in mm. Continue only. See [scoped edits](#scoped-edits). |
| material, inside, outside, future, purpose | Stock family or catalog ID, finish preferences and use notes |
| finishes | [Face and scope overrides](APPEARANCE.md) for visual proposals |
| members | Up to 16 explicit panels with id, origin_mm, size_mm and normal (x, y or z). Use instead of the support and span controls |
| load_N or payload_N, deflection_limit_mm | Uniform total or payload per evaluated span, service criterion |
| drawing_tolerances | Sourced symmetric limits for the drawing. See [scope and precedence](PROJECT-DRAWINGS.md). |
| pin_fit | source, hole_mm, pin_mm, hole_pm_mm, pin_pm_mm and a two-number clearance_mm interval |
| holes | Up to 64 feature records with id, part, u_mm, v_mm, diameter_mm, depth_mm and source. Coordinates start at the substrate minimum |

The last three groups require explicit evidence. Do not place them in observations. The parser handles labelled dimensions in mm, cm or m, basic panel terms and selected edits. It cannot interpret arbitrary compound requests or infer hidden construction. Review each extracted fact. For example, use an explicit host edit for an ambiguous dimension order. A name alone leaves the structure open.

## Lifecycle and files

Fresh desktop projects use Image2Project/Projects/project_id. Existing journals and standalone service stores retain RUNS_ROOT/.projects-v2/project_id. It is independent of archived Product IR 1.0 runs. A process lock serializes pointer changes. Each immutable project.json includes the turn, predecessor, revision number, state, image identity, Product IR 2.0, differences and the digest of the review page. HEAD advances atomically after staging. History walks the parent hashes. An approval creates its own revision referring to the design reviewed. Rebuilding with changed rules first requires a refreshed review.

A reviewed job has an eight-minute lease to suppress overlapping execution. Resume returns EXPORTING while the lease is active. After an interruption retry when the lease expires. Explicit failures release it immediately. Publication rejects a different head or job. A new edit always returns to a draft or incomplete design. Stored packages for old revisions remain historical. Reopening checks the manifest, current revision, exact directory inventory and listed files. Older exports require the original loose files and their manifest. Retry replaces a corrupt delivery pointer with a freshly verified job. This assumes a trusted local workspace. Digests detect changes and provide no third-party authenticity.

Open index.html for selectable parts and evidence. Export adds model.html, assembly.step, model.glb, the exploded view, nominal schedules, receipt and checks. The component receipt's original index.html is preserved as model.html. The delivery manifest describes the new names. The source image stays in the project directory. Briefs and engineering inputs are present in the package. Review them before sharing.

Open files.drawings for the sheet index and files.pdf for the complete A3 set. A part query on a new export includes part_drawings. The delivery also carries the setup DXFs, individual SVGs, drawing-index.json, bom.csv, datums.csv and operations.csv.

New reviewed projects export featured cores, separate front bands and selected fitting envelopes. The delivery also includes hardware.csv, placements.csv and features.csv. Earlier nominal packages retain their original meaning. See [surface and motion review](APPEARANCE.md) for per-face PBR materials, ideal motion, copied edits, appearance.glb, appearance.json and surfaces.csv. For these new exports files.model points to the interactive report and files.geometry_viewer opens the original component viewer. Physical mechanisms, calibrated appearance, purchasing, physical inspection, production release and machine commands are outside this path. WorkBuddy with DeepSeek still requires a separate real-host acceptance run.
