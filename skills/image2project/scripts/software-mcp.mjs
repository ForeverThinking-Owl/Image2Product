#!/usr/bin/env node
// First-party repository-local software MCP. Reuse the guarded tool registry.
import {createRuntime} from './runtime.mjs';
import {serve} from './mcp.mjs';
const allowed=new Set(['i2p_doctor','i2p_capabilities','i2p_connections_refresh','i2p_product_get','i2p_structure_draft','i2p_structure_cad','i2p_structure_cad_check','i2p_structure_process','i2p_structure_process_check','i2p_structure_verify','i2p_structure_package','i2p_structure_package_check','i2p_structure_preflight','i2p_structure_workflow','i2p_design_knowledge','i2p_design_remember','i2p_design_reuse','i2p_design_feedback','i2p_design_correct','i2p_design_optimize','i2p_design_plan','i2p_design_run','i2p_topology_plan','i2p_topology_cad','i2p_topology_cad_check','i2p_surface_study','i2p_surface_cad','i2p_surface_cad_check','i2p_component_assembly','i2p_component_cad','i2p_component_cad_check','i2p_provider_probe','i2p_provider_execute','i2p_external_artifact_import','i2p_provider_result','i2p_project_history','i2p_render_views','i2p_web_deliverable','i2p_print_deliverable','i2p_engineering_deliverable','i2p_pattern_templates','i2p_build_pattern']);
const runtime=await createRuntime();
await serve({...runtime,list:()=>runtime.list().filter(t=>allowed.has(t.name)),call:(name,args,signal)=>{if(!allowed.has(name))throw Error('Not a software MCP tool');return runtime.call(name,args,signal)}});
