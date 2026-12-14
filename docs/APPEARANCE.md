# G29 · Surface and motion review

Use the existing [project actions](PROJECTS.md). The review follows the component IDs, local panel axes, edge records, fitting placements and motion checks of the current revision. It accepts composed and explicit rectangular panel assemblies. There is no product-name dispatch. Soft goods, arbitrary imported meshes and physical material matching are outside this implementation.

## Review a design

Open files.review during design. The initial view shows finished volumes split into cores and applicable edge bands. Inspect lists planned cuts and fitting positions even though these are absent from the draft geometry. Open files.report after a reviewed export for the actual machined mesh and the engineering records on one page. The report works locally with the bundled Three.js modules in a browser that supports WebGL 2 and local blob modules. The lower engineering section, SVG and records remain available without WebGL.

- Orbit, zoom or switch views. Pick a broad face to select the part and target that face under Finishes. The part list also reaches hidden panels. Inspect lists finished and core dimensions in local order, stock, surface IDs, contacts, hardware, local feature dimensions, checks and operations. Fitting picks select a related panel.
- Use Isolate or X-ray to see internal features. Show all restores visibility. Explode separates members for review and closes the motion. Reset also restores the camera.
- Choose a moving part and use Play or the travel slider. Starting motion closes the other parts and removes separation. A failed motion lists its obstacles and has no playable track.
- Under Finishes choose a scope or individual surface. Adjust color, grain, roughness and metallic response. View original compares with the saved revision. Reset target clears the local trial for that target. Discard edits clears all local trials.
- Under Changes, request new envelope dimensions where composition is parametric. These take effect on recalculation. Explicit members require a member edit through the host. No drag operation changes engineering geometry.

## Send a revision request

Copy edit produces a reply beginning with `I2P_EDIT `. Pass it unchanged to i2p_project_continue with the same project_id. Save edit file downloads the equivalent JSON object for use as the tool arguments. Inspect the file and match its project_id to the active project before forwarding. Preserve expected_revision. The page never connects to a server, approves a revision or overwrites the source file. If stale, resume the current project and reconcile the intended changes. Never silently change the revision number.

For direct requests, continue with a short phrase such as `outside matte graphite, inside walnut, H03.z_max oak, grain along short, hardware brass` or supply changes. Exact scope and part IDs work without interpreting a color name.

```json
{
  "changes": {
    "finishes": {
      "outside": {"preset": "forest", "roughness": 0.8},
      "inside": {"preset": "walnut"},
      "H03.z_max": {"preset": "oak", "grain": "v"},
      "H03.band": {"color": "#794931"},
      "hardware": {"preset": "brass", "metalness": 0.8}
    }
  }
}
```

Only name existing targets. The example assumes a horizontal H03 with a front band. Inspect the returned part or the surface schedule for actual IDs.

| Field | Meaning |
|---|---|
| outside, inside | Exterior and interior broad faces from the assembly graph. Both faces of explicit panels default to the exterior scope. |
| edge, hardware | Front band and metal fitting appearance. Bands initially follow inside. Dowels keep the trial wood appearance. |
| Part ID followed by .x_min, .x_max, .y_min, .y_max, .z_min or .z_max | One of the two planes normal to the part thickness. A .band target selects its front edge build. |
| preset | ivory, white, graphite, grey, sage, forest, clay, navy, oak, beech, walnut, ash, nickel or brass. The internal core and neutral swatches are also addressable. |
| color | Six hexadecimal sRGB digits after #. Wood uses the tint with a procedural grain texture. |
| grain | u or v in local finished coordinates, or long or short by nominal side length. Ties use u. A band runs along u. |
| roughness, metalness | Finite factors from 0 to 1. Higher roughness spreads reflection. These values are visual estimates. |

Up to 64 overrides are accepted. A new preset replaces the previous patch for the target. Individual properties merge. Face properties take precedence over scope values. A null target removes its override. A null finishes value clears the map. New unknown targets fail validation. A removed surface loses its inherited record when the geometry is rebuilt. Prior revisions retain their own records.

The service compares surfaces, finish scopes, sizes, contacts and feature schedules after rebuilding the project. A finish trial cannot substitute a substrate, change panel thickness, add a coating allowance or qualify a fitting. Review the revised design before exporting again.

## Export and verification

| File | Evidence and limits |
|---|---|
| index.html | Offline review with embedded data, texture, modules and styled model. The original component viewer remains available as model.html. |
| surfaces.csv | One row per broad face or front band. Check the target, color, global grain axis for wood, factors and sample status. |
| appearance.json | Resolved palette values, overrides, motion frames, original and styled file hashes, revision pin and primitive coverage. |
| appearance.glb | Self-contained glTF 2.0 presentation in metres with PBR materials and individual travel clips. Use a viewer supporting glTF animation. |
| model.glb and assembly.step | Source mesh and reviewed solid assembly. Reopen the project to verify the delivery manifest. |

The appearance writer preserves the original GLB binary region byte for byte and appends texture, UV and animation data. It identifies broad planar primitives by comparing all positions with the corresponding nominal plane within 0.002 mm, a mesh classification tolerance only. Exposed substrate and bore walls remain core material. A missing expected face prevents publication. Texture coordinates use a 1200 × 260 mm illustrative repeat. Colors, procedural veneer, studio lighting and surface response require comparison with physical samples. Monitor output cannot establish finish equivalence.

The browser and GLB use the same [motion screen](FITTINGS.md). Sliding follows the declared signed vector. A door uses an ideal rear edge pivot through 90 degrees. Each clip moves one panel with its band against closed neighbours. The screen uses a swept box for translation and nine samples for rotation. Playback interpolates between poses and adds no collision evidence. The clips omit articulated hinge links, rail hardware and simultaneous motion. Do not infer clearance, load capacity, service life or production readiness from playback. The styled file is separate from the restricted static external intake.
