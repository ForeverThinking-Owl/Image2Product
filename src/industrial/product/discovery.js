// Host transport. The same vocabulary drives the tool schemas and the Python rules.
import {readFileSync} from 'node:fs'
import {industryPlan,industryBuild,industryCheck} from '../connections/software/industry.js'
import {engineeringPlan,engineeringSearch,engineeringSelect,verificationPlan,verificationRefine,verificationAssess,dynamicsModes,dynamicsResponse,dynamicsCompare,contactMesh,contactSolve,contactRefine,simulationModel,simulationSolve,simulationOptimize,mechanicsModel,mechanicsCheck,mechanicsFeedback,assemblyModel,assemblyDesign,assemblyCheck,processCatalog,processPlan,processCheck,supplyCatalog,supplySelect,supplyBom,designStructures,designSearch,designSelect,designRequirements,designStrategy,designCompare,designPlan,designRun,designOptimize,designKnowledge,designRemember,designReuse,designFeedback,designCorrect} from '../connections/software/design.js'
import {structureWorkflow} from '../connections/software/structure-workflow.js'
import {topologyPlan,topologyCad} from '../connections/software/topology-cad.js'
import {surfaceStudy,surfaceCad} from '../connections/software/surface-cad.js'
import {componentAssembly,componentCad} from '../connections/software/component-cad.js'
import {structureCad} from '../connections/software/structure-cad.js'
import {structureProcess,structureVerify} from '../connections/software/structure-process.js'
import {structurePackage,structurePreflight} from '../connections/software/structure-package.js'
import {runDomain} from '../python-domain.js'
import {bytes, sha} from '../records.js'

const book = JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_domain/discovery.json',import.meta.url),'utf8'))
const processes=JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_domain/process_catalog.json',import.meta.url),'utf8'))
const supply=JSON.parse(readFileSync(new URL('../../../engine/domain/src/i2p_domain/supply_catalog.json',import.meta.url),'utf8'))
const object = (properties,required=[]) => ({type:'object',additionalProperties:false,properties,required})
const list = (items,maxItems,minItems=0) => ({type:'array',items,minItems,maxItems})
const string = (maxLength=128) => ({type:'string',minLength:1,maxLength})
const choice = values => ({type:'string',enum:values})
const host = {
  ...object(Object.fromEntries(book.capabilities.map(key=>[key,{type:['boolean','null']}]))),
  description:'Current session only. Omit unknowns. These declarations grant no access or authorization.'
}
const state = choice(book.states)
const bbox = {...list({type:'number',minimum:0,maximum:1},4,4),
  description:'Normalized original image [left, top, right, bottom], with origin at the upper left.'}
const part = object({
  id:string(),role:choice(Object.keys(book.roles)),state,name:string(240),bbox_normalized:bbox,
  count:{type:'integer',minimum:1,maximum:10000,description:'Visible or user-reported count only.'}
},['id','role','state'])
const relation = object({from:string(),relation:choice(book.relations),to:string(),state},
  ['from','relation','to','state'])
const label = object({text:string(240),unit:choice(['unknown','mm','cm','m','in']),
  state:choice(['VISIBLE','USER_REPORTED'])},['text','state'])
const family = {...choice(Object.keys(book.families)),description:'Optional hypothesis. Omit if unsure.'}
const subject = object({
  id:string(),name:string(240),family,bbox_normalized:bbox,
  parts:list(part,48),relations:list(relation,96),labels:list(label,8)
},['id','name'])

const brief = object({id:string(),name:string(240),roles:list(choice(Object.keys(book.roles)),48),
  item_count:{type:'integer',minimum:1,maximum:10000},notes:string(500)},['id','name','roles','item_count'])
const triplet = items => list(items,3,3)
const member = object({
  id:string(40),kind:choice(['panel','post','rail','block']),role:choice(Object.keys(book.roles)),
  size:triplet(string()),relative_to:string(40),align:triplet(choice(['min','center','max','before','after'])),
  offset:triplet(string())
},['id','kind','role','size','relative_to','align','offset'])
const endpoints = {from:string(40),to:string(40)}
const definition = object({
  members:list(member,64,2),
  connections:list(object({...endpoints,relation:choice(['supported_by','attached_to'])},['from','to','relation']),256,1),
  clearances:list(object({...endpoints,axis:choice(['x','y','z']),minimum:string()},['from','to','axis','minimum']),128)
},['members','connections','clearances'])
const dimensions = {type:'object',maxProperties:64,additionalProperties:object({
  value_mm:{type:'number',minimum:0,maximum:100000},basis:choice(['USER_TARGET','DESIGN_PROPOSAL']),reason:string(240)
},['value_mm','basis','reason']),description:'Named nominal dimensions. Omit unresolved keys. Never promote unverified labels to targets.'}

export function registerDiscovery({register,config,resolveEnv,productStore,output,safeResult,runIdSchema}) {
  function expose(operation, description, parameters) {
    register({
      name:'i2p_'+operation,description,parameters,output,isConcurrencySafe:true,
      async execute(args,exec) {
        return safeResult(async()=>{
          // Native hosts may bypass the portable JSON schema validator.
          if(Object.keys(args).some(key=>!Object.hasOwn(parameters.properties,key)))throw Error('Unexpected discovery input')
          const {run_id,source_binding_sha256,...input}=args
          let store
          if(run_id!==undefined){
            store=await productStore(args,exec)
            input.source=await store.discoverySource()
            if(operation!=='recognition_guide'&&source_binding_sha256!==input.source.source_binding_sha256)
              throw Error('Missing or stale source binding. Refresh i2p_recognition_guide.')
          }else if(source_binding_sha256!==undefined)throw Error('Source binding requires run_id')
          const result=await runDomain(operation,input,{configured:config.pythonPath,signal:exec?.signal})
          if(store&&sha(bytes(await store.source()))!==input.source.source_binding_sha256)
            throw Error('Project evidence changed during discovery')
          return result
        })
      }
    }, {readOnly:true, software:operation==='structure_draft'})
  }
  const binding = {...string(64),minLength:64,pattern:'^[0-9a-f]{64}$'}
  expose('host_capabilities',
    'Choose how to gather product evidence from session capabilities. Declarations only. Does not probe tools, send files or grant consent.',
    object({host}))
  expose('recognition_guide',
    'Get part roles, relation types, alternative structures and questions for one family or the full catalog. With run_id, read the current archived image identity and recognition scope.',
    object({host,run_id:runIdSchema,family}))
  const proposal = {layout:choice(['custom']),definition,parameters:dimensions,
    brief,subject,host,run_id:runIdSchema,source_binding_sha256:binding}
  const profile = object({type:choice(['box','cylinder','rounded_rectangle','polygon']),
    radius_mm:{type:'number',minimum:0.01},points_mm:list(list({type:'number'},2,2),32,3)},['type'])
  const profiles = {type:'object',additionalProperties:profile,
    description:'Optional member ID to vertical extrusion profile. Default box. Use equal XY spans for a cylinder.'}
  const names=new Map([[industryPlan,'i2p_industry_plan'],[industryBuild,'i2p_industry_build'],
    [industryCheck,'i2p_industry_check'],[engineeringPlan,'i2p_engineering_plan'],[engineeringSearch,'i2p_engineering_search'],
    [engineeringSelect,'i2p_engineering_select'],[verificationPlan,'i2p_verification_plan'],[verificationRefine,'i2p_verification_refine'],
    [verificationAssess,'i2p_verification_assess'],[dynamicsModes,'i2p_dynamics_modes'],[dynamicsResponse,'i2p_dynamics_response'],
    [dynamicsCompare,'i2p_dynamics_compare'],[contactMesh,'i2p_contact_mesh'],[contactSolve,'i2p_contact_solve'],[contactRefine,'i2p_contact_refine'],
    [simulationModel,'i2p_simulation_model'],[simulationSolve,'i2p_simulation_solve'],[simulationOptimize,'i2p_simulation_optimize'],
    [mechanicsModel,'i2p_mechanics_model'],[mechanicsCheck,'i2p_mechanics_check'],[mechanicsFeedback,'i2p_mechanics_feedback'],
    [assemblyModel,'i2p_assembly_model'],[assemblyDesign,'i2p_assembly_design'],[assemblyCheck,'i2p_assembly_check'],
    [processCatalog,'i2p_process_catalog'],[processPlan,'i2p_process_plan'],[processCheck,'i2p_process_check'],
    [supplyCatalog,'i2p_supply_catalog'],[supplySelect,'i2p_supply_select'],[supplyBom,'i2p_supply_bom'],
    [designStructures,'i2p_design_structures'],[designSearch,'i2p_design_search'],
    [designSelect,'i2p_design_select'],[designRequirements,'i2p_design_requirements'],[designStrategy,'i2p_design_strategy'],
    [designCompare,'i2p_design_compare'],[designFeedback,'i2p_design_feedback'],[designCorrect,'i2p_design_correct'],
    [designKnowledge,'i2p_design_knowledge'],[designRemember,'i2p_design_remember'],
    [designReuse,'i2p_design_reuse'],[designOptimize,'i2p_design_optimize'],[designPlan,'i2p_design_plan'],[designRun,'i2p_design_run'],
    [topologyPlan,'i2p_topology_plan'],[topologyCad,'i2p_topology_cad'],
    [surfaceStudy,'i2p_surface_study'],[surfaceCad,'i2p_surface_cad'],
    [componentAssembly,'i2p_component_assembly'],[componentCad,'i2p_component_cad'],
    [structureCad,'i2p_structure_cad'],[structureProcess,'i2p_structure_process'],
    [structureVerify,'i2p_structure_verify'],[structurePackage,'i2p_structure_package'],
    [structurePreflight,'i2p_structure_preflight'],[structureWorkflow,'i2p_structure_workflow']])
  function cadTool(check,description,parameters,handler=structureCad) {
    if (!names.has(handler)) throw new Error('Unregistered engineering handler')
    const name=names.get(handler)+(check&&[topologyCad,surfaceCad,componentCad,structureCad,structureProcess,structurePackage].includes(handler)?'_check':'')
    register({name,description,parameters,output,
      isConcurrencySafe:()=>check,timeoutMs:[engineeringSearch,engineeringSelect,designRun,designCorrect].includes(handler)?1500000:[industryBuild,topologyCad,surfaceCad,componentCad,structurePackage].includes(handler)?420000:handler===structureCad?260000:350000,
      async execute(args,exec){
        return safeResult(async()=>{
          if(Object.keys(args).some(k=>!Object.hasOwn(parameters.properties,k)))throw Error('Unexpected structure CAD input')
          const store=args.run_id===undefined?null:await productStore(args,exec)
          const {runsRoot}=await resolveEnv(exec)
          const run=()=>handler({args,check,config,store,runsRoot,signal:exec?.signal})
          return store&&!check?store.locked(run):run()
        })
      }
    }, {readOnly:check, software:true})
  }
  cadTool(false,'Rebuild a complete G1 proposal and export local concept STEP, GLB, exploded SVG and interactive HTML. No production approval or Product IR revision.',
    object({...proposal,profiles},['layout','parameters']))
  cadTool(true,'Verify the pinned receipt and all local candidate files against the current source. No CAD execution.',
    object({run_id:runIdSchema,preview_id:string(32),receipt_sha256:binding},['preview_id','receipt_sha256']))
  const mapOf=items=>({type:'object',additionalProperties:items})
  const all=fields=>object(fields,Object.keys(fields))
  const positive={type:'number',exclusiveMinimum:0}
  const axis=choice(['x','y','z'])
  const mm={...string(19),description:'Positive decimal string in mm, up to 8 decimal places.'}
  const inventory={specification:string(240),source:string(240)}
  const spec=object({kind:choice(['CYLINDRICAL_DOWEL','ACCESSORY']),source_locator:string(240),
    description:string(240),applicability:string(240),compatible_material_codes:list(string(60),64,1),
    diameter_mm:mm,length_mm:mm,min_embed_mm:mm,min_axial_clearance_mm:mm,min_edge_web_mm:mm,
    min_bottom_web_mm:mm,min_between_holes_mm:mm},['kind','source_locator'])
  const decision=object({from:string(),to:string(),state:choice(['DOWEL_ROW','NO_CONNECTOR','UNRESOLVED']),
    note:string(500),hardware_item_id:string(60),row_axis:axis,count:{type:'integer',minimum:1,maximum:16},
    pitch_mm:mm,depth_from_mm:mm,depth_to_mm:mm,embed_from_mm:mm,embed_to_mm:mm},['from','to','state','note'])
  const plan=all({
    materials:mapOf(all({...inventory,form:choice(['PANEL','ROUND_BAR']),grade:string(240),
      gauge_mm:positive,density_kg_m3:positive})),
    bands:mapOf(all({...inventory,thickness_mm:positive,width_mm:positive})),
    members:mapOf(all({material:string(60),normal_axis:axis,grain_axis:choice(['none','x','y','z']),
      trim_mm:{type:'number',minimum:0},edges:mapOf(string(60))})),
    hardware:mapOf(all({quantity:{type:'integer',minimum:1},part_ids:list(string(),64,1),spec})),
    contacts:list(decision,160)
  })
  const candidate={run_id:runIdSchema,preview_id:string(32),receipt_sha256:binding}
  const rgb={...string(7),pattern:'^#[A-Fa-f0-9]{6}$'}
  const material=object({...inventory,kind:choice(['RIGID','FOAM','FABRIC','FINISH']),color:rgb,density_kg_m3:positive,
    stripes:all({axis,color:rgb,pitch_mm:positive})},['specification','source','kind','color','density_kg_m3'])
  const section=all({core_mm:triplet(positive),core_material:string(60),
    profile:object({type:choice(['box','pad','rounded_rectangle','cylinder','taper','bezier']),
      radius_mm:positive,top_ratio:positive,path:list(list({type:'number',minimum:0,maximum:1},2,2),49,7)},['type']),
    build:choice(['wrap','x_min','x_max','y_min','y_max','z_min','z_max']),
    layers:list(all({material:string(60),thickness_mm:positive}),6)})
  const recipe=all({materials:mapOf(material),base_materials:mapOf(string(60)),components:mapOf(section),
    instances:list(all({id:string(40),component:string(40),relative_to:string(40),
      align:triplet(choice(['min','center','max','before','after'])),offset_mm:triplet({type:'number'})}),32,1)})
  cadTool(true,'Discover reusable shapes or plan nominal layers and finished-face mates. Optionally pin a G2 base. No CAD execution.',
    object({...candidate,recipe}),componentAssembly)
  cadTool(false,'Export local concept STEP, GLB, drawing, viewer and material schedules. Supply the same recipe and optional G2 pins. No release.',
    object({...candidate,recipe},['recipe']),componentCad)
  cadTool(true,'Check component files, current source and optional G2 parent hashes. No CAD execution.',
    object({run_id:runIdSchema,component_id:string(32),component_sha256:binding},['component_id','component_sha256']),componentCad)
  const grid=cell=>list(list(cell,4,4),4,4)
  const nonnegative={type:'number',minimum:0}
  const end=all({piece:string(40),edge:choice(['top','right','bottom','left'])})
  const rule=object({source:string(240),capacity_N:positive,hole_mm:positive,pin_mm:positive,
    hole_pm_mm:nonnegative,pin_pm_mm:nonnegative,clearance_mm:list({type:'number'},2,2),
    edge_margin_mm:nonnegative,length_pm_mm:nonnegative,max_mismatch_mm:nonnegative,
    min_allowance_mm:positive,min_opening_mm:positive})
  const industry=choice(Object.keys(book.families))
  const projectInput={industry,source:string(240),run_id:runIdSchema,source_binding_sha256:binding,target_id:string(),
    recipe,pieces:list(all({id:string(40),material:string(240),size_mm:list(positive,2,2)}),32,2),
    allowance_mm:positive,seams:list(object({id:string(40),edges:list(end,2,2),opening_mm:positive},['id','edges']),64),
    rule,overrides:mapOf(rule),loads:list(all({id:string(40),from:string(40),support:string(40),
      path:list(string(40),64,1),force_N:positive,source:string(240)}),64)}
  cadTool(true,'Review a panel recipe or plush stitch rectangles. Omit rule and loads to discover contacts and open inputs. Supply one joint rule with optional overrides and simultaneous force paths to evaluate.',
    object(projectInput,['industry','source']),industryPlan)
  cadTool(false,'Repeat the industry design and reviewed_plan_sha256 to publish a local panel CAD or textile pattern review with the complete engineering record. Failed checks remain visible.',
    object({...projectInput,reviewed_plan_sha256:binding},['industry','source','reviewed_plan_sha256']),industryBuild)
  cadTool(true,'Verify a local industry bundle, source and engineering replay against the original receipt.',
    object({run_id:runIdSchema,industry,review_id:string(32),review_sha256:binding},['industry','review_id','review_sha256']),industryCheck)
  const cover=object({source:string(240),warp_axis:choice(['x','y']),strips:{type:'integer',minimum:1,maximum:8},
    allowance_mm:nonnegative,reduction:list(nonnegative,2,2),
    limits:all({warp_extension:nonnegative,weft_extension:nonnegative,excess:nonnegative,shear_deg:nonnegative})},
    ['source','warp_axis','strips','allowance_mm','reduction'])
  const compression=all({source:string(240),indent_mm:grid(nonnegative),curve:list(list(nonnegative,2,2),32,2)})
  const surfaceSpec=object({source:string(240),size_mm:triplet(positive),foam_id:string(80),
    relief_mm:grid({type:'number'}),cover,compression},['source','relief_mm','cover'])
  const surface={run_id:runIdSchema,component_id:string(32),component_sha256:binding,study:surfaceSpec}
  cadTool(true,'Discover G8 foam members or evaluate a bicubic replacement, optional imposed compression and top strips. Use size_mm alone or foam_id with G8 pins.',
    object(surface),surfaceStudy)
  cadTool(false,'Export a reviewed local surface proposal, STEP and GLB states, sampled field, cover diagrams and comparison page. No cutting or load approval.',
    object(surface,['study']),surfaceCad)
  cadTool(true,'Check surface files, optional G8 and G2 parents and source by digest without executing CAD.',
    object({run_id:runIdSchema,surface_id:string(32),surface_sha256:binding},['surface_id','surface_sha256']),surfaceCad)
  const subdivision=all({max_span_mm:list(positive,2,2),max_deviation_mm:positive,
    max_cells:{type:'integer',minimum:1,maximum:32},continuity:choice(['C0','C1'])})
  const zoneDesign=object({source:string(240),target_id:string(80),policy:subdivision,
    state:choice(['free','compressed']),heights_mm:list(list(positive,10,4),10,4)},['source','target_id','policy'])
  const topology={run_id:runIdSchema,component_id:string(32),component_sha256:binding,
    surface_id:string(32),surface_sha256:binding,design:zoneDesign}
  cadTool(true,'Inspect the pinned G8 contact graph and eligible members. Add a design to adaptively divide a flat, joined bicubic or related G9 field before trimming.',
    object(topology,['component_id','component_sha256']),topologyPlan)
  cadTool(false,'Trim adaptive zones to a G8 footprint and export checked local STEP, GLB, contact graph, schedules and viewer. No assembly approval.',
    object(topology,['component_id','component_sha256','design']),topologyCad)
  cadTool(true,'Verify topology files and all candidate and source bindings by digest without running CAD.',
    object({run_id:runIdSchema,topology_id:string(32),topology_sha256:binding},['topology_id','topology_sha256']),topologyCad)
  cadTool(false,'Omit plan for the member and contact template. Supply declared stock, bands, hardware and all contact decisions for local drilled-core STEP and CSV studies. No approval.',
    object({...candidate,plan},['preview_id','receipt_sha256']),structureProcess)
  cadTool(true,'Check both pinned receipts, the current source and all CAD and study artifacts. No new geometry calculation.',
    object({...candidate,study_id:string(32),study_sha256:binding},['preview_id','receipt_sha256','study_id','study_sha256']),structureProcess)
  const scalar={...string(38),description:'Signed decimal string. Use mm, newtons or m/s² as indicated.'}
  const vector=triplet(scalar)
  const assembly=all({anchor_part_id:string(40),initial_translations_mm:mapOf(vector),
    workspace_mm:all({lower_mm:vector,upper_mm:vector}),route_policy:choice(['DIRECT_ONLY','DIRECT_AND_AXIS_ORDER']),
    max_search_checks:{...string(3),description:'Integer string from 1 to 128.'}})
  const location={id:string(120),part_id:string(40),point_mm:vector}
  const stability=all({source:string(240),gravity_m_s2:scalar,min_tipping_margin_mm:scalar,
    supports:list(all(location),64,3),load_cases:list(all({id:string(120),
      point_loads:list(all({...location,force_N:vector}),32)}),8,1)})
  const forces=mapOf(triplet(string(194)))
  const reactions={...all({joint_forces_on_from_N:forces,support_reactions_N:forces}),type:['object','null'],
    description:'Null requests a unique vertical solution. Otherwise declare every XYZ reaction in N.'}
  const resistance=all({source:string(240),reactions:mapOf(reactions),
    joint_limits:mapOf(all({tension_allowable_N:scalar,compression_allowable_N:scalar,shear_allowable_N:scalar})),
    support_limits:mapOf(all({friction_coefficient:scalar,normal_allowable_N:scalar}))})
  const scenario={...object({assembly,stability,resistance}),minProperties:1}
  cadTool(true,'Omit scenario for a template. Check staged assembly and/or static tipping on pinned G3 cores. Optional resistance checks reaction balance and declared limits. No rating or release.',
    object({...candidate,study_id:string(32),study_sha256:binding,scenario},
      ['preview_id','receipt_sha256','study_id','study_sha256']),structureVerify)
  const option=all({id:string(60),material:string(60),gauge_mm:positive,u_mm:positive,v_mm:positive,
    kerf_mm:{type:'number',minimum:0},trim_mm:{type:'number',minimum:0},grain_axis:choice(['U','V','NONE']),
    available:{type:'integer',minimum:1,maximum:1000},unit_cost:string(19),kind:choice(['NEW_STOCK','REMNANT']),
    source:string(240)})
  const stock=all({options:list(option,12,1),currency_code:string(3),allow_rotate:mapOf({type:'boolean'})})
  const study={...candidate,study_id:string(32),study_sha256:binding}
  const pins=['preview_id','receipt_sha256','study_id','study_sha256']
  cadTool(false,'Request a stock template with both receipt pairs. Supply stock plus G4 assembly and stability for a local draft DXF, BOM, cutting and operation review ZIP. Always on hold.',
    object({...study,stock,scenario},pins),structurePackage)
  cadTool(true,'Verify package, study, CAD and source pins. No regeneration or release.',
    object({...study,package_id:string(32),package_sha256:binding},[...pins,'package_id','package_sha256']),structurePackage)
  const nullable=schema=>({...schema,type:['object','null']})
  const interval=all({lower_mm:scalar,upper_mm:scalar})
  const provenance={source_locator:string(240),applicability:string(240)}
  const materials=list(string(60),64,1)
  const footprint=all({u_min_mm:nonnegative,u_max_mm:positive,v_min_mm:nonnegative,v_max_mm:positive})
  const fixtures=list(all({...provenance,fixture_id:string(120),kind:choice(['CLAMP','SUPPORT']),
    footprint,clearance_mm:nonnegative}),16,2)
  const setup={...provenance,machine_id:string(240),capacity_mm:triplet(positive),materials,fixtures}
  const drill=all({tool_id:string(240),source_locator:string(240),diameter_mm:positive,
    usable_depth_mm:positive,access_diameter_mm:positive,bore_deviation:interval,depth_deviation:interval,
    axis_error_mm:scalar})
  const fit=nullable(all({...provenance,datum:choice(['PARALLEL_AXES_PIN_CENTERED_FROM']),
    max_relative_axis_offset_mm:scalar,max_face_gap_mm:scalar,pin_diameter:interval,pin_length:interval,
    from_bore_diameter:interval,to_bore_diameter:interval,from_depth:interval,to_depth:interval,
    from_embed:interval,from_stock_span:interval,to_stock_span:interval,face_gap:interval,
    from_clearance_limits:interval,to_clearance_limits:interval}))
  const lot=all({...provenance,manufacturer:string(240),part_number:string(240),lot_id:string(240),
    available:{type:'integer',minimum:0,maximum:1000000},materials,diameter:interval,length:interval})
  const preflight=all({
    sheets:mapOf(nullable(all({...setup,kerf_mm:positive,form:choice(['PANEL','ROUND_BAR'])}))),
    faces:mapOf(nullable(all({...setup,tools:mapOf(drill)}))),lots:mapOf(nullable(lot)),
    contacts:list(all({...endpoints,spec:fit}),160)
  })
  const trial=all({...provenance,binding_sha256:binding,specimen_id:string(240),setup_id:string(240),
    instrument_id:string(240),calibration_ref:string(240),readings:mapOf(all({value_mm:scalar,error_bound_mm:scalar}))})
  cadTool(true,'Omit profile for G5 setup and tolerance requirements. Screen declared machines, tool access, fixtures, dowel lots and fit. Optional bound trial readings. Read only, always HOLD.',
    object({...study,package_id:string(32),package_sha256:binding,profile:preflight,trial},
      [...pins,'package_id','package_sha256']),structurePreflight)
  const resume=object({preview_id:string(32),receipt_sha256:binding,study_id:string(32),study_sha256:binding,
    package_id:string(32),package_sha256:binding},['preview_id','receipt_sha256'])
  const design=object({layout:proposal.layout,definition,parameters:dimensions,profiles},['layout'])
  cadTool(true,'Route subjects or independent design briefs. Select target_id and a proposal for a CAD handoff. Resume one named target with complete CAD, study or package pins. Returns the next tool and missing inputs. No publication or release.',
    object({host,run_id:runIdSchema,source_binding_sha256:binding,available_tools:list(string(),256),
      subjects:list(subject,16,1),briefs:list(brief,16,1),target_id:string(),proposal:design,resume,
      scenario,profile:preflight,trial}),structureWorkflow)
  const project={host,run_id:runIdSchema,source_binding_sha256:binding,available_tools:list(string(),256),
    subjects:list(subject,16,1),briefs:list(brief,16,1),target_id:string(),
    proposal:object(design.properties),recipe,study:surfaceSpec,design:zoneDesign}
  const checkpoint=object({preview_id:string(32),receipt_sha256:binding,component_id:string(32),component_sha256:binding,
    surface_id:string(32),surface_sha256:binding,topology_id:string(32),topology_sha256:binding})
  const field=choice(['parameter_mm','core_x_mm','core_y_mm','core_z_mm','radius_mm',
    'relief_scale','crown_mm','warp_reduction','weft_reduction','strips'])
  const metric=choice(['width_mm','depth_mm','height_mm','solids','changes','cells','blank_area_mm2',
    'warp_extension','weft_extension','excess','shear_deg','free_min_mm','free_max_mm','relief_change_mm',
    'v0','v1','v2','v3','v4','v5'])
  const search=object({source:string(240),
    variables:list(object({field,key:string(),values:list({type:'number'},16,1)},['field','values']),6,1),
    bounds:list(object({metric,min:{type:'number'},max:{type:'number'}},['metric']),32),
    objectives:list(all({metric,direction:choice(['min','max'])}),8,1),
    refinements:{type:'integer',minimum:0,maximum:3}},['source','variables','bounds','objectives'])
  const term=all({label:string(),count:{type:'integer',minimum:1,maximum:1000},minimum:positive,unit:choice(['mm','cm','m'])})
  const requirement=object({
    id:string(64),parent:string(64),text:string(500),source:string(240),state:choice(['CONFIRMED','PROPOSED']),
    kind:choice(['goal','preference','unknown','bound','fixed','objective']),
    topic:choice(['space','comfort','material','transport','capacity','motion','appearance','other']),
    metric:{...string(64),description:'Named metric or control with a G12 field and optional section key.'},
    field,key:string(),unit:choice(['mm','cm','m','mm2','cm2','m2','mm3','cm3','m3','count','deg','ratio','%']),
    min:{type:'number'},max:{type:'number'},value:{type:'number'},parts:list(term,24,1),
    priority:{type:'integer',minimum:1,maximum:8},direction:choice(['min','max'])
  },['id','text','source','state','kind'])
  const needs={target_id:string(),requirements:list(requirement,48,1)}
  const requestKeys=['target_id','requirements']
  const samples=list(positive,16,1)
  const partOption=object({id:string(40),slot:string(40),role:choice(Object.keys(book.roles)),section,
    vary:object({core_x_mm:samples,core_y_mm:samples,core_z_mm:samples,radius_mm:samples})},['id','slot','section'])
  const attachment=all({id:string(40),slot:string(40),anchors:list(string(40),16,1),
    faces:list(choice(['above','below','left','right','front','back']),6,1)})
  const pool=object({source:string(240),materials:mapOf(material),parts:list(partOption,48,1),pinned:mapOf(string(40)),
    rules:all({root:string(40),steps:list(attachment,15,1)})},['source','materials','parts','rules'])
  const structureInputs={host,run_id:runIdSchema,source_binding_sha256:binding,available_tools:project.available_tools,
    briefs:project.briefs,subjects:project.subjects,target_id:project.target_id,pool}
  const exploration={...structureInputs,...needs,requirements_sha256:binding,structures_sha256:binding}
  const explorationKeys=[...requestKeys,'pool','requirements_sha256','structures_sha256']
  cadTool(true,'Discover G16 assembly layouts for one G11 target. Add a component pool to generate role-compatible layouts and bounded variant counts. No CAD.',
    object(structureInputs,['target_id']),designStructures)
  cadTool(true,'Repeat the G16 pool and structural digest with G15 requirements and their digest. Screen all admitted combinations, diagnose exclusions and compare Pareto alternatives.',
    object(exploration,explorationKeys),designSearch)
  cadTool(true,'Replay a G16 search with search_sha256 and a feasible candidate_id. Return exact G11 design inputs for separate review. No CAD or writes.',
    object({...exploration,search_sha256:binding,candidate_id:string(4)},[...explorationKeys,'search_sha256','candidate_id']),designSelect)
  const supplyKind=choice(supply.kinds)
  const supplySource=object({publisher:string(240),locator:string(240),accessed_on:string(10),applicability:string(240),
    url:string(2000)},['publisher','locator','accessed_on','applicability'])
  const supplyProps=schema=>object(Object.fromEntries(Object.keys(supply.units).map(k=>[k,schema])))
  const supplyClass={kind:supplyKind,family:string(60),interface:string(60),material_kind:material.properties.kind,grade:string(240)}
  const supplyRecord=object({id:string(60),...supplyClass,compatible_material_ids:list(string(60),96,1),manufacturer:string(240),model:string(240),
    specification:string(240),properties:supplyProps(positive),source:supplySource},
    ['id','kind','family','interface','manufacturer','model','specification','properties','source'])
  const packs={type:'integer',minimum:1,maximum:1e9}
  const optionalCount={...packs,minimum:0}
  const supplyUnit=choice(['count','m2','m3','kg'])
  const amount={...string(19),description:'Positive decimal string, up to eight fractional places.'}
  const offer=object({id:string(60),record_id:string(60),supplier:string(240),sku:string(240),region:string(240),
    currency:string(3),unit:supplyUnit,pack_quantity:amount,pack_price:amount,min_packs:packs,valid_from:string(10),
    valid_until:string(10),source:supplySource,stock_packs:optionalCount,lead_days:optionalCount},
    ['id','record_id','supplier','sku','region','currency','unit','pack_quantity','pack_price','min_packs','valid_from','valid_until','source'])
  const extensions={records:list(supplyRecord,96),offers:list(offer,256)}
  const market=object({currency:string(3),region:string(240),as_of:string(10),max_lead_days:optionalCount},['currency','region','as_of'])
  const supplyInput={...extensions,catalog_sha256:binding,market}
  cadTool(true,'Inspect G17 materials, standard parts, hardware and caller quotes offline. Return source cards, property units and a full snapshot digest.',
    object({...extensions,kind:supplyKind,query:string(240)}),supplyCatalog)
  cadTool(true,'Replay G17 records and offers. Filter by kind, family and property bounds. Add baseline_id for substitutions or market and demand for pack pricing.',
    object({...supplyInput,...supplyClass,baseline_id:string(60),mating_material_id:string(60),criteria:supplyProps(object({min:nonnegative,max:nonnegative,equal:nonnegative})),
      demand:all({unit:supplyUnit,quantity:amount})},['catalog_sha256','kind','family']),supplySelect)
  const {run_id:runSchema,source_binding_sha256:sourceSchema,...nested}=exploration
  const supplyBinding=mapOf({...string(60),type:['string','null']})
  const bomFields={...supplyInput,
    recipe,bindings:supplyBinding,
    checkpoint:all({component_id:string(32),component_sha256:binding}),
    selection:object({...nested,search_sha256:binding,candidate_id:string(4)},[...explorationKeys,'search_sha256','candidate_id']),
    items:list(all({id:string(60),record_id:string(60),quantity:packs,part_ids:list(string(),128,1)}),150)}
  const archive={run_id:runSchema,source_binding_sha256:sourceSchema}
  cadTool(true,'Build a G17 nominal BOM from an explicit component recipe and material bindings, or replay a G16 selection with bindings. Optional existing component checkpoint for curved volumes, accessories and dated market. No orders or CAD execution.',
    object({...bomFields,...archive},['catalog_sha256']),supplyBom)
  const ops=Object.entries(processes.operations)
  const processProps=(field,schema)=>object(Object.fromEntries(ops.flatMap(([,op])=>(op[field]??[]).map(k=>[k,schema]))))
  const feature=object({id:string(60),part_id:string(),source:string(240),mate_id:string(),span_mm:triplet(positive),
    kind:choice(ops.filter(([,op])=>op.inputs).map(([k])=>k)),values:processProps('inputs',nonnegative)},
    ['id','kind','part_id','source','values'])
  const processPart=all({id:string(60),material_id:string(60),form:choice(Object.keys(processes.preparation)),
    size_mm:triplet(positive),source:string(240)})
  const processStudy={bom:object(bomFields,['catalog_sha256']),bom_sha256:binding,parts:list(processPart,128,1),
    assembly_mm:triplet(positive),features:list(feature,256),bands:mapOf(all({uMin:nonnegative,uMax:nonnegative,
      vMin:nonnegative,vMax:nonnegative})),tolerances_mm:mapOf(positive),precedence:list(list(string(180),2,2),256)}
  const fee={...string(19),description:'Nonnegative decimal string, up to eight fractional places.'}
  const rate=all({currency:string(3),setup_min:fee,minutes_per_unit:fee,rate_per_min:fee,extras_per_unit:fee})
  const capability=object({id:string(60),kind:choice(Object.keys(processes.operations)),machine:string(240),
    tool:string(240),setup:string(240),source:string(240),material_ids:list(string(60),256,1),
    capacity_mm:triplet(positive),minimum_mm:triplet(positive),limits:processProps('limits',list(nonnegative,2,2)),
    error_mm:positive,cutter_mm:positive,rate},['id','kind','machine','tool','setup','source','material_ids','capacity_mm'])
  cadTool(true,'Discover G18 stock forms, operations, feature fields and capacity limits. Offline concept review only.',
    object({}),processCatalog)
  cadTool(true,'Generate G18 part routes and precedence from G17 BOM inputs plus bom_sha256 or explicit parts. Optional features, bands, tolerances and precedence. No CAM.',
    object({...processStudy,...archive}),processPlan)
  cadTool(true,'Replay a G18 study and route digest. Screen sourced machine and tool profiles, diagnose conflicts and estimate one listed product. No execution or release.',
    object({...archive,study:object(processStudy),route_sha256:binding,profiles:list(capability,96),assignments:mapOf(string(60)),
      costing:object({source:string(240),currency:string(3),material_cost:fee,waste_cost:fee},['source','currency','waste_cost'])},
    ['study','route_sha256','profiles']),processCheck)
  const memberPose=all({origin_mm:triplet({type:'number'}),axes:choice(['xyz','xzy','yxz','yzx','zxy','zyx'])})
  const graph={...archive,study:object(processStudy),route_sha256:binding,anchor_part_id:string(),
    placements:mapOf(memberPose),interfaces:list(all({from:string(),to:string(),axis,max_gap_mm:nonnegative,source:string(240)}),120)}
  const graphKeys=['study','route_sha256','anchor_part_id']
  const joint=object({method:choice(['FREE','REST','BOND','WELD','SEW','DOWEL','TENON','SCREW','HINGE','SLIDE']),
    source:string(240),count:decision.properties.count,item_id:string(60),entry_part_id:string(),row_axis:axis,
    pitch_mm:mm,depth_from_mm:mm,depth_to_mm:mm,embed_from_mm:mm,embed_to_mm:mm,min_embed_mm:mm,
    min_axial_clearance_mm:mm,min_edge_web_mm:mm,min_bottom_web_mm:mm,min_between_holes_mm:mm,
    width_mm:mm,height_mm:mm,depth_mm:mm,axis,travel:positive,travel_limit_mm:positive},['method','source'])
  const connections={...graph,model_sha256:binding,decisions:mapOf(nullable(joint))}
  const connectionKeys=[...graphKeys,'model_sha256','decisions']
  const access=all({id:string(100),checkpoint:string(120),part_id:string(),face_axis:axis,
    face_side:choice(['min','max']),target_mm:vector,envelope_size_mm:vector,approach_mm:scalar})
  const staged=all({source:string(240),initial_translations_mm:mapOf(vector),workspace_mm:assembly.properties.workspace_mm,
    route_policy:assembly.properties.route_policy,max_search_checks:assembly.properties.max_search_checks,
    precedence:list(all({before:string(),after:string()}),105),tool_access:list(access,32),
    fixtures:list(all({id:string(100),origin_mm:vector,size_mm:vector}),16)})
  cadTool(true,'Replay G18 study and route digest. Derive G19 contact faces, separated interfaces and hardware options. Supply placements only for independent parts.',
    object(graph,graphKeys),assemblyModel)
  cadTool(true,'Repeat the G19 model inputs with model_sha256 and one decision per contact. Check connections, coverage, hardware inventory and nominal layouts.',
    object(connections,connectionKeys),assemblyDesign)
  cadTool(true,'Repeat G19 design inputs with design_sha256 and a staged scenario. Search placement orders, continuous translations, fixtures and listed tools. Return an illustrated guide for review.',
    object({...connections,design_sha256:binding,scenario:staged},[...connectionKeys,'design_sha256','scenario']),assemblyCheck)
  const staticModel={...connections,design_sha256:binding}
  const staticKeys=[...connectionKeys,'design_sha256']
  const sectionProperties=object(Object.fromEntries(['elastic_modulus_MPa','shear_modulus_MPa',
    'shear_correction_factor','allowable_bending_MPa','allowable_shear_MPa','max_deflection_mm',
    'min_span_to_thickness','max_deflection_to_span','allowable_compression_MPa','allowable_tension_MPa',
    'elastic_compression_limit_MPa','elastic_tension_limit_MPa','effective_length_x_mm','effective_length_y_mm',
    'buckling_safety_factor','max_abs_axial_change_mm'].map(k=>[k,scalar])))
  const staticPoint={id:string(120),part_id:string(),point_mm:vector}
  const transfer=object({source:string(240),points_mm:list(vector,64,1),capacity:nullable(object({
    tension_allowable_N:scalar,compression_allowable_N:scalar,shear_allowable_N:scalar},['compression_allowable_N']))},
    ['source','capacity'])
  const statics=all({source:string(240),gravity_m_s2:scalar,min_tipping_margin_mm:scalar,
    members:mapOf(nullable(all({kind:choice(['RIGID','BEAM_X','COLUMN_Z']),source:string(240),
      density_kg_m3:string(38),properties:nullable(sectionProperties)}))),
    hardware:mapOf(nullable(all({part_id:string(),point_mm:vector,source:string(240),unit_mass_kg:string(38)}))),
    transfers:mapOf(nullable(transfer)),
    supports:list(all({...staticPoint,source:string(240),friction_coefficient:scalar,normal_allowable_N:scalar}),32,3),
    load_cases:list(all({id:string(120),source:string(240),point_loads:list(all({...staticPoint,force_N:vector}),16),
      uniform_vertical_load_N:mapOf(scalar),reactions}),8,1)})
  const staticCheck={...staticModel,mechanics_sha256:binding,scenario:statics}
  const caseKeys=[...staticKeys,'mechanics_sha256','scenario']
  cadTool(true,'Replay a pinned G19 design. Inspect G17 density, hardware, contact directions and fixed force points for static screening.',
    object(staticModel,staticKeys),mechanicsModel)
  cadTool(true,'Rebuild the G20 model. Check sourced self-weight, load cases, tipping, reaction balance, transfers, beams and columns. No physical rating.',
    object(staticCheck,caseKeys),mechanicsCheck)
  cadTool(true,'Replay a pinned G20 check. Evaluate up to 32 support combinations with unchanged vertical loads and limits. Review only.',
    object({...staticCheck,check_sha256:binding,search:all({source:string(240),positions_mm:mapOf(list(vector,32,1))})},
      [...caseKeys,'check_sha256','search']),mechanicsFeedback)
  const temperature=all({axis,source:string(240),low_face_C:scalar,high_face_C:scalar,reference_C:scalar,
    conductivity_W_mK:scalar,expansion_per_K:scalar})
  const analysis=all({part_id:string(),case_id:string(120),source:string(240),poisson_ratio:scalar,
    divisions:triplet({type:'integer',minimum:1,maximum:128}),thermal:nullable(temperature),
    isolated:nullable(all({elastic_modulus_MPa:scalar,face_force_N:vector,source:string(240)})),
    limits:all({max_displacement_mm:scalar,max_von_mises_MPa:scalar,max_strain:scalar,
      max_mesh_displacement_change:scalar,max_mesh_stress_change:scalar,max_reference_error:scalar})})
  const solidModel={...staticCheck,check_sha256:binding,analysis}
  const solidKeys=[...caseKeys,'check_sha256','analysis']
  const solveArgs={...solidModel,simulation_sha256:binding}
  cadTool(true,'Replay G20. Map a uniform beam, axial column or isolated clamped box to two structured brick meshes. Check model assumptions.',
    object(solidModel,solidKeys),simulationModel)
  cadTool(true,'Solve a pinned G21 member on both grids. Inspect displacement, stress, strain, temperature, equilibrium and G20 comparisons.',
    object(solveArgs,[...solidKeys,'simulation_sha256']),simulationSolve)
  cadTool(true,'Recompute the G21 beam and screen a bounded list of thickness changes under fixed span, external demand and limits. Proposals only.',
    object({...solveArgs,solution_sha256:binding,alternatives:all({source:string(240),thickness_mm:list(scalar,6,1)})},
      [...solidKeys,'simulation_sha256','solution_sha256','alternatives']),simulationOptimize)
  const coords=triplet({type:'number'})
  const planes=all({x:list({type:'number'},64),y:list({type:'number'},64),z:list({type:'number'},64)})
  const gridInput={source:string(240),step_base64:string(1400000),step_sha256:binding,
    checkpoint:all({component_id:string(32),component_sha256:binding}),
    grid:all({pitch_mm:coords,planes_mm:planes,max_gap_mm:nonnegative,max_volume_error:nonnegative,
      max_sample_disagreement:nonnegative})}
  const linkLaw=object({source:string(240),method:choice(['CONTACT','BOND','FREE','SCREW','DOWEL']),
    normal_stiffness:positive,tangential_stiffness:positive,normal_limit:positive,shear_limit:positive,
    max_penetration_mm:nonnegative,friction:nonnegative,points_mm:list(coords,32,1)},['source','method'])
  const temperatureProfile=all({axis,low_face_C:{type:'number'},high_face_C:{type:'number'},
    reference_C:{type:'number'},expansion_per_K:{type:'number'}})
  const solidMaterial=object({source:string(240),elastic_modulus_MPa:positive,poisson_ratio:{type:'number'},
    density_kg_m3:positive,max_von_mises_MPa:positive,thermal:temperatureProfile},
    ['source','elastic_modulus_MPa','poisson_ratio','density_kg_m3','max_von_mises_MPa'])
  const contactInputs={...gridInput,mesh_sha256:binding,scenario:all({source:string(240),
    materials:mapOf(solidMaterial),interfaces:mapOf(linkLaw),gravity_m_s2:nonnegative,
    forces_N:mapOf(coords),prescribed_mm:mapOf(coords),max_displacement_mm:positive})}
  const contactKeys=['source','grid','mesh_sha256','scenario']
  cadTool(true,'Classify bounded millimetre STEP solids on a shared grid. Supply a component checkpoint or STEP base64 with SHA256. Inspect body IDs, errors and potential interfaces.',
    object(gridInput,['source','grid']),contactMesh)
  cadTool(true,'Replay STEP and solve the coupled assembly with declared materials, supports, force resultants, compliant connections and contact laws.',
    object(contactInputs,contactKeys),contactSolve)
  cadTool(true,'Repeat the pinned contact solution and add grid planes. Compare displacement, stress and interface forces at identical loads.',
    object({...contactInputs,solution_sha256:binding,refinement:all({source:string(240),planes_mm:planes,max_change:nonnegative})},
      [...contactKeys,'solution_sha256','refinement']),contactRefine)
  const modalInputs={...contactInputs,solution_sha256:binding,mode_count:{type:'integer',minimum:1,maximum:12}}
  const modalKeys=[...contactKeys,'solution_sha256','mode_count']
  const fatigueCurve=all({source:string(240),axis,mean_range_MPa:list({type:'number'},2,2),sn:list(list(positive,2,2),32,2)})
  const excitation=all({source:string(240),forces_N:mapOf(coords),damping_ratio:positive,
    spectrum:list(all({frequency_Hz:positive,cycles:{type:'integer',minimum:1,maximum:1e12}}),48),
    pulse:nullable(all({duration_s:positive,end_s:positive,intervals:{type:'integer',minimum:16,maximum:512}})),
    fatigue:mapOf(nullable(fatigueCurve)),max_damage:positive,max_acceleration_m_s2:positive,min_frequency_Hz:nonnegative})
  const responseInputs={...modalInputs,modes_sha256:binding,excitation}
  const responseKeys=[...modalKeys,'modes_sha256','excitation']
  const dynamicVariant=all({id:string(40),source:string(240),damping_ratio:positive,
    stiffness:mapOf(all({normal_stiffness:positive,tangential_stiffness:positive}))})
  cadTool(true,'Replay a pinned G22 static solution for restrained solids with bonded interfaces. Inspect natural frequencies, mode shapes and effective masses.',
    object(modalInputs,modalKeys),dynamicsModes)
  cadTool(true,'Repeat the modal study with declared damping, harmonic blocks, optional half-sine pulse and sourced uniaxial fatigue curves or explicit nulls.',
    object(responseInputs,responseKeys),dynamicsResponse)
  cadTool(true,'Replay the pinned dynamic response. Compare declared damping and bond stiffness variants under identical loads and limits. No changes applied.',
    object({...responseInputs,response_sha256:binding,alternatives:list(dynamicVariant,3,1)},
      [...responseKeys,'response_sha256','alternatives']),dynamicsCompare)
  const criteria=all({source:string(240),max_rounds:{type:'integer',minimum:2,maximum:3},
    planes_per_round:{type:'integer',minimum:1,maximum:3},max_change:positive,min_similarity:positive})
  const verification={...responseInputs,response_sha256:binding,criteria}
  const verifyKeys=[...contactKeys,'solution_sha256','criteria']
  const uncertaintyCase=all({id:string(40),source:string(240),
    materials:mapOf(all({elastic_modulus_factor:positive,density_factor:positive})),
    interfaces:mapOf(all({normal_factor:positive,tangential_factor:positive})),
    static_force_factor:positive,dynamic_force_factor:positive})
  cadTool(true,'Replay G22 static, G23 modal or G23 response inputs with their solution and optional dynamic digests. Inspect mesh priorities before refinement.',
    object(verification,verifyKeys),verificationPlan)
  cadTool(true,'Repeat the verification plan with plan_sha256. Refine STEP grid planes and check successive changes, mode correspondence and coverage.',
    object({...verification,plan_sha256:binding},[...verifyKeys,'plan_sha256']),verificationRefine)
  cadTool(true,'Replay verified refinement with both plan_sha256 and refinement_sha256. Recompute sourced perturbations on the final grid and inspect review actions.',
    object({...verification,plan_sha256:binding,refinement_sha256:binding,cases:list(uncertaintyCase,4,1)},
      [...verifyKeys,'plan_sha256','refinement_sha256','cases']),verificationAssess)
  const engineeringVariable=object({target:string(40),field:choice(['size_x_mm','size_y_mm','size_z_mm',
    'shift_x_mm','shift_y_mm','shift_z_mm','material','bond']),values:list({type:'number'},7,1),
    materials:list(all({material:solidMaterial,cost_per_kg:nonnegative,fatigue:nullable(fatigueCurve)}),7,1),
    bonds:list(all({source:string(240),normal_stiffness:positive,tangential_stiffness:positive,
      cost_per_mm2:nonnegative}),7,1)},['target','field'])
  const engineeringSpace=all({source:string(240),currency:string(3),cost_per_kg:mapOf(nonnegative),
    cost_per_mm2:mapOf(nonnegative),variables:list(engineeringVariable,3,1),
    bounds:list(object({metric:string(48),min:{type:'number'},max:{type:'number'}},['metric']),16),
    objectives:list(all({metric:string(48),direction:choice(['min','max'])}),8,1)})
  const engineering={...verification,cases:list(uncertaintyCase,4,1),space:engineeringSpace,case_sha256:binding}
  const engineeringKeys=[...verifyKeys,'cases','space']
  cadTool(true,'Replay a pinned G22 or G23 study. Inspect critical cells, CAD variables, objectives and sensitivity cases for a bounded rectangular assembly search.',
    object(engineering,engineeringKeys),engineeringPlan)
  cadTool(true,'Repeat the engineering plan with engineering_sha256. Generate temporary STEP alternatives, recheck G24 grids and perturbations, and rank eligible Pareto designs.',
    object({...engineering,engineering_sha256:binding},[...engineeringKeys,'engineering_sha256']),engineeringSearch)
  cadTool(false,'Replay a reviewed search. Return the selected Pareto STEP and evidence. Only remember=true captures a local G13 summary.',
    object({...engineering,engineering_sha256:binding,reviewed_search_sha256:binding,candidate_id:string(16),
      remember:{type:'boolean'}},[...engineeringKeys,'engineering_sha256','reviewed_search_sha256','candidate_id']),engineeringSelect)
  const strategy={...project,...needs,requirements_sha256:binding,rationale:string(240),
    sample_limits:{type:'boolean'},variables:search.properties.variables,refinements:search.properties.refinements}
  const strategyKeys=[...requestKeys,'requirements_sha256']
  cadTool(true,'Normalize sourced goals, hard bounds, fixed values and ordered objectives. Check serial spans, conflicts, unresolved needs and optional changes. Read only.',
    object({...needs,run_id:runIdSchema,source_binding_sha256:binding,previous:needs.requirements},requestKeys),designRequirements)
  cadTool(true,'Replay G15 requirements. Map confirmed metrics to a G11 design and proposed G12 variables. Review gaps and the strategy digest before comparison.',
    object(strategy,strategyKeys),designStrategy)
  cadTool(true,'Repeat the G15 strategy inputs and digest. Recompute nominal alternatives, hard checks, ordered ranking and Pareto tradeoffs. No CAD or approval.',
    object({...strategy,strategy_sha256:binding,selection:all({comparison_sha256:binding,candidate_id:string(4)})},
      [...strategyKeys,'strategy_sha256']),designCompare)
  const selection=all({search_sha256:binding,candidate_id:string(4)})
  cadTool(true,'Get engineering rules with no inputs. Supply a G11 target for related local design experience. Match by structure or local foam interface. Historical evidence only.',
    object({...project,case_sha256:binding,limit:{type:'integer',minimum:1,maximum:24}}),designKnowledge)
  cadTool(false,'Replay a pinned G12 search and save a local case summary. Supply the original search inputs and search_sha256. Optional complete resume is verified without CAD execution.',
    object({...project,search,selection,search_sha256:binding,resume:checkpoint},['target_id','search','search_sha256']),designRemember)
  cadTool(true,'Test a local case against a new G12 target and its own allowed choices, bounds and priorities. Recompute nominal checks. No writes or CAD.',
    object({...project,search,case_sha256:binding},['target_id','search','case_sha256']),designReuse)
  cadTool(true,'Diagnose a G11 proposal. Add a G12 search to obtain a bounded correction, change-by-change rollback checks and a review digest. No CAD or writes.',
    object({...project,search,selection},['target_id']),designFeedback)
  cadTool(false,'Repeat the original diagnosis inputs with the reviewed feedback digest. Generate and recheck only that corrected concept. Optional corrected checkpoint and explicit local case capture.',
    object({...project,search,selection,reviewed_feedback_sha256:binding,resume:checkpoint,remember:{type:'boolean'}},
      ['target_id','search','reviewed_feedback_sha256']),designCorrect)
  cadTool(true,'Omit search for adjustable G11 inputs. Supply search for a finite grid including the baseline. Vary only listed design inputs, enforce hard bounds and cover limits, then rank by ordered objectives. Return a review handoff without running CAD.',
    object({...project,search,selection},['target_id']),designOptimize)
  cadTool(true,'Infer alternative structures from subjects or briefs. Select target_id and add explicit members or a component recipe. Preflight optional study and design without writing CAD.',
    object(project),designPlan)
  cadTool(false,'Repeat reviewed design inputs with reviewed_plan_sha256 to run and check local CAD candidates. Optionally stop after one stage or resume with receipt pairs. No production release.',
    object({...project,reviewed_plan_sha256:binding,stop_after:choice(['structure','component','surface','topology']),
      resume:checkpoint},['target_id','reviewed_plan_sha256']),designRun)
  expose('structure_draft',
    'Draft a rectangular concept. Supply layout custom and an explicit member definition. A run requires one subject, host and current guide binding. No CAD or revision.',
    object(proposal,['layout','definition']))
  expose('product_analysis',
    'Review one or more products using observed components. Supply parts, links and verbatim labels. VISIBLE requires host.inspect_image=true, run_id and the current guide binding. Use USER_REPORTED for actual user statements. Returns evidence gaps and candidate structures only.',
    object({host,run_id:runIdSchema,
      source_binding_sha256:binding,
      subjects:list(subject,16,1)},['subjects']))
}
