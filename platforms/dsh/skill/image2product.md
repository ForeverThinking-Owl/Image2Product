# Image2Product (DSH)

Generated from the shared root Skill and workflow.md. DSH uses native i2p_* tools, read_image and ask_user_question without CLI/MCP. Edit the shared source and run npm run sync:dsh-skill.

# Image2Product

The host interprets the reference, makes design decisions, and inspects the result. Use the local tools for repeatable checks, revision management, a shared workspace and drawing review. Never start a customer project for repository maintenance. Keep private images, conversations and credentials out of tool arguments.

## Select the next action

- For independent calculations use i2p_discover followed by i2p_compute. Read the method example, units, applicability and limitations before choosing inputs.
- Check i2p_project_continue with project_id environment before promising CAD or drawings. To open the workspace use only project_id workspace. Give the user workspace.access locally. Never publish the session URL.
- Find existing projects with project_id recent and optional search. Resume the right ID with reply resume or history. Never silently replace an unsupported project.
- For a new design identify the subject, visible facts, user requirements and proposed hidden structure. Resolve scope with the user if ambiguous. Start once with i2p_project_start and a brief. Keep technical choices with the host unless a decision needs the user.

## Design, check and revise

Use [the workflow](references/workflow.md) for the exact request sequence. Prefer a rebuild recipe when geometry is representable. Use a static model with opaque host sources for other geometry. Keep one original image under assets when authorized. Preserve distinguishing contours, counts, working openings, movement and joints. Explain trade-offs and missing evidence.

For each write copy the full guide.resume and a new request_id. Inspect the actual geometry with i2p_observe. Before an edit read the explicitly shared selection, preserve protected parts and recheck the result against the original requirements. If a write fails, resume the project and correct the cause. Never retry a stale change against a different baseline without reviewing the differences.

Call i2p_record for evidence, then check handoff with action verify. Resolve concrete blockers where possible. Explain remaining issues, limits and exact revision. A trial layout, mesh, isolated calculation or drawing alone cannot authorize production. Only an eligible design can receive a drawing candidate. The user reviews it in the workspace and confirms that edition personally. Never substitute an archive or a test sheet. Never install a dependency or change shared configuration as part of design.

---

# Local design workflow

## Installation and recovery

Use the verified package for the current OS and architecture with Node 24 or later. Check project_id environment. Use project_id workspace on its own to start the loopback workspace. A disconnected index is read-only. If the client is incomplete, preserve user data and report the missing capability. Do not fetch a runtime. Use project_id environment with reply "input" or "input rebuild" for request schemas.

## Visual review

Choose the subject in the original image and retain its source with permission. Describe visible features separately from design proposals. Compare the actual current geometry to that reference before and after engineering changes. Inspect each opening, support, outline and visible relationship. If the host cannot inspect an image, disclose that limitation. Never claim visual acceptance from a bounding box.

## Persistent projects

Copy guide.resume from the latest response for every operation that needs a snapshot. A new write needs a stable request_id. Retry identical requests only. If stale, read history and resume. Restoring with restore_revision writes a new revision. Verify the new geometry and repeat all relevant checks. Historical open snapshots support read-only audit with reply audit. Keep historical files intact.

For a rectangular two-side panel layout or a machined profile, discover panel.analyze or profile.design. Supply rebuild.method and rebuild.inputs with the full engineering request. Optional rebuild.assets holds one plain JPEG or PNG filename under assets. Use rebuild.protected for parts that must remain fixed. Submit rebuild.changes on the next revision to replace only existing input leaves. Arrays replace entire arrays. Check the new dimensions, changed part IDs, operations, applications and blockers. A fitting proposal or stock trial remains conditional.

Other tools may save a source and optional include files in design and a static GLB (metres), triangulated OBJ or STL (explicit unit) in outputs. Submit design_result with source, model, unit, optional include and assets as direct child filenames. External links, animation and active content are unsupported. The plugin stores opaque source bytes without executing them. Map display meshes M001 and following to parts with unique IDs, meshes, role, material and process. Use the host to edit these sources and resubmit. Unbound models support review only.

## Open casework

Use panel.analyze with rebuild.inputs and **rebuild.fabrication** when both sides, the top, bottom and one to three horizontal dividers are fixed. Two dividers make three openings. This route requires one material, no back, no edge strips, two flat-bottom dowel bores per end, and unmachined stock before drilling. Do not approximate an unsupported design by deleting a feature. Supply these values from the design and identifiable evidence, never from a test fixture.

- Inputs use width_mm, height_mm, depth_mm (130 to 450), thickness_mm (10 to 50), sides 2, top and bottom true, dividers, back_mm and band_mm both 0, material, density_kg_m3, elastic_modulus_MPa, load_N (uniform payload per horizontal member) and deflection_limit_mm. Width and height are at most 2400 mm.
- Fabrication uses scope OPEN_CASEWORK, code (uppercase letters, digits and hyphens, up to 16), date YYYY-MM-DD, stock_mm [usable length, usable depth], process, grain, finish, tool, bonding, fixture, inspection, failure, conditions and pinMaterial. Use concise drawing labels, at most 38 characters each. The basis object needs stock, strength, hardware and stability references. Confirm their applicability independently. References are not verified certifications.
- Specify pin_mm (diameter), end_depth_mm and side_depth_mm (engagement in shelf end and side), radial_mm (radial clearance), bottom_mm (extra drilling depth), tol_mm (pin, bore and radial position limit), cut_tol_mm, min_web_mm, push_N (top horizontal load), friction, margin (at least one), allow_MPa (bending), end_rating_N (one paired end), rack_N (frame lateral rating). Require evidence for the exact stock, joint and geometry. Verify service, restraint and installation conditions separately.
- Optional outlines map S01 or S02 to 3–16 ordered [Y,Z] vertices in mm, no repeated closing vertex. Require full floor contact and exact depth and height extents. Optional levels_mm lists divider bottom Z values from the floor, in increasing order. Otherwise the spacing is equal. Use rebuild.locks for persistent width_mm, depth_mm, height_mm, dividers or outline:S01 (shape, size and pose). Use protected to lock a complete part including holes. For a process or level change resubmit the complete fabrication object with rebuild.changes. Refresh the material basis if the stock changes.
- For a free model use design_result.engineering with the full method, inputs and applicable fabrication, locks and protected fields. Assign every mesh to a part. Match the actual closed pre-drill board meshes and placement. S01 and S02 have role support, H01 upper_span, H02 lower_span, H03 onward divider. Supply exact process and material. The same binding accepts profile.design box or polygon stock. Other profiles and assemblies remain subject to their own delivery limits. Inspect source_link. Derived parts now follow the edited recipe. Re-export the stock and relink if a new host mesh must be authoritative.
- Check the affected page list and current evidence after each write. Use i2p_artifact with method drawing.pdf and inputs {"scope":"OPEN_CASEWORK"} for the verified current revision. The workspace also offers a check button. Show the reviewed revision to the user. Do not confirm on their behalf.

## Inspection and engineering

Use i2p_observe with observation.operation summary, view, section (normal and offset_mm), compare (base_revision), selection, ray (origin_mm and unit direction) or measure (two picks). Mesh values are approximate. Reacquire points on each revision. Selection is shared only at the user's request.

Save a named i2p_record slot with action save, method, inputs, targets and inputs_origin for every supplied value. Optional geometry_inputs bind omitted millimetre values to a mesh and world axis or two current picks. Refer to existing part, parameter, feature, operation, connection or slot via dependencies entries with type and id. On replacement pass previous_id. Recheck stale downstream evidence. Never insert your own pass result.

## Production drawing

Use handoff.action verify. Incomplete assemblies may have internal review sheets only. Resolve open material, process, load, joint, fit and inspection issues. Never infer completion from a part count or file digest.

For a verified standalone rectangular plate at the origin with one or two aligned A-face blind holes, use i2p_artifact with method drawing.pdf, scope from guide.resume, request_id and a plan as inputs. The part needs material, process, thicknessTolerance and holes with id, x, y, diameter, depth, face, through, tolerance, diameterTolerance and depthTolerance. The plan must identify scope STANDALONE_FLAT_PLATE, matching material and process, code, ISO date, change, conditions, grain, datum, steps, connection basis, finish, inspection, tool, failure and xyTolerance. Only quantity 1, edges none and allowance_mm 0 are supported. Never remove real assembly features to fit that scope. Direct the user to review the current edition and download one PDF in the workspace. No confirmation carries forward.

For two fixed, non-load-bearing rectangular plates with the same footprint, use FIXED_DOWEL_PAIR. Supply identity axes, lower panel at the origin and the other directly above it. The supported pair has two dowels in a row on z_max and z_min. Include preinstall.part, exposed_mm and limit with decimal strings max_exposure_mm, min_depth_mm and allowed_mm. Axial closure uses worst-case limits. Each panel requires thicknessTolerance. Both plates use the same material and process. Use the same plan fields and supply a nonStructuralBasis, bonding and fixture instructions. Check both hole faces and the dowel acceptance limits. Never use this scope for a loaded carcass or arbitrary assembly.
