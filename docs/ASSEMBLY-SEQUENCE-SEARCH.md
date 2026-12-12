# Bounded assembly sequence and workspace search

This route extends [assembly motion](ASSEMBLY-MOTION.md) with deterministic automatic order and path generation. It reuses the same ideal geometry: all panels are staged, cylindrical dowels are centered and preinstalled in their from-side bores, the anchor stays fixed, and rotations remain identity. Each moving panel reaches its declared final translation in one completed placement before another moves. No arbitrary detours, regrasping, panel rotation, group motion, pin installation or machine operation are modeled.

## Order and route family

Let S be the set of moving panels already at their final translations. The other panels retain their initial translations, and panels that do not need to move remain fixed. A candidate panel must have all declared predecessors in S. The graph is searched deterministically in sorted panel-ID order. The route policy DIRECT_ONLY checks a single linear segment. DIRECT_AND_AXIS_ORDER also checks every permutation of the changed coordinate axes, each monotone from the initial to final coordinate (at most six axis-order routes plus the direct route, with duplicates removed). No waypoint extends beyond the coordinate bounds of the endpoints.

Check every segment using the existing exact rational swept-overlap intervals and parallel receiving-bore certificates. Verify the initial staging and final seated geometry independently. Each placement must also satisfy the declared workspace and fixture criteria and all tool obligations attached to the placement checkpoint.

After completing a placement, the state depends only on the set S. Tool approaches return along their original path and do not change the state. All successful paths for that placement therefore lead to the same future obligations. The depth-first search can skip alternative successful incoming routes and memoize fully explored dead states. A work budget of 1–128 search checks counts each tested candidate segment and each attempted after-placement tool approach; the bounded initial/final checks are separate. Report the first 64 blocking diagnostics, and retain complete segment and tool certificates for the selected witness. There is no minimum-time, minimum-travel or globally optimal sequence claim.

## Workspace and stationary fixture envelopes

Supply a closed axis-aligned workspace box. For a linearly translated fixed enclosing box, containment at both endpoints guarantees containment throughout the segment by convexity. Check all staged panel and pin envelopes initially and at the final pose; check every moving panel and its preinstalled pin envelopes on each segment. Fixture entries are stationary declared enclosing boxes within the workspace. Continuous swept-overlap intervals against each fixture must be empty for a sufficient separation certificate. Boundary-only contact is allowed. Workspace violations and fixture envelope overlaps remain unresolved conservative criteria, not proof of actual physical interference or clearance.

Tool records use the same full tool enclosing box, face point and normal approach geometry as the explicit motion route. The shared tool trajectory is tested against all staged panels and pins, the declared fixture envelopes and workspace boundaries. Check at INITIAL, FINAL or AFTER:<moving part ID> (after that panel's full placement). Tool checks do not change geometry, actuate the tool or simulate machining. A fixture list may explicitly be empty when the reviewed workspace declaration covers that condition; no missing obstacle is invented. Tool and fixture envelopes require actual source and applicability declarations for the engineering scenario, not arbitrary nominal guesses. An absent tool list remains NOT_RUN and cannot yield overall PASS. Only the listed accesses are certified.

## Inputs and registered interfaces

The registered engineering.assembly_sequence_search algorithm accepts exactly parts, joints, anchor_part_id, initial_translations_mm, final_translations_mm, route_policy, precedence, workspace_mm, fixtures, tool_access and max_search_checks.

- Parts and joints follow engineering.common_dowel_pose. Standalone limit: 2–16 connected panels and 1–64 connectors; at least one non-anchor panel moves. The two translation maps contain every exact part ID and three decimal-string coordinates in mm. Anchor translations are zero.
- route_policy is DIRECT_ONLY or DIRECT_AND_AXIS_ORDER.
- precedence is an array of unique {before,after} moving-panel-ID pairs (at most 105). Cycles, unknown IDs, self edges and stationary panel references are rejected. Empty means no additional precedence.
- workspace_mm is {lower_mm,upper_mm}, each an XYZ decimal-string array, with strict positive extents.
- fixtures is an array of up to 16 unique {id,origin_mm,size_mm} enclosing boxes with positive sizes, contained in the workspace. Limits match the existing decimal coordinate and size domains.
- tool_access follows the existing explicit motion record except the checkpoint is INITIAL, FINAL or AFTER:<moving part ID>. Up to 32 records.
- max_search_checks is a decimal integer string between "1" and "128". This bounds attempted search checks, not a guarantee of wall-clock duration.

For a reviewed cabinet use cabinet_assembly_sequence_search_json (4–16 panels, 1–64 connectors, maximum 512 KiB UTF-8 JSON). Use the reviewed assembly-motion schema with schema_version i2p-assembly-sequence-search/1.0. Replace steps with final_translations_mm, route_policy, precedence, workspace_mm, fixtures and max_search_checks. Add workspace_source_locator and workspace_applicability describing the actual reviewed workspace and fixture inventory, including any explicitly empty fixture list. Every fixture and tool record also has source_locator and applicability. Retain dimensions, initial_translations_mm, revision_sha256, units, staging_model, scenario_authority, sequence_source_locator, sequence_applicability and explicit review. Reconstruct existing nominal joinery and fit; check all declared dimensions and stock spans against the reviewed intervals.

Stage the actual file under work/external. Use i2p_external_artifact_import with the current revision, exact SHA256 and real provenance. No print scale, unit override, companion drawing or quality_reinspection. Archive inputs/external-assembly-sequence.json and engineering/assembly-sequence-scenario.json with reports/external-validation.json; recheck using i2p_provider_result. No Product IR edit.

## Result interpretation

- WITNESS_FOUND: at least one declared sequence and route family member has certified motion, final seating, workspace and fixture separation and all listed tool checks. Overall PASS requires a nonempty tool plan; otherwise motion can pass while the overall scenario remains INDETERMINATE. The order, exact decimal waypoints and individual certificates are retained. Up to 45 witness segments; the original explicit motion interface still limits its own input to 32 steps.
- ENDPOINT_NOT_CERTIFIED: initial or final model, workspace, fixture, pin or endpoint tool criteria prevent admission of a witness.
- DECLARED_ROUTE_FAMILY_EXHAUSTED: all reachable eligible transitions in the bounded route family were checked without a certified witness.
- SEARCH_BUDGET_EXHAUSTED: work budget stopped search before a witness or completed finite-family exploration.

Any no-witness overall result is INDETERMINATE. Retain actual fixed endpoint and individual model criterion FAIL separately. Conservative envelope overlaps may be false positives; exhaustion is not proof that no other feasible sequence or general spatial path exists. Worst-case fit and measured inspection remain separate. Receipt success is scenario admission and deterministic recomputation, not physical assembly approval.

## Focused verification

30 mathematical test methods ran and passed in an isolated Python environment on the exact new math source and refactored shared motion module, with Git-blob-matching existing pose, translation, math contracts and tolerance sources. Tests covered alternative paths and orders, precedence cycles, budget and endpoint handling, stationary fixture and tool obstruction, workspace boundaries, exact 24-place decimals, a 16-panel/60-connector synthetic chain and deterministic output. An 18-case seeded comparison independently enumerated the small route family using the original motion solver; sampled compatibility cases compared the refactored and original explicit-motion results.

22 scenario and compatibility methods ran and passed on the exact new domain module and Git-blob-matching existing static/motion domain sources, using synthetic cabinet geometry, controlled reconstruction, source-validation and registry boundaries that call the real geometry algorithms. These covered reviewed dimensions, revision and digest binding, missing source and tool evidence, workspace declarations, reconstruction mismatch, separate failed worst-case fit, nonpassing reports, and the original motion route. Temporary fixtures and tests were kept outside the tracked repository.

Full installed CLI/MCP and actual revision-bound job/receipt verification, real fixture geometry, force/load, rotating or coordinated group motion, arbitrary detour optimization, pin owner-side installation, human/robot access and physical manufacturing qualification remain open. No external solver dependency or production approval is added.
