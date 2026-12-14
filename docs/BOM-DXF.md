# Reviewed material inventory and paired nominal drawing

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

## Scope and review

The open cabinet geometry remains authoritative for nominal panel IDs, local u/v/thickness and assembly. Optional Product IR material_plan adds user-reviewed material and component declarations without changing geometry or removing engineering blockers. Use i2p_furniture_parameters with the plan for visible review, then i2p_furniture_save with actual user-confirmed JSON. Changing the plan creates a new immutable revision. Old projects without a plan retain their original IR format and old intake routes. Once a plan exists, saving must explicitly carry a reviewed plan or null to remove it. Recheck all assignments and quantities when design changes. Optional joinery_plan links connector hardware to these declarations and checks nominal quantities/part associations; see [joinery contract](JOINERY.md). Paired BOM/DXF remains a finished-panel inventory and outline contract, not a bore or joint validator. The separate local [machined STEP](MACHINED-STEP.md) route verifies actual drilled and nominal dowel solids, but does not add drill locations to the DXF or release machining.

The plan is a closed object with panels, categories and items:

- panels: map of every nominal part ID to null (unknown) or {code, grade, specification, source, thickness_mm}. A material code consistently identifies grade/specification/source and thickness. Positive decimal-string thickness matches the reviewed panel within 1e-8 mm. Unknowns remain null, not placeholder text.
- categories: exactly hardware, edge_band, finish, consumable and other. Each is {state, note}. DECLARED requires at least one associated item. NONE means explicitly reviewed not applicable, with rationale and no items. UNRESOLVED permits known items while recording an incomplete category. Never use NONE merely to bypass an unknown.
- items: up to 150 records, each {id, category, code, description, specification, source, quantity, unit, part_ids}. Unique item IDs; component codes consistently identify category, description, spec, source and unit and do not collide with panel material codes. Part IDs are a unique nonempty subset of reviewed parts, sorted in the normalized plan. Quantity is a positive decimal string (up to 8 fractional digits, maximum 1e9); units count, m, m2, m3, kg or L. Count is integral and hardware uses count. Codes are 1–60 ASCII letters/digits/underscore/hyphen, starting with a letter or digit. Material/description/spec/source text is bounded printable text without formula prefixes or known placeholder tokens. Preserve actual user language.

INCOMPLETE means at least one panel is unknown or category unresolved; otherwise DECLARATION_COMPLETE. Completeness means completeness of reviewed declarations, not independent engineering determination of all required components. No automatic quantity, waste, load, material suitability, purchasing or manufacturing certification; source text remains a declared reference.

## Paired intake

Discover nominal_cabinet_bom_dxf via i2p_capabilities.external_artifact_intakes. Obtain the current reviewed revision with DECLARATION_COMPLETE material plan. Stage actual BOM CSV and drawing DXF under work/external. Call i2p_external_artifact_import with the existing revision/provenance fields, artifact_type=nominal_cabinet_bom_dxf, filename and source_sha256 for CSV, drawing_filename and drawing_sha256 for DXF. Safe basenames only; each file is limited to 512 KiB. Both must match the same revision; no unit or scale override.

### BOM CSV

UTF-8 (optional BOM), exact header:

~~~csv
revision_sha256,item_id,category,part_ids,code,grade,description,specification,source,quantity,unit,finished_u_mm,finished_v_mm,thickness_mm
~~~

One row per panel: item_id=panel:<part_id>, category=panel, part_ids equal to the ID, code/grade/specification/source from the plan, description equal to the nominal role, quantity=1, unit=count and positive finished u/v/thickness dimensions in mm. Additional rows have item_id=item:<declared_id>, their category/code/description/specification/source, normalized part IDs joined with a vertical bar, and exact reviewed quantity/unit. Grade and the three panel dimension fields are empty for these rows. Every row carries the same revision SHA256. No missing, duplicate, extra or mismatched rows. Row order may differ; dimensions compare within 1e-8 mm; quantities compare exact decimal values.

### DXF restricted exchange

A dimension-labelled 1:1 finished-panel drawing, not a general CAD importer. Minimal ASCII R2000 DXF (AC1015) with HEADER and ENTITIES only. Exact header in group-code/value notation:

~~~text
0 SECTION
2 HEADER
9 $ACADVER
1 AC1015
9 $INSUNITS
70 4
0 ENDSEC
0 SECTION
2 ENTITIES
~~~

Write each group code and value on separate lines. Finish with 0 ENDSEC and 0 EOF, likewise on separate lines. No other sections, blocks, external links, hidden fields, machining entities or transforms. Arbitrary full CAD exports are not admitted.

For each panel use layer I2P_<part_id> with exactly one LWPOLYLINE and one TEXT. Required groups in order after 0 entity type:

- LWPOLYLINE: 100 AcDbEntity, 8 layer, 100 AcDbPolyline, 90 4, 70 1, then four 10 X / 20 Y coordinate pairs in boundary order. Simple axis-aligned closed rectangle; u along X and v along Y, no extra vertices/width/bulge/extrusion. Translate within +/- 1e6 mm without rotation. Actual extents must match u/v within 1e-5 mm; panel interiors must not overlap.
- TEXT: 100 AcDbEntity, 8 layer, 100 AcDbText, 10 X, 20 Y, 30 0, 40 positive height (<=1000), 1 label, 100 AcDbText. Label syntax PART=<part_id>;U=<u_mm>;V=<v_mm>;T=<thickness_mm>;MAT=<material_code>. Insertion anchor strictly inside the corresponding panel. Label dimensions within 1e-8 mm; material code matches plan/BOM. Does not check rendered text extents.
- Exactly one additional TEXT on I2P_META with the same groups and label REVISION=<revision_sha256>.

Coordinates and annotations use ordinary decimal notation without exponent, at most 10 integer and 12 fractional digits. Comparison thresholds are computational, not physical tolerances. Text annotations are not native DIMENSION/GD&T entities; no drilling, cut allowances, edge treatment geometry, grain, nesting, joint locations or general drawing validation.

## Receipt and authority

One revision-bound job archives inputs/external-bom.csv and inputs/external-panels.dxf alongside Product IR, request and review. Only if both validate does it publish engineering/bom.csv and engineering/panels.dxf (ENGINEERING_DRAFT), reports/external-validation.json and one receipt/delivery index. The report records both digests, revision, inventory status, BOM item count, matched panel IDs, scope and NOT_RUN manufacturing validation. i2p_provider_result rechecks both archives, exact paths, output bytes, authorities, regenerated report and index. Failed, interrupted, stale or tampered jobs are not current deliveries. No HEAD change or production approval.

## Verification scope

Paired BOM/DXF validation passed 38 direct acceptance/rejection cases with controlled cabinet/material fixtures. The restricted DXF opened in independent ezdxf 1.4.4 and audited with zero errors. Five Product IR composition checks passed with controlled math/source inputs, including unchanged legacy IR, stable reconstruction and explicit incomplete status. Seventeen paired gateway scenario groups passed using the exact gateway/validators and controlled revision/transport fixtures. Twelve GLB/STL regression groups passed before the remaining run timed out. Full host parameter-form/save integration, arbitrary vendor DXF exports and manufacturing readiness remain unverified.
