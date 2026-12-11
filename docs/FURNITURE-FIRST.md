# First industry: panel furniture

Start with an open rectangular cabinet: full-height sides, inset top/bottom and fixed equally spaced shelves, optional externally applied full back. Overall depth includes the back. No doors, drawers, dividers, toe kick, complex curvature or automatic joinery yet. Six independent nominal inputs: overall W/H/D, common panel thickness T, back thickness B (0 means none), shelf count N.

Use i2p_furniture_reference for actual pixel annotations and supported camera geometry. It rectifies perspective and proposes proportional dimensions only where justified; unknown calibration cannot establish arbitrary metric scale. Use i2p_calculate (furniture.open_cabinet_preflight) with run_id for trace. Retrieve official specifications and applicable material/part references where available; preserve source. Fill other gaps with design proposals, then i2p_furniture_parameters for consolidated review. i2p_furniture_save recomputes and saves only a solved and confirmed nominal revision.

Key equations (mm): internal width W-2T; body depth D-B; equal opening (H-(N+2)T)/(N+1); shelf base i*(opening+T). Geometry derives each board, location, projected bounds, contacts, quantities and volume. The cut list is a nominal finished-panel schedule, not a final manufacturing blank list.

Call i2p_connections_refresh and i2p_provider_probe for cadquery.assembly; configure I2P_CAD_PYTHON with CadQuery and trimesh, optional I2P_NATIVE_KERNEL. i2p_provider_execute(capability_id=geometry.assembly) generates a GLB/HTML preview, scaled STL, STEP assembly and each panel, nominal schedule and projection SVG. i2p_provider_result verifies the receipt and hashes against current revision. Jobs are segregated by input, scripts, reports, logs and delivery type. Default print scale 1:10 is a shape preview, not a full-size prototype.

Test fixture: 800 × 1200 × 350 mm, 18 mm panels, 5 mm back and 3 shelves; eight panels, 764 mm internal width, 277.5 mm clear opening.

Future work: automated landmark/feature extraction; multi-column cabinets, doors, drawers and actual hardware; material and tolerance model; edging, stock/grain/kerf/trim and saw-specific cut sequence; joinery and drilling, load/deflection/racking/stability, full drawings and quality records. The registered native greedy guillotine planner and independent verifier check declared stock, pieces, rotation, trim, kerf and area conservation. They are a start, not a proven optimum or optimized machine control. Production release remains blocked by applicable engineering data and validation.

Research inventory: packages/dsh-image2project/src/industrial/furniture/algorithm-research.json. References include OpenCV, CadQuery, FreeCAD Woodworking, OpenCutList, PackingSolver, Blum, USDA Wood Handbook and TechDraw. Verify versions and licenses before reuse. No runtime improvisation of engineering formulas.

## Shape-first exploration

For image-led designs, prefer an authorized specialist 3D candidate and unapproved early Web review before final parameter confirmation. Use i2p_web_deliverable purpose=candidate after the actual model download; its independent receipt and static-mesh ratio report preserve the generated shape evidence. Confirm semantic axes and a real or desired anchor; candidate ratios are not original-object measurements. Final geometry and manufacturing documents still require a reviewed Product IR. Meshy is a planned connection; Tripo is the available dedicated REST route. Direct CAD remains suitable for already specified parametric designs or when generation is declined/unavailable.
