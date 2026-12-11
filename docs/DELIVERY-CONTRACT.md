# Three delivery channels and minimal-parameter design

Every artifact must identify its project, reviewed Product IR revision, job, intended use, actual file and hash, units/scale, validation scope and limitations. One revision may produce different appropriate representations. Old jobs are retained but not presented as current.

## 1. Web appearance

Early candidate review may precede the engineering revision. Call i2p_web_deliverable with purpose=candidate to archive an unapproved GLB/HTML snapshot, source and model hashes, and optional generated-shape proportion report. Keep the snapshot separate from final deliverables; no final lock or Product IR change occurs. A generated proportion is a design candidate; confirm orientation, independent scale and applicable constraints before adopting it. The default final Web route still requires a reviewed locked model (legacy route) or reviewed Product IR (CAD route).

Interactive HTML/GLB or equivalent for reviewing shape, proportion, color/material/finish, parts and assembly. Generative mesh, CAD-derived mesh or hybrid scenes are allowed when their authority is explicit. Rotation, zoom, exploded views and comparison are useful where implemented. The parameter review page is auxiliary to design, not a fourth channel. Appearance acceptance is not production approval. The restricted nominal cabinet GLB intake publishes only web/model.glb as CONCEPT with a revision-bound report; it does not generate HTML or validate actual material/finish.

## 2. 3D-print prototype

A digital file for viewing a physical form at the declared scale. A rigid proxy for a soft product is not evidence of actual material feel or deformation. State simplification, scale, dimensions and mesh checks. STL/3MF and optional slicer project require appropriate printer/material settings. Watertight geometry is not actual print success. Actual printing is not a blanket prerequisite for engineering draft development. The binary STL intake requires explicit mm and print scale, and validates the single closed nominal union boundary; it publishes only print/prototype.stl as a digital draft, not a physical print approval.

## 3. Engineering documents

Select by product and process: editable CAD or parameter source, STEP, dimensioned/toleranced drawings, BOM, actual material and finish, manufacturing processes, assembly, inspection, manufacturing-specific files and release evidence. Sewing patterns, sheet-metal flat patterns, molds, dies and PCBs belong here when supported. Current open cabinet outputs are nominal draft STEP and panel/projection data, not a complete manufacturing package. Validated nominal panel schedule CSV, nominal cabinet assembly STEP or paired BOM CSV/DXF imports populate the engineering channel alone. The pair must share a reviewed material plan/revision and one job; no production completeness or machining readiness. See [BOM/DXF](BOM-DXF.md). The separate GLB and STL contracts populate only their respective Web or print channels; do not present different jobs as one complete delivery. See [external artifact intake](EXTERNAL-ARTIFACT-INTAKE.md). No fourth delivery channel or inferred manufacturing approval.

Proposed readiness levels: CONCEPT, ENGINEERING_DRAFT, DIGITALLY_VERIFIED, RELEASED_FOR_QUOTE, RELEASED_FOR_PROTOTYPE, RELEASED_FOR_PRODUCTION. The full release state machine is not implemented. Actual release requires appropriate evidence, process and risk checks and responsible human authorization; acceptance of the other channels is insufficient.

## Parameter and iteration policy

Use image proportions, calibrated reference evidence, registered derivations, applicable retrieved manufacturer/part/material data and reasoned agent proposals to minimize user input. Preserve sources and uncertainties. Review critical unresolved choices; never infer an unknown manufacturing condition from appearance. Use offline HTML/JSON confirmation in the current adapter. Change design only with a newly reviewed revision; re-run the relevant checks and software. A new job under the same revision is an execution iteration, not a change to the product. Current CAD adapter regenerates all three drafts together. Reports, scripts, logs and inputs are classified separately from customer-facing delivery outputs.
