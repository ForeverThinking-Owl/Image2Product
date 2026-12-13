# Rotating corner shelf calculations

Use `i2p_calculate` for a standalone design study. All three operations run in the Python standard library with no credentials, network, CAD installation or project required. The returned data has `production_release: "NONE"`. A calculation does not create a reviewed product revision. For a persistent design use the review workflow below. The nominal CAD adapter produces static engineering drafts after review.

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

### Static shelf CAD after review

Use the current confirmed revision only. Call i2p_provider_probe with provider_id cadquery.assembly and profile_id rotating_corner_shelf. The cabinet probe has different prerequisites. The shelf worker requires a Python installation with CadQuery and OCP, selectable with I2P_CAD_PYTHON. It uses a built-in static GLB check. The plugin never installs dependencies.

Call i2p_provider_execute with run_id, revision_sha256, provider_id cadquery.assembly and capability_id geometry.assembly. Use the default nominal mode and omit print_scale. The archived revision selects the profile. Cabinet external imports and machined_joinery cannot be used for a shelf.

Call i2p_provider_result with run_id and job_id. Require SUCCEEDED, current_revision, integrity_ok and usable_as_draft before presenting drafts. A historical job stays tied to its original review. Regenerate after a design change. Report missing dependencies or failed rechecks explicitly. The Web page shows a single straight pose. Print, interactive movement, clearance in the actual room, hardware selection, loads and production approval are outside this route.

### Inspect a completed job

Open the delivery index in the returned job directory. Treat the three assemblies as alternative placements of the same physical parts. Never add the three counts together.

| Job path | Contents |
|---|---|
| `engineering/assembly-{90,180,270}.step` | Complete assemblies in mm about the shared vertical Z axis |
| `engineering/parts/<ID>.step` | Individual solids in the 90° assembly coordinates |
| `engineering/panel-schedule.csv` | One nominal row per board, including local spans, thickness and bore information |
| `engineering/axis-placeholders.csv` | Placeholder shaft and two caps, without hardware specifications |
| `web/index.html`, `web/model.glb` | Offline view and embedded source model in metres, straight pose, Y up |
| `reports/geometry-report.json` | Build identity, part order, poses and GLB bounds |
| `reports/shelf-step-validation.json` | Independent solid counts, clearance and interference results per pose |
| `scripts/`, `logs/execution-status.json` | Archived worker code, runtime identity and file digests |

For the 1200 mm example expect 24 panels, three axial parts and 351 pairs per pose. Change only height_mm to 1500 and opening_count to 5, recalculate and confirm. Expect 28 panels, three axial parts and 465 pairs per pose. The previous job may still pass integrity checks but is no longer usable for the current revision.

The validator imports all STEP files in a separate process. It checks mm units, solid validity, volume, centroid, end profiles, arcs, bores, axial placement, prescribed cap contacts and clearances. It screens every pair by bounding volume and computes solid intersections for possible overlaps. Comparison limits are 0.00001 mm for linear checks, 1e-8 relative volume and 0.00001 mm³ common volume. A required positive gap must exceed the linear threshold. These are digital comparison limits. They do not specify machining tolerances.

Result lookup reruns the installed validator and checks the request, archived confirmation, worker snapshots, reports, schedules, Web page, artifact identities and delivery index. An altered file, missing CAD runtime or failed replay blocks reuse. The static CAD checks do not establish a collision-free path through a real room. Use the separate idealized wall calculation above for that limited scenario.
