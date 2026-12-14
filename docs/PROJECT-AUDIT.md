# Project audit

Use `i2p_project_continue` with the existing project ID and `reply` set to `audit`, `工程审查` or `交付检查`. An optional `expected_revision` guards a stale view. Send edits and inspection events separately. The query writes a reproducible report under the project without changing the design, approval, inventory, inspection events or CAD package.

The project workflow currently covers panel construction. It derives records from parts, interfaces, operations and evidence. Product names have no role in this review. An unsupported industry or a missing load cannot be evaluated by assuming a similar product.

## Read the result

Ordinary project responses include a compact design summary with priority groups and cumulative impact. Request a live audit before relying on delivery or specimen status. Read three independent results together.

| Field | Meaning |
| --- | --- |
| `audit.consistency` | MATCH means that the current model can be reproduced from stored inputs and passes the cross-record checks. INCOMPLETE indicates missing geometry or older coverage. MISMATCH identifies changed or conflicting records. |
| `audit.delivery` | PENDING until exported. SEALED describes a design snapshot inside the package. VERIFIED on a live audit requires the stored manifest, matching folder entries and any required legacy ZIP and supported engineering checks. INVALID or FAILED requires investigation. LEGACY indicates limited coverage. |
| `audit.stages` | Separate decisions for design, CAD, cutting, cost, assembly, inspection and package delivery. A dimensionally rejected interface can still have a valid STEP file. |

BLOCK identifies a failed screen or unavailable result for the named stage. REVIEW calls for an input, assumption or unresolved case. VERIFY identifies a remaining evidence obligation. CLEAR is limited to the implemented checks. Priorities use the most restrictive result per stage. The counts refer to groups. Each group retains its targets, responsible role and proposed action. Where available, failed criteria retain measured or computed values, units, intervals, limits and sources.

For example, if two pin joints violate the same clearance criterion, show the single group, both joint IDs and their intervals. Retain the specified limits. After changing the bore, review the revised features, tolerances, drawings and inspection plan. A rate-only edit can change the cost without changing the CAD. Compare against the most recent earlier reviewed revision, falling back to the nearest different draft when none was reviewed. Unchanged content still needs a new revision binding after an edit.

## Verification path

1. Compare declared dimensions and space limits with the envelope. Reconcile finished sizes and band deductions, hardware quantities, joint membership, feature links, operation order, sheet coverage, stock balances, cost totals, installation coverage and inspection references. Replay the saved engineering facts for export and live review.
2. Check the reviewed request, receipt, STEP readback report, member and contact coverage, panel and band datums, appearance bindings and machining schedules. Check the drawing register, verified page, setup and feature counts, file digests, BOM, operation and datum links.
3. Generate the stock, cost, assembly and inspection artifacts using the same references. On a live audit, regenerate and compare those outputs. For archive-backed deliveries verify the exact ZIP inventory and each entry against the local delivery, including the manifest. Live checks use existing CAD and drawing worker evidence and do not rerun the STEP or DXF kernels.
4. Replay indexed specimen histories separately. Only cases bound to the current design affect current inspection findings. A damaged history blocks reliance on the evidence. An open reported case blocks inspection and an open simulation prompts review. A closed case preserves its mode, scope and revision. A reported reading has no independent instrument authentication.

## Offline records

| File | Contents |
| --- | --- |
| audit.html | Printable summary, stage decisions, change impact, grouped actions and expandable part details |
| audit.json | i2p-project-audit/1.0 with full trace, verification scope, assumptions, coverage, cases and revision digest |
| risks.csv | One row per issue group with stage, targets, owner and action |
| traceability.csv | One row per part with material, dimensions, drawing and BOM references, stock placement, joints, fittings, operations, assembly steps and inspection IDs |

The export snapshot excludes live specimen events. Its file count covers the checked engineering inputs before adding the four audit files. The live count includes those files when present and excludes the manifest and ZIP wrapper. The latest query returns paths under `files.audit_report`, `files.audit_data`, `files.risks` and `files.traceability`. Older deliveries retain their original inventories. An inspection-plan-era project can be checked without retrofitting a snapshot into its ZIP.

Digests detect drift against the local records. They do not establish external authorship or protect against replacement of the entire store. Local verification leaves production release at NONE and machine execution disabled. Review actual tooling, installation, materials, load conditions and physical evidence separately.
