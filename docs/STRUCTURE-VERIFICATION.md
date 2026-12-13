# Engineering checks for a structure study

Use `i2p_structure_verify` after a [material and connection study](STRUCTURE-PROCESS.md). The tool checks the current source and every file in the candidate and study snapshots before and after calculation. It reconstructs the model and joinery from the pinned inputs. The result is read-only and carries no engineering sign-off.

## Get the template

Send the four returned fields `preview_id`, `receipt_sha256`, `study_id` and `study_sha256`. Repeat the original `run_id` for an archived subject. Omit `scenario` to obtain NEED_SCENARIO, nominal members, floor candidates and connector IDs. Replace all placeholders in the chosen sections. Remove unused sections.

Submit the same identifiers with `scenario` using MCP or `image2project call i2p_structure_verify --input /absolute/path/verification.json`. The report includes a digest of canonical scenario JSON. Retain the actual request alongside the response. A scenario hash alone cannot recreate the declarations.

## Example scenario

This example uses the pinned round coffee table from the [process example](STRUCTURE-PROCESS.md#declare-the-plan). Coordinates are absolute assembly XYZ in mm except for initial translations, which are offsets from the final positions. Forces on the assembly use positive Z upward. All magnitudes and coordinates are decimal strings. All example inputs are design assumptions.

```json
{
  "assembly": {
    "anchor_part_id": "column",
    "initial_translations_mm": {"column": ["0","0","0"], "top": ["0","0","80"], "base": ["0","0","-80"]},
    "workspace_mm": {"lower_mm": ["-500","-500","-500"], "upper_mm": ["3000","3000","3000"]},
    "route_policy": "DIRECT_AND_AXIS_ORDER",
    "max_search_checks": "128"
  },
  "stability": {
    "source": "Illustrative three-point support and centered load",
    "gravity_m_s2": "9.81",
    "min_tipping_margin_mm": "25",
    "supports": [
      {"id":"S0","part_id":"base","point_mm":["475","715","0"]},
      {"id":"S1","part_id":"base","point_mm":["275","345","0"]},
      {"id":"S2","part_id":"base","point_mm":["675","345","0"]}
    ],
    "load_cases": [
      {"id":"gravity","point_loads":[]},
      {"id":"vertical","point_loads":[{"id":"trial","part_id":"top","point_mm":["475","475","420"],"force_N":["0","0","-200"]}]}
    ]
  },
  "resistance": {
    "source": "Illustrative assumed limits only",
    "joint_limits": {"D8":{"tension_allowable_N":"250","compression_allowable_N":"250","shear_allowable_N":"250"}},
    "support_limits": {
      "S0":{"normal_allowable_N":"1000","friction_coefficient":"0.4"},
      "S1":{"normal_allowable_N":"1000","friction_coefficient":"0.4"},
      "S2":{"normal_allowable_N":"1000","friction_coefficient":"0.4"}
    },
    "reactions": {"gravity":null,"vertical":null}
  }
}
```

## Interpret each check independently

**Assembly.** Choose one fixed anchor with zero offset and stage each other member away from its final placement. The registered assembly search accepts up to 16 members and 64 preinstalled from-side pins. It uses finished bounding boxes, exact ideal cylinders and a bounded workspace. Use DIRECT_ONLY for straight translations or DIRECT_AND_AXIS_ORDER to add monotone axis permutations. Supply a budget of 1 to 128 checks. A witness gives an order and continuous segment endpoints from that staging. Report any initial pin contacts. No witness leaves the question open. The search omits rotations, simultaneous moves, worker clearance, fixtures, support during assembly, real fit and tool access.

**Stability.** The local CadQuery worker rebuilds each drilled reference and checks the saved STEP by solid count, placement, volume and overlap. It measures each substrate centroid and volume and checks all specified points against actual solids. Use 3 to 64 distinct support points at Z zero and 1 to 8 cases of up to 32 point forces each. Locations represent ideal resultant application points. Document and verify the actual support and loading arrangements separately.

The model includes self-weight from declared homogeneous density on drilled cores only. It omits bands, accessories and dowels. Derived masses and centers are normalized to eight decimal places. The registered `engineering.rigid_body_stability` operation uses exact rational arithmetic to compare the required pressure center to the convex hull of declared supports. Each edge needs a positive inward distance at least equal to the requested margin. A negative distance identifies a violated edge. No net downward force fails the screen. The displayed minimum is the smallest signed supporting-line distance. Sliding and load sharing are separate questions. Direct calculator use accepts abstract bodies and points without checking CAD.

**Load path.** Optional resistance needs stability, declared limits by dowel code and support ID, and one reaction entry per load case. Use only applicable sourcing for real comparisons. A null entry requests a vertical equilibrium solve with at most 64 unknown forces. A nonunique system remains INCOMPLETE. For horizontal forces or a supplied ledger, give `joint_forces_on_from_N` by connector ID and `support_reactions_N` by support ID, each a signed XYZ force vector in N. Exact fractional strings are also accepted for ledger entries. Per-member force and moment residuals, combined joint capacity, compression-only floor reactions, normal limits, friction and tipping are evaluated by the shared rigid-body solver for up to 55 members.

Load paths assume point forces at pins and support points. Face bearing, moment transfer, strength of the drilled section, stiffness, deflection, fatigue, impact, physical testing and supplier qualification remain unverified. A failed assumed force ledger requires investigation of that ledger. Never infer a product load rating. REVIEW_REQUIRED means that the tool returned its findings, including failures or unresolved cases. No Product IR revision, production job, hardware command or physical approval is created.

Reuse the original scenario and process identifiers to prepare a [manufacturing review package](STRUCTURE-PACKAGE.md). The package tool reruns the checks against the pinned files.
