# Bounded coaxial translation synthesis

This route supplements [static assembly feasibility](ASSEMBLY-FEASIBILITY.md) by generating common panel translations in a restricted continuous linear domain. It assumes fixed identity rotations, exactly coaxial opposed cardinal bore axes after translation, reviewed ideal dimensions, and pins centered and fixed in the first bore. It is not actual measurement, arbitrary rigid-pose optimization, or assembly motion.

## Exact linear model

For each panel p, let t_p be its common x/y/z translation; one anchor is fixed at zero. Every other panel has sourced closed componentwise bounds. For joint entry points a and b, each tangential component satisfies (t_B-t_A)_i=a_i-b_i. With receiving inward direction v, axial gap G=v dot (b+t_B-a-t_A). For first embedding e, pin length L, receiving depth D, minimum embedding E and bottom clearance C, intersect the reviewed gap interval with [L-e-D+C,L-e-E]. Both radial diameter and clearance criteria and first-side embedding/bottom clearance are checked independently.

Each coordinate reduces to l <= t_B-t_A <= u. Edges A to B of weight u and B to A of weight -l encode these bounds. Domain edges connect to the anchor. Bellman-Ford shortest paths give feasible upper potentials; negated reverse-graph distances give lower potentials. Each componentwise enclosure is tight for the linear graph, not a guarantee that arbitrary combinations of different panel values satisfy it. Exact rational arithmetic preserves the admitted decimal grid.

A negative directed cycle proves a contradiction in the declared graph: the sum of its upper bounds is negative although the translation differences telescope to zero. The report retains ordered edges, exact weights and joint/domain labels. Independent dimension contradictions and empty gap intervals also exclude this restricted model, not general rotated or noncoaxial assembly.

## Static witnesses

The graph excludes collision constraints. The solver checks an admissible nominal pose and eight combinations of whole-axis extremal potentials, omitting duplicates (at most nine candidates). Each is independently verified by the existing seated-cylinder and static envelope checks. The first passing candidate is the witness. Translations are exact decimal strings reusable in the original identity-quaternion static scenario.

linear_constraint_status describes the graph and scalar criteria. Overall status is PASS only with a verified static witness, otherwise INDETERMINATE. Failure of all generated candidates does not prove that all continuous collision-free translations are absent. The report retains the independent worst-case fit status.

## Registered interfaces

engineering.coaxial_translation_search accepts exactly parts, joints, anchor_part_id and translation_bounds_mm. Parts and joints follow engineering.common_dowel_pose; standalone limits are 2–16 connected panels and 1–64 joints. translation_bounds_mm contains every exact panel ID, each with x, y and z closed interval arrays of decimal millimetre strings in [-200000,200000]. All anchor intervals are zero.

For a reviewed cabinet use cabinet_coaxial_translation_search_json (4–16 panels, 1–64 connectors, 512 KiB). Follow the static scenario schema, changing schema_version to i2p-coaxial-translation-search/1.0, replacing candidates with translation_bounds_mm and adding non-placeholder domain_source_locator and domain_applicability. All reviewed dimension intervals, source records, revision identity, units, scenario authority and explicit user review remain required. Reuse the existing joinery and tolerance reconstruction; do not widen a domain or relax a criterion to force a witness.

Use i2p_external_artifact_import with the current revision, actual staged basename, SHA256 and real provenance. No print scale, unit override, companion drawing or quality_reinspection. The existing job archives inputs/external-coaxial-translation.json and engineering/coaxial-translation-scenario.json, with reports/external-validation.json. Recheck using i2p_provider_result. Receipt success is distinct from scenario status. No Product IR edit or manufacturing release.

## Focused verification

21 isolated mathematical methods passed using the new solver and the original assembly_pose.py matching its Git blob, including a 500-graph seeded exhaustive integer comparison, negative-cycle certificates, common and incompatible multiple-pin shifts, signed axes, 24-place decimals, separate collision outcomes and a synthetic 16-panel/60-pin case. The stress fixture initially had overlapping opposite bore envelopes; the fixture was corrected to meet the existing separation criterion.

15 isolated scenario and compatibility methods passed using the new domain module and Git-blob-matching assembly_feasibility.py with controlled reconstruction, contract and dispatch boundaries calling the real pose algorithms. Cases include digest, review and dimension bounds, reconstruction mismatches, independent failed design fit, replay, invalid JSON and the unchanged original static route. Temporary tests are outside the repository. Full installed CLI/MCP and actual job/receipt lifecycle, physical measurement, general pose optimization, nonlinear collision search, continuous motion, tooling, load and manufacturing validation remain open.

The separate [assembly motion scenario](ASSEMBLY-MOTION.md) verifies an explicit staged path to a final pose. A generated static translation witness is not a path; the host must supply a reviewed sequence and relevant tool accesses.
