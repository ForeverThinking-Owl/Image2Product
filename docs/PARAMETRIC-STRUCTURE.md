# Parametric structure drafts

Use `i2p_structure_draft` to compare nominal rectangular assemblies before committing to an engineering profile. A draft is stateless and read-only. Keep its definition and parameter records together to reproduce it. It has schema `i2p-structure/1.0` and authority `CONCEPT_ONLY`. It never updates Product IR, creates CAD or grants execution rights.

## Start from a layout

Call the tool with just `{"layout":"panel_on_posts"}`. The result lists missing inputs and returns the complete editable definition. All three [starting layouts](../engine/domain/src/i2p_domain/structure_layouts.json) use the same solver. Width, depth and height are overall spans in millimetres.

| Layout | Additional parameter names | Scope |
|---|---|---|
| `panel_on_posts` | `top`, `post`, `inset` | Top thickness, square post side and setback to each outside post face. Four proposed posts. |
| `panel_on_pedestal` | `top`, `post`, `base`, `base_width`, `base_depth` | One centred square post between two rectangular plates. |
| `deck_on_frame` | `deck`, `rail` | Deck thickness and perimeter rail thickness. Full-depth sides. Front and rear rails fit between them. Height excludes bedding and headboard. |

For example, the following standalone proposal uses independent dimensions. Changing width moves both right posts. Changing top thickness changes every post length while maintaining overall height.

```json
{
  "layout": "panel_on_posts",
  "parameters": {
    "width":  {"value_mm": 1500, "basis": "DESIGN_PROPOSAL", "reason": "Trial dining surface span"},
    "depth":  {"value_mm": 800,  "basis": "DESIGN_PROPOSAL", "reason": "Trial rectangular footprint"},
    "height": {"value_mm": 750,  "basis": "DESIGN_PROPOSAL", "reason": "Study nominal surface height"},
    "top":    {"value_mm": 32,   "basis": "DESIGN_PROPOSAL", "reason": "Compare a solid top envelope"},
    "post":   {"value_mm": 65,   "basis": "DESIGN_PROPOSAL", "reason": "Compare square members"},
    "inset":  {"value_mm": 85,   "basis": "DESIGN_PROPOSAL", "reason": "Leave a perimeter overhang"}
  }
}
```

Save the input as `draft.json` and run `image2project call i2p_structure_draft --input /absolute/path/draft.json` or supply the same object over MCP. Use `USER_TARGET` only for a nominal target the user actually supplied. Give every dimension a short reason. Preserve user constraints on subsequent calls. No parameter is a verified measurement. Omit unresolved values. Do not use zero as a missing value.

## Carry forward discovery

For an image-led concept, first use [product discovery](PRODUCT-DISCOVERY.md). Choose one subject and one of its `draft_layouts`. Pass the original `subject` evidence object, current `host`, `run_id` and `source_binding_sha256` alongside the layout. Text-only user observations can be supplied without a run. The tool repeats subject and evidence validation. Refresh the guide after any source or selection change. Never reuse an earlier analysis as a verified source.

A layout is a design hypothesis. Inspect `comparison.role_comparison` for differences. A reported minimum of zero means no direct evidence. An empty `shared_direct_roles` can occur for a proposed platform below an observed mattress. All of its members are proposals. A custom image-led design must share at least one directly reported role with the subject. Resolve conflicting product signals first. Do not transfer printed labels into nominal dimensions without establishing their meaning and units. Separate grouped products before claiming which dimensions or supports belong to each.

## Compose a custom assembly

Take a returned `definition`, edit it, then pass it with `layout: "custom"` and the parameter map. A custom definition has exactly three arrays. Omit `definition` for named layouts.

- `members` contains 2–64 solid boxes. Each has a unique `id`, a `kind` (panel, post, rail or block), a [role](../engine/domain/src/i2p_domain/discovery.json), a `relative_to` member ID or `envelope`, and three-element `size`, `align` and `offset` arrays. Entries follow X right, Y front to back, Z up. A frame is an assembly of members. Represent openings explicitly by leaving space between them.
- `connections` contains 1–256 distinct unordered part pairs with `from`, `to` and `relation`. Use `supported_by` from upper to lower member, or symmetric `attached_to`. Each needs face contact with positive area. Edge and point contact are insufficient. Placement alone never declares a joint.
- `clearances` contains 0–128 directed requirements. Each has `from`, `to`, `axis` (x, y or z) and a nonnegative `minimum` expression. The gap is the destination's low coordinate minus the source's high coordinate on that axis.

Identifiers and parameter names start with a lowercase ASCII letter, followed by lowercase letters, digits or underscores, up to 40 characters. Use up to 64 distinct parameters including `width`, `depth` and `height`, each from 0 to 100000 mm. Length expressions are strings of up to 128 characters. Use `"0"` or up to eight signed parameter names such as `"width-rail-rail"` and `"-inset"`. No whitespace, functions, external references or code. Member sizes must be at least 0.000001 mm.

For each axis, `min`, `center` and `max` align the corresponding faces or centres. `before` places the high face on the reference low face. `after` places the low face on the reference high face. Apply the signed offset last. Reference order is free. Cycles and unknown IDs are rejected.

## Optional geometry review

For a complete proposal, pass the original inputs to [structure CAD](STRUCTURE-CAD.md). It recalculates the rectangular envelopes, applies the requested outlines and checks actual contact areas. A refinement can remove a support that appeared valid in the envelope model.

## Interpret results

The registered [solver](../engine/domain/src/i2p_math/industries/furniture/parametric_structure.py) checks actual outer spans, interference, face contact, directed support, connectedness, a declared path to ground and axial clearances. The numerical boundary is 0.0000001 mm. This does not specify fabrication tolerances. A path can cross an attachment in either direction and follow a support downwards. It establishes connectivity only.

| Status | Next step |
|---|---|
| `NEED_PARAMETERS` | Supply only the listed missing dimensions. |
| `REVISE` | Inspect `issue`, correct the proposal and recalculate. No part schedule is supplied. |
| `REVIEW_CONTACTS` | Inspect extra face contacts. Reposition members or explicitly account for each connection. |
| `READY_FOR_REVIEW` | Review the geometry, assumptions and grouped member schedule with the user. |

Malformed requests fail validation. Successful calculations may still require revision. The member schedule groups equal roles, kinds and oriented nominal sizes. It excludes material, machining and stock allowances. No status proves strength, stability, physical fit or production readiness. Curves, upholstery, motion and real fasteners require separate models.

For a standalone numerical replay use `i2p_calculate` with algorithm ID `furniture.parametric_structure` and inputs `definition` plus `values_mm` (name to number). This lower-level calculation omits discovery evidence and provenance. Only the existing cabinet and rotating shelf workflows support reviewed engineering revisions.
