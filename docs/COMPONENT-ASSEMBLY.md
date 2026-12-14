# Component assemblies

G8 creates nominal design studies for reusable solid components and composite sections. The host identifies the product, proposes dimensions and declares the material basis. The plugin resolves the assembly graph and checks geometry. No specialist model, cloud transfer or equipment connection is required.

## Workflow

1. Call `i2p_component_assembly` with an empty object to discover shapes. To extend a [G2 candidate](STRUCTURE-CAD.md), supply its preview_id and receipt_sha256 and retain run_id if present. The template lists every original member. Independent studies omit all three fields and carry no image evidence.
2. Add a recipe and call the same read-only tool. Review the resolved instances, bounding contacts, per-layer origins, groups and checks_pending. Ask about unresolved constraints before treating any proposal as a target.
3. After reviewing the proposal, send the same arguments to `i2p_component_cad` with the local CadQuery environment configured as for G2. Only plugin workers run. The optional parent is reconstructed from pinned inputs and its STEP is independently read before export. The original remains unchanged.
4. Keep component_id and component_sha256. Pass both and the original run_id if applicable to `i2p_component_cad_check` in the same workspace. This checks the receipt, every file, the parent and the current source binding by digest. It does not rerun CAD. Changed assumptions require a fresh study.

## Explore a soft component

Use the component pins with [i2p_surface_study](SOFT-SURFACE.md) to list foam solids. G9 creates an independent rectangular proposal from the selected spans. Keep the original assembly and its checks separate.

## Inspect topology

Use [i2p_topology_plan](TOPOLOGY.md) with the G8 pins to inspect component layers, placement dependencies, planar contacts and reusable definitions. Select an eligible solid to develop local zones.

## A reusable padded module

This independent proposal uses illustrative densities and dimensions. Both instances reference one component. Swap a material record to study a variant. Copy the component and its material declarations to reuse it in another product.

```json
{
  "recipe": {
    "base_materials": {},
    "materials": {
      "pad": {"kind":"FOAM","specification":"Foam core","source":"Design assumption","density_kg_m3":35,"color":"#F2C078"},
      "cover": {"kind":"FABRIC","specification":"Textile","source":"Design assumption","density_kg_m3":220,"color":"#D48373"}
    },
    "components": {
      "cushion": {
        "core_material":"pad", "core_mm":[596,596,146],
        "profile":{"type":"pad","radius_mm":44},
        "build":"wrap", "layers":[{"material":"cover","thickness_mm":2}]
      }
    },
    "instances": [
      {"id":"first","component":"cushion","relative_to":"origin","align":["min","min","min"],"offset_mm":[0,0,0]},
      {"id":"second","component":"cushion","relative_to":"first","align":["after","min","min"],"offset_mm":[0,0,0]}
    ]
  }
}
```

## Nominal contract

- Lengths are millimetres in XYZ order, with X right, Y back and Z up. Core sizes and layer thicknesses start at 0.1 mm. Use 1 to 32 definitions and 1 to 32 instances, with up to six layers per core and 64 total solids including the base. Component and instance IDs start with an ASCII letter and have up to 40 letters, digits or underscores. Use each definition and material.
- A free assembly has exactly one fixed origin as shown. With a parent assign a RIGID material to every base member in base_materials and attach to actual member IDs. Follow dependencies in any input order. Each child mates to one parent using before or after along one axis with zero normal offset. On the other axes choose min, center or max and signed offsets. All placements reference finished envelopes. Cycles, missing anchors, intersecting envelopes and missing mating areas fail. This conservative model excludes rotations and interlocking parts even if curved surfaces might clear.
- Use RIGID or FOAM cores. Layers progress outward through RIGID, FOAM, FABRIC and an optional final FINISH. A planar sandwich may return from FOAM to RIGID. Supply source and specification for each material, including explicit assumptions. Optional stripes contain axis, pitch_mm and a second RGB hex color. Only the HTML viewer illustrates stripes, using the component axes.
- A wrap builds a hollow solid around the previous envelope, adding twice the layer thickness per dimension. A face stack adds slabs outward on x_min, x_max, y_min, y_max, z_min or z_max. Each slab retains the section of the core. Supply an empty layers array for bare parts.
- component_groups matches identical serialized definitions and referenced material records by SHA256, including codes and sources. Definition names and placement do not affect the digest. Compare digests across studies to identify reusable specifications. A match conveys no performance qualification.

| Profile | Required geometry | Layer support |
| --- | --- | --- |
| box | Rectangular spans | All six faces or wrap |
| pad | All-edge radius_mm below half the shortest side | Wrap with increasing radius |
| rounded_rectangle | XY radius_mm below half either XY span | Z faces or wrap |
| cylinder | Equal X and Y diameters | Z faces or wrap |
| taper | Equal base diameters and top_ratio from 0.01 to 0.999 | Bare only |
| bezier | Closed normalized XY path, extruded along Z | Z faces |

A Bezier path starts with an endpoint. Each of 2 to 16 cubic segments adds two controls and the next endpoint. Coordinates lie in [0,1]. Endpoints span both axes and close without intermediate repeats. CAD checks the wire, resulting solid and envelope.

## Verification boundary

The candidate lives under component-candidates beside the G2 directory. Its receipt binds request.json, geometry.json, assembly.step, model.glb, exploded.svg, index.html, report.json, layers.csv and materials.csv. On generation the worker verifies closed solids, STEP positions and intersection volumes, and actual planar contact areas before and after readback. Every declared mate and parent contact must survive. Incidental bounding contacts with no planar area appear under unconfirmed_box_contacts. GLB checks use the G2 placement and volume criteria with a local budget of 16 MiB and 400,000 triangles. External intake limits are unchanged.

Use the layer control to hide outer layers and restore them. Exploded offsets only illustrate separation. Material totals use net CAD volumes and declared bulk densities. Thin layers approximate material occupancy without compression, seams, cut patterns, adhesive, waste or deformation. This is a geometric composite model. It provides no material law, attachment design, strength check, fabrication route or approval. A G8 study cannot replace a G2 pin in G3–G7. Manufacturing remains on hold.
