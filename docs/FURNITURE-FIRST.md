# Archived panel geometry and evidence

> Historical revision reference. Product-specific commands below have been retired. For new work use [industry review](INDUSTRIES.md).

The legacy open cabinet profile used full-height sides, inset top and bottom, equally spaced fixed shelves and an optional back. Use these relationships only to interpret a stored revision.

The reference fit used actual source-pixel annotations and declared camera geometry. Preserve its hash, scale anchor, axis mapping and unresolved observations. Do not transfer its dimensions to a new project by name.

Key equations (mm): internal width W-2T; body depth D-B; equal opening (H-(N+2)T)/(N+1); shelf base i*(opening+T). Geometry derives each board, location, projected bounds, contacts, quantities and volume. The cut list is a nominal finished-panel schedule, not a final manufacturing blank list.

For nominal connector design, review material_plan and the optional joinery_plan. Supply actual component specifications, material applicability and one decision per nominal contact. The supported straight cylindrical dowel row derives opposed blind holes and checks declared embedding, remaining material, hole-envelope separation, BOM allocation and connectivity. See [joinery contract](JOINERY.md). The review and save paths use the same Python model. Optional tolerance_plan declares source-bound diameter, depth, embed, stock span, face gap and parallel-axis offset intervals/limits for each dowel row. Review the conditional fit_preview; save reconstructs fit_model and preserves failure/unknown status. See [tolerance and fit](TOLERANCE-FIT.md).

Read the existing revision with i2p_product_get. Check the exact job using i2p_provider_result and retain its receipt, revision hash and delivery index. Never execute an archived script.

Use [persistent panel projects](PROJECTS.md) for a new design. Old material declarations and motion studies keep their original scope.

## Shape-first exploration

For image-led designs, prefer an authorized specialist 3D candidate and unapproved early Web review before final parameter confirmation. Use i2p_web_deliverable purpose=candidate after the actual model download; its independent receipt and static-mesh ratio report preserve the generated shape evidence. Confirm semantic axes and a real or desired anchor; candidate ratios are not original-object measurements. Final geometry and manufacturing documents still require a reviewed Product IR. Meshy is a planned connection; Tripo is the available dedicated REST route. Direct CAD remains suitable for already specified parametric designs or when generation is declined/unavailable.
