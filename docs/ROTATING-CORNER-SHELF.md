# Rotating corner shelf calculations

Use `i2p_calculate` for a standalone design study. All three operations run in the Python standard library with no credentials, network, CAD installation or project required. The returned data has `production_release: "NONE"`. A calculation does not create a reviewed product revision. The furniture form, save and CAD routes continue to support the open cabinet only.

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
