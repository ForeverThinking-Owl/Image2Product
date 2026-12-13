// Industrial plugin tool definitions; no host-specific runtime and no legacy tool dependencies.
import { listIndustrialCapabilities } from './capabilities.js'
import { executePreferredAlgorithm } from './math/native-execution.js'
import { runMath } from './python-domain.js'
import { inspectHardwareProfile, checkHardwareFit } from './connections/hardware/profiles.js'
import { registerDiscovery } from './product/discovery.js'
import { openProductStore } from './product/store.js'
import { furnitureProfile, furnitureProfileIds } from './product/profiles.js'
import { parameterForm } from './product/parameter-form.js'
import { probeProvider, executeProvider, providerResult, importExternalArtifact } from './gateway/index.js'
import { recordIterationFeedback } from './workflow/feedback.js'
import { qualityControl } from './workflow/quality-control.js'
import { iterationKinds, iterationStages } from './workflow/iteration-policy.js'
import { refreshConnection, saveConnectionSnapshot } from './connections/refresh.js'
import { projectHistory } from './workflow/journal.js'
import { readJson } from '../paths.js'
const pivotRange=(description,minimum=0.000001)=>({
  type:'array',minItems:2,maxItems:2,items:{type:'number',minimum,maximum:100000},description
})
const pivotSpec={
  type:'object',additionalProperties:false,
  description:'Rotating shelf only. One unflanged sleeve per arm. Closed [min,max] ranges in mm. Supply source-backed limits or omit the entire candidate for a missing-data report.',
  required:['type','candidate_id','source','shaft_od_mm','finished_bore_mm','sleeve_od_mm','installed_id_mm','sleeve_length_mm',
    'panel_thickness_mm','running_clearance_mm','housing_clearance_mm','min_wall_mm'],
  properties:{
    type:{type:'string',enum:['UNFLANGED_SLEEVE']},candidate_id:{type:'string',minLength:1,maxLength:120},
    source:{type:'object',additionalProperties:false,required:['locator','applicability'],
      properties:{locator:{type:'string',minLength:1,maxLength:500},applicability:{type:'string',minLength:1,maxLength:500}}},
    shaft_od_mm:pivotRange('Shaft OD including its nominal diameter.'),
    finished_bore_mm:pivotRange('Finished board bore including its nominal diameter.'),
    sleeve_od_mm:pivotRange('Free sleeve outside diameter.'),
    installed_id_mm:pivotRange('Installed sleeve inside diameter.'),
    sleeve_length_mm:pivotRange('Sleeve length from the lower arm face.'),
    panel_thickness_mm:pivotRange('Finished thickness including nominal thickness.'),
    running_clearance_mm:pivotRange('Acceptable installed ID minus shaft OD.'),
    housing_clearance_mm:pivotRange('Acceptable finished bore minus free sleeve OD. Signed diametral gap.',-100000),
    min_wall_mm:{type:'number',minimum:0.000001,maximum:100000}
  }
}
const stackDimensions=['shaft_length_mm','lower_cap_mm','upper_cap_mm','lower_washer_mm','thrust_washer_mm',
  'upper_washer_mm','washer_od_mm','washer_id_mm']
const stackSpec={
  type:'object',additionalProperties:false,
  description:'Optional rotating shelf proposal. Requires pivot_spec. Each dimension uses [minimum, nominal, maximum] in mm. Supply sources and explicit end play limits.',
  required:['type','candidate_id','source',...stackDimensions,'end_play_mm','min_land_mm'],
  properties:{
    type:{type:'string',enum:['THREE_THRUST_WASHERS']},
    candidate_id:pivotSpec.properties.candidate_id,source:pivotSpec.properties.source,
    ...Object.fromEntries(stackDimensions.map(key=>[key,{type:'array',minItems:3,maxItems:3,
      items:{type:'number',minimum:0.000001,maximum:100000}}])),
    end_play_mm:pivotRange('Permitted positive axial play [minimum, maximum].'),
    min_land_mm:{type:'number',minimum:0.000001,maximum:100000,description:'Minimum supported radial bearing width.'}
  }
}
const joinerySizes=['dowel_diameter_mm','dowel_length_mm','hole_diameter_mm','face_depth_mm','edge_depth_mm','face_embed_mm']
const jointDimensions=[...joinerySizes,'min_cover_mm','min_web_mm','min_end_clearance_mm']
const jointRows=['arm_stations_mm','sector_stations_mm','back_stations_mm']
const shelfJoinerySpec={
  type:'object',additionalProperties:false,
  description:'Rotating shelf only. Staggered pairs of dowels, distances in mm. Optional limits must cover all six sizes.',
  required:['type','candidate_id','source',...jointDimensions,...jointRows],
  properties:{
    type:{type:'string',enum:['PAIRED_BLIND_DOWELS']},
    candidate_id:pivotSpec.properties.candidate_id,source:pivotSpec.properties.source,
    ...Object.fromEntries(jointDimensions.map(key=>[key,{type:'number',minimum:0.000001,maximum:100000}])),
    ...Object.fromEntries(jointRows.map(key=>[key,pivotRange(key==='back_stations_mm'?
      'Increasing U stations from the divider datum.':'Increasing V stations from the rear edge.')])),
    limits:{type:'object',additionalProperties:false,required:joinerySizes,
      properties:Object.fromEntries(joinerySizes.map(key=>[key,pivotRange('Closed [minimum, maximum] including nominal.')]))}
  }
}
const grainAxes=(...axes)=>({type:'string',enum:[...axes,'NONE']})
const shelfSize={type:'number',minimum:0.000001,maximum:100000}
const shelfAllowance={...shelfSize,minimum:0}
const shelfStockSpec={
  type:'object',additionalProperties:false,
  description:'One sheet format for the shelf. Use furniture.rotating_shelf_materials for IDs. Grain follows sheet length. Use NONE on plain sheets.',
  required:['material_id','source','band_mm','trim_mm','band_trim_mm','grain'],
  properties:{
    material_id:{type:'string',minLength:1,maxLength:120},source:pivotSpec.properties.source,
    band_mm:{...shelfSize,description:'Installed edge build including glue in mm.'},
    trim_mm:{...shelfAllowance,description:'Allowance at each blank edge in mm.'},
    band_trim_mm:{...shelfAllowance,description:'Allowance at each band end in mm.'},
    grain:{type:'object',additionalProperties:false,required:['arm','sector','divider','back'],
      properties:{arm:grainAxes('U','V'),sector:grainAxes('U','V'),divider:grainAxes('V','Z'),back:grainAxes('U','Z')}}
  }
}
const hubLimits=['shaft_od_mm','seat_id_mm','sleeve_id_mm','sleeve_length_mm']
const hubSizes=[...hubLimits,'body_od_mm','body_length_mm','flange_od_mm','flange_mm','panel_bore_mm',
  'pocket_od_mm','pocket_depth_mm','pcd_mm','screw_od_mm','screw_length_mm','core_od_mm','head_od_mm',
  'clearance_od_mm','countersink_od_mm','pilot_od_mm','pilot_depth_mm','washer_id_mm','washer_od_mm',
  'min_wall_mm','min_web_mm','min_cover_mm','min_land_mm']
const shelfHubSpec={
  type:'object',additionalProperties:false,
  description:'Separate steel seat redesign in mm. Sleeve ID is installed. Body length includes flange. Pilot depth starts at pocket floor. A new confirmed revision is required before adoption.',
  required:['type','candidate_id','source',...hubSizes,'limits'],
  properties:{
    type:{type:'string',enum:['STEEL_FLANGED_HUB']},
    candidate_id:pivotSpec.properties.candidate_id,source:pivotSpec.properties.source,
    ...Object.fromEntries(hubSizes.map(key=>[key,shelfSize])),
    limits:{type:'object',additionalProperties:false,required:hubLimits,
      properties:Object.fromEntries(hubLimits.map(key=>[key,pivotRange('Closed [minimum, maximum] including nominal.')]))}
  }
}
const TEXT = value => [{ type:'text', text:value }]

export function registerIndustrialTools({register,resolveEnv,config}) {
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
  })

  // ---------------------------------------------------------- deterministic math and hardware
  const industrialOutput = { schema: { type:'object', additionalProperties:true, properties:{ok:{type:'boolean'}} }, render:(_args,value)=>TEXT(JSON.stringify(value,null,2)) }
  register({
    name:'i2p_algorithms',
    description:'List deterministic algorithms and separately classified mathematical knowledge, assumptions, versions and display precision. Optional knowledge_kind filters knowledge entries, not executable algorithms. No web research or code generation.',
    parameters:{type:'object',additionalProperties:false,properties:{group:{type:'string'},knowledge_kind:{type:'string',enum:["theorem","mathematical_formula","mathematical_constant","exact_conversion","empirical_formula","engineering_model","numerical_algorithm","heuristic","numerical_tolerance"]}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args,exec){
      try{return await runMath('algorithms',args,{configured:config.pythonPath,signal:exec?.signal})}
      catch(e){return {ok:false,error:String(e.message||e)}}
    },
  })
  register({
    name:'i2p_calculate',
    description:'Execute exactly one registered math algorithm with explicit inputs. Never invent a formula or execute arbitrary code. Results are calculations/drafts, not production release.',
    parameters:{type:'object',additionalProperties:false,required:['algorithm_id','inputs'],properties:{run_id:{type:'string',description:'Project id for calculation trace; omit only for standalone calculations'},algorithm_id:{type:'string'},inputs:{type:'object',additionalProperties:true}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args,exec){return executePreferredAlgorithm(args.algorithm_id,args.inputs,{configured:config.pythonPath,signal:exec?.signal})},
  })
  register({
    name:'i2p_hardware_catalog',
    description:'List hardware profile classes and connector status. No live device probe, remote control or automatic machine commands.',
    parameters:{type:'object',additionalProperties:false,properties:{}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(){return {ok:true,...await readJson(new URL('./connections/hardware/catalog.json',import.meta.url))}},
  })
  register({
    name:'i2p_hardware_check',
    description:'Validate an explicit sourced hardware profile, optionally check printer, panel-saw, CNC-router, edge-bander or drilling-machine fit against declared limits. No machine control or claims of connectivity.',
    parameters:{type:'object',additionalProperties:false,required:['profile'],properties:{run_id:{type:'string'},profile:{type:'object',additionalProperties:true},job:{type:'object',additionalProperties:true}}},
    output:industrialOutput,isConcurrencySafe:()=>true,
    async execute(args,exec){try{return args.job===undefined?inspectHardwareProfile(args.profile):await checkHardwareFit({profile:args.profile,job:args.job},{configured:config.pythonPath,signal:exec?.signal})}catch(e){return {ok:false,error:String(e.message||e)}}},
  })

  // ---------------------------------------------------------- first industrial workflow
  async function productStore(args,exec){return openProductStore({...await resolveEnv(exec),runId:args.run_id,pythonPath:config.pythonPath,signal:exec?.signal})}
  const runIdSchema={type:'string',description:'Existing run id'};
  const proposalEntry={type:'object',additionalProperties:false,required:['value','reason'],properties:{value:{type:'number'},reason:{type:'string',description:'Design rationale, not measured evidence'}}};
  const sourceEntry={type:'object',additionalProperties:false,required:['value','unit','kind','url','title','publisher','locator','accessed_on','applicability'],properties:{value:{type:'number'},unit:{type:'string',enum:['mm','count']},kind:{type:'string',enum:['EXACT_MODEL_SPEC','REFERENCE_PRODUCT_SPEC','MATERIAL_OR_COMPONENT_SPEC','ENGINEERING_REFERENCE']},url:{type:'string'},title:{type:'string'},publisher:{type:'string'},locator:{type:'string'},accessed_on:{type:'string'},applicability:{type:'string',description:'Exact model/variant match evidence or limitations for a design reference; not measured data'}}};
  const profileSchema={type:'string',enum:[...furnitureProfileIds],description:'Omit for the original open cabinet. Changing profile requires a new run.'};
  const furnitureFields=furnitureProfileIds.flatMap(id=>furnitureProfile(id).fields);
  const motionIntent={type:'string',minLength:1,maxLength:1000,description:'Explicit user statement of desired motion, not inferred from a still.'};
  const motionMedia={type:'array',maxItems:32,description:'Optional run-local work/external files. One MP4 or timestamped image frames.',
    items:{type:'object',additionalProperties:false,required:['kind','filename','sha256'],properties:{
      kind:{type:'string',enum:['VIDEO','FRAME']},filename:{type:'string'},sha256:{type:'string'},time_s:{type:'number',minimum:0}
    }}};
  const shelfObservation={
    origin:{type:'string',enum:['HOST_MODEL','USER']},motion_intent:motionIntent,
    two_wings:{type:'boolean'},common_vertical_axis:{type:'boolean'},staggered_levels:{type:'boolean'},
    opening_count:{type:'integer'},limitations:{type:'array',maxItems:32,items:{type:'string'}},
    poses:{type:'array',maxItems:32,items:{type:'object',additionalProperties:false,required:['time_s','pose'],
      properties:{time_s:{type:'number',minimum:0},pose:{type:'string',enum:['INNER','STRAIGHT','OUTER']}}}}
  };
  const furnitureParameterSources={type:'object',additionalProperties:false,properties:Object.fromEntries(furnitureFields.map(([id])=>[id,sourceEntry]))};
  const furnitureDesignProposals={type:'object',additionalProperties:false,properties:Object.fromEntries(furnitureFields.map(([id])=>[id,proposalEntry]))};
  const materialText={type:'string',maxLength:240};
  const materialCode={type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$'};
  const materialQuantity={type:'string',description:'Positive decimal string, at most 8 fractional digits; count must be integral.'};
  const categoryNames=['hardware','edge_band','finish','consumable','other'];
  const categoryReview={type:'object',additionalProperties:false,required:['state','note'],properties:{state:{type:'string',enum:['DECLARED','NONE','UNRESOLVED']},note:{type:'string',maxLength:500}}};
  const panelMaterial={type:['object','null'],additionalProperties:false,required:['code','grade','specification','source','thickness_mm'],properties:{code:materialCode,grade:materialText,specification:materialText,source:materialText,thickness_mm:materialQuantity}};
  const materialPlanSchema={type:['object','null'],description:'Reviewed inventory declaration, not engineering completeness. Null removes a previous plan; unknown panel material is null.',additionalProperties:false,required:['panels','categories','items'],properties:{
    panels:{type:'object',description:'Exactly one key per nominal Product IR part ID.',additionalProperties:panelMaterial},
    categories:{type:'object',additionalProperties:false,required:categoryNames,properties:Object.fromEntries(categoryNames.map(k=>[k,categoryReview]))},
    items:{type:'array',maxItems:150,items:{type:'object',additionalProperties:false,required:['id','category','code','description','specification','source','quantity','unit','part_ids'],properties:{id:materialCode,category:{type:'string',enum:categoryNames},code:materialCode,description:materialText,specification:materialText,source:materialText,quantity:materialQuantity,unit:{type:'string',enum:['count','m','m2','m3','kg','L']},part_ids:{type:'array',minItems:1,maxItems:55,items:{type:'string'}}}}}
  }};
  const jointMm={type:'string',description:'Positive reviewed decimal millimetres, no assumed vendor value'};
  const specMmKeys=['diameter_mm','length_mm','min_embed_mm','min_axial_clearance_mm','min_edge_web_mm','min_bottom_web_mm','min_between_holes_mm'];
  const rowMmKeys=['pitch_mm','depth_from_mm','depth_to_mm','embed_from_mm','embed_to_mm'];
  const connectorSpec={type:'object',additionalProperties:false,required:['kind','source_locator','applicability','compatible_material_codes',...specMmKeys],properties:{
    kind:{type:'string',enum:['CYLINDRICAL_DOWEL']},source_locator:materialText,applicability:materialText,compatible_material_codes:{type:'array',minItems:1,maxItems:55,items:materialCode},...Object.fromEntries(specMmKeys.map(k=>[k,jointMm]))
  }};
  const jointContact={type:'object',additionalProperties:false,required:['from','to','state','note'],properties:{
    from:{type:'string'},to:{type:'string'},state:{type:'string',enum:['DOWEL_ROW','NO_CONNECTOR','UNRESOLVED']},note:{type:'string',maxLength:500},
    hardware_item_id:materialCode,row_axis:{type:'string',enum:['x','y','z']},count:{type:'integer',minimum:1,maximum:16},...Object.fromEntries(rowMmKeys.map(k=>[k,jointMm]))
  }};
  const joineryPlanSchema={type:['object','null'],additionalProperties:false,description:'One explicit decision per ordered nominal contact, with source-bound straight dowel specifications. Python validates all conditional fields and geometry. Null explicitly removes a previous plan.',required:['connector_specs','contacts'],properties:{connector_specs:{type:'object',additionalProperties:connectorSpec},contacts:{type:'array',maxItems:160,items:jointContact}}};
  const fitInterval={type:'object',additionalProperties:false,required:['lower_mm','upper_mm'],properties:{lower_mm:{type:'string'},upper_mm:{type:'string'}}};
  const fitBands=['pin_diameter','pin_length','from_bore_diameter','to_bore_diameter','from_depth','to_depth','from_embed','from_stock_span','to_stock_span','face_gap','from_clearance_limits','to_clearance_limits'];
  const sizeInspectionSchema={type:['object','null'],additionalProperties:false,required:['source_locator','applicability','from_position_modifier','to_position_modifier','min_span_fraction','max_from_axis_offset_mm'],properties:{source_locator:materialText,applicability:materialText,from_position_modifier:{type:'string',enum:['RFS','MMC','LMC']},to_position_modifier:{type:'string',enum:['RFS','MMC','LMC']},min_span_fraction:{type:'string'},max_from_axis_offset_mm:{type:'string'}}};
  const fitSpec={type:['object','null'],additionalProperties:false,required:['source_locator','applicability','datum','max_relative_axis_offset_mm','max_face_gap_mm',...fitBands],properties:{
    source_locator:materialText,applicability:materialText,datum:{type:'string',enum:['PARALLEL_AXES_PIN_CENTERED_FROM']},max_relative_axis_offset_mm:{type:'string'},max_face_gap_mm:{type:'string'},...Object.fromEntries(fitBands.map(k=>[k,fitInterval])),size_inspection:sizeInspectionSchema
  }};
  const tolerancePlanSchema={type:['object','null'],additionalProperties:false,description:'One declared tolerance decision per ordered DOWEL_ROW; spec null means unresolved. Signed decimal mm bounds and explicit common datum. Null plan removes prior declaration. Conditional worst-case geometry. Optional size_inspection declares separate actual-size inspection requirements; no measured approval.',required:['contacts'],properties:{contacts:{type:'array',maxItems:160,items:{type:'object',additionalProperties:false,required:['from','to','spec'],properties:{from:{type:'string'},to:{type:'string'},spec:fitSpec}}}}};
  const zoneSchema={type:['object','null'],additionalProperties:false,required:['position_diameter_mm','orientation_diameter_mm'],properties:{position_diameter_mm:{type:'string'},orientation_diameter_mm:{type:'string'}}};
  const gdtPartSchema={type:['object','null'],additionalProperties:false,required:['datum','source_locator','applicability','groups'],properties:{datum:{type:'string',enum:['PANEL_LOCAL_MIN_CORNER_ABC']},source_locator:materialText,applicability:materialText,groups:{type:'object',additionalProperties:zoneSchema}}};
  const gdtPlanSchema={type:['object','null'],additionalProperties:false,description:'One reviewed declaration per drilled nominal part; fixed A=n_min, B=u_min, C=v_min; every entry-face group has explicit position/orientation cylinder diameter or null. No measurement approval. Null removes prior plan.',required:['parts'],properties:{parts:{type:'object',additionalProperties:gdtPartSchema}}};
  const surfaceFaceNames=['u_min','u_max','v_min','v_max','n_min','n_max'];
  const surfaceFaceSchema={type:['object','null'],additionalProperties:false,required:['flatness_limit_mm','orientation_limit_mm'],properties:{flatness_limit_mm:{type:'string'},orientation_limit_mm:{type:['string','null']}}};
  const surfacePartSchema={type:['object','null'],additionalProperties:false,required:['datum_method','source_locator','applicability','min_span_fraction','faces'],properties:{datum_method:{type:'string',enum:['ORDERED_LS_PANEL_ABC']},source_locator:materialText,applicability:materialText,min_span_fraction:{type:'string'},faces:{type:'object',additionalProperties:false,required:surfaceFaceNames,properties:Object.fromEntries(surfaceFaceNames.map(k=>[k,surfaceFaceSchema]))}}};
  const surfacePlanSchema={type:['object','null'],additionalProperties:false,description:'Reviewed source-bound sampled face limits and ordered A/B/C fitted datum. All nominal parts explicit; null part or face is unresolved; primary n_min has no self-orientation limit. No measurement acceptance.',required:['parts'],properties:{parts:{type:'object',additionalProperties:surfacePartSchema}}};
  const zoneSearchSchema={type:['object','null'],additionalProperties:false,required:['domain_source_locator','domain_applicability','center_offset_mm','axis_endpoint_offset_mm','optimality_gap_mm','max_boxes','minimum_inner_diameter_mm','maximum_outer_diameter_mm'],properties:{domain_source_locator:materialText,domain_applicability:materialText,center_offset_mm:{type:'string'},axis_endpoint_offset_mm:{type:'string'},optimality_gap_mm:{type:'string'},max_boxes:{type:'integer',minimum:1,maximum:4095},minimum_inner_diameter_mm:{type:['string','null']},maximum_outer_diameter_mm:{type:['string','null']}}};
  const boreRequirementSchema={type:['object','null'],additionalProperties:false,required:['source_locator','applicability','section_plane_limit_mm','roundness_limit_mm','cylindricity_limit_mm','min_span_fraction'],properties:{source_locator:materialText,applicability:materialText,section_plane_limit_mm:{type:'string'},roundness_limit_mm:{type:'string'},cylindricity_limit_mm:{type:'string'},min_span_fraction:{type:'string'},zone_search:zoneSearchSchema}};
  const borePlanSchema={type:['object','null'],additionalProperties:false,description:'Reviewed form and sampling requirement per nominal GD&T hole ID. Null hole means unresolved; requires gdt_plan. Source-bound positive decimal limits in mm and minimum span fraction (0,1]. Optional zone_search gives reviewed continuous bounded domain, gap, budget and nullable sample diameter requirements. No measurement approval.',required:['holes'],properties:{holes:{type:'object',additionalProperties:boreRequirementSchema}}};
  const safeResult=async fn=>{try{return await fn()}catch(e){return {ok:false,error:String(e.message||e)}}};
  registerDiscovery({register,config,resolveEnv,productStore,output:industrialOutput,safeResult,runIdSchema})
  const furnitureNumeric=Object.fromEntries(furnitureFields.map(([id,,unit])=>[id,{type:[unit==='count'?'integer':'number','null']}]));
  const axisName={type:'string',enum:['x','y','z']};
  const shapeReferenceSchema={type:['object','null'],additionalProperties:false,required:['preview_id','receipt_sha256','axis_map','axis_review','anchor_field'],properties:{
    preview_id:{type:'string'},receipt_sha256:{type:'string'},
    axis_map:{type:'object',additionalProperties:false,required:['width_mm','height_mm','depth_mm'],properties:{width_mm:axisName,height_mm:axisName,depth_mm:axisName}},
    axis_review:{type:'object',additionalProperties:false,required:['confirmed','user_answer'],properties:{confirmed:{type:'boolean'},user_answer:{type:'string'}}},
    anchor_field:{type:'string',enum:['width_mm','height_mm','depth_mm']}
  }};
  const pixelPoint={type:'array',minItems:2,maxItems:2,items:{type:'number'}};
  const quadPixels={type:'array',minItems:4,maxItems:4,items:pixelPoint};
  const edgePixels={type:'array',minItems:2,maxItems:2,items:pixelPoint};
  register({
    name:'i2p_furniture_reference',
    description:'Use the host multimodal model or user to inspect the actual archived image and target subject; supply annotation_context with original raster identity and limitations when available. For rotating_corner_shelf report origin, two_wings, common_vertical_axis, staggered_levels and optional opening_count and timed poses. Supply motion_media only for available archives. For the default cabinet supply features and annotate front corners TL/TR/BR/BL in original raster pixels, visible structural features and optional coplanar inner/shelf edges. Optional verified camera calibration/front-parallel evidence and a supplied nominal width or height enable metric proposals; ordinary perspective gives only within-plane fractions. No image detection, no guessing hidden parameters or absolute scale. Save content-addressed reference evidence and return missing parameters; pass reference_sha256 to i2p_furniture_parameters.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','subject_id','observation'],properties:{run_id:runIdSchema,profile_id:profileSchema,subject_id:{type:'string'},motion_media:motionMedia,annotation_context:{type:'object',additionalProperties:false,required:['origin','image_sha256','image_width_px','image_height_px','coordinate_space','limitations'],properties:{origin:{type:'string',enum:['HOST_MODEL','USER']},image_sha256:{type:'string'},image_width_px:{type:'integer'},image_height_px:{type:'integer'},coordinate_space:{type:'string',enum:['ORIGINAL_RASTER_PIXELS']},limitations:{type:'array',maxItems:32,items:{type:'string'}}}},known_parameters:{type:'object',additionalProperties:false,properties:furnitureNumeric},observation:{type:'object',additionalProperties:false,properties:{...shelfObservation,
      front_quad_px:quadPixels,right_quad_px:quadPixels,
      camera:{type:'object',additionalProperties:false,required:['mode'],properties:{mode:{type:'string',enum:['unknown','front_parallel','calibrated']},reference:{type:'string'},undistorted:{type:'boolean'},square_pixels:{type:'boolean'},fx:{type:'number'},fy:{type:'number'},cx:{type:'number'},cy:{type:'number'}}},
      features:{type:'object',additionalProperties:false,properties:{...Object.fromEntries(['open_front','rectangular','full_height_sides','inset_horizontal_panels','doors','drawers','vertical_dividers','all_shelves_visible','coplanar_front_edges'].map(k=>[k,{type:['boolean','null']}])) ,back:{type:'string',enum:['present','absent','unknown']}}},
      inner_edges:{type:'object',additionalProperties:false,properties:{left:edgePixels,right:edgePixels,top:edgePixels,bottom:edgePixels}},
      shelves:{type:'array',maxItems:50,items:{type:'object',additionalProperties:false,required:['top'],properties:{top:edgePixels,bottom:edgePixels}}}
    }}}},
    output:industrialOutput,async execute(args,exec){return safeResult(async()=>(await productStore(args,exec)) .analyzeReference(args,{signal:exec?.signal}))},
  })
  register({
    name:'i2p_furniture_parameters',
    description:'Generate an offline draft and preflight. rotating_corner_shelf uses eight fields and requires reported movement or explicit motion_intent for save. Shape and plans are cabinet only. Optional reference_sha256 embeds archived image annotation overlay and a fixed math function to fill missing scale-based suggestions without overwriting supplied inputs. Optional shape_reference binds the actual early Web receipt, reviewed semantic axis mapping and independent anchor field; fill only missing overall dimensions from generated proportions after photo/specification evidence. Compute partial derived values, show missing/conflicting fields, preserve supplied values. Optional parameter_sources imports actual host-retrieved public specification references with URL, unit, locator and applicability; fills gaps without overriding existing or image-derived inputs. Optional design_proposals supplies plausible nominal values and rationales for missing fields only, after existing and reference-derived values. Optional material_plan, joinery_plan, tolerance_plan, gdt_plan, surface_plan and bore_plan are shown and carried into review JSON. GD&T plan declares fixed datum and hole-group cylinder requirements, not measurements. Surface plan declares per-face sampled flatness, orientation and ordered fitted datum requirements; no joinery prerequisite. Bore plan requires reviewed GD&T and declares section plane, roundness/cylindricity and sample-span requirements per hole. Optional zone_search defines the bounded radial optimization domain and limits; no measured conformity. Declared tolerance intervals produce conditional worst-case fit results; optional size_inspection specifies RFS/MMC/LMC, local size coverage and offset limits for a separate actual evidence route; no automatic fit/tolerance values or physical qualification. Joinery requires solved geometry, material assignments, one explicit decision per nominal contact and source-bound straight dowel parameters; return computed nominal hole positions and conflicts, and regenerate review when geometry changes. Preserve or explicitly review removal. User exports JSON for i2p_furniture_save; repeat only when unresolved.',
    parameters:{type:'object',additionalProperties:false,required:['run_id'],properties:{run_id:runIdSchema,profile_id:profileSchema,reference_sha256:{type:'string'},motion_intent:motionIntent,shape_reference:shapeReferenceSchema,suggestions:{type:'object',additionalProperties:true},design_proposals:furnitureDesignProposals,parameter_sources:furnitureParameterSources,material_plan:materialPlanSchema,joinery_plan:joineryPlanSchema,tolerance_plan:tolerancePlanSchema,gdt_plan:gdtPlanSchema,surface_plan:surfacePlanSchema,bore_plan:borePlanSchema,intent:{type:'string',enum:['replicate','redesign','new_design','concept']}}},
    output:industrialOutput,async execute(args,exec){return safeResult(async()=>parameterForm(await productStore(args,exec),args,{signal:exec?.signal}))},
  })
  register({
    name:'i2p_furniture_save',
    description:'Recheck the selected profile math and save a confirmed Product IR only if solved. Replicate/redesign requires image-bound recognition and, for the shelf, reference_sha256. Preserve shelf motion_intent. On conflict return preflight without advancing HEAD; preserve entered parameters and repeat. Preserve shape_reference, parameter_sources, design_proposals, material_plan, joinery_plan, tolerance_plan, gdt_plan, surface_plan and bore_plan from the returned form. Recompute declared fit; retain FAIL/INCOMPLETE as engineering draft blockers, not approval. Recompute nominal joint geometry, blind-hole clearances, hardware allocations and connectivity; no load, fit, assembly-motion or machining approval. The optional plan records reviewed declarations, not manufacturing validation; unknowns remain explicit. Recheck the archived candidate receipt, source and artifact hashes and record scaled predictions versus confirmed nominal dimensions; record referenced/proposed versus confirmed values. Sources are not independently verified measurements. Use actual user confirmation; no production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','expected_revision','source_binding_sha256','parameters','intent','approval'],properties:{run_id:runIdSchema,profile_id:profileSchema,expected_revision:{type:['string','null']},source_binding_sha256:{type:'string'},parameters:{type:'object',additionalProperties:false,properties:furnitureNumeric},reference_sha256:{type:'string'},motion_intent:motionIntent,shape_reference:shapeReferenceSchema,design_proposals:furnitureDesignProposals,parameter_sources:furnitureParameterSources,material_plan:materialPlanSchema,joinery_plan:joineryPlanSchema,tolerance_plan:tolerancePlanSchema,gdt_plan:gdtPlanSchema,surface_plan:surfacePlanSchema,bore_plan:borePlanSchema,intent:{type:'string',enum:['replicate','redesign','new_design','concept']},approval:{type:'object',additionalProperties:false,required:['confirmed','user_answer'],properties:{confirmed:{type:'boolean'},user_answer:{type:'string'}}}}},
    output:industrialOutput,async execute(args,exec){return safeResult(async()=>(await productStore(args,exec)).save(args,{signal:exec?.signal}))},
  })
  register({
    name:'i2p_product_get',
    description:'Read current nominal Product IR, source binding and HEAD revision; stale source requires renewed review.',
    parameters:{type:'object',additionalProperties:false,required:['run_id'],properties:{run_id:runIdSchema}},
    output:industrialOutput,isConcurrencySafe:()=>true,async execute(args,exec){return safeResult(async()=>(await productStore(args,exec)).get())},
  })
  register({
    name:'i2p_provider_probe',
    description:'Probe a registered local software adapter. CadQuery checks cabinet dependencies by default. Set profile_id to rotating_corner_shelf for the rotating shelf CAD runtime. Blender checks its configured executable and version, not rendering readiness. No software installation or external service.',
    parameters:{type:'object',additionalProperties:false,required:['provider_id'],properties:{run_id:{type:'string'},provider_id:{type:'string'},profile_id:profileSchema}},
    output:industrialOutput,isConcurrencySafe:()=>true,timeoutMs:120000,async execute(args,exec){return safeResult(()=>probeProvider(args.provider_id,config,exec?.signal,args.profile_id))},
  })
  register({
    name:'i2p_provider_execute',
    description:'Generate local drafts from a reviewed revision via cadquery.assembly / geometry.assembly. Shelf jobs include a joint viewer, three STEP poses, per-panel DXFs and a printable review. Supply optional stock_spec for compensated substrates or hub_spec for a separate steel hub detail. Supply joinery_spec independently for a paired dowel proposal and separate bored-panel STEP on geometry pass. Supply pivot_spec for the original cap layout. Add stack_spec to check a separate washer stack. Inspect shelf_pivot_dimensions and shelf_pivot_stack separately from job status. For a new wall check on the same revision supply motion_scenario. Inspect shelf_wall_clearance separately from job success. Shelf print_scale (0.01..1, default 0.1) creates a fixed 90-degree display STL with shaft clearance filled. Mesh checks do not establish printability. Cabinet nominal generates three channels (print scale 0.1 by default). Explicit machined_joinery requires complete reviewed nominal joinery, 1..64 cylindrical dowels and reviewed CadQuery/OCP; produces only drilled-panel/dowel STEP engineering drafts and a fresh readback report. Omit print_scale in machined mode. No machine commands or production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','revision_sha256','provider_id','capability_id'],properties:{run_id:runIdSchema,revision_sha256:{type:'string'},provider_id:{type:'string'},capability_id:{type:'string'},cad_mode:{type:'string',enum:['nominal','machined_joinery']},
      pivot_spec:pivotSpec,stack_spec:stackSpec,joinery_spec:shelfJoinerySpec,stock_spec:shelfStockSpec,hub_spec:shelfHubSpec,
      motion_scenario:{type:'object',additionalProperties:false,required:['path','start_deg','end_deg'],
        description:'Rotating shelf only. Default 90 to 270 degrees with walls unchecked. Provide equal perpendicular wall distance in mm to check the continuous path.',
        properties:{path:{type:'string',enum:['SYMMETRIC']},start_deg:{type:'number',minimum:90,maximum:90},
          end_deg:{type:'number',minimum:90,maximum:270},inside_corner_axis_distance_mm:{type:'number',minimum:0}}},
      print_scale:{type:'number',minimum:0.01,maximum:1}}},
    output:industrialOutput,timeoutMs:500000,async execute(args,exec){return safeResult(async()=>executeProvider(await productStore(args,exec),args,config,exec?.signal))},
  })
  register({
    name:'i2p_external_artifact_import',
    description:'Validate a local host-produced nominal cabinet CSV, STEP, static GLB appearance model, binary STL shape prototype, paired material BOM CSV and panel DXF, declared hole-group inspection JSON, sampled surface inspection JSON, sampled bore inspection JSON bounded bore-zone inspection JSON or functional-size inspection JSON staged under the existing run work/external directory. Requires current reviewed revision, exact SHA256, safe filename and declared real provider/operation/version/transport and input revision. No arbitrary paths, provider execution, external transfer or HEAD change. Only registered intake contracts; STEP requires the reviewed CadQuery/OCP runtime. GLB is a single Web appearance concept; STL requires explicit print_scale and source_units mm and is a digital prototype draft only. Paired BOM/DXF requires a complete reviewed material declaration, drawing_filename and drawing_sha256; both files are accepted together or neither. Hole inspection requires reviewed gdt_plan and externally realized datum/axis evidence; valid failed or incomplete inspection records are accepted as evidence, not conformity. Surface inspection requires reviewed surface_plan and labelled actual instrument-frame points and error bounds; independent fitted datum and sampled zone checks preserve failure/unknown evidence. Bore inspection requires reviewed bore_plan and gdt_plan, labelled transverse wall rings in the externally realized fixed datum and declared errors. Fitted diameter is diagnostic; candidate radial width is an upper certificate, not exact minimum-zone form. Bounded bore-zone intake uses the same actual bore evidence with reviewed per-hole zone_search and continuous optimization bounds for sampled minimum zone and inner/outer diameter envelopes. Search-domain results do not imply unrestricted or physical conformity. Functional-size intake requires reviewed size_inspection and GD&T, actual two-point diameter and full-span envelope records for identified paired pin/hole specimens and declared seated parallel-axis evidence. No inferred bonus from fitted sizes or physical fit approval. Integrated quality intake binds the same physical specimen set and fixed datum setups to independently observed correspondence, explicit full-domain error bounds and existing inspection reports. It checks registration, not automatic alignment or physical datum realization. For corrective reinspection only, supply quality_reinspection with the active completed case event, actual independent acquisition identity and record locator; the binding is archived and checked under the product lock. Static assembly feasibility accepts a reviewed declared ideal dimensional scenario and finite common panel pose candidates for the reviewed cabinet joinery and fit model; it checks exact rigid transforms, axial cap and radial certificates, and static box separation. A passing candidate is not a tolerance-domain, physical or insertion-path proof. Coaxial translation search synthesizes fixed-rotation shared panel translations from explicit reviewed bounded domains and exact coaxial constraints, reports restricted negative-cycle contradictions, and verifies generated finite static witnesses. No general collision-free pose search or motion proof. Assembly motion checks reviewed initial staging, fixed preinstalled dowels, ordered single-panel straight translations, continuous relative box overlap intervals, conservative parallel bore containment and declared tool box normal approaches at stationary checkpoints. It does not plan arbitrary paths or establish physical tool operation or fixture clearance. Assembly sequence search generates a bounded order and direct or monotone axis-order routes between explicitly reviewed staging and final translations, with precedence, workspace, stationary fixture envelopes and tool checkpoint checks. No witness is not general infeasibility; no physical tooling qualification. Structural load intake reconstructs reviewed material, joinery and fit, screens sourced panel properties and allowable joint capacities, explicit load cases, rigid-body equilibrium, optional unique vertical reaction solve, gross-section beam and compression-only floor/friction/support-polygon criteria. It does not qualify actual structural strength, stiffness, racking, buckling or production. Vertical panel strength intake extends the reviewed structural load scenario with sourced uniform side/back mass applicability, longitudinal stress allowables, elastic limits and effective lengths; recomputes first-order gross section stress/axial change and guarded ideal Euler references. Eccentric compression stability, local/plate buckling, net sections and actual load ratings remain unresolved. Structural stiffness intake reuses reviewed load inputs and source-declared point spring and optional uniform panel shear properties to solve bounded compatible load redistribution, panel/gauge displacements and joint slip; rechecks original equilibrium, joint capacity, floor reactions and supported beam criteria. No invented stiffness, artificial restraints, nonlinear contact, general panel FE or physical load rating. A successful intake is not production release or complete three-channel delivery. Reviewed manufacturing process JSON binds source-declared panel-saw, edge-bander, drilling/CNC machine profiles, tools, setups, panel blanks, banded edges, dowel holes and operation precedence; it validates declared capability envelopes only and never executes equipment. The cabinet_cutting_optimization_json contract supplies a reviewed cutting optimization JSON that provides independently verified multi-stock nesting, cut sequence, material utilization and candidate offcuts; it is planning data, not machine code.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','revision_sha256','artifact_type','filename','source_sha256','provenance'],properties:{run_id:runIdSchema,revision_sha256:{type:'string'},artifact_type:{type:'string',enum:['nominal_panel_schedule_csv','nominal_cabinet_assembly_step','nominal_cabinet_appearance_glb','nominal_cabinet_prototype_stl','nominal_cabinet_bom_dxf','cabinet_hole_group_inspection_json','cabinet_surface_inspection_json','cabinet_bore_inspection_json','cabinet_bounded_bore_zone_inspection_json','cabinet_functional_size_inspection_json','cabinet_integrated_quality_inspection_json','cabinet_static_assembly_feasibility_json','cabinet_coaxial_translation_search_json','cabinet_assembly_motion_json','cabinet_assembly_sequence_search_json','cabinet_structural_load_json','cabinet_vertical_panel_strength_json','cabinet_structural_stiffness_json']},filename:{type:'string'},source_sha256:{type:'string'},quality_reinspection:{type:'object',additionalProperties:false,required:['case_id','execution_sha256','acquisition_id','source_locator','acquired_after_execution'],properties:{case_id:{type:'string'},execution_sha256:{type:'string'},acquisition_id:{type:'string'},source_locator:{type:'string'},acquired_after_execution:{type:'boolean'}}},drawing_filename:{type:'string',description:'Required only for paired BOM/DXF'},drawing_sha256:{type:'string',description:'Required only for paired BOM/DXF'},print_scale:{type:'number',minimum:0.01,maximum:1,description:'Required only for STL'},source_units:{type:'string',enum:['mm'],description:'Required only for STL'},provenance:{type:'object',additionalProperties:false,required:['provider_name','provider_version','operation','transport','input_revision_sha256'],properties:{provider_name:{type:'string'},provider_version:{type:'string'},operation:{type:'string'},transport:{type:'string',enum:['host','mcp','rest','cli','sdk','file_exchange']},input_revision_sha256:{type:'string'}}}}},
    output:industrialOutput,timeoutMs:240000,async execute(args,exec){return safeResult(async()=>importExternalArtifact(await productStore(args,exec),args,exec?.signal,config))},
  })
  register({
    name:'i2p_provider_result',
    description:'Rebuild and verify the fixed display STL for shelf jobs that include it. Read an industrial provider receipt and recheck all artifact hashes, current revision and source. Shelf jobs recheck the motion report, scene, STEP solids and any drawings, sleeve, joinery, stock and hub calculations. Inspect the wall result separately from draft usability. Machined STEP jobs rerun actual geometry validation using the reviewed CAD runtime. usable_as_draft is not production release.',
    parameters:{type:'object',additionalProperties:false,required:['run_id','job_id'],properties:{run_id:runIdSchema,job_id:{type:'string'}}},
    output:industrialOutput,isConcurrencySafe:()=>true,timeoutMs:360000,async execute(args,exec){return safeResult(async()=>providerResult(await productStore(args,exec),args.job_id,config,exec?.signal))},
  })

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
  })

  register({
    name:'i2p_connections_refresh',
    description:'Pre-use capability discovery from fixed public documentation/upstream commits and actual CadQuery dependency or Blender executable probe. No credentials, uploads, costs, installs or auto-upgrades. Pass run_id to save a snapshot. Planned candidates cannot execute.',
    parameters:{type:'object',additionalProperties:false,required:['provider_id'],properties:{run_id:{type:'string'},provider_id:{type:'string'},online:{type:'boolean'}}},
    output:industrialOutput,timeoutMs:120000,async execute(args,exec){return safeResult(async()=>{
      const result=await refreshConnection(args.provider_id,{online:args.online!==false,configured:config.pythonPath,signal:exec?.signal,probe:['cadquery.assembly','blender'].includes(args.provider_id)?()=>probeProvider(args.provider_id,config,exec?.signal):null});
      return args.run_id?saveConnectionSnapshot(await productStore(args,exec),result):result;
    })},
  })

}
