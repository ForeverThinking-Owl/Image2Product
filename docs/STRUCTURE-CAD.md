# Local structure CAD

Use this workflow for design exploration with actual CAD solids. It accepts [parametric structure](PARAMETRIC-STRUCTURE.md) inputs, including a custom assembly. It requires local CadQuery and OCP. Set `I2P_CAD_PYTHON` to the appropriate interpreter when the host Python environment lacks CadQuery. The candidate worker does not need Tripo, Meshy, Blender, trimesh, a network connection or a machine. No software is installed by the tool.

## Generate a candidate

Submit the original layout and nominal parameter records to `i2p_structure_cad`. For a custom layout include the complete definition. For an image-led study also repeat one original subject, the host declaration, the run ID and the current guide binding. Only the source-independent route may omit the run. The worker always reconstructs the proposal. It accepts no caller-supplied solids, scripts, directories or approval flags.

The following independent example proposes a round coffee table. The measurements are illustrative design choices. Save it as `coffee.json` and run `image2project call i2p_structure_cad --input /absolute/path/coffee.json` or supply the JSON directly through MCP.

```json
{
  "layout": "panel_on_pedestal",
  "parameters": {
    "width": {"value_mm": 950, "basis": "DESIGN_PROPOSAL", "reason": "Trial tabletop diameter"},
    "depth": {"value_mm": 950, "basis": "DESIGN_PROPOSAL", "reason": "Match diameter"},
    "height": {"value_mm": 420, "basis": "DESIGN_PROPOSAL", "reason": "Trial surface elevation"},
    "top": {"value_mm": 24, "basis": "DESIGN_PROPOSAL", "reason": "Top thickness study"},
    "post": {"value_mm": 140, "basis": "DESIGN_PROPOSAL", "reason": "Central column diameter"},
    "base": {"value_mm": 28, "basis": "DESIGN_PROPOSAL", "reason": "Foot plate thickness"},
    "base_width": {"value_mm": 550, "basis": "DESIGN_PROPOSAL", "reason": "Foot plate diameter"},
    "base_depth": {"value_mm": 550, "basis": "DESIGN_PROPOSAL", "reason": "Match foot plate diameter"}
  },
  "profiles": {
    "top": {"type": "cylinder"},
    "column": {"type": "cylinder"},
    "base": {"type": "cylinder"}
  }
}
```

## Define profiles

Each key in `profiles` must identify a member in the solved proposal. The XY origin is the lower front left of that member's own envelope. All profiles are extruded vertically by the full Z span. Every span must be at least 0.1 mm.

| Type | Input and interpretation |
|---|---|
| `box` | Default. Retain the rectangular solid. |
| `cylinder` | X and Y spans must be equal. Both specify the diameter. |
| `rounded_rectangle` | Specify `radius_mm` of at least 0.01 and strictly below half the shorter XY span. The four vertical edges are rounded. |
| `polygon` | Provide `points_mm` as 3–32 distinct XY pairs around a simple outline. Omit the repeated closing point. Both coordinates must range from zero to their respective spans. Update the outline when resizing. |

The solver first requires `READY_FOR_REVIEW` on the rectangular envelopes. Overlapping envelopes cannot be used even if later trimming might separate them. A proposed round top can remove a corner contact. Move the post or change the profile and recompute. Do not interpret positive contact area as adequate bearing, stability or joint strength.

## Inspect and recheck

The tool returns absolute paths, a random `preview_id` and a pinned `receipt_sha256`. Keep the digest from the original response. Pass both identifiers to `i2p_structure_cad_check`, with the same `run_id` for a project. The check verifies the receipt, all eight files and any current source binding. It does not run CAD again. If a source or file changed, generate a new candidate. The hash is an integrity check, not a digital signature.

| Files | What to inspect |
|---|---|
| `index.html`, `model.glb` | Offline orbit, zoom, highlight and exploded view using the actual exported meshes. GLB uses metres with Y up. The page includes an SVG fallback. |
| `assembly.step`, `exploded.svg` | Independent solids in mm with Z up, plus a separated line drawing. Offsets illustrate part placement. They do not specify an assembly sequence. |
| `request.json`, `draft.json` | Reproducible proposal inputs and rectangular solve. These can include original user observations. Review before sharing. |
| `geometry.json`, `report.json` | Profiles, offsets, CAD volumes, actual contact areas, mesh checks and software version. The rectangular draft schedule alone does not describe trimmed shapes. |

The fixed [worker](https://github.com/ForeverThinking-Owl/Image2Project-Core/blob/main/engine/domain/src/i2p_connectors/adapters/structure_engine.py) checks solids and actual contact areas, reimports the STEP assembly and compares solid count, bounds, volumes, overlap with each reference solid and contact areas. The [adapter](https://github.com/ForeverThinking-Owl/Image2Project-Core/blob/main/engine/domain/src/i2p_connectors/adapters/structure_cad.py) reads the GLB node hierarchy and triangles, checks each member's placement and signed volume and requires a nonempty SVG drawing. The curved mesh budget is 2 MiB, 64 meshes and 100000 triangles. Cabinet intake limits are unchanged. These checks cover nominal digital geometry only.

Standalone snapshots live under `<runs>/.concepts/structure-candidates/<preview_id>/`. Run-bound snapshots live under `<run>/industrial/structure-candidates/<preview_id>/`. A pending directory is incomplete. A verified candidate has authority `CONCEPT_ONLY`. It never advances Product IR HEAD or substitutes for a reviewed provider job. There is no machining, prototype, load, tolerance or production approval.

For stock assignments, band allowances and paired dowel holes, pass the verified candidate identifiers to a separate [material and connection study](STRUCTURE-PROCESS.md).
