# Product topology and adaptive surface zones

G10 studies one local replacement inside a known product context. It reads [G8 component candidates](COMPONENT-ASSEMBLY.md) and optionally a related [G9 height field](SOFT-SURFACE.md). A host agent identifies the product and proposes a design. The plugin resolves dependencies, computes the subdivision and verifies generated geometry. Work stays local.

## Inspect a product

Call `i2p_topology_plan` with component_id, component_sha256 and the original run_id if the G8 study belongs to a run. No design is needed to inspect the product. A host can also supply the surface_id and surface_sha256 of a G9 study referencing that exact G8 candidate. Standalone G9 studies have no verified product association.

- product.nodes lists each instance or base member, its placement parent, ordered layers, material codes and wrap references. product.groups links repeated definitions. Select a solid ID from product.targets.
- product.contacts contains positive planar interface areas from the G8 CAD report. These undirected edges are distinct from placement dependencies. Internal layer relationships live inside each node. Incidental box contacts without planar area are excluded.
- The registered geometry.contact_graph operation accepts unique nodes and unordered endpoint pairs in edges. It computes connected components, node degrees, cycle rank, bridges and articulation nodes. Removing a bridge or articulation node increases the number of connected components in this graph. This has no mechanical or load-bearing interpretation.

## Propose a surface

Keep the parent pins and add a design object. The following example targets a hypothetical panel with two equal-width patches. Replace the target with an ID returned by the current plan. Absolute heights are measured from the selected member's local bottom in mm.

```json
{
  "target_id": "top__0",
  "source": "Design proposal for a double curved panel",
  "policy": {
    "max_span_mm": [900, 800],
    "max_deviation_mm": 15,
    "max_cells": 24,
    "continuity": "C1"
  },
  "heights_mm": [
    [29,65,65,35,5,47,39],
    [29,65,65,35,5,47,39],
    [29,85,65,35,5,47,39],
    [29,65,65,35,5,47,39]
  ]
}
```

Choose one of three inputs.

| Input | Surface basis |
| --- | --- |
| No surface pins or heights | Flat top at the G8 member height |
| heights_mm only | A rectangular shared control net with 4, 7 or 10 poles on each axis |
| Both G9 pins and design.state | The selected member's free or compressed height field when available |

For a rounded rectangle, an empty Boolean intersection at a tangent corner triggers one equivalent check after rotating the cell half a turn about the outline center. The mask is invariant under this rotation. The worker restores the original coordinates before all volume, area, interface and STEP checks. Coverage tolerances are unchanged.

The footprint comes from the G8 solid in each case. Supported profiles are box, cylinder, rounded rectangle, closed cubic Bezier extrusion and the XY projection of a filleted pad. The latter retains the plan radius and omits the vertical edge fillets. Hollow wraps and tapers are excluded. The output uses local coordinates. origin_in_parent_mm records the old position without establishing fit. Reference spans, heights and height poles are bounded to 1 through 10000 mm.

## Adaptive rule

The registered geometry.adaptive_surface operation accepts span_mm, heights_mm and policy. Each block of four successive poles with stride three defines a cubic direction. Rows follow Y and columns X. All patches have equal spans per axis before subdivision. Shared edge poles ensure positional continuity. C1 additionally checks matching first differences at each join with a 1e-8 mm numerical guard. C0 permits a crease. The join report records the detected continuity.

The solver first divides an excessive span along the axis with the larger ratio to its limit. Otherwise it compares a conservative height bound to max_deviation_mm. For each direction it takes the largest departure of control heights from their endpoint chords. The sum bounds the difference from the corner bilinear interpolant because the Bernstein weights are nonnegative and sum to one. The larger departure chooses the next split. Midpoint de Casteljau subdivision preserves the exact surface. The bound controls zone allocation, not machining accuracy.

max_span_mm contains two limits from 1 through 10000 mm. max_deviation_mm ranges from 0.001 through 10000 mm. max_cells is a hard cap of 1 to 32 rectangular cells before clipping. A split below 1 mm or exceeding the budget fails. The deterministic rule does not search for a minimum count. Review layout.cells, splits, joins and potential_interfaces. Only CAD can establish which cells and interfaces remain after trimming.

## Generate and verify

Send the reviewed arguments to `i2p_topology_cad` with the same local CAD environment as G8. Each cell intersects the original vertical outline prism. Empty cells are recorded. A disconnected region within one cell, clipped extent below 0.1 mm, failed coverage, disconnected zone graph or failed readback blocks publication. CAD compares total projected base area against the outline and verifies actual shared face areas before and after STEP import. Only positive-area contacts survive. STEP placement, closure and intersection volumes and GLB bounds and volumes use the common G2 checks.

Open index.html to switch between local zones and the original assembly with the selected source highlighted. Inspect topology.json for separate product and zone graphs, zones.csv for local extents, volume and deviation bound, and interfaces.csv for shared areas. The topology-candidates receipt also covers request.json, plan.json, geometry.json, report.json, assembly.step, model.glb and exploded.svg.

Pass topology_id, topology_sha256 and the original run_id if applicable to `i2p_topology_cad_check`. This rechecks file digests and parent bindings through the source chain. It does not run CAD. Use a new proposal for changes. Check original_pattern_status for unresolved G9 findings. The parent remains unchanged. G9 fabric and pressure results do not transfer to a trimmed footprint. Parent mates, neighboring clearances, new joint design and manufacturing feasibility remain unverified. Manufacturing stays on HOLD.
