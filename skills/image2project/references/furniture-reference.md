# Image-to-cabinet reference fitting

i2p_furniture_reference takes an archived run, recognized subject_id and real original-raster annotations. It is not a visual detector. Coordinates must match the original orientation/dimensions, not a crop, thumbnail or EXIF-rotated view. Select a target if several subjects exist. If accurate coordinates are unavailable, use manual nominal parameters and review.

## Observation contract

- front_quad_px: four convex visible front corners TL, TR, BR, BL, each [x,y] pixels. Do not invent occluded corners.
- features: open_front, rectangular, full_height_sides, inset_horizontal_panels, doors, drawers, vertical_dividers, all_shelves_visible, coplanar_front_edges. true/false means observed support, null/omitted means unknown. back is present/absent/unknown; absent only with visible evidence.
- inner_edges: left/right/top/bottom, each two endpoints. shelves: top and optional bottom segments. Zero shelves requires explicit [] and all_shelves_visible=true. Thickness inference requires coplanar front edges; do not use recessed shelf edges as if coplanar.
- camera: default {mode:"unknown"}. front_parallel requires reference, square_pixels:true, undistorted:true; calibrated requires reference, fx/fy/cx/cy, undistorted:true and matching zero-skew intrinsics. Do not invent calibration.
- right_quad_px: optional right face front-top, back-top, back-bottom, front-bottom, exactly sharing front-right endpoints. Depth ratio needs calibrated and orthogonal consistent axes.
- known_parameters: width_mm,height_mm,depth_mm,panel_mm,back_mm,shelf_count, numeric or null. Actual measurements or desired nominal values must remain distinct.

Returns CANDIDATE_NEEDS_CONFIRMATION, NEED_PROFILE_EVIDENCE or UNSUPPORTED_PROFILE. Door/drawer/divider or unequal-gap geometry cannot be forced into this profile. Confirm fixed shelves and optional applied back assumptions. The host/user owns semantic classification.

## Mathematics

Registered vision.rectify_plane and furniture.open_cabinet_reference_fit (1.0.0). Solve normalized four-point homography H, invert for front u,v. With valid camera intrinsics K, the physical aspect ratio is the ratio of norms of first two columns of K^-1 H; check orthogonality. Front-parallel evidence requires square pixels, negligible distortion and compatible quadrilateral. Calibrated side face may yield depth/height. Corner reprojection is a numeric check, not measurement accuracy. Edge alignment and equal-opening thresholds are heuristics, not production tolerances. Use coplanar strip fractions and scale anchor for nominal thickness; if evidence disagrees leave unknown. Suggestions have three significant digits and are not measured facts.

## Review and provenance

Pass reference_sha256 to i2p_furniture_parameters. The offline HTML embeds source image and annotation overlay, supports anchor-based completion without overwriting existing values, and displays preflight. Add actual parameter_sources (value, unit, kind, URL, title, publisher, locator, date, applicability) and reasoned design_proposals (value, reason). User reviews the nominal targets and exports JSON, including source/proposal fields. i2p_furniture_save checks the current source, recognition, selection, reference digest and registered math. A revision records the cited reference and confirmed values. Changed source requires new analysis.

Unknown hidden back thickness, connection, material, tolerance, load and process must not be treated as measured or verified. No automatic landmark detection, complete real-photo robustness validation, live web server or production release is implemented.
