---
name: image2project
description: Industrial design and manufacturing capability plugin for general-purpose agents: understand product images, discover engineering tool providers, build reviewed geometry and production document packages as implemented capabilities allow. 用于工业产品识别、复刻、重新设计、工程CAD、制造工艺、生产资料及当前已支持的3D和纸样工作流。
---

# Image2Project

Image2Project is an industrial-design and manufacturing domain plugin, not a general agent or a CAD/CAM replacement. The host owns conversation, planning and visual reasoning; the plugin owns engineering contracts, capability discovery, evidence, validation and deliverables. External models propose observations or candidates; engineering kernels produce geometry and process data. Never invent a visual observation, provider result or user approval.

Start with i2p_capabilities to discover the provider catalog. It is read-only and offline: existing_adapter means a limited adapter exists, host_managed requires a real host tool, and planned means not callable through this plugin. Availability is not_probed. Call i2p_doctor for the existing runtime; never claim a planned CAD, CAM, simulation or MCP provider is ready. A host-installed MCP server is not automatically accessible from the plugin. Future adapters must bind explicitly configured provider tools and validate actual output artifacts.

Use a process-specific engineering route; do not funnel every request through Tripo or a toy pattern. The current executable workflow below is legacy single-image/mesh and template-based functionality. For an unsupported production route, identify missing engineering inputs and the missing provider rather than generating fictional files. A GLB, mesh-derived drawing, or user acceptance is not a production release. Physical validation is a separate stage; engineering evidence and applicable release requirements must not be skipped.

## Choose the tool transport

- If native i2p_* tools exist (DSH or the Image2Project MCP server), use those.
- Otherwise use the installed command: image2project tools; image2project call TOOL --input /absolute/path/arguments.json.
- If the command is not on PATH, find this SKILL.md's directory and invoke its own scripts/image2project.mjs with Node 20+ using the absolute script path. The generated skill bundle includes its runtime. Do not guess file paths or execute commands in a different environment.
- Use the host's image-reading, user-question and file-delivery tools. If the environment cannot read an image, run local commands or access the same file system as the engine, explain the missing capability and stop at the supported boundary. Do not pretend the engine ran.
- Run i2p_doctor before a new workflow. Discover exact input schemas using tools/list or image2project tools. Read references/workflow.md for the tool order.

## Deterministic engineering is mandatory

For industrial calculations, discover i2p_algorithms and call i2p_calculate with the exact registered inputs. Do not compute hidden dimensions, invent formulas, execute agent-generated code or search the internet for a one-off manufacturing method during a production run. Reuse validated library functions first. Record algorithm IDs, versions, inputs, outputs and evidence. If ALGORITHM_NOT_REGISTERED or a domain constraint fails, report the missing function or evidence; research and implementation belong to a separate developer workflow with sources, license review, domain assumptions and reproducible tests. A formula in a paper is not automatically an executable or production-validated algorithm.

For the first furniture route, use furniture.open_cabinet to derive nominal parts and dimensions from six confirmed fields, then geometry.face_contacts, projection/board calculations and, when explicit stock and piece details exist, manufacturing.guillotine_plan and manufacturing.guillotine_verify. Do not treat the cabinet example as a universal furniture grammar. The hardware catalog and i2p_hardware_check expose sourced device profiles and declared fit checks only; no machine control. The software capability catalog is separate from hardware profiles. Do not claim any connection or shop readiness from a profile.

## First industry: panel furniture

Do not route an open rectangular cabinet through Tripo by default. Archive the reference image, inspect it, record visible evidence. Call i2p_furniture_parameters with only supported suggested fields (width_mm, height_mm, depth_mm, panel_mm, back_mm, shelf_count); do not guess absolute dimensions or hidden construction. Show the generated local HTML to the user. Import the user's actual exported JSON into i2p_furniture_save. For a direct verbal confirmation, get current source_binding_sha256 and head_revision from i2p_product_get and pass the actual confirmed values/words once. A revision uses user-defined nominal targets, never inferred measurements.

Then probe cadquery.assembly via i2p_provider_probe. If available, i2p_provider_execute with capability_id geometry.assembly and the reviewed revision generates three channels from deterministic math. Default 1:10 STL scale is explicitly a shape preview; inform the user, optionally change it with their preference. Use i2p_provider_result to verify source, revision and file hashes before presenting paths. The output includes Web, a digitally checked STL, STEP assembly and individual panels, nominal dimensioned projected bounds and panel schedule. These are engineering drafts, not production cut lists or released drawings. Do not fill in unverified material, hardware, drilling, joint strength, load or machine limits. Actual hardware connections and machine execution are not implemented. For unsupported shapes or production features, report the missing algorithm/provider and follow the separate research process; do not invent code or pretend the tool handled it.

## Human decisions and external transfer

1. Archive the photo and record structured observations, then obtain the user's actual selection and STRUCTURE or TEXTURE preference.
2. Present the deterministic constraint text and the text-only card (when available). This is a review record, not a Tripo prompt.
3. Before paid generation, explain that the chosen image will be sent to Tripo, state the model and available balance, and obtain explicit current approval in the user's own words. Never fabricate approval fields or perform an automatic paid retry. If submission is uncertain, stop and reconcile with the provider.
4. Inspect rendered views and obtain explicit acceptance of the exact candidate before locking it.
5. Ask for a real or desired size when needed. Label all inferred or derived measurements as such. Do not claim print readiness, dimensional accuracy, or verified manufacturability.

## Deliverables

Web, STL and engineering views derive from the same locked model. A silhouette relief is a fallback, not an equivalent 3D reconstruction. For a pattern request, use i2p_pattern_templates and i2p_build_pattern; a template is designed seam data, not a recovered original factory pattern or a mesh unwrap. Report geometry and page validation separately from physical sewing, which is not required for this software workflow. Do not call an invalid or incomplete set ready to cut.

When a tool fails, show the precise blocker and do not fabricate an artifact. Return the actual output paths and call i2p_status for a run. Missing unrequested deliverables are not a reason to claim a requested deliverable failed.
