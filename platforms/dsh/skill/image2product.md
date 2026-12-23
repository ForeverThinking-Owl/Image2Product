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

Other tools may save a source and optional include files in design and a static GLB (metres), triangulated OBJ or STL (explicit unit) in outputs. Submit design_result with source, model, unit, optional include and assets as direct child filenames. External links, animation and active content are unsupported. The plugin stores opaque source bytes without executing them. Map display meshes M001 and following to parts with unique IDs, meshes, role, material and process. Use the host to edit these sources and resubmit. Free models support review only.

## Inspection and engineering

Use i2p_observe with observation.operation summary, view, section (normal and offset_mm), compare (base_revision), selection, ray (origin_mm and unit direction) or measure (two picks). Mesh values are approximate. Reacquire points on each revision. Selection is shared only at the user's request.

Save a named i2p_record slot with action save, method, inputs, targets and inputs_origin for every supplied value. Optional geometry_inputs bind omitted millimetre values to a mesh and world axis or two current picks. Refer to existing part, parameter, feature, operation, connection or slot via dependencies entries with type and id. On replacement pass previous_id. Recheck stale downstream evidence. Never insert your own pass result.

## Production drawing

Use handoff.action verify. Incomplete assemblies may have internal review sheets only. Resolve open material, process, load, joint, fit and inspection issues. Never infer completion from a part count or file digest.

For a verified standalone rectangular plate at the origin with one or two aligned A-face blind holes, use i2p_artifact with method drawing.pdf, scope from guide.resume, request_id and a plan as inputs. The part needs material, process, thicknessTolerance and holes with id, x, y, diameter, depth, face, through, tolerance, diameterTolerance and depthTolerance. The plan must identify scope STANDALONE_FLAT_PLATE, matching material and process, code, ISO date, change, conditions, grain, datum, steps, connection basis, finish, inspection, tool, failure and xyTolerance. Only quantity 1, edges none and allowance_mm 0 are supported. Never remove real assembly features to fit that scope. Direct the user to review the current edition and download one PDF in the workspace. No confirmation carries forward.

For two fixed, non-load-bearing rectangular plates with the same footprint, use FIXED_DOWEL_PAIR. Supply identity axes, lower panel at the origin and the other directly above it. The supported pair has two dowels in a row on z_max and z_min. Include preinstall.part, exposed_mm and limit with decimal strings max_exposure_mm, min_depth_mm and allowed_mm. Axial closure uses worst-case limits. Each panel requires thicknessTolerance. Both plates use the same material and process. Use the same plan fields and supply a nonStructuralBasis, bonding and fixture instructions. Check both hole faces and the dowel acceptance limits. Never use this scope for a loaded carcass or arbitrary assembly.
