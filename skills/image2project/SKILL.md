---
name: image2project
description: Use Image2Project for a standalone engineering calculation, a selected product image, a manufacturing brief, or an existing project when the user wants a design, engineering review, scoped revision, handoff, or plugin setup. Skip generic image descriptions, unrelated CAD questions and repository maintenance.
---

# Image2Project

Use the active host and its available tools. The host interprets the image, designs the product, writes and runs authorized modeling code and reviews the actual result. Image2Project manages local snapshots, measurements, calculations and production design documents. Do not initialize a workspace or create a design for a repository review or a general question.

## Choose the smallest action

- For a calculation, call i2p_discover with query or industry, then with method. Use i2p_compute with method and inputs. No project is required. Check units, applicability, assumptions, missing inputs and result scope. Examples are synthetic.
- For authorized first setup call i2p_project_continue with only {"project_id":"workspace"}. Explain workspace.access in the user's language and show workspace.index as the offline fallback. Keep launcher paths intact and local session URLs private. Use project_id environment to check CAD and drawing availability. See [Installation and recovery](references/workflow.md#installation-and-recovery).
- For an existing project use project_id and reply resume or history. Use project_id recent with optional search to locate candidates. Establish identity before editing. Copy all of guide.resume including expected_revision_sha256. On mismatch resume by project ID. Never strip the digest from a measurement. If interrupted, inspect state before retrying. Use a fresh request_id per edit and the same ID only for an identical retry.
- Before capturing or sending any field contribution read [Contribution consent](references/workflow.md#contribution-consent). Never upload project files, prompts, credentials or images as field notes.

## Design from a short request

1. Use host vision alone. If the image is unavailable, request an accessible attachment. Identify likely subjects. Clarify an ambiguous choice by number or description. Record the selected scope, local source identity, visible features, their counts, relative positions and acceptance targets in the editable design. Keep a permitted local reference in assets. Keep observed facts distinct from proposed materials, hidden construction, scale and loads. Do not ask the user to reconstruct hidden parts.
2. Ask only about choices that materially change the outcome and cannot be resolved from the available evidence. Propose alternative routes when useful and explain the preferred structure, hardware, fit, process and use. For missing parameters, first measure, calculate or consult applicable technical data. Specify a conditional design value with its basis or change the design. Explain what a remaining gap affects.
3. Call i2p_project_start with brief and optional request_id only. Use one project per selected subject. Choose any authorized modeling tool. Keep editable files in design, references in assets and display exports in outputs. Never execute untrusted content. Preserve the reference silhouette and functional relationships. Design and check the inside separately. Inspect storage volume, clearances, motion, load paths, support and connections as applicable.
4. Use i2p_project_continue with guide.resume, request_id and design_result. Example design_result is {"source":"model.py","model":"body.stl","unit":"mm","assets":["reference.jpg"]}. Bind stable part IDs using parts keyed by ID with meshes, role, material, process and optional features. Confirm mesh IDs with summary and repeat the mapping on each export. Only list files that exist. Static GLB uses metres. Triangulated OBJ and STL require an explicit unit. The plugin captures files without running source code.
5. Inspect the preview against the selected image. Use i2p_observe with guide.resume and observation.operation set to summary, ray, measure, section, selection or compare. Inspect changed regions and affected components. Mesh measurements depend on tessellation. If the model fails the target, revise the authorized source, regenerate, capture and repeat. Save optional intent with the source, selected subject, observations, proposals, corrections and named measurable checks. Use reference only for an asset authorized for local viewing. Recheck acceptance and drawing_changes. Explicitly map split parts, resolve ambiguous picks and preserve protected features. Use restore_revision to recheck previous inputs. On a stale revision resume and reassess.

## Calculation evidence

Use i2p_record with guide.resume and action save to recompute a named slot on the current captured model. Include targets (model, stable part IDs or mesh IDs), method, inputs and inputs_origin for every supplied value. Use assumption, host_proposal, material_catalog, external_measurement or user_requirement. A label alone is not proof. For measured millimetre fields omit the input and supply geometry_inputs, for example {"span_mm":{"mesh":"M001","axis":"x"}} or a pair of current ray picks. Verify that the chosen axis and support span correspond. Use action list or get with slot to inspect records. Supply previous_id to replace an existing slot when material or load changes. After an edit reacquire all measurements and rerun affected checks. Historical evidence never qualifies the new model.

## Production design

Use panel.analyze for supported panel layouts or explicit members. Compare the generated model to the intended design. Use separate panel methods for focused results. Default to engineering criteria for nesting. Avoid sourcing, quotes, purchasing, scheduling, shop operation and physical testing unless requested. Use panel.cost for an explicit estimate. Request prices only for that task. Keep inspection requirements separate from specimen results.

For profiled parts use i2p_discover and i2p_compute with profile.design. Declare local profiles and features. Use contact, datum, mortise_tenon or dowel as applicable. Resolve clashes and inspect tool access and load paths. For either supported method call i2p_project_continue with guide.resume, request_id and rebuild containing method, inputs and optional reference assets. For later edits use rebuild.changes as a merge patch on the saved recipe. Arrays replace whole lists. Check documents, completion and part_changes via compare before presenting the result. Use i2p_artifact for a separate study. Preserve the original shape. Arbitrary imported meshes have no inferred fabrication plan. Use cad.profile or cad.panel for lower-level geometry.

Before handoff use i2p_project_continue with guide.resume and handoff.action verify. Resolve damaged files and recheck tasks. Include generator dependencies in rebuild.include. Prepare with a new request_id, scope and selected attachments. Review gaps, adverse load cases and incomplete evidence with the user. Only confirm the reviewed handoff_sha256 after explicit user approval. Keep private backup archives separate. Never run imported sources automatically.

Show the editable source, preview, drawings, BOM, nesting, operations, assembly and inspection requirements that were actually generated. State incomplete checks, trial assumptions and file locations. A complete document set grants no production release or machine authority. Never present a local calculation as verification of the entire product.

## Historical panel records

Use [the historical workflow](references/workflow.md#persistent-panel-projects) only for existing panel journals. Keep stage decisions, consent and export authorization bound to the reviewed revision. A host assessment cannot grant approval. For an authorized migration use i2p_project_continue with project_id, expected_revision and reply migrate. Preserve the original journal and verify the new project before editing.
