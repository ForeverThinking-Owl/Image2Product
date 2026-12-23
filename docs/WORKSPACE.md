# Image2Product workspace

Start in your agent’s chat with a photo or a description of what you want to make. The agent proposes the construction and uses its available modeling tools. Use the workspace to inspect geometry, compare revisions and return a precise change request to the same conversation. For a maker review, ask the agent to regenerate the affected documents and identify unverified dimensions, material properties and process limits.

Use the installed desktop plugin or run the distributed installer with Node 20 or later.

~~~sh
node Image2Project-G44.mjs --verify
node Image2Project-G44.mjs --setup
~~~

Compare the installer SHA-256 with the trusted receipt first. Use --version or --verify without writing files or opening the browser. The installer verifies the desktop files and opens the local workspace. Run it again to reopen it. Use --no-open to print local paths. Install Node 20+ and Python 3.10+. The host supplies its own model.

The desktop saves projects locally. Its 17 engineering methods run offline. On CHECK_CALCULATION, inspect the inputs and installed package before retrying. STEP and measured solid checks run in the local CAD interpreter. On CHECK_CAD, inspect the error and check I2P_CAD_PYTHON. Never start a service or claim an unchecked result. PDF and DXF require local drawing libraries. Keep source images, paths, conversations, secrets and unrelated files out of tool inputs. The host interprets images and has its own network policy.

Use --setup for a host selection menu, --detect for profile hints or --connect followed by one authorized application ID (workbuddy, pi, dsh, qwen, codex). Run --check with the same ID to compare settings and repeat local self-tests. The installer saves backups next to edited settings. Keep them private. The desktop shows the most recent local registration or request, with a timestamp. A saved profile may still need trust or a host reload. The standalone local command does not edit agent profiles.

## Display language

Select **Chinese** or **English** at the top of the workspace or a project page. The local viewer uses the desktop language on first use, remembers your choice in the browser and updates other open views. It applies the display layer after verifying each HTML file, including archived reviews. The original project text, downloaded files and revision checksums remain unchanged. Open HTML through the local viewer for bilingual navigation. Files opened directly from a delivery folder retain their archived content.

## Open designs

Start with i2p_project_start and {"brief":"Design a reading lamp","request_id":"lamp-01"}. The response includes project_id, revision 0 and the local design, assets and outputs directories. The host may use any authorized modeling tool or write its own program. Keep editable sources under design, supporting references under assets and the display model under outputs. Image2Product never runs those files.

Call i2p_project_continue with the fields returned in guide.resume and a fresh request_id. Add design_result as in this example.

~~~json
{
  "source": "lamp.py",
  "model": "lamp.stl",
  "unit": "mm",
  "tool": "CadQuery",
  "include": ["lib/base.py"],
  "assets": ["reference.jpg"],
  "note": "Widened the base"
}
~~~

Only source and model are required for GLB. For STL or OBJ specify mm, cm, m or in. Use relative filenames with forward slashes. Include and assets list additional files to preserve. Only the named files are copied. Save changes with the latest expected_revision and a new request_id. Repeating a request ID returns the current state and the original replayed_revision. Use reply "resume" or "history" with the project ID to recover after a restart. An edit to the working files leaves saved snapshots unchanged.

- Export a static indexed GLB 2.0 in metres with a single scene, positions and optional normals, binary or ASCII STL, or triangulated UTF-8 OBJ. The viewer ignores textures, external resources and source materials. Export simpler geometry if a rich native format is unsupported.
- Each model is limited to 24 MiB, 150,000 STL or OBJ triangles or 400,000 indexed GLB triangles and 512 groups. Each additional file is limited to 64 MiB and the entire capture to 96 MiB. A project holds up to 1,000 captures.
- Select a project and revision to view its model, mesh bounds in millimetres and saved file names. The offline index links to the standalone preview. Web access exposes the generated view and file names only. Keep the workspace private.
- A capture records the submitted pair. It does not establish that the source generated the mesh or validate the design for engineering, delivery or production. Use separate scoped calculations to establish engineering evidence.

### Observe open geometry

Use the local server to compare a revision with an earlier snapshot. The earlier model appears on the left, the selected revision on the right. Both views use the combined bounds, synchronized orientation, pan and zoom. Compare extents, displacement of the minimum corner and triangle changes in the exported frame. The comparison ignores triangle order, winding and materials. New triangulation can change the counts. There is no automatic registration or proof of geometric equivalence.

In the 3D viewer, click visible surfaces in face, two-point distance or three-point angle mode. Drag to orbit. Use Shift to pan. The last pick identifies a zero-based triangle inside a mesh group. Isolate or hide a group, switch projection, toggle transparency or select a cut plane. A custom direction uses the normalized XYZ vector and signed offset in millimetres. Flip changes which side is visible. Clear picks to inspect the cut lines. The standalone HTML supports local interaction. Use the live workspace for exact snapshot queries, sharing and comparison. Older saved HTML stays unchanged and gains current controls through the server.

Use **Share with agent** on the current revision to replace the local shared selection. This saves only the selected surface references or section query under the project metadata. A new capture invalidates that selection. The local server accepts only same-origin requests. A selection cannot change the design.

Send i2p_observe with project_id, expected_revision equal to the current head and one observation object. Set observation.revision to inspect an earlier snapshot. Use the returned revision and model digests when reporting results.

| Operation | Input and interpretation |
| --- | --- |
| summary | Per-mesh bounds, triangles and surface area. Signed volume requires paired oriented edges. Overlap, cavities and self-intersection remain unverified. |
| ray | origin_mm and direction, optional mesh. Up to 32 forward hits with revision-bound picks. Parallel faces are skipped. |
| measure | One to three picks with mesh and triangle, optionally barycentric weights in vertex order. Defaults to triangle centroid. Returns coordinates, distance AB and angle ABC in degrees. |
| section | normal and offset_mm, optional mesh. Returns the intersecting segment bounds, total length and up to 24 example segments. Coplanar faces are excluded and counted separately. |
| compare | base_revision earlier than the inspected revision. Dimensions and triangle differences include interior changes and changed-region bounds. |
| selection | Recomputes the shared picks or section against the current verified snapshot. |

These measurements describe the exported triangles. Local WebGL uses single precision. The server rechecks picks on the saved model. Assess accuracy against the export tolerance before making a design decision. After an authorized edit, capture the new export, compare with the previous revision and take new measurements.

For an image design use [visual review](../skills/image2project/references/workflow.md#visual-review). The desktop observation operation `view` sends any available JPEG or PNG reference as a scaled PNG followed by the selected model view. Read the images list to identify each. Camera names are front, right and oblique. Hide accepts mesh IDs. Only a viewer who actually received and inspected the images should submit findings. A new revision or change to the target invalidates the old review. The comparison is a recorded observation, independent of dimensional checks.

### Revision evidence

Use i2p_discover with method, then i2p_compute for a conditional result. To bind a new calculation to a model, pass the current guide.resume fields to i2p_record together with the following fields. This example assumes a horizontal mesh spanning the entire distance between supports.

~~~json
{
  "action":"save", "slot":"shelf-service", "targets":["M001"],
  "method":"engineering.shelf_beam",
  "inputs":{"total_load_N":100,"elastic_modulus_MPa":3000},
  "inputs_origin":{"total_load_N":"assumption","elastic_modulus_MPa":"assumption"},
  "geometry_inputs":{
    "span_mm":{"mesh":"M001","axis":"x"},
    "depth_mm":{"mesh":"M001","axis":"y"},
    "thickness_mm":{"mesh":"M001","axis":"z"}
  }
}
~~~

Axis extents are world bounds. For point distances use a picks array of two revision-bound ray hits. Verify orientation, actual supports and load basis. Host-supplied origins are declarations. The plugin derives measured values from the saved mesh. Use action list or get and a slot to inspect results, previous_id to update an existing slot and revision to inspect earlier records. Remeasure and recalculate after changes. Keep custom analysis programs, inputs and outputs in the captured source and include files with their assumptions.

## Production design files

Use panel.analyze for a complete panel review or panel.parts, panel.connections, panel.structure, panel.materials, panel.assembly and panel.quality for focused results. Use the example from i2p_discover or provide band_mm and up to 16 explicit members with id, origin_mm, size_mm and normal. For physical nesting specify stock.source and stock.options, including material, thickness, dimensions, grain and available count. The default YIELD policy ignores supplied prices and rates. Trial formats remain provisional. Only use panel.cost, cutting.estimate, a budget or a cost objective when requested. Set cutting.objective to COST for price-based layout selection.

### Parts and connections

For an external model, capture the source and mesh, then inspect the mesh IDs in i2p_observe summary. On capture use design_result.parts to assign one or more meshes per stable part. For example, `{"Leaf":{"meshes":["M001"],"role":"Door","material":"Oak","process":"Mill","features":["arched_top"]}}`. Supply the mapping again after each export. Unassigned meshes remain unclassified. Summary, ray hits and measurements expose the mapping. Use a part ID as an i2p_record target and geometry_inputs mesh to measure its combined world extent. Compare separates changes in geometry, mesh assignment and part metadata. An external assignment is a host declaration and supplies no machining geometry.

For extruded profiles use i2p_discover with method profile.design, then i2p_compute with the complete inputs for a CAD preflight. Each part has a stable ID, local right-handed unit axes, world origin, size in mm, role, material, process and profile. Use box, cylinder, polygon (points_mm), bezier (closed normalized cubic path, 3n+1 points) or shell (center_mm, outer_radius_mm, wall_mm and sweep_deg). List manual holes, slots, mortises and retained tenons under machining. Place cuts in local XY on z_min or z_max. Use the same XY axes for both sides.

Use contact for physical contact and datum for explicit fit points and optional frames. For mortise_tenon or dowel name two parts and their coplanar, opposed local Z faces. Specify one anchor_mm on the first face. Rectangular size_mm follows the first part, with parallel or swapped mating axes. A dowel has diameter_mm, material and two engagement depths. Side and bottom gaps allow twice the stated bilateral tolerance for opposed surfaces. The preflight checks nominal solids and declared motion samples. Review material strength, fastener retention, corner radii, tool access and assembly separately.

#### Blank and setup records

The drawing code alone denotes a local XY setup viewed from +Z. Z depth can be an in-plane length of the board. For a cut board declare part.stock, for example `{"source":"cut","thickness_axis":"y","datum":"local_min","flip":"about_u","rotations":[0,180]}`. Axes are lowercase x, y or z. Use about_u or about_v for the declared flip. Use `{"source":"purchased"}` for a purchased component. Generated dowels are separate hardware. An omitted declaration leaves a setup drawing with the stock plane unresolved.

See stock.csv and the matching -blank.dxf. The two remaining local axes in XYZ order form U and V. Thickness runs from min to max. For Y thickness, U cross V points toward negative Y. geometry.json records both bases, origins, normal sign, operations in world and blank coordinates and flip convention. An envelope flagged for review is a conservative rectangle. Z faces always refer to the setup. End drills stay off the blank DXF. No machine toolpath is certified.

Plan for 16 local operations per part including generated joints. For dowels include position_error_mm as two radial error bounds and preinstall with part and exposed_mm measured from the selected end after nominal engagement. Check the derived exposure in connections.csv. Removing or replacing a joint on rebuild requires a new intent.reason. Repeat assembly and load checks afterwards.

### Keep later decisions when undoing an edit

Consider a bookcase with two full-height sides. The user narrows it to 900 mm, moves one shelf up 20 mm and then reports a measured side thickness of 17.6 mm. “Put the shelf back” preserves both the 900 mm width and the measured thickness. Resume the latest revision and use history to recover the original shelf position. Edit that position in the current source. A request to restore an entire earlier version has a different scope.

With the horizontal boards between the sides and no rebates or allowances, the clear span changes from 900 − 2 × 18 = 864 mm to 900 − 2 × 17.6 = 864.8 mm. Moving the shelf back must preserve that revised span. Check the actual joint detail before deriving a cut length. Measure the two openings again and verify hole locations on both mating faces. Compare the drawing IDs, quantities and assembly steps with the current model.

On a fresh chat, locate the saved project and read the latest guide.resume. Carry forward the current source and confirmed requirements. Reacquire picks for each revision. If two people have edited the same project, inspect the newer revision before reapplying a requested change. Tell the maker which prior files to set aside.

### Rebuild a revision

Use i2p_project_continue with guide.resume, a fresh request_id and rebuild. On the first call provide method (profile.design or panel.analyze) and inputs, or source naming a JSON file under design. Optional assets names additional files in assets. Existing captured references remain pinned. An edited working file takes effect only on an explicit source request.

For example, after building the profile.design example, send the following rebuild value to move and resize the joint. Objects merge by key, arrays replace whole lists and null removes a field.

~~~json
{"changes":{"connections":{"Tab":{"anchor_mm":[55,72],"size_mm":[30,10]}}}}
~~~

A patch uses the verified previous inputs. A failed build preserves the previous revision. A successful build binds the new editable inputs, STEP, GLB, part map and documents by hash. Compare the two revisions, inspect completion and remeasure affected checks. Old evidence remains historical. Profile packages include part PDF/SVG, local 1:1 DXF by face and operation, sections, BOM, operations, connection clearances and an inspection plan. Tenons represent retained material. Check the minimum blank thickness before allowing for processing. Verify tolerances before fabrication. No output authorizes machine execution.

### Separate trial packages

With a local CAD and drawing environment, call i2p_artifact with project_id, expected_revision, method panel.analyze and the same inputs. Open the returned index locally. The package includes the editable input, optional Product IR, calculation record, STEP, GLB, PDF, applicable DXF, BOM, stock plan, fabrication operations, assembly sequence and inspection plan. Check remaining issues in engineering.json and status.json. A design package describes the explicit panel model, including proposed stock and hardware. The plugin cannot infer a fabrication plan for arbitrary imported meshes.

To save this generated design as a new revision, copy inputs.json unchanged to design and capture it as source with the outputs-relative cad-…/model.glb. The current project, parent revision, original inputs and GLB must match before the package is attached. A verified copy lives under the snapshot's documents directory. Later revisions do not inherit it. A complete file inventory does not imply completed engineering, specimen acceptance or machine authorization.

### Check the revision and the design

Copy guide.resume intact, including expected_revision_sha256. Revision zero uses an empty string. Read old projects by ID to acquire a fresh guard. Never supply an old pick without its revision_sha256. Reacquire picks after edits. Live selections are verified against the selected snapshot. Offline measurements remain local. A suspected unit change by 1000 or 0.001 on at least two axes returns CHECK_UNITS. Check the exporter first. Only after deliberate user confirmation retry with confirm_scale_sha256 equal to the reported candidate digest.

Send optional intent with a design or as a separate edit on the saved snapshot. Use a new request_id. Keep source, subject, lists of include, exclude, observed, proposals, corrections and substitutions separate. Provide dimensions_mm for a declared first scale. Set reference only to an asset name approved for local viewing. A captured reference alone leaves original-image comparison unverified.

Named checks persist until explicitly changed. A replacement or null removal needs a reason. Keep the old measurement definition when changing unrelated parts. For a split, specify the correct successor independently for each affected check. Use exported world XYZ in mm, converting any local direction to a world vector first. A gap uses the first surfaces on the negative and positive rays, in that order. A position uses the minimum or maximum projection on the specified direction. A feature checks a declared tag or an explicit CAD operation count.

~~~json
{"intent":{"subject":"Shelf","checks":{
  "width":{"kind":"extent","part":"Top","direction":[1,0,0],"target":340,"tolerance_mm":0.1},
  "edge":{"kind":"position","part":"Top","side":"min","direction":[1,0,0],"target":0,"tolerance_mm":0.1},
  "clear":{"kind":"gap","parts":["Lower","Top"],"origin_mm":[100,90,120],"direction":[0,0,1],"target":335,"tolerance_mm":1},
  "holes":{"kind":"feature","part":"Top","basis":"machining","feature":"hole","target":4}
}}}
~~~

Inspect acceptance on summary and compare alongside drawing_changes and part_changes. A changed triangle list can reflect tessellation. Check critical dimensions independently. A failed or ambiguous design stays a draft. Use restore_revision with a fresh request_id to capture historical inputs again under current checks without overwriting working files. For rebuild, include names editable generator dependencies under design. Changes reuse their pinned versions unless replaced explicitly. Review integrity.working_changes before saving.

For engineering.floor_equilibrium, omit bodies from inputs and inputs_origin to use geometry_inputs.bodies. Provide groups with id, targets, density_kg_m3 and source. Include every mesh exactly once across the groups. Also supply support_basis and a nonnegative uncertainty_mm in the binding. The estimate integrates signed tetrahedra in exported XYZ millimetres. Paired edges cannot rule out overlap or inconsistent shell orientation. Uncertainty is recorded, without automatic propagation. Support coordinates and friction remain declarations. Compare each revision, load case ID, applied loads and sliding_reserve_N together. The uniform-density centroid is a separate diagnostic. Explicit bodies remain assumptions. A load case outside the intended use requires use set to excluded_boundary and a reason in exclusion. Its result stays visible.

### Prepare a design handoff

Use i2p_project_continue with guide.resume and one handoff action. Verify after every revision. The evidence list is an index. Use get for individual records. Declare optional dependencies on i2p_record save. Review prior slots in recheck and recompute affected scenarios. Never discard adverse load cases. The plugin rechecks the model, sources, attachments and calculation bodies before confirmation.

- Use handoff.action verify for a read-only report. Read verdict and blockers even when ok is true. A successful call can report engineering failure. Review_state distinguishes awaiting model, preview only, draft, design reviewed, stale and damaged. Review confirms that the user saw this version. An adverse case still fails. The recent index requires resume to verify.
- After prepare, recheck the delivered folder or ZIP with `{"action":"verify","copy":"final.zip"}` under handoff. Keep it under outputs. Check copy_check against the exact current manifest. Reordering files can invalidate links. Read the PDF page inventory separately from other drawing formats. Distinguish missing references, damaged documents, evidence, incomplete requirements and unresolved engineering. A missing reference prevents visual comparison.
- Use prepare with request_id, scope and optional attachments and process. List each attachment under outputs by name, sha256, revision_sha256, purpose and parts. Use dependencies keyed by snapshot-relative names and their SHA-256. A new list is a complete replacement. Use not_applicable to map excluded purposes to reasons for review. New notes generate a new immutable handoff without changing the model. Reuse the identical request ID only for identical retries. After an edit generate fresh files. Host documents are registered and require review. Keep private information out of selected design sources.
- Review the handoff manifest before sharing. Check the named gaps including drawings, setup and tolerances, layout, connections, inspection and assembly order. Only after the user confirms the specific design use confirm with a new request_id, handoff_sha256 and user_confirmed true. A confirmed discussion package still has gaps. It grants no production or machine permission. Open the confirmed ZIP from the project or delivery center. Original reference assets stay private.
- To continue privately use backup. This exports only committed snapshots, dependencies, evidence and handoffs. Include captured assets only with explicit permission via include_assets true. Save working edits first. In a clean initialized store place the trusted file as Projects/.transfers/<archive_sha256>.zip and send project_id with handoff containing action import, trusted_archive true and the independently verified archive_sha256. Reject untrusted archives. Import refuses any occupied project ID. Use another dedicated store to keep divergent copies. Never execute imported scripts.

Verify reads the saved handoff. It does not reclassify existing manifests. To apply updated checks prepare again with a fresh request_id and review the resulting digest. Previous approvals do not transfer. The manifest records process.issues for known contradictions and process.review for object IDs grouped by missing evidence. DISCREPANCY blocks confirmation. REVIEW permits explicit confirmation for discussion only. DECLARATIONS_CHECKED covers only the implemented checks. NOT_PROVIDED means no process plan.

HOST CSV files remain BYTES_ONLY. Use UTF-8 with an optional BOM. Headers ignore outer spaces and English case. Use part or part_id, drawing, revision, revision_sha256, model_sha256 and design_sha256. For localized headers use the Handoff vocabulary in workspace_input.py. Pair the part column with the drawing column. The revision column can stand alone. With a native drawing column, an explicit part takes precedence over a number or panel identifier. Without an explicit part, use exactly one of those identifiers. Keep IDs exact. Wrong targets, drawings or versions, duplicate semantic columns and incomplete required fields prevent packaging. Unbound summaries and missing native drawing references require review.

Optional process records cross-check declarations, without treating them as physical observations. All lists use unique id values. expected maps inventory names to required counts. Use sheets with size_mm, material, thickness_mm, margin_mm and spacing_mm (minimum tool separation) and placements keyed by part ID with sheet, drawing, origin_mm and rotation_deg (counterclockwise quarter turns in blank UV, origin at placed lower left). Register holes by part, 1-based operation, face, diameter_mm and sheet_xy_mm. Use setup_xy_mm instead for end drilling. Provide one placement per cut part. For a declared straight insertion, add insertion to a step with parts, installed, entry_face (world x_min through z_max), direction, travel_mm, available_mm and clamp_faces. Swept bounding boxes are conservative. Review complex motions and clamping physically. For required anchors provide anchors entries with id, hardware, lock, substrate and limitations. These links establish traceability only. For slots already cut into polygons supply part, zero-based edge across the slot, direction (+1 or -1), included_in_contour true, width_mm, tolerance_mm and thickness_tolerance_mm. Each pair in pairs names two slots and seat (seated or root_gap). Never schedule another cut at that edge. Match the pair ID to the connection ID and the hardware ID to an exact feature on two distinct parts for registration checks. A contact area or zero interface gap does not establish slot-root seating. Tags do not prove hardware installation.

Declare countersinks with part, face, setup_face, center_mm, angle_deg, bore_mm, diameter_mm and depth_mm. Check the center only against an available local profile envelope in millimetres. A free mesh has no such datum. Bore entry alone cannot verify a countersink face. Verify actual finished solids separately. Each lock in locks references hardware and parts. Each hardware entry can supply a fasteners count map. Use steps with explicit after IDs in execution order, clearances keyed by joint ID with min_mm and max_mm, and densities keyed by part in kg/m³. Report omitted masses, stock envelope, finished model mass and assembly scope separately. Host declarations do not verify joint strength, tooling, fit under load or a physical test.

## Review a project

The following procedures apply to existing panel journals. To fork a verified current panel revision send i2p_project_continue with project_id, expected_revision and reply migrate. The new project retains the Product IR and origin record. An available verified GLB becomes its initial capture. Otherwise export a supported mesh first. Approvals, inspection history and historical delivery remain with the original journal.


Start in Overview and select the revision. Use the stage view to inspect the host assessment, the plugin's project checks and the local engine's quantitative findings together. A stage selects the review question. Only an explicit user decision can approve the displayed revision. A host review cannot change a recorded calculation. Use the full engineering report for check targets, assumptions, limits and missing inputs. The count of triggered workspace rules covers only those local advisories.

A design review, package verification and physical inspection each have a different scope. Keep unverified evidence visible when showing an early design. Ask the agent to reopen the current revision before applying an edit from an older page.

For an image construction, ask the host to promote its selected route and run `geometry review`. Refresh Overview and open the 3D review. Check individual parts, the three projected views, candidate stock, interfaces and overall dimensions. After any edit, rerun the review on the new revision. To share a design review copy, authorize that revision once in Overview and ask the host for `geometry files`. These engineering documents are for evaluation. Machining, opening paths, fits and loads require additional checks.

On a detailed solid review, select a motion and drag the travel slider. Read the checked intervals and detected collisions below the preview. The slider illustrates a pose. Only the recorded checks count as evidence. Expand the part sheets to see local plan views, sections and machining coordinates. If the host recorded the original image digest, choose the matching local image for comparison. The browser checks its SHA-256 without uploading it.

Open `files.review` and select a part in Inspect. Compare its finished size, core, edge band, face assignments, planned cuts and fittings. A draft shows volumes. Use the verified CAD output to assess machining. Check contact rows against the available substrate and inspect the motion of moving parts. A listed fitting still needs a suitable specification.

For a Web change, copy the complete `I2P_EDIT ` reply. Verify its project ID and forward it unchanged to `i2p_project_continue` on the current revision. Recheck affected parts and connections. A design edit requires fresh approval.

## Delivery audit

Use the current project ID and revision for each query. Send one reply at a time. Request approval and export separately. A new export rebuilds the set for that revision.

| Question | What to inspect |
| --- | --- |
| Do the parts match? | Compare the part ID in the 3D report, BOM, feature list and placement schedule. Use `model.html` for the component viewer. |
| Are the drawings usable? | Check `environment.cad.drawings` and resolve feature conflicts before exporting. Open `files.drawings` or `files.pdf`. A01 shows elevations, plan and section. A02 shows exploded parts. Match each P sheet by part ID and read all setup pages. Check DXF geometry in millimetres. |
| What stock and work are needed? | Query `materials`. Compare net cores, edge deductions, blank allowances, cuts and measured offcuts in `files.materials`. Inspect `materials.json` and `cost.csv`. Missing rates stay open. Direct cost excludes overhead, freight, taxes and profit. |
| Can the parts be assembled? | Query `assembly`. Compare `assembly.html` and `assembly-order.svg` with contacts, fitting positions, clearances and pending parts. A bounded search can stop without finding a feasible sequence. |
| What needs measurement? | Query `quality`. Match characteristic IDs in `quality-plan.json` and the revision's `measurements.csv`. Record each specimen separately in [Inspection history](#inspection-history). |

Send `audit` for a live check. Compare `audit.html`, `audit.json`, `risks.csv` and `traceability.csv`. Report the three results separately.

| Field | Meaning |
| --- | --- |
| `audit.consistency` | MATCH means that the current model can be reproduced from stored inputs and passes the cross-record checks. INCOMPLETE indicates missing geometry. MISMATCH identifies changed or conflicting records. |
| `audit.delivery` | PENDING until exported. SEALED describes a design snapshot inside the package. VERIFIED on a live audit requires the stored manifest, matching folder entries and supported engineering checks. INVALID or FAILED requires investigation. |
| `audit.stages` | Separate decisions for design, CAD, cutting, cost, assembly, inspection and package delivery. A dimensionally rejected interface can still have a valid STEP file. |

Report BLOCK items first, then REVIEW decisions and VERIFY evidence requests. CLEAR applies only to the implemented checks. A verified package may still contain a failed calculation. Never use a drawing or audit as production authorization.

## First connection

The installer and desktop agents create or reopen the same local workspace regardless of the launch directory. Pi, DeepSeek Harness and MCP prepare the index at startup. No project is required. The Agent can retrieve the paths with `i2p_project_continue` and only `{"project_id":"workspace"}`, or run `image2project workspace`. The result includes `workspace.index`, `workspace.root`, `workspace.projects`, `workspace.knowledge`, `workspace.resources`, `workspace.config`, `workspace.home` and `workspace.runtime`. The installer opens the default browser unless you pass `--no-open`. To reopen the workspace, follow `workspace.access` (or `access` in the installer report). For a standard desktop installation, double-click `Start.cmd` on Windows or `Start.command` on macOS in the indicated plugin folder. With `I2P_OFFLINE=1`, use the indicated `Start-Offline` launcher to keep external connections disabled while using the local viewer. Open `workspace.index` directly for offline browsing. The online flag indicates a local loopback viewer only. Keep the viewer session URL private.

New Windows installations prefer an empty, writable `D:\Image2Project` and otherwise use `%USERPROFILE%\Image2Project`. The automatic drive selection checks a profile marker to avoid opening another account's store. Use a private directory with appropriate OS permissions on shared computers. New macOS and Linux installations use `~/Image2Project`.

| Location under the installation root | Contents |
| --- | --- |
| `Runtime/plugins` | Verified plugin versions. Node and Python are host prerequisites. |
| `Workspace/index.html` | Local home page |
| `Workspace/Projects` | Product revisions, deliveries and inspection evidence |
| `Workspace/Knowledge` | Private field notebook and project-specific engineering rules. Live math records are read through the calculation API |
| `Workspace/Resources` | Local references |
| `Config` | Installer-generated MCP settings and connection receipts |

Use absolute paths for I2P_HOME and I2P_RUNS_ROOT across hosts. Keep the same overrides after upgrading. Setup preserves customized MCP files. If the installer reports `mcp_preserved`, compare `image2project mcp-config --project` with your existing settings before updating the host.

## Connect once

Use the native plugin directory printed by the launcher with a compatible desktop agent, or import the image2project.mcp.json printed by the installer for local stdio. Do not enable two copies in the same agent. The desktop start command also creates the config. A native host can initialize the workspace without that file. The standalone CLI uses the same local store.

~~~sh
node skills/image2project/scripts/image2project.mjs local --open
node skills/image2project/scripts/image2project.mjs workspace
~~~

Use I2P_OFFLINE=1 to pause voluntary field submissions. Local design, review and installed CAD tools remain available. The setting does not govern the host model or browser links.

## One product per project

Use one project per target. Record local source identity, selected scope and design features in the source files. Include reference assets in design_result when authorized. Preserve the project ID for subsequent edits. Existing panel selections retain their historical source and target IDs.

## Finding work

- Use a dedicated empty directory for a custom I2P_RUNS_ROOT. Keep Workspace, the project store and Config together when making backups. Each product has a stable directory. Use the workspace to browse its named revisions and deliveries.
- The home gallery searches names, IDs, briefs, version messages and engineering filenames. Select a version to inspect its original design and checked files. New exports use files.folder. Use the live project audit before relying on deliverables. Preserve the exact directory and manifest. Never add reference material to a sealed folder.
- In the live workspace, rename, star, archive or restore a project. These actions affect catalog.json only. They never authorize, delete or change a design. Archiving filters the gallery. It does not remove the journal from the agent's recent list.
- Use Deliveries to find checked exports across projects and revisions. Copy the directory path to open the original in your file manager.
- In the live References view choose files to copy into Resources. Existing files are never replaced. Alternatively, drop supporting PDF, TXT, Markdown, CSV, PNG, JPEG, WebP, GLB, DXF and STEP files in that directory, including subfolders. Refresh to see files up to 64 MiB each. Links and hidden files are excluded. The viewer never treats reference material as verified project evidence.
- The interface uses system language preferences, with a browser fallback when unavailable. Chinese locales select Simplified Chinese. Other locales select English. Use the language button to switch views. Project evidence, standard identifiers and exported originals are preserved. Chinese knowledge summaries accompany the original engineering text.

## Engineering review

Open a saved design to inspect all eight review areas and the deflection table. The complete JSON report includes conditions, missing evidence and scoped advisories. Older snapshots are left intact. Ask the agent for an engineering review to reconstruct a design-only view. Use the separate audit action for delivery and inspection evidence.

Optional workspace policies are defined in Knowledge/engineering-rules.json. Review the example in LOCAL-RUNTIME.md before creating rules. The local file and reports are private. They stay outside CAD delivery packages.

## Privacy and recovery

The viewer uses a random loopback port and a private session address. It stops after 30 idle minutes. Open index.html for the offline snapshot or run the plugin again. Set I2P_LOCAL_WEB=0 before launch for offline indexing only. Do not share the index, local URL or settings. All workspace users and host tools must be trusted. The server accepts reference imports, catalog and contribution actions from the same origin and serves listed assets after hash checks. It has no general filesystem, deletion, machine or execution endpoint. A blocked local network can leave the offline page available. Corrupt projects can be skipped. Review reported gaps in the agent, preserve a backup and never fix a hash by hand.

For voluntary field submissions the plugin sends only selected fields, a random note ID, channel, consent and format version with ForeverThinking for private review. It excludes projects, conversations and account information. Check your text for personal and proprietary details. The service sees network metadata and uses client addresses for short-lived rate limits. Infrastructure may keep separate logs. External links open separate sites. Keep credentials private and out of packages and logs.

## Field experience

Visit the official [ForeverThinking site](https://foreverthinking.cn/manufacturing/) or use Contribute on the live desktop. Check connection explicitly probes the fixed HTTPS endpoint without a project identifier. Set I2P_OFFLINE=1 before starting the viewer to disable probes and submissions. The home page and knowledge catalog link to the editor. Use one of the following paths.

- The website requires an explicit internal-review confirmation. A local copy of the website is preview-only.
- In the workspace, save a short draft, check its contents and confirm submission. Copy to edit. Incomplete formulas need the applicable conditions and unit definitions before sending.
- In a capable host, i2p_experience_capture accepts a structured summary from the agent without access to the conversation log. The host identifies first-hand knowledge. It may not call the tool on every turn. Capture cannot grant consent. Manual submissions and retries require confirmation. Two optional workspace switches govern future agent notes. The knowledge switch covers only observations and formulas with conditions and evidence. Requests have a separate setting and require an explicit improvement statement. Both default off for new notebooks. Existing preferences are preserved. Home shows current automatic sharing and a one-click off action. Contribute controls each scope independently. An automatic channel marker describes the transmission mode, not proof of individual authorization. The switches share a limit of six automatic attempts per rolling day. Enabling either never sends old drafts. Disable each independently. Restart the viewer and host after upgrading or changing offline mode.

Choose Request to describe a missing capability, usage scenario and desired outcome. A request cannot contain a formula. The request envelope uses foreverthinking.request/1 on the same intake. Existing observations and formulas retain foreverthinking.experience/1. An older intake may decline a request. Keep the local note until a receipt is confirmed.

The notebook is a private SQLite file in the workspace with a 200-record limit. Never sync or share a whole workspace. A receipt means private intake, never public release or engineering validation. A lost response leaves an attempted note. Retry manually with its original ID. Do not create a duplicate. No automatic retry or redirection occurs. Do not submit proprietary material. Basic filtering cannot identify all private information.

## Inspection history

The desktop is a technical preview. Open the current exported revision in Overview. Fill only value and error_mm in its UTF-8 measurements.csv. Preserve the header, revision and reference columns. Provide non-personal operator and instrument codes. Use SIMULATED for practice and REPORTED only for actual measurements. Confirm the completed rows. The desktop verifies the current local template and records the readings locally. This separate operation never submits inspection data to the field inbox.

Use event 0 for a new specimen case. Append with the previous event number, matching specimen, mode and stage, plus a fresh acquisition ID. Large workspace imports are split into bounded events with numbered acquisition IDs. After interruption check the case and its saved history before retrying with the identical original input. No event replaces a prior reading. The direct Agent transport caps each UTF-8 request at 1 MiB. Use the workspace for larger forms.

Verified events include the report, results, findings, record, original event and manifest. Open saved events offline from the local index. Inspection records do not authorize manufacture.

## Production guide

Open a panel revision and select Production guide. Use the sheet and operation links to check the entry face, datum, stock, prior operations, fitting order and inspection limits. The language switch and print stylesheet work without a server. The snapshot is stored outside the delivery folder. Confirm the current revision and the release of the actual drawings before relying on a copy. Check the original review and specimen records separately. Neither a manifest nor a proposed assembly path is a release.

Agents use i2p_project_continue with the current guide.resume and reply "production guide" alone. Opening the guide does not advance the revision, refresh the audit, approve work, create measurements or export files.

The single-file guide embeds the pinned Three.js core. It projects a 3D panel scene into vector graphics without a GPU or external requests. Open the HTML in a current browser, select a part, drag to orbit, or use the arrow keys with the drawing focused. Separate parts for identification only. Select a machining operation to align the entry face and check the active datum. Hollow marks indicate a later operation. Choose Section to slide a local cut across a machined feature and toggle available fitting bodies. The model cuts closed interior bores and rounded pockets into the substrate. Open-edge, overlapping or unsupported cuts may be omitted from the solid. Use the drawing for those features. Sections are local nominal profiles. They exclude threads, detailed hinge shapes, retention and machining paths. Expand Dimension chain to reconcile both edge strips with the substrate, measured center or pocket start, span and remainder. Rejected paths lists calculation findings. A fixture hit differs from an entry restriction. The projection alone cannot establish contact.

When the operator confuses a datum or entry direction, select their answer in Explain. The guide opens the related view for comparison and a retry. To guide a discussion, send the current guide.resume with reply "production guide <topic> <number>". Use face, datum, section, joint or inspect with the actual operation number, assembly with the trial step, or interference with the one-based access.conflicts index. Open files.production_guide for a standalone focused copy. The local viewer can follow the most recent cue for its current revision for 90 seconds. Pause following to browse independently. The temporary workspace cue contains only the revision digest, topic, number, time and random ID. No operator response is sent to the viewer service.

In Rehearse, select the current part. Check the face by moving the camera, then return to the assembly pose. Run to check plays only this part. It pauses at a driver check or verification. Pause, continue, scrub or switch between normal and half speed. Reduced motion uses discrete steps. No lift, rotation, torque or cycle time is inferred.

The agent reads trial_assembly and uses "production guide <phase> <step>" with a phase listed for this step. Pick identifies the part and anchor shows the stationary base. Prefit shows one receiving bore at a time. The presentation order among equivalent pins does not define a manufacturing requirement. Align shows the nominal start, translation direction and dashed destination. Insert follows the selected offset. If seating_view is true, use seating for the last 20 mm or less. A local section always draws the receiver at left. The support bearing datum does not establish the head shape. Select a numbered check to see that joint. Driver shows the access envelope after seating. Verify asks for a verbal check and can return to the missed prerequisite. Hold indicates unavailable motion. Rejected alternatives can be compared without replaying them. Stop on a partial route or unresolved interface. Model travel does not establish physical clearance or restraint. In Explain, ask operators to answer each prompt before opening its comparison. No score, measurement or sign-off is saved. With scripts unavailable, use the text briefing, diagrams and inspection table. Check the active revision and any changes before use.

## Engineering checks on the production guide

Open the calculation tab or section 06. Select a check to see the linked parts, source, limits and assumptions. For a loaded span trace each reaction to the fitting, drawing and inspection reference. For stability inspect the support polygon, critical edge and projected resultant. Sliding and tipping are independent checks. Read the complete history for open findings and specimen records, including simulations.

Use the current guide.resume and reply "production guide calculation V002" with the relevant check ID. A changed evidence context requires the latest guide. Saved copies remain frozen. Historical drawings and opinions never become current evidence by opening a page.

## Design alternatives

The revision view links to an offline comparison when the automatic search has trials or failures. Inspect the diagnosis and supporting limits, then switch between the replayed candidates. Both front views use one scale per pair. Inspect each trial in the ledger for its changes, score, failed checks and available report digest. A dash represents missing evidence. The page preserves a calculation snapshot and never updates the design, measurements or approvals. A later comparison with custom priorities is available through files.decision on that request.
