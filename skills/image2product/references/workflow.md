# Structured inputs

Run the CLI from the checkout. Pass a single JSON object, without Markdown, on stdin. The following are fragments for the host to adapt. Replace capitalized placeholders and choose a fresh request ID for each change. Reuse the same ID only for an identical retry.

## Record observations

```json
{"project_id":"PROJECT","natural_language":"最大宽度 100 mm","requirements":{"max_width_mm":{"status":"USER_STATED","value":100,"unit":"mm","quote":"最大宽度 100 mm"}},"visual_observations":[{"field":"surface","value":"matte","source":"host view of supplied photograph"}]}
```

The exact quote records provenance. It cannot authorize a commit. Pass PNG or JPEG files as `images` entries with a local `path`. For multiple images bind each observation to the corresponding `image_sha256`. Host proposals and inferences use `AI_PROPOSED` and `AI_INFERRED`. Preserve missing values as `UNKNOWN`.

## Declare parts

```json
{"project_id":"PROJECT","candidate_id":"trial-a","request_id":"create-a","label":"Freeform trial","parameters":{"parts_spec":[{"id":"plate","shape":"rounded_box","corner_radius_mm":3,"origin_mm":[0,0,0],"size_mm":[80,50,5],"holes":[{"id":"VENT_042","x":40,"y":20,"diameter":4,"through":true}]}]}}
```

Use millimeters. Supply positive local dimensions, optional orthonormal `axes` or `orientation`, and stable unique IDs. Supported shapes include `box`, `rounded_box`, `cylinder`, `polygon` with `points_mm`, and `bezier` with normalized cubic `profile.path`. Face A is local positive Z. For blind holes supply `through:false` and `depth`. A `hole_arrays` entry uses an ID, `origin_2d`, rows, cols, pitch_x, pitch_y and diameter_mm. Generated IDs append zero-based row and column. Limits are 128 parts and 128 hole instances per part. Advanced shell and arbitrary edge operations require separate studies. Supply interfaces, datums, process and material explicitly. Absence of constraints or a process check does not imply compliance.

## Make a revision

Fetch full state and validate `workspace_messages[].selection_context` against the current candidate, revision and draft. Use `detail_level:"local_compact"` to get the digest and feature neighborhood. A move uses the displayed local axes.

```json
{"project_id":"PROJECT","candidate_id":"trial-a","request_id":"edit-a","expected_draft_seq":0,"local_op":{"op":"move_feature","op_id":"shift-a","target":{"part_id":"plate","feature_id":"VENT_042"},"frame":"face_local","delta_mm":[0,5],"min_edge_margin_mm":2,"min_web_mm":2}}
```

Use `local_op.op` equal to `selective_undo` with `target_op_id` to undo a supported local operation. Other operations include `set_appearance` with an explicit part, `pin_parameter`, `unpin_parameter` and `add_note`. Use `changes` for parameter replacement. Include the merged `part_patches` map when replacing it. A new keyed part declaration adds a part and `{"_remove":true}` removes one. Rebuild, verify and obtain a new user decision. A failed operation does not grant permission to change a constraint.

## Verification

Record methods, quantities, units and assumptions. Use measured evidence over nominal sizes. Mark any untested fit, load, process, tolerance, appearance or regulatory requirement as unverified. Inspect the formal revision and its artifacts after approval. The model, direct downloads and document package must refer to the same revision hash.
