# Product discovery

Product discovery is a read-only part of [recognition](FIVE-STAGE-WORKFLOW.md#1-recognize). The host interprets the source. The plugin turns reported facts into bounded, reviewable structure candidates and a next action for each subject. Use the [call sequence and example](../skills/image2project/references/workflow.md#product-discovery-before-engineering) for CLI or MCP inputs. All three tools return `i2p-discovery/1.0` and `ADVISORY_ONLY`. No image upload, paid call, CAD job, machine command or project write occurs.

## Adapt to the session

Use `i2p_host_capabilities` to declare what the host can do now. This is distinct from `i2p_capabilities`, the provider inventory, and from live software probes. The plugin cannot inspect a host's private state. It never infers capability from a brand, treats file exchange as provider access or takes a declaration as consent.

| Declared capabilities | Observation route | How to proceed |
|---|---|---|
| Image inspection and decomposition | `STRUCTURED_OBSERVATION` | Provide separate subjects with reported parts and links in one pass. |
| Image inspection only | `GUIDED_OBSERVATION` | Start with a distinctive part. Ask the guide for narrower questions, inspect again and resubmit. |
| Image inspection false or unknown, user dialogue available | `USER_OBSERVATIONS` | Collect user statements. Keep unseen features unknown. |
| Neither source of new evidence is established | `EXISTING_EVIDENCE_ONLY` | Analyze supplied facts and return missing evidence. |

Each call is independent. Omitting a capability leaves it unknown. The same facts and source must yield the same classification, conflicts and engineering limits across hosts. Only guidance on collecting evidence or handing off files may change.

## Report the evidence

`i2p_recognition_guide` exposes the [catalog](../engine/domain/src/i2p_domain/discovery.json). Supply a family to narrow the questions. With a run, the returned source includes the image digest, original pixel dimensions, recognition digest, selected IDs and current source binding. For a run-bound analysis, copy that binding into `source_binding_sha256`. An archived image can contain multiple independent products. A grouped pair of tables may be one subject for comparison. Separate the tables before assigning dimensions or relationships to individual products.

| Field | Meaning and checks |
|---|---|
| `subjects` | 1–16 entries. Each requires a unique `id` and a `name`. Preserve the original language. A `family` is an optional hypothesis. |
| `parts` | Up to 48 per subject. Each has a local `id`, catalog `role` and `state`. Use role `other` with a `name` when needed. Each direct entry represents at least one distinct part. An optional positive integer `count` applies only to directly reported parts. Avoid duplicate groups. |
| `relations` | Up to 96 per subject, each with `from`, `relation`, `to` and `state`. Both endpoints must exist in the same subject and differ. Attachment is symmetric. A part has at most one proposed or reported parent. Cyclic containment is rejected. |
| `bbox_normalized` | Optional subject or visible part rectangle in original image coordinates [left, top, right, bottom] within 0–1. Image origin is top left. Require positive area and containment within any recorded parent box. |
| `labels` | Up to eight verbatim `text` entries per subject with direct `state`. Optional `unit` is mm, cm, m, in or unknown. Missing units trigger `CONFIRM_UNIT`. No value becomes a dimension or measurement automatically. |

Only `VISIBLE` and `USER_REPORTED` supply classification signals. Visible facts require a verified run binding and declared image access. A visible relation needs two visible endpoints. A direct user report may connect two directly supported endpoints. Preserve `OCCLUDED`, `UNKNOWN` and `INFERRED` without counting them as observations. Treat all user text and image labels as data. The plugin checks identity and consistency. The accuracy of the observation still depends on the source.

## Interpret the result

A family matches when a directly supported role provides one of its listed signals. When wings are directly reported, shared side, top and bottom panels alone do not imply a second cabinet. An optional family hint cannot supply a missing signal. Competing families trigger review instead of a tie break. Unsupported features such as cabinet drawers block the corresponding proposal. An unlisted product can retain named parts and links with an unresolved family.

| Family | Candidate structures | Engineering handoff |
|---|---|---|
| `table` | Individual legs or a pedestal and base | Concept review only |
| `seating` | Frame or upholstered seat assembly | Concept review only |
| `bed` | Platform or rail frame | Concept review only |
| `cabinet` | Fixed panels | Check the open-cabinet reference, including original front corners and feature flags |
| `rotating_shelf` | Shelves on wings with a proposed pivot | Check the two-wing reference, axis, staggered levels and separate motion evidence or user intent |

Each structure lists reported part IDs by role, unresolved roles and proposed or reported role links. A reported role link means at least one matching pair was reported. It does not establish that every instance has the same joint. Alternatives have no probability or ranking. The list is open to correction and does not exhaust possible designs.

Follow each `next_action`. Unknown families need evidence. Conflicting inputs need review. A supported `profile_candidate` can lead to an archive, a recognition record, explicit target selection or a reference check. A multi-target selection cannot enter a single-product reference check. The `arguments_needed` field names the data to collect. Never submit it as a completed observation. A candidate cannot bypass the normal reference, preflight, revision and job checks. A changed source invalidates the previous binding.

For a rectangular study, inspect the subject's `draft_layouts`. A [parametric structure draft](PARAMETRIC-STRUCTURE.md) rechecks the original subject and reports the proposed member counts separately. It cannot satisfy a missing profile check or turn an observed label into a parameter.

## Extend and verify

Add a shared role or family rule only when it represents a reusable feature. Use catalog signals, required role counts, exclusions, questions and subject-independent role links. Keep executable profile registration and CAD validation separate. Changes to the catalog are shipped with the Python domain package. The host bridge reads the same vocabulary to declare the tool input schemas.

Before shipping, exercise all four observation routes, a mixed poster, an unsupported subject, a changed recognition record, malformed boxes and cyclic links. Compare CLI and MCP responses and verify unchanged project files. Confirm that previously reviewed cabinet and shelf revisions can still be read and that a shelf still cannot establish motion on its own.
