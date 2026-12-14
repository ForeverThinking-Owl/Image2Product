# Soft surfaces and top covers

G9 studies one rectangular foam block with a bicubic top. The host supplies design intent, material evidence and permission to execute local CAD. The plugin computes conditional scenarios and preserves their assumptions. It does not infer softness, pressure curves or interior construction from an image.

## Workflow

1. Discover tools on the current host. Call `i2p_surface_study` with an empty object for standalone mode. To use [G8](COMPONENT-ASSEMBLY.md), send component_id, component_sha256 and the same run_id when applicable. Choose a foam_id from foam_members. Hollow wraps are excluded.
2. Submit study with either size_mm independently or foam_id alongside the parent pins. Parent mode takes only the selected foam solid's XYZ spans as the reference block. Rounded edges, nonrectangular outlines, placement, fabric, supports and prior checks do not transfer. The replacement never changes the base.
3. Review the free shape, compression assumptions and pattern checks. Use `i2p_surface_cad` with the same proposal to generate a local candidate with the [G2 CAD environment](STRUCTURE-CAD.md). No remote provider or machine is involved.
4. Save surface_id and surface_sha256. Send them and the original run_id when applicable to `i2p_surface_cad_check`. This verifies local files, any G8 and G2 parent receipts and source binding by digest. It does not rerun CAD. Use a new study when inputs change.

## Example input

All dimensions, material responses and limits here are illustrative hypotheses. For an unloaded shape omit the whole compression block. Omit limits when unavailable. Use fractional strains and reductions, not percentages.

```json
{
  "study": {
    "source": "Illustrative crown over a rectangular seat",
    "size_mm": [720, 650, 160],
    "relief_mm": [[0,0,0,0],[0,84,84,0],[0,84,84,0],[0,0,0,0]],
    "compression": {
      "source": "Assumed curve and indentation for design comparison",
      "indent_mm": [[0,0,0,0],[0,120,120,0],[0,120,120,0],[0,0,0,0]],
      "curve": [[0,0],[0.15,1.1],[0.35,2.8],[0.6,7]]
    },
    "cover": {
      "source": "Illustrative textile, limits and allowances",
      "warp_axis": "x", "strips": 3, "allowance_mm": 12, "reduction": [0.015,0.01],
      "limits": {"warp_extension":0.04,"weft_extension":0.045,"excess":0.03,"shear_deg":4}
    }
  }
}
```

## Engineering model

- Coordinates are local millimetres, X across, Y back and Z up. Each 4 by 4 net has Y rows and X columns. These are Bernstein control values, not measured samples. Reference dimensions and resulting thickness poles must lie in 1 to 10000 mm. Add signed relief to the reference height and subtract any nonnegative indentations. The bottom remains fixed at zero. Uniform XY poles give a single-valued graph without overhangs. Exact volume equals projected area times mean control height.
- `engineering.soft_surface` evaluates analytical tangents and samples on 48 intervals per direction. For direct calculation supply size_mm, relief_mm and compression as null or the numeric curve and indent_mm without source. Use 2 to 32 [strain, pressure in kPa] pairs from [0,0] with strictly increasing strain below one and nondecreasing pressure. Each indentation pole must stay within the final strain times its matching free height. Nonnegative Bernstein weights preserve that bound throughout. Violations are rejected without extrapolation.
- The prescribed vertical indentation divided by local free thickness drives linear interpolation of pressure. Independent columns omit lateral coupling, time effects and contact redistribution. Trapezoidal integration over projected area gives an estimated reaction in newtons. No inverse load solution or capacity rating is provided. Missing compression yields NOT_RUN and no compressed files.
- `manufacturing.cover_development` accepts span_mm, free_mm, compressed_mm (nullable control net), and pattern (cover without source, with null limits if unknown). Choose 1 to 8 strips and warp along X or Y. Use 0 to 100 mm allowance per edge and warp/weft reduction fractions from 0 to 0.5. Mean free tangent lengths in each direction, multiplied by one minus the corresponding reduction, define the flat coordinate rates. Integrate those rates by trapezoids on the next multiple of strip count at or above 48 intervals. All strips share the warp stations. Subdivide the transverse direction evenly in parameter space and add the allowance to all four sides.
- At each sample divide each state's local tangent length by the matching flat rate and subtract one. Positive fractions are directional extensions. The largest negative magnitude is excess. Shear is the absolute departure of the tangent angle from 90 degrees. The same pattern is checked against both states. Extension and excess limits range from 0 to 1, shear from 0 to 90 degrees. A numerical guard of 1e-12 applies to each limit. WITHIN_SAMPLED_LIMITS covers only sampled nodes. EXCEEDS_LIMIT identifies failing strips, states and criteria. NOT_EVALUATED means limits are missing.

## Continue with a planar outline

For a G8-bound study use [topology planning](TOPOLOGY.md) with both parent pins and one available state. The zone model uses the selected G8 outline and only the G9 height field. Original reaction and cover results are specific to the rectangular proposal.

## Local artifacts

The surface-candidates directory contains one immutable proposal per ID. The receipt covers request.json, study.json, report.json, field.csv, panels.csv, panels.svg, index.html, free.step, free.glb and the optional compressed.step and compressed.glb. Each STEP is independently reimported for solid closure, placement and intersection against the analytic CAD body. The worker checks exact reference volume within relative tolerance 1e-7. GLB checks include XY span, elevation and signed mesh volume within 0.2% of analytic volume. Open index.html offline to compare the states. The pressure map always describes the imposed compression case.

A verified file set can still contain exceeded or missing limits. Keep manufacturing on HOLD. The SVG shows rectangular top blanks and seam registration only. Side and bottom development, wrinkle prediction, fabric equilibrium, seams under load, tooling and physical trials remain outside this model.
