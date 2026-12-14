# Machined nominal STEP: drilled panels and cylindrical dowels

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

## Admission and scope

Use the existing cadquery.assembly provider, geometry.assembly capability and i2p_provider_execute with cad_mode=machined_joinery and the actual current reviewed revision_sha256. Omit print_scale. The default cad_mode=nominal remains unchanged and produces the original three channels, including unmachined STEP and the separate joinery-model.json when applicable. This explicit mode creates an independent engineering-only job, not a replacement for the default Web/print/engineering workflow.

The reviewed cabinet must have a valid material_plan, joinery_plan and joinery_model with NOMINAL_CONNECTIONS_COMPLETE and 1–64 connectors (up to 128 blind holes and 55 panels). This lower execution limit is distinct from the 512-connector nominal model limit. The source-bound straight cylindrical dowel and opposed flat-bottom cylindrical bores are modeled as true B-Rep solids/features, not meshes or 2D circles. This is simplified nominal geometry, not a manufacturer's detailed hardware model; no threads, grooves, chamfers, toleranced solid geometry, actual drill tip geometry or additional joint types. Optional declared tolerance analysis is separate from nominal CAD. Panel size and diameter/length/depth/embedding values used by the worker must be at least 0.1 mm and at most 100000 mm. No automatic repair, reselection of hardware, change of HEAD or manufacturing authorization.

Configure the reviewed CadQuery 2.8.0 / OCP 7.9.3.1 interpreter via I2P_CAD_PYTHON or the existing CAD interpreter configuration. The fixed worker probes the exact versions; absent/incompatible runtime blocks the route. No new runtime dependency, automatic installation or provider driver. The default provider probe is not qualification of this mode. Discover the two modes in i2p_capabilities geometry.assembly provider cad_modes. External drilled STEP is not admitted by the existing nominal external STEP intake.

## Execution and verification

The existing job/receipt lifecycle gates a current reviewed revision and source under the product lock. machined_intake.py reads only fixed archived inputs, checks Product IR digest and review/mode binding, and reconstructs the joinery model from reviewed inputs. The actual geometry worker machined_step.py receives fixed JSON in temporary storage. It performs:

- Nominal boxes from Product IR, cylinder cutters from each blind-hole entry/inward direction/diameter/depth; boolean subtraction from the correct panel. Cylinder dowel solids use the two opposed hole axes and reviewed embedding lengths. A compound contains distinct panels and dowels in their nominal assembled global x/y/z millimetre positions.
- Export each individual member and the full assembly as STEP. Retain independent solids rather than fusing or silently filling holes.
- A fresh separate process reads the actual output bytes using OCCT STEPControl_Reader, checking file limits, ASCII framing, absence of external reference indicators, entity/root limits, complete transfer, millimetres, closed valid single-member solids and unique assembly-member matching by bounds. This narrow local contract is not a parser sandbox or arbitrary STEP intake.
- Verify each cylindrical wall by radius, axial direction, actual axis-line position, precise bounds and lateral surface area. Check expected planar/cylindrical face inventory, panel envelope, analytic retained volume (nominal box minus sum of non-overlapping bore volumes), containment in the blank, and negligible intersection between remaining solid and each expected bore cylinder. Verify each dowel's cylinder, caps, bounds, expected volume and geometric overlap with the intended cylinder. A shifted bore of equal volume fails.
- Independently verify all assembly members against the expected geometry, then broad-phase candidate pairs with positive bounding-box overlap along all axes and actual OCCT common solid volumes. Intentional face contact is permitted; excessive positive volume overlap fails. The report records the number of checked pairs and maximum common volume.

Computational checks (not process/physical tolerances): absolute coordinate/bounds/radius comparison and maximum B-Rep topology tolerance 1e-5 mm; axis direction comparison 1e-8; cylinder lateral area tolerance max(1e-6 mm², 1e-8 times measured area). Panel volume tolerance max(1e-6 mm³, 1e-10 times blank volume), capped for drilled panels by 1e-3 times smallest bore volume; bore intersection limit additionally capped by max(1e-8 mm³, 1e-8 times that bore volume). Dowel volume tolerance max(1e-8 mm³, 1e-8 times nominal volume). Assembly positive bounding overlap must exceed 1e-5 mm in every dimension for the common-volume check; common-volume limit min(1e-5 mm³, max(1e-8 mm³, 1e-10 times smaller solid volume)). Unsupported or numerically ambiguous geometry fails rather than forcing acceptance.

Each STEP file is bounded to 16 MiB and the whole set to 64 MiB; parser entity limit 300,000, assembly tree limit 1,024, transfer roots/solids limited by expected inventory. Probe budget 30 seconds, generation subprocess 90 seconds, readback subprocess 120 seconds. These are bounded execution limits, not claims that all maximum-sized jobs finish within them. No arbitrary file/command/URL forwarding.

## Delivery and receipt

The successful job contains:

~~~text
industrial/jobs/<job_id>/
  inputs/
    product-ir.json
    request.json
    design-review.json
  scripts/machined_step.py
  engineering/machined/
    assembly.step
    parts/<part_id>.step
    connectors/pin-001.step ...
  reports/machined-step-validation.json
  receipt.json
  receipt.sha256
  delivery-index.json
~~~

All STEP files use the global cabinet frame in mm, not individual panel machining-local frames. The report maps each file to reviewed part/connector ID and measured bounds/volume/hole IDs as applicable; STEP names or assembly hierarchy are not independently verified. It records revision, runtime, script SHA256, exact individual and assembly file digests, counts, common-volume results and production_release=NONE. The CAD files are ENGINEERING_DRAFT; the readback report is VERIFIED_DIGITAL_ARTIFACT within its stated scope. Existing reviewed material quantities and nominal hole local coordinates remain available in the archived Product IR.

Generation and readback happen before publication; a failed/blocked/interrupted job has no accepted outputs even if partial files remain. Receipt and delivery index explicitly bind cad_mode. i2p_provider_result checks original input/output digests and current revision/source, reruns the fixed readback on copies of the archived actual STEP files, verifies the reconstructed report, exact inventory and delivery index. Missing reviewed runtime or incompatible worker version prevents current use. The job remains historical if HEAD/source changes; a new job does not change design. Do not mix the nominal job, this engineering-only job or any other revision as a single completed manufacturing package.

For a revision with tolerance_plan, the adapter reconstructs the fit model and publishes engineering/fit-analysis.json, adds declared_fit_status to the readback report and records a separate declared_worst_case_fit receipt check. A nominal STEP pass can coexist with a fit FAIL or INCOMPLETE; keep the draft for diagnosis, not fit acceptance. Recheck reconstructs and compares the actual fit evidence as well as STEP. Older jobs with no tolerance plan preserve the old report and file inventory. See [tolerance and fit](TOLERANCE-FIT.md).

No automatic CNC file, local machining setup, dimensioned drilling DXF/PDF, real assembly-motion solution, manufacturer geometry, measured fit conformance, load/stability rating or physical manufacturing approval. The existing external STEP/BOM/DXF/GLB/STL intake contracts still check their original nominal scope.

## Verification scope

The exact machined STEP worker passed 18 direct positive/negative checks on Linux Python 3.13.5 with real CadQuery 2.8.0/OCP 7.9.3.1: three controlled cabinet/connector configurations (4, 13 and 11 nominal dowels), identical repeat readbacks, rejection of uncut/shifted/short/wrong-diameter bores, displaced/missing dowels, assembly-only changes, wrong units, external references, incomplete models, invalid directions and count limits. Eight execution adapter checks passed using actual independent CAD subprocesses with controlled revision/reconstruction/storage interfaces. Twenty gateway and CLI-schema checks passed using exact JavaScript source and controlled transport/storage fixtures, including nominal/CSV compatibility. Both tested Python source hashes match the committed blobs. Full installed repository/host workflow, maximum-size runtime qualification, arbitrary external drilled STEP, vendor-specific features, actual fit/tooling/load and physical manufacture remain unverified.
