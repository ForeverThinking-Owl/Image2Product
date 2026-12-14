# Rotating corner shelf calculations

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

Use `i2p_calculate` for a standalone design study. All three operations run in the Python standard library with no credentials, network, CAD installation or project required. The returned data has `production_release: "NONE"`. A calculation does not create a reviewed product revision. For a persistent design use the review workflow below. The nominal CAD adapter produces an interactive review and static STEP drafts after confirmation.

## Calculate the wall envelope

From the repository root, send this nominal design to the CLI. The dimensions describe a proposed example. Treat observations, design targets and measurements separately.

```sh
node skills/image2project/scripts/image2project.mjs call i2p_calculate --input - <<'JSON'
{
  "algorithm_id": "furniture.rotating_corner_shelf_motion",
  "inputs": {
    "parameters": {
      "height_mm": 1200,
      "opening_count": 4,
      "wing_depth_mm": 250,
      "pivot_to_divider_mm": 340,
      "panel_mm": 18,
      "level_offset_mm": 20,
      "shaft_diameter_mm": 30,
      "bore_diameter_mm": 32
    },
    "scenario": {
      "path": "SYMMETRIC",
      "start_deg": 90,
      "end_deg": 270,
      "inside_corner_axis_distance_mm": 595
    }
  }
}
JSON
```

Here `ok` is true because the calculation succeeded. Inspect `result.wall_check` separately. The 270° endpoint requires only 590 mm of perpendicular clearance to each wall, but the maximum along the path is about 602.76379 mm at 246.34053°. The path fails with 595 mm available. Shifting the pivot outward along the bisector would require about 10.98 mm before any real-world margin.

## Choose an operation

| Algorithm | Input fields | Result |
|---|---|---|
| `furniture.rotating_corner_shelf_preflight` | `parameters` only, partial values allowed | `NEED_PARAMETERS`, `CONFLICT` or `MATH_SOLVED`, including missing field IDs, conflicts and solved dimensions |
| `furniture.rotating_corner_shelf` | `parameters` only, complete | Local contours, bore, panel elevations, part IDs, two rigid wings, a fixed pivot group and three pose presets |
| `furniture.rotating_corner_shelf_motion` | Complete `parameters` and `scenario` | Nominal separation bounds and optional continuous inside-corner test |

To reuse the example for preflight or geometry, change `algorithm_id` and remove the entire `scenario` field. In preflight, absent and null parameter values are missing. Extra fields are rejected. Geometry and motion require a solved parameter set. The wall distance is optional. Omitting it gives `wall_check: "NOT_RUN"`. A supplied distance must be finite and nonnegative. Hardware validation remains `NOT_RUN`.

## Layout and scope

Lengths use millimetres, with the standard length domain of 0.000001 to 100000. The number of clear openings per wing is an integer from 1 to 8. Let H be height, N openings, D wing depth, L pivot to divider distance, T board thickness and O the vertical offset of the right wing.

- End allowances are 6 mm below the left bottom and 4 mm above the right top. Pitch is (H − 10 − T − O) / N. Both O − T and pitch − O − T must be positive. The nominal arithmetic checks decimal equality before emitting floating-point coordinates.
- D is the outer sector radius. The semicircular arm radius is D/2. Require L > D/2, T > 1.8, D > 2T and shaft diameter < bore diameter < 44 < D. The two 44 mm caps and shaft are placeholders. Cap faces may touch their designated end plates.
- Each wing has a divider, a back and N + 1 pairs of arm and sector panels. Four openings yield 24 panels plus three axial parts. Increasing H to 1500 and N to 5 yields pitch 290.4, 28 panels and 31 solids in the nominal layout.
- The pivot is the origin in plan. Trace each closed path in local UV from its start through line endpoints and counterclockwise arcs. Form the right wing by reflecting the completed footprint across x=y. Extrude along +Z from each part's base. The aligned dimensions refer to axes parallel to a wing.
- The declared symmetric path starts at 90°. For an opening a in [90°, 270°], the left and right rotations about +Z are −(a−90°)/2 and +(a−90°)/2. The sign convention distinguishes an inside corner from the reverse bend. Actual mechanical coupling and stops are unknown.

### What the clearance checks establish

Over this directed range the cosine of the opening is nonpositive. The forward portion of either wing projects at most D/2 along the other wing, since its transverse extent is bounded by D/2. The rear arm end lies inside the radius D/2 disk. Thus L > D/2 separates opposite end cabinets from each other and the opposite arms. Vertical staggering separates the arms where they cross. This argument applies only to these footprints and ideal rigid motion.

For the optional room test, both perpendicular walls remain fixed and equally far from the vertical axis. With rear fillet f = 1.8, X = L + D − f and Y = D/2 − f, the rear corner's projected reach is X sin(t) + Y cos(t) + f for the rotation t of one wing in radians. Compare the endpoints and the stationary point atan2(X,Y) when in range. Boundary contact is allowed. The reported outward shift equals the nonnegative deficit times √2. The three presets describe the cabinet orientation, independent of whether that orientation can be reached in a given room.

These checks exclude baseboards, asymmetric motion, arbitrary room geometry, installed hardware, friction, loads, manufacturing tolerances and stability.

## Rotating shelf review

Use the same run and set `profile_id` to `rotating_corner_shelf` on all three furniture calls. Leave the profile out for existing open cabinets. Switching profiles requires a fresh run. No generated mesh or Tripo account is required.

1. Archive the primary image, save recognition and select one admitted subject. For replicate or redesign, call `i2p_furniture_reference` with the real `subject_id` and an `observation` like the example below. Omit unknown features. A false structural flag or an unsupported opening count blocks this profile. Use `known_parameters` only for supplied dimensions. No pixel quadrilateral or absolute scale is inferred.
2. Give `i2p_furniture_parameters` the returned `reference_sha256`, intent and any proposed values. For a new design in an existing run use `intent` equal to `new_design` and provide the desired `motion_intent`. The example's eight input names are height_mm, opening_count, wing_depth_mm, pivot_to_divider_mm, panel_mm, level_offset_mm, shaft_diameter_mm and bore_diameter_mm. Enter targets as `suggestions`, cited specifications as `parameter_sources` and reasoned alternatives as `design_proposals`. Specifications fill gaps before proposals. Only count uses count units. All other fields use mm.
3. Show the returned local HTML. The plan views depict nominal 90°, 180° and 270° poses. A change to dimensions requires returning the recalculation JSON to the parameter tool. Without reported pose changes require an explicit statement of the user's intended movement. A solved layout still requires the user's confirmation.
4. Pass the confirmed form JSON unchanged to `i2p_furniture_save`. On source change, regenerate evidence and review again. On revision conflict, reopen with `i2p_product_get` and recreate the form. A new form reuses unchanged targets only from the current revision and the same reference. A draft never changes HEAD.

Example observation for reported movement. Timestamps describe one selected subject. Pose names are qualitative, not angle measurements.

```json
{
  "origin": "HOST_MODEL",
  "two_wings": true,
  "common_vertical_axis": true,
  "staggered_levels": true,
  "opening_count": 4,
  "poses": [
    {"time_s": 0.5, "pose": "STRAIGHT"},
    {"time_s": 3.0, "pose": "INNER"},
    {"time_s": 6.3, "pose": "OUTER"},
    {"time_s": 7.4, "pose": "STRAIGHT"}
  ],
  "limitations": ["No verified dimensions, bearing design or mechanical limits."]
}
```

For a still, omit poses. Record only what is visible. For optional supporting files, stage authorized bytes in the run's `work/external/` directory. Add top-level `motion_media` to the reference call. Pass one VIDEO entry for an MP4 or up to 32 FRAME entries for supported images. Each entry requires `kind`, a plain ASCII basename in `filename` and the actual lowercase `sha256`. Each FRAME also requires a unique `time_s` matching a pose. The combined limit is 64 MiB. The store checks file signatures and hashes and rechecks the archived bytes on replay. It does not decode video, verify frame content or infer motion. Without local files leave the array empty. Reported observations retain their declared origin and never acquire a verified video digest.

### Shelf CAD and motion review

Use the current confirmed revision. Call i2p_provider_probe with provider_id cadquery.assembly and profile_id rotating_corner_shelf. The shelf worker requires CadQuery and OCP in the Python installation selected with I2P_CAD_PYTHON. The cabinet probe has different prerequisites. The plugin never installs dependencies.

Call i2p_provider_execute with run_id, revision_sha256, provider_id cadquery.assembly and capability_id geometry.assembly. Use nominal mode. The optional print_scale is a number from 0.01 to 1 and defaults to 0.1. It affects only the display STL. Cabinet external imports and machined_joinery cannot be used for a shelf.

The optional motion_scenario specifies a symmetric path from 90° to end_deg, inclusive, up to 270°. Supply inside_corner_axis_distance_mm only for two perpendicular walls at equal perpendicular distances from the pivot. Do not infer the distance from a photograph. The default checks the full ideal wing path with walls NOT_RUN. To compare placements, keep the confirmed revision and execute a new job for each scenario. Changing a viewing angle needs no job or revision.

Call i2p_provider_result with run_id and job_id. Require SUCCEEDED, current_revision, integrity_ok and usable_as_draft before presenting drafts. Inspect shelf_self_clearance, shelf_wall_clearance and shelf_hardware separately. A successful job can show FAIL for a wall collision. Report the checked interval, peak required distance, opening at the peak and any required outward shift. NOT_RUN leaves the issue open. The model excludes hardware travel limits, loads, baseboards and physical validation.

Open web/index.html locally. Use the angle slider, play/pause or 90°/180°/270° presets. Top changes the camera only. Reset restores the initial view. Compare Peak with Show end when the maximum occurs inside the path. Set up another check exports a JSON request for i2p_provider_execute. It leaves the displayed report unchanged. Use a fresh review after a design change. Keep the same revision and execute another job to change the prototype scale.

Read the three channels in delivery-index.json. Open the Web page for movement. Use the STEP files and CSV schedules for nominal part review. Present print/prototype.stl in mm only after print_prototype passes. Read print/prototype.json for the scale, bounds, geometry changes and mesh checks. Only this 90° print copy thickens the shaft to fill the bores and fuses the solids. It cannot rotate. Report physical_print and device_fit as NOT_RUN. Check supports, clearances, minimum features, material and printer capacity separately before a trial. Legacy jobs without a print channel require a new execution to generate an STL. Never combine outputs from different jobs.

#### Example placement check

After saving the 1200 mm design, add this field to the nominal job arguments. Use the run ID and revision returned by the store.

```json
{
  "motion_scenario": {
    "path": "SYMMETRIC",
    "start_deg": 90,
    "end_deg": 270,
    "inside_corner_axis_distance_mm": 595
  }
}
```

Open the offline HTML in a WebGL 2 browser. The page embeds the checked GLB, motion record and viewer assets. A model larger than 18 MiB is rejected. With the example above, the end pose fits at 270° yet the path fails near 246.34°. Increase the distance to 610 mm and run a second job. The wall check passes for that ideal case. Omitting the distance yields NOT_RUN. None of these jobs changes the design or invalidates another placement study on the same confirmed revision.

The STEP poses remain discrete. The Web model uses a straight 180° bind pose with three named groups. L and R each rotate around the common local Z axis while C stays fixed. The root maps model coordinates to glTF Y up, with lengths in metres. The Python adapter uses the registered motion algorithm to generate relative unit quaternions and to evaluate the continuous envelope. The display samples include every whole degree, the requested endpoint and the exact peak. Outside a shortened interval the viewer still moves and marks the pose as unchecked. The plot and interpolation never decide the path verdict.

Each record carries the job ID, design revision, normalized scenario and its SHA-256. The digest covers sorted compact ASCII JSON with integral numbers normalized to integers and a trailing newline. On replay the adapter reconstructs the record and checks group membership, vertex placement, the receipt, the offline page and the STEP files. Earlier static shelf jobs keep their original viewer and scope. An updated design or review makes earlier results historical.

### Fixed display prototype

Pass `print_scale` with the execution arguments, outside `motion_scenario`. For example, `0.125` requests a 1:8 display. The default 1:10 copy of the 1200 mm example spans 71.5 × 71.5 × 120 mm. Its nominal panel thickness is 1.8 mm and the offset leaves a 0.2 mm gap. A printer may bridge this gap. The STL format has no unit declaration, so select millimetres on import.

The installed worker imports a copy of the independently checked 90° assembly and adds a cylinder over the full shaft length, including the exposed sections. In the example the 30 mm shaft fills the 32 mm bores and becomes 3.2 mm across after scaling. The worker fuses the solids into one fixed piece, retains the level offsets and scales uniformly about the pivot. It checks the added annular volume, final volume and bounds. The Web groups, clearance model, 27 source solids and schedules keep the original shaft and bores.

A separate reader checks binary STL framing, finite facets, winding, normals, closed manifold edges and vertex fans, a single connected component and positive signed volume. It compares all six bounds with the scaled 90° design and the mesh volume with the fused CAD volume (relative tolerance 0.0005). On replay the installed worker regenerates the mesh in temporary storage and compares its bytes. A missing file, different scale or failed check prevents reuse. Replaying a different CAD runtime can also invalidate evidence. Preserve the original job and create a new one after a runtime change.

### Review panels and a pivot candidate

After a successful current-job recheck, open `engineering/shelf-review.html`. The first sheet links to the nominal panel contours and the second gives elevations, overlap gaps and pivot checks. Use `engineering/panel-register.csv` to match each physical panel, its local axes, bore and STEP file. The status of `shelf_panel_drawings` covers the digital profiles only. Keep the files together when sharing a review.

For a first study call `i2p_calculate` with `algorithm_id` set to `furniture.rotating_shelf_pivot_fit`. Pass the eight confirmed shelf values in `inputs.parameters` and `inputs.pivot_spec` set to `null`. Read the shaft, available radial space, arm IDs, cap faces, required sleeve count and missing fields. For the 1200 mm example, ten Ø32 bores surround a nominal Ø30 shaft. Only 1 mm per side is available before running clearance, sleeve wall and housing fit are considered. This does not identify a suitable bearing.

Use the following fields only for a documented coaxial unflanged sleeve proposal. Supply the complete object as `inputs.pivot_spec` for the calculation or as `pivot_spec` at the top level of `i2p_provider_execute` for a fresh nominal shelf job. Omit the provider field entirely when the data are unavailable. Do not use it for cabinet or machined jobs.

| Candidate field | Required evidence |
|---|---|
| `type`, `candidate_id` | `UNFLANGED_SLEEVE` and a traceable part or proposal ID |
| `source` | Object with nonempty `locator` and `applicability` identifying the drawing or data sheet, revision, fit conditions and applicable manufacturing limits |
| `shaft_od_mm`, `finished_bore_mm`, `panel_thickness_mm` | Closed [minimum, maximum] ranges containing the nominal shaft OD, finished board bore and board thickness respectively |
| `sleeve_od_mm`, `installed_id_mm`, `sleeve_length_mm` | Closed ranges for the free OD, ID after installation under the declared conditions, and axial length |
| `running_clearance_mm` | Positive allowed range for installed ID minus shaft OD, measured across the diameter |
| `housing_clearance_mm` | Signed allowed range for finished bore minus free OD. Negative values represent interference |
| `min_wall_mm` | Positive minimum acceptable radial wall thickness |

All lengths and interval endpoints are finite numbers in mm. The source is recorded as supplied. Verify it independently. Missing or malformed limits must be resolved with the supplier and fabricator. Do not substitute a free ID for the installed ID.

The model holds the lower faces of all arms and the two end-cap planes fixed. One sleeve starts flush with each lower face. The check bounds running clearance, housing clearance, estimated wall, sleeve recess, radial cap overlap, both arm gaps and both end clearances. A top arm exactly touching the cap has zero nominal upper margin. An increase in its thickness can cause interference even when the two wings clear each other. The model does not solve deformation, retention, coaxial alignment, support or actual rotation.

Read `reports/shelf-manufacturing.json` for the candidate, per-check intervals, limits, margins, affected IDs and unresolved work. `NEED_DATA` maps to `shelf_pivot_dimensions` = `NOT_RUN` in the receipt. A `FAIL` rules out the proposal under the stated assumptions. `PASS` covers only the declared dimensional envelope. A valid job may document a failed candidate. `shelf_hardware` and physical validation remain `NOT_RUN`. A new wall-check request from the Web view does not transmit candidate data. Resupply any candidate explicitly.

Keep drawings at 1:1 in mm. `OUTLINE` is a closed face boundary. `BORE_THRU` is a separate circle to subtract through each arm. Horizontal views use X and Y at 90° with the lower left of the bounds as the drawing origin. Uprights use V,Z for dividers and U,Z for backs. A back rectangle is the flat blank only. Read its offset `SECTION` separately for the rounded vertical edge. Exclude `NOTES` and the section view from the outline. Resolve material, grain, edge treatment, joints, fasteners, machine compensation and inspection before preparing any process. Machine execution is disabled and production release is `NONE`.

### Compare a three-washer pivot

Use this optional study to evaluate a different cap and shaft arrangement without moving any nominal board, changing a hole or changing the total nominal height. The Web scene, full assemblies, original pivot report and display STL retain the baseline. The engineering channel holds a separate 90° subassembly of the bored arms and proposed hardware envelopes. Never combine the two sets of axial parts.

For a calculation call `i2p_calculate` with `algorithm_id` equal to `furniture.rotating_shelf_pivot_stack`. Supply `inputs.parameters`, `inputs.pivot_spec` as specified above and `inputs.stack_spec` as below. For a reviewed shelf CAD job pass both specifications as top-level fields of `i2p_provider_execute`. Omit the stack when its design limits are unavailable. A stack alone, missing limits, extra fields or a change to a nominal datum will be rejected. Supply both specifications again for each new job.

| Field in `stack_spec` | Meaning |
|---|---|
| `type` | `THREE_THRUST_WASHERS` |
| `candidate_id`, `source` | Proposal ID and an object with nonempty `locator` and `applicability`. Record the drawing or specification revision and its applicable conditions. |
| `shaft_length_mm` | Inner cap face separation, equal to shaft length |
| `lower_cap_mm`, `upper_cap_mm` | Solid end cap thicknesses at the original diameter |
| `lower_washer_mm`, `thrust_washer_mm`, `upper_washer_mm` | Washer thicknesses below the left bottom arm, between the two bottom arms and above the right top arm |
| `washer_od_mm`, `washer_id_mm` | Common outer and inner diameters for each washer |
| `end_play_mm` | Permitted positive axial play as [minimum, maximum] |
| `min_land_mm` | Required minimum supported radial washer width as one positive number |

The eight length, thickness and diameter fields use **[minimum, nominal, maximum]** in millimetres. Use ordered positive limits. The original sleeve input continues to use two-element ranges. The source strings record declarations. Independently check the actual evidence, including the sleeve ID after installation.

At nominal size the lower cap and lower washer must total 6 mm. The middle thrust washer must equal the right-wing lift minus the panel thickness. Both caps plus the shaft must equal the reviewed height. The upper washer and remaining play share the original 4 mm budget with the new upper cap. The shaft ends at the inner faces of the caps. The component list uses the actual nominal shaft diameter, midpoint sleeve length and installed ID, and the smaller of nominal bore and midpoint sleeve OD for the representative sleeve envelope.

The model seats the left wing on the lower washer and the right wing on the middle washer. It assumes horizontal contact, coaxial washers, rigid wing pitches and independent part sizes. Subtract the lower washer, bottom left arm, middle washer, right-wing span, top right arm and upper washer from the inner cap spacing. Check both ends of the resulting play interval. At full relative lift, the bottom left thickness and middle washer cancel from the relative offset. The lifted gap check accounts for that dependency.

Keep three conclusions separate after `i2p_provider_result` succeeds for the current revision.

- `shelf_pivot_dimensions` describes the original fixed cap faces. Its failure stays visible even when the proposed stack passes.
- `shelf_pivot_stack` describes the proposed arrangement. On failure read the limits and margins in `reports/pivot-stack.json` and `engineering/pivot-review.html`. A failed proposal has no alternative STEP or component CSV. A passing proposal adds both and requires `shelf_pivot_stack_step` to pass independent solid readback.
- `shelf_hardware` remains `NOT_RUN`. The nominal side panels reach the same floor plane as the lower cap. Resolve support and floor clearance, actual tolerance data, attachments, wear, stiffness, loading, stability and assembly before fabrication. No production release or machine action is available.

### Compare catalog sleeves before specifying a fit

Call `i2p_calculate` with `algorithm_id` set to `furniture.rotating_shelf_sleeve_catalog`. Supply `inputs.parameters`, `inputs.washer_id_mm` (positive [minimum, maximum] or null when no washer is being considered) and `inputs.candidates` (1 to 32 objects). Each entry has a unique `candidate_id`, `source` with `locator` and `applicability`, nominal `shaft_mm`, required `housing_bore_mm`, catalog `length_mm`, and `flange`. Use null for a plain sleeve or an object with `od_mm` and `thickness_mm` for a flange.

A signed change is the required dimension minus the reviewed one. With a washer, the calculation subtracts the larger seating diameter from its ID bounds. A flange needs a new axial study even when the nominal shaft and housing match. Treat `REDESIGN` as a list of dimensional conflicts and `NEEDS_FIT_DATA` as an unresolved candidate. Neither result changes the design. Housing bore, free sleeve OD and installed ID are distinct. Check the source's housing material and tolerances before transferring any sizes to the fit calculator. A changed board bore or shaft requires a new confirmed revision.

### Review paired shelf dowels

For `i2p_calculate`, select `furniture.rotating_shelf_joinery` and pass `inputs.parameters` and `inputs.joinery_spec`. To create the separate proposal on a reviewed shelf, supply `joinery_spec` at the top level of `i2p_provider_execute` for nominal CadQuery assembly. It works independently of `pivot_spec` and `stack_spec`. Cabinet plans, external intake and the cabinet machining mode stay separate.

| Field in `joinery_spec` | Meaning |
|---|---|
| `type`, `candidate_id`, `source` | `PAIRED_BLIND_DOWELS`, a traceable ID and an object with nonempty `locator` and `applicability`. Distinguish supplier sizes, board properties and proposed shop limits. |
| `dowel_diameter_mm`, `dowel_length_mm`, `hole_diameter_mm` | Nominal round pin diameter, pin length and common blind bore diameter |
| `face_depth_mm`, `edge_depth_mm`, `face_embed_mm` | Flat-bottom depths in the upright face and horizontal edge, and the length seated in the upright. The rest of the pin seats in the horizontal edge. |
| `min_cover_mm`, `min_web_mm`, `min_end_clearance_mm` | Required positive backing cover, separating material and free space at each blind end |
| `arm_stations_mm`, `sector_stations_mm` | Two strictly increasing centres on each divider face, measured from the rear edge in +V. Stagger the opposing rows. |
| `back_stations_mm` | Two strictly increasing centres in +U from the arm-side plane of the divider. Subtract panel thickness for distance from the actual back end. |
| Optional `limits` | All six size and depth fields from the second and third rows as closed positive [minimum, maximum] arrays containing their nominal sizes. Omit the whole object for a nominal study. |

Each wing has one more board level than openings. Each level has two dowels per seam at arm to divider, sector to divider and sector to back. The back touches the divider without a direct fastener. This produces 12 dowels and 24 blind holes per level across both wings. The holes meet in pairs at the joint plane. Their axes point into the parts. Left U,V correspond to world X,Y at 90°. Right U,V correspond to world Y,X. Z points up. CSV positions use the common pivot as the planar origin. Preserve the full precision coordinate JSON for digital comparison.

The model bounds pin contact, end gaps and cover with independent size intervals when provided. Check the largest tools against the curved sector, back fillet, pivot strip, staggered rows and crossing holes. The conservative projection checks may exclude patterns that need a more detailed study. Panel size, hole location and squareness remain nominal. A zero minimum diametral clearance means possible contact. Maximum acceptable glue gap, drilling accuracy, tooling access, adhesive selection, clamping and pull-out strength need independent review.

Malformed declarations fail before job creation. A well-formed geometric failure returns a review and reasons with empty hole and dowel sets. It issues no bored STEP or drilling schedules. After `i2p_provider_result` confirms a current job, inspect `shelf_joinery` and `shelf_joinery_step` independently of the job status. Only the alternative 90° STEP shows the blind holes. The full assemblies, pivot proposal, nominal DXFs, Web appearance and display mesh remain separate. Never count the proposed panels a second time. No production approval or machine execution follows from these checks.

### Select sheet stock and compensate exposed edges

Run `i2p_calculate` with `algorithm_id` set to `furniture.rotating_shelf_materials` and the eight reviewed dimensions in `inputs.parameters`. Inspect each card's basis, source and `gauge_matches`. There is no automatic selection. The [MEDITE PREMIER specification and sizes](https://mdfosb.com/en/products/medite-premier) supply the nominal 2440 × 1220 mm formats for `PREMIER_16`, `PREMIER_18` and `PREMIER_22`. These are plain sheets. For directional studies, `OAK_MDF_18` and `OAK_MFC_18` are design assumptions for finished sheets including both faces. Verify the actual product and the measured overall thickness. Do not add a veneer to an already full-thickness core without reviewing the resulting dimensions.

Use `furniture.rotating_shelf_stock` with `inputs.parameters` and `inputs.stock_spec` to preview a single material for both wings. To create engineering evidence, pass the same `stock_spec` at the top level of a nominal shelf `i2p_provider_execute` job. This example uses provisional allowances in millimetres.

```json
{
  "material_id": "OAK_MDF_18",
  "band_mm": 1,
  "trim_mm": 3,
  "band_trim_mm": 10,
  "grain": {"arm": "U", "sector": "U", "divider": "Z", "back": "Z"},
  "source": {
    "locator": "P01 design study",
    "applicability": "Assumed finished sheet and trim. Verify the installed edge including glue."
  }
}
```

The effective band build is positive. Both trim values can be zero. Each continuous run includes `band_trim_mm` at **each end**. The net length follows the adhesive contact line. For directional stock choose a grain axis in each panel plane. For plain stock specify `NONE` on all four. The sheet length is the long grain direction. Preserve the drawing orientation separately from the rotation onto the sheet.

| Profile | Allowed grain axes | Face A / B in wing coordinates | Edge treatment |
|---|---|---|---|
| Arm | U, V | +Z / −Z | Both long sides and the semicircular nose in one run. Leave the divider seam fixed. |
| Sector | U, V | +Z / −Z | Inset the arc. Recompute both intersections with the straight mating edges. |
| Divider | V, Z | +U / −U | Front edge only. Keep the rear datum. |
| Back | U, Z | +V / −V | Preserve the original fillet and finish the exposed edge separately. |

At 90°, U,V map to X,Y on the left and Y,X on the right. Uprights use their local horizontal axis and Z. Faces identify the two broad sides. Dowel entry vectors remain in the joint report. The proposed hub pocket is on the arm B face.

For the four-opening example the left arm finishes at 465 × 250 mm. A 1 mm edge build gives a 464 × 248 mm substrate and a 470 × 254 mm rough rectangle after 3 mm trim per side. The drawing origin moves with the substrate. The original bore stays on the pivot axis at (124, 124) in the new drawing. Right arm drawing dimensions reverse. For a sector of radius R and panel thickness t, each substrate span is sqrt((R − band)² − t²) − t. The 24 rectangles cover about 2.932 m². This figure cannot establish a sheet count. Check kerf, offcuts, hold-downs, tooling, minimum band radius and bonding separately.

### Review a separate steel hub

Use `furniture.rotating_shelf_hub` with `inputs.parameters` and `inputs.hub_spec`. Supply `hub_spec` at the top level of a nominal shelf CAD job for a separate local detail. It can run without the stock, original sleeve, washer or dowel proposals. The example retains the 30 mm shaft. Its new Ø40.4 panel bore and underside recess require a **new confirmed revision** before adoption. The original Ø32 panel bore, earlier washer study and all nominal assemblies remain unchanged.

The [igus G300 metric sleeve table](https://www.igus.com/us/pdf/g300.pdf#page=17) gives the GSM-3034-15 shaft, housing and installed dimensions. Check the [steel housing basis](https://www.igus.com/contentData/Product_Files/Download/pdf/2016%20iglide%20section.pdf) in the metric sleeve table on printed page 100. The seat ID is the installed outer envelope. The free bearing OD, actual press fit and retention remain unresolved. The CAD ID uses the midpoint of the installed range. The seat design, screws, washer and acceptance margins below are proposals. All lengths and diameters use mm.

```json
{
  "type": "STEEL_FLANGED_HUB",
  "candidate_id": "GSM-3034-15 in proposed P01 seat",
  "source": {
    "locator": "https://www.igus.com/us/pdf/g300.pdf | GSM-3034-15 and length tolerance, steel housing",
    "applicability": "Catalog shaft, seat, installed ID and 15 h13 length. Other dimensions and limits are design assumptions."
  },
  "shaft_od_mm": 30, "seat_id_mm": 34, "sleeve_id_mm": 30.082, "sleeve_length_mm": 15,
  "limits": {
    "shaft_od_mm": [29.948, 30], "seat_id_mm": [34, 34.025],
    "sleeve_id_mm": [30.04, 30.124], "sleeve_length_mm": [14.73, 15]
  },
  "body_od_mm": 40, "body_length_mm": 16, "flange_od_mm": 76, "flange_mm": 3,
  "panel_bore_mm": 40.4, "pocket_od_mm": 76.4, "pocket_depth_mm": 3,
  "pcd_mm": 60, "screw_od_mm": 3.5, "screw_length_mm": 12, "core_od_mm": 2.3,
  "head_od_mm": 7, "clearance_od_mm": 4.2, "countersink_od_mm": 7.4,
  "pilot_od_mm": 2.5, "pilot_depth_mm": 11,
  "washer_id_mm": 41, "washer_od_mm": 43.5,
  "min_wall_mm": 2, "min_web_mm": 1, "min_cover_mm": 3, "min_land_mm": 1
}
```

Each closed limit pair must include the nominal value. Housing length includes its integral flush flange. Four 90° countersinks sit on the local ±U and ±V axes at half the pitch circle diameter. Screw length includes the head. Pilot depth starts at the pocket floor. In the example the head is recessed by 0.2 mm, penetration is 9.2 mm and 4 mm remains over the pilot. Check minimum steel wall, web between features, cover over the blind drill and supported radial washer land separately. Size limits apply only to the four declared intervals. Locations and all other dimensions are nominal.

Only a passing proposal creates a detail STEP. It has one representative finished arm in local coordinates, the steel seat, the installed sleeve and four simplified screws. The embedded portion shows the core only. The assembly omits threads, shaft, washers, dowels and the other nine arms of this example. The component list covers all levels. The three replacement ring envelopes still require centering, thickness, end play and support design. Do not reuse the earlier stack result. Confirm thread engagement, pull-out, bending, wear and stability with the actual materials and hardware.

### Interpret stock and hub checks

Malformed declarations fail before job creation. A dimensional failure preserves the review and suppresses the affected proposal's patterns, lists and geometry. A passing companion proposal can still be inspected. Read `shelf_stock`, `shelf_substrate_drawings`, `shelf_hub` and `shelf_hub_step` separately from job success. With passing stock and dowels, `shelf_stock_joinery` checks the remaining web at the unchanged stations. With passing stock and hub, `shelf_hub_substrate` also checks the recessed seat against the inset perimeter and any passing arm dowel projections. A failed interaction blocks combining the studies. A skipped check establishes no compatibility.

Recheck the current job with `i2p_provider_result`. Inspect the study report and original dimensional failures independently. The substrate patterns retain the original bore. Do not layer the hub STEP, dowel STEP and substrate DXFs into a machining program. No operation changes Product IR, operates machinery, establishes load capacity or authorizes fabrication.

### Inspect a completed job

Open `delivery-index.json` in the returned job directory. Follow `channels` for the three entry points and `categories` for file digests. Evidence, scripts, inputs and logs support the three channels. A draft never changes `production_release` from `NONE`. Treat the three assemblies as alternative placements of the same physical parts. Never add the three counts together.

| Job path | Contents |
|---|---|
| `engineering/assembly-{90,180,270}.step` | Complete assemblies in mm about the shared vertical Z axis |
| `engineering/parts/<ID>.step` | Individual solids in the 90° assembly coordinates |
| `engineering/panel-schedule.csv` | One nominal row per board, including local spans, thickness and bore information |
| `engineering/panels/<ID>.dxf` | Individual nominal panel drawings with closed outlines, true circular arcs and separate through bores |
| `engineering/panel-register.csv` | Board IDs, drawing axes, extent, thickness, unresolved decisions and matching STEP files |
| `engineering/shelf-review.html` | Printable profiles, levels and pivot review |
| `reports/shelf-manufacturing.json` | Revision, job, source STEP and drawing hashes, validation summary and dimensional checks |
| `engineering/pivot-review.html`, `reports/pivot-stack.json` | Optional comparison, declared intervals, checks, unresolved work and evidence |
| `engineering/pivot-components.csv`, `engineering/pivot-stack.step` | Only for a passing stack. One shaft, two caps, three washers and a sleeve at each arm, with the arms shown for context in the STEP. |
| `engineering/joinery-review.html`, `reports/shelf-joinery.json` | Optional dowel pattern, source, limits and geometry decision |
| `engineering/joinery-connectors.csv`, `engineering/joinery-holes.csv`, `engineering/joinery-holes.json` | Passing proposal only. Dowel-to-hole pair IDs, frame, drilling directions, diameters and depths |
| `engineering/joinery-panels.step` | Separate bored panel solids at 90°, without dowel bodies or axial hardware |
| `engineering/stock-review.html`, `reports/shelf-production-study.json` | Optional stock or hub study, cross-checks, sources, limits and evidence hashes |
| `engineering/stock-cutlist.csv`, `engineering/substrates/<ID>.dxf` | Passing stock only. One row and one full-size substrate drawing per panel |
| `engineering/hub-components.csv`, `engineering/hub-geometry.json`, `engineering/hub-detail.step` | Passing hub only. Component counts, declared geometry and independently checked representative arm |
| `engineering/axis-placeholders.csv` | Placeholder shaft and two caps, without hardware specifications |
| `web/index.html`, `web/model.glb` | Interactive offline view with the grouped straight-pose model in metres, Y up |
| `print/prototype.stl` | Fixed binary display mesh in mm, Z up |
| `print/prototype.json` | Source assembly and mesh digests, geometry changes, scale, topology and dimensions |
| `reports/geometry-report.json` | Build identity, part order, poses and GLB bounds |
| `reports/shelf-motion.json` | Scenario identity, registered verdicts, poses, wall transforms and opening angles |
| `reports/shelf-step-validation.json` | Independent solid counts, clearance and interference results per pose |
| `scripts/`, `logs/execution-status.json` | Archived worker code, runtime identity and file digests |

For the 1200 mm example expect 24 panels, three axial parts and 351 pairs per pose. Change only height_mm to 1500 and opening_count to 5, recalculate and confirm. Expect 28 panels, three axial parts and 465 pairs per pose. The previous job may still pass integrity checks but is no longer usable for the current revision.

The validator imports all STEP files in a separate process. It checks mm units, solid validity, volume, centroid, end profiles, arcs, bores, axial placement, prescribed cap contacts and clearances. It screens every pair by bounding volume and computes solid intersections for possible overlaps. Comparison limits are 0.00001 mm for linear checks, 1e-8 relative volume and 0.00001 mm³ common volume. A required positive gap must exceed the linear threshold. These are digital comparison limits. They do not specify machining tolerances.

Result lookup reruns the installed validator and checks the request, archived confirmation, worker snapshots, reports, schedules, Web page, artifact identities and delivery index. An altered file, missing CAD runtime or failed replay blocks reuse. The static CAD checks do not establish a collision-free path through a real room. Use the separate idealized wall calculation above for that limited scenario.
