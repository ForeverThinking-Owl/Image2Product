// Industrial plugin tool definitions; no host-specific runtime and no legacy tool dependencies.
import { listIndustrialCapabilities } from './capabilities.js'
import { executePreferredAlgorithm, mathDefinition } from './math/native-execution.js'
import { runMath } from './python-domain.js'
import { inspectHardwareProfile, checkHardwareFit } from './connections/hardware/profiles.js'
import { registerDiscovery } from './product/discovery.js'
import { registerProjects } from './product/projects.js'
import { openProductStore } from './archive/store.js'
import { probeProvider, providerResult, importExternalArtifact } from './gateway/index.js'
import { recordIterationFeedback } from './workflow/feedback.js'
import { qualityControl } from './workflow/quality-control.js'
import { iterationKinds, iterationStages } from './workflow/iteration-policy.js'
import { refreshConnection, saveConnectionSnapshot } from './connections/refresh.js'
import { projectHistory } from './workflow/journal.js'
import { readJson } from '../paths.js'
const TEXT = value => [{ type:'text', text:value }]

export function registerIndustrialTools({register,resolveEnv,config}) {
  const industrialOutput = { schema: { type:'object', additionalProperties:true, properties:{ok:{type:'boolean'}} }, render:(_args,value)=>TEXT(JSON.stringify(value,null,2)) }
  const safeResult=async fn=>{try{return await fn()}catch(e){return {ok:false,error:String(e.message||e)}}};
  if (config.projectOnly) {
    return registerProjects({register,config,resolveEnv,output:industrialOutput,safeResult})
  }
  // ---------------------------------------------------------------- industrial capability catalog
  register({
    name: 'i2p_capabilities',
    description: 'Discover Image2Project industrial design capability families, AI model / engineering software / data service provider types, output boundaries, actual execution routes and binding status. Read-only offline inventory, not a live availability check. Planned providers cannot be executed through this tool. Use doctor for the existing local runtime.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        capability: { type: 'string', description: 'Exact capability id, for example geometry.solid' },
        group: { type: 'string', description: 'Filter by group, e.g. models, geometry, manufacturing, validation' },
        binding: { type: 'string', enum: ['existing_adapter','host_managed','planned'] },
        provider_kind: { type: 'string', enum: ['ai_model','engineering_software','data_service'], description: 'Filter provider type independently of capability group and transport' },
        details: { type: 'boolean', description: 'Include outputs, prerequisites, notes and references' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(JSON.stringify(value, null, 2)),
    },
    isConcurrencySafe: () => true,
    async execute(args,exec) { try{return await listIndustrialCapabilities(args,{configured:config.pythonPath,signal:exec?.signal})}catch(e){return {ok:false,error:String(e.message||e)}} },
  }, {readOnly:true, software:true})

  // ---------------------------------------------------------- deterministic math and hardware
  register({
    name:'i2p_algorithms',
    description:'List deterministic algorithms and separately classified mathematical knowledge, assumptions, versions and display precision. Optional knowledge_kind filters knowledge entries, not executable algorithms. No web research or code generation.',
    parameters:{type:'object',additionalProperties:false,properties:{group:{type:'string'},knowledge_kind:{type:'string',enum:["theorem","mathematical_formula","mathematical_constant","exact_conversion","empirical_formula","engineering_model","numerical_algorithm","heuristic","numerical_tolerance"]}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args,exec){
      try{return await runMath('algorithms',args,{configured:config.pythonPath,signal:exec?.signal})}
      catch(e){return {ok:false,error:String(e.message||e)}}
    },
  }, {readOnly:true})
  register({
    name:'i2p_calculate',
    description:'Execute exactly one registered math algorithm with explicit inputs. Never invent a formula or execute arbitrary code. Results are calculations/drafts, not production release.',
    parameters:{type:'object',additionalProperties:false,required:['algorithm_id','inputs'],properties:{run_id:{type:'string',description:'Project id for calculation trace; omit only for standalone calculations'},algorithm_id:{type:'string'},inputs:{type:'object',additionalProperties:true}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args,exec){
      if(mathDefinition(args.algorithm_id)?.historical_only)return {ok:false,error:'RETIRED_PRODUCT_ROUTE'}
      return executePreferredAlgorithm(args.algorithm_id,args.inputs,{configured:config.pythonPath,signal:exec?.signal})},
  }, {readOnly:true})
  register({
    name:'i2p_hardware_catalog',
    description:'List hardware profile classes and connector status. No live device probe, remote control or automatic machine commands.',
    parameters:{type:'object',additionalProperties:false,properties:{}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(){return {ok:true,...await readJson(new URL('./connections/hardware/catalog.json',import.meta.url))}},
  }, {readOnly:true})
  register({
    name:'i2p_hardware_check',
    description:'Validate an explicit sourced hardware profile, optionally check printer, panel-saw, CNC-router, edge-bander or drilling-machine fit against declared limits. No machine control or claims of connectivity.',
    parameters:{type:'object',additionalProperties:false,required:['profile'],properties:{run_id:{type:'string'},profile:{type:'object',additionalProperties:true},job:{type:'object',additionalProperties:true}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args,exec){try{return args.job===undefined?inspectHardwareProfile(args.profile):await checkHardwareFit({profile:args.profile,job:args.job},{configured:config.pythonPath,signal:exec?.signal})}catch(e){return {ok:false,error:String(e.message||e)}}},
  }, {readOnly:true})

  // ---------------------------------------------------------- first industrial workflow
  async function productStore(args,exec){return openProductStore({...await resolveEnv(exec),runId:args.run_id,pythonPath:config.pythonPath,signal:exec?.signal})}
  const runIdSchema={type:'string',description:'Existing run id'};
  registerDiscovery({register,config,resolveEnv,productStore,output:industrialOutput,safeResult,runIdSchema})
  registerProjects({register,config,resolveEnv,output:industrialOutput,safeResult})
  register({
    name:'i2p_product_get',
    description:'Read historical nominal Product IR, source binding and HEAD revision; stale source requires renewed review.',
    parameters:{type:'object',additionalProperties:false,required:['run_id'],properties:{run_id:runIdSchema}},
    output:industrialOutput,isConcurrencySafe:()=>true,async execute(args,exec){return safeResult(async()=>(await productStore(args,exec)).get())},
  }, {readOnly:true, software:true})
  register({
    name:'i2p_provider_probe',
    description:'Probe a registered local software adapter. Blender checks its configured executable and version, not rendering readiness. No software installation or external service.',
    parameters:{type:'object',additionalProperties:false,required:['provider_id'],properties:{run_id:{type:'string'},provider_id:{type:'string'}}},
    output:industrialOutput,isConcurrencySafe:()=>true,timeoutMs:120000,async execute(args,exec){return safeResult(()=>probeProvider(args.provider_id,config,exec?.signal))},
  }, {readOnly:true, software:true})
  register({
    name:'i2p_external_artifact_import',
    description:'Validate a local host-produced nominal cabinet CSV, STEP, static GLB appearance model, binary STL shape prototype, paired material BOM CSV and panel DXF, declared hole-group inspection JSON, sampled surface inspection JSON, sampled bore inspection JSON bounded bore-zone inspection JSON or functional-size inspection JSON staged under the existing run work/external directory. Requires current reviewed revision, exact SHA256, safe filename and declared real provider/operation/version/transport and input revision. No arbitrary paths, provider execution, external transfer or HEAD change. Only registered intake contracts; STEP requires the reviewed CadQuery/OCP runtime. GLB is a single Web appearance concept; STL requires explicit print_scale and source_units mm and is a digital prototype draft only. Paired BOM/DXF requires a complete reviewed material declaration, drawing_filename and drawing_sha256; both files are accepted together or neither. Hole inspection requires reviewed gdt_plan and externally realized datum/axis evidence; valid failed or incomplete inspection records are accepted as evidence, not conformity. Surface inspection requires reviewed surface_plan and labelled actual instrument-frame points and error bounds; independent fitted datum and sampled zone checks preserve failure/unknown evidence. Bore inspection requires reviewed bore_plan and gdt_plan, labelled transverse wall rings in the externally realized fixed datum and declared errors. Fitted diameter is diagnostic; candidate radial width is an upper certificate, not exact minimum-zone form. Bounded bore-zone intake uses the same actual bore evidence with reviewed per-hole zone_search and continuous optimization bounds for sampled minimum zone and inner/outer diameter envelopes. Search-domain results do not imply unrestricted or physical conformity. Functional-size intake requires reviewed size_inspection and GD&T, actual two-point diameter and full-span envelope records for identified paired pin/hole specimens and declared seated parallel-axis evidence. No inferred bonus from fitted sizes or physical fit approval. Integrated quality intake binds the same physical specimen set and fixed datum setups to independently observed correspondence, explicit full-domain error bounds and existing inspection reports. It checks registration, not automatic alignment or physical datum realization. For corrective reinspection only, supply quality_reinspection with the active completed case event, actual independent acquisition identity and record locator; the binding is archived and checked under the product lock. Static assembly feasibility accepts a reviewed declared ideal dimensional scenario and finite common panel pose candidates for the reviewed cabinet joinery and fit model; it checks exact rigid transforms, axial cap and radial certificates, and static box separation. A passing candidate is not a tolerance-domain, physical or insertion-path proof. Coaxial translation search synthesizes fixed-rotation shared panel translations from explicit reviewed bounded domains and exact coaxial constraints, reports restricted negative-cycle contradictions, and verifies generated finite static witnesses. No general collision-free pose search or motion proof. Assembly motion checks reviewed initial staging, fixed preinstalled dowels, ordered single-panel straight translations, continuous relative box overlap intervals, conservative parallel bore containment and declared tool box normal approaches at stationary checkpoints. It does not plan arbitrary paths or establish physical tool operation or fixture clearance. Assembly sequence search generates a bounded order and direct or monotone axis-order routes between explicitly reviewed staging and final translations, with precedence, workspace, stationary fixture envelopes and tool checkpoint checks. No witness is not general infeasibility; no physical tooling qualification. Structural load intake reconstructs reviewed material, joinery and fit, screens sourced panel properties and allowable joint capacities, explicit load cases, rigid-body equilibrium, optional unique vertical reaction solve, gross-section beam and compression-only floor/friction/support-polygon criteria. It does not qualify actual structural strength, stiffness, racking, buckling or production. Vertical panel strength intake extends the reviewed structural load scenario with sourced uniform side/back mass applicability, longitudinal stress allowables, elastic limits and effective lengths; recomputes first-order gross section stress/axial change and guarded ideal Euler references. Eccentric compression stability, local/plate buckling, net sections and actual load ratings remain unresolved. Structural stiffness intake reuses reviewed load inputs and source-declared point spring and optional uniform panel shear properties to solve bounded compatible load redistribution, panel/gauge displacements and joint slip; rechecks original equilibrium, joint capacity, floor reactions and supported beam criteria. No invented stiffness, artificial restraints, nonlinear contact, general panel FE or physical load rating. A successful intake is not production release or complete three-channel delivery. Reviewed manufacturing process JSON binds source-declared panel-saw, edge-bander, drilling/CNC machine profiles, tools, setups, panel blanks, banded edges, dowel holes and operation precedence; it validates declared capability envelopes only and never executes equipment. The cabinet_cutting_optimization_json contract supplies a reviewed cutting optimization JSON that provides independently verified multi-stock nesting, cut sequence, material utilization and candidate offcuts; it is planning data, not machine code.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','revision_sha256','artifact_type','filename','source_sha256','provenance'],properties:{run_id:runIdSchema,revision_sha256:{type:'string'},artifact_type:{type:'string',enum:['nominal_panel_schedule_csv','nominal_cabinet_assembly_step','nominal_cabinet_appearance_glb','nominal_cabinet_prototype_stl','nominal_cabinet_bom_dxf','cabinet_hole_group_inspection_json','cabinet_surface_inspection_json','cabinet_bore_inspection_json','cabinet_bounded_bore_zone_inspection_json','cabinet_functional_size_inspection_json','cabinet_integrated_quality_inspection_json','cabinet_static_assembly_feasibility_json','cabinet_coaxial_translation_search_json','cabinet_assembly_motion_json','cabinet_assembly_sequence_search_json','cabinet_structural_load_json','cabinet_vertical_panel_strength_json','cabinet_structural_stiffness_json']},filename:{type:'string'},source_sha256:{type:'string'},quality_reinspection:{type:'object',additionalProperties:false,required:['case_id','execution_sha256','acquisition_id','source_locator','acquired_after_execution'],properties:{case_id:{type:'string'},execution_sha256:{type:'string'},acquisition_id:{type:'string'},source_locator:{type:'string'},acquired_after_execution:{type:'boolean'}}},drawing_filename:{type:'string',description:'Required only for paired BOM/DXF'},drawing_sha256:{type:'string',description:'Required only for paired BOM/DXF'},print_scale:{type:'number',minimum:0.01,maximum:1,description:'Required only for STL'},source_units:{type:'string',enum:['mm'],description:'Required only for STL'},provenance:{type:'object',additionalProperties:false,required:['provider_name','provider_version','operation','transport','input_revision_sha256'],properties:{provider_name:{type:'string'},provider_version:{type:'string'},operation:{type:'string'},transport:{type:'string',enum:['host','mcp','rest','cli','sdk','file_exchange']},input_revision_sha256:{type:'string'}}}}},
    output:industrialOutput,timeoutMs:240000,async execute(args,exec){return safeResult(async()=>importExternalArtifact(await productStore(args,exec),args,exec?.signal,config))},
  }, {software:true})
  register({
    name:'i2p_provider_result',
    description:'Read an industrial provider receipt and recheck all artifact hashes, current revision and source. Shelf jobs recheck the motion report, scene, STEP solids and any drawings, sleeve, joinery, stock and hub calculations. Inspect the wall result separately from draft usability. Machined STEP jobs rerun actual geometry validation using the reviewed CAD runtime. usable_as_draft is not production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','job_id'],properties:{run_id:runIdSchema,job_id:{type:'string'}}},
    output:industrialOutput,isConcurrencySafe:()=>true,timeoutMs:360000,async execute(args,exec){return safeResult(async()=>providerResult(await productStore(args,exec),args.job_id,config,exec?.signal))},
  }, {readOnly:true, software:true})

  register({
    name:'i2p_iteration_feedback',
    description:'Record actual user or engineering feedback on a specific Product IR revision (optionally a provider job). Route to recognition, mathematical solve, professional execution, delivery or hardware as appropriate. Does not change HEAD, authorize any action, approve a candidate or release production. For delivery feedback identify web/print/engineering; use needs_triage when impact is unclear.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','revision_sha256','source_stage','feedback_kind','detail'],properties:{run_id:runIdSchema,revision_sha256:{type:'string'},job_id:{type:'string'},source_stage:{type:'string',enum:iterationStages()},feedback_kind:{type:'string',enum:iterationKinds()},channel:{type:'string',enum:['web','print','engineering']},detail:{type:'string'}}},
    output:industrialOutput,timeoutMs:240000,async execute(args,exec){return safeResult(async()=>recordIterationFeedback(await productStore(args,exec),args,config,exec?.signal))},
  })

  register({
    name:'i2p_quality_control',
    description:'Open a quality case from a reverified current integrated inspection with findings; review a corrective plan covering every finding, record actual execution, attach a separately acquired case-bound integrated reinspection, or get the replayed case history. Use the returned quality_case_sha256 as expected_case_sha256 for every mutation after opening. The case id is the initial job id. For DESIGN_CHANGE use the existing reviewed furniture save path and a direct changed revision before recording completion. Same-specimen reinspection only. No automatic cause assertion, physical action, design edit, concession, or production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','operation'],properties:{
      run_id:runIdSchema,operation:{type:'string',enum:['open','review','record_execution','reinspect','get']},case_id:{type:'string'},job_id:{type:'string'},expected_case_sha256:{type:'string'},
      action:{type:'object',additionalProperties:false,required:['kind','finding_ids','cause_category','cause_status','cause_detail','cause_source_locator','containment','corrective_action','owner','approval'],properties:{
        kind:{type:'string',enum:['REMEASURE','PROCESS_CORRECTION','REWORK','DESIGN_CHANGE']},finding_ids:{type:'array',items:{type:'string'},maxItems:3000},
        cause_category:{type:'string',enum:['UNKNOWN','MEASUREMENT','PROCESS','TOOLING','MATERIAL','DESIGN','HANDLING']},cause_status:{type:'string',enum:['UNDETERMINED','HYPOTHESIS','EVIDENCE_SUPPORTED']},cause_detail:{type:'string'},cause_source_locator:{type:['string','null']},containment:{type:'string'},corrective_action:{type:'string'},owner:{type:'string'},
        approval:{type:'object',additionalProperties:false,required:['confirmed','user_answer'],properties:{confirmed:{type:'boolean'},user_answer:{type:'string'}}}}},
      execution:{type:'object',additionalProperties:false,required:['actor','source_locator','detail','completed'],properties:{actor:{type:'string'},source_locator:{type:'string'},detail:{type:'string'},completed:{type:'boolean'}}}
    }},output:industrialOutput,timeoutMs:240000,async execute(args,exec){return safeResult(async()=>qualityControl(await productStore(args,exec),args,config,exec?.signal))},
  })

  register({
    name:'i2p_project_history',
    description:'Read project pipeline events, linked Product IR revisions and categorized directories. UNKNOWN means interrupted; old revisions and draft outputs are not production approvals.',
    parameters:{type:'object',additionalProperties:false,required:['run_id'],properties:{run_id:runIdSchema,limit:{type:'integer',minimum:1,maximum:250}}},
    output:industrialOutput,isConcurrencySafe:()=>true,async execute(args,exec){return safeResult(async()=>projectHistory((await resolveEnv(exec)).runsRoot,args.run_id,{limit:args.limit??50,pythonPath:config.pythonPath,signal:exec?.signal}))},
  }, {readOnly:true, software:true})

  register({
    name:'i2p_connections_refresh',
    description:'Pre-use capability discovery from fixed public documentation/upstream commits and actual CadQuery dependency or Blender executable probe. No credentials, uploads, costs, installs or auto-upgrades. Pass run_id to save a snapshot. Planned candidates cannot execute.',
    parameters:{type:'object',additionalProperties:false,required:['provider_id'],properties:{run_id:{type:'string'},provider_id:{type:'string'},online:{type:'boolean'}}},
    output:industrialOutput,timeoutMs:120000,async execute(args,exec){return safeResult(async()=>{
      const result=await refreshConnection(args.provider_id,{online:args.online!==false,configured:config.pythonPath,signal:exec?.signal,probe:['cadquery.assembly','blender'].includes(args.provider_id)?()=>probeProvider(args.provider_id,config,exec?.signal):null});
      return args.run_id?saveConnectionSnapshot(await productStore(args,exec),result):result;
    })},
  }, {software:true})

}
