// Extend the desktop project tool schemas with desktop-only project actions.
import {fileURLToPath} from 'node:url'
import {localPaths,prepareWorkspace,refresh,workspaceAccess,fieldTool,capture,observer} from './local.mjs'
import {tools,project,engineeringCall} from './project.mjs'
export const pluginVersion='0.73.0-rc.1'
export function pluginEnv(env=process.env){return {...env,I2P_PROJECT_ONLY:'1',I2P_PROJECT_GUIDED:'1'}}
function constructionInputs(list,resume,label){
  const id={type:'string',pattern:'^[A-Za-z][A-Za-z0-9_-]{0,31}$'}
  const number={type:'number',minimum:-100000,maximum:100000}
  const mm={type:'number',minimum:0.1,maximum:10000}
  const arrayOf=(items,minItems,maxItems=minItems)=>({type:'array',items,minItems,maxItems})
  const record=properties=>({type:'object',additionalProperties:false,properties,required:Object.keys(properties)})
  const xyz=arrayOf(number,3)
  const plane={origin_mm:xyz,plane:{type:'string',enum:['xy','xz','yz']},thickness_mm:mm}
  const quaternion=arrayOf({type:'number',minimum:-1000000,maximum:1000000},4)
  const extrusion=fields=>{const spec=record({...plane,...fields})
    spec.properties.quaternion_wxyz={...quaternion,description:'Optional right-handed rotation around origin, W X Y Z.'}
    if(fields.diameter_mm||fields.outline_mm)spec.properties.recess={...record({wall_mm:mm,base_mm:mm}),
      description:'Cut a usable top cavity. Use on unrotated XY rectangles or circles. thickness_mm is total height. Do not supply machining too.'}
    return spec}
  const span=record({ends:arrayOf(record({part:id,offset_mm:xyz}),2),section_mm:arrayOf(mm,2)})
  span.properties.up=xyz
  const geometry={type:'object',oneOf:[
    record({panel_id:label}),
    record({origin_mm:xyz,plane:{const:'xz'},thickness_mm:mm,band:{...record({feature:id,index:{type:'integer',minimum:1,maximum:64},gap_mm:{type:'number',minimum:0,maximum:10000}}),
      description:'Front cut from adjacent seams_mm. Use one common XYZ origin, same feature in part.features and 1-based index from bottom. No outline needed.'}}),
    extrusion({shell:record({outer_radius_mm:mm,wall_mm:mm,sweep_deg:{type:'number',minimum:5,maximum:180}})}),
    extrusion({diameter_mm:{...mm,maximum:100000}}),
    extrusion({outline_mm:arrayOf(arrayOf(number,2),3,128)}),
    extrusion({bezier_mm:arrayOf(arrayOf(number,2),7,49)}),span]}
  const part=record({id,features:arrayOf(id,0,32),function:label,material:label,process:label,fixed:{type:'boolean',description:'Defaults to false. True is an immutable anchor, never a host guess. Preserve visible form via acceptance.protect.'},geometry})
  part.required=part.required.filter(k=>k!=='fixed')
  part.properties.role={const:'cover',description:'Cover the traced top seam across the cabinet depth. Keep the projection and curvature.'}
  part.properties.color={type:'string',pattern:'^#[0-9a-fA-F]{6}$',description:'Proposed display colour in sRGB.'}
  const joint=record({id,parts:arrayOf(id,2),method:label})
  const route=record({id,strategy:label,tradeoff:label,parts:arrayOf(part,1,64),joints:arrayOf(joint,0,128)})
  const cut={face:{enum:['z_min','z_max']},center_mm:arrayOf(number,2),depth_mm:mm}
  const machining=arrayOf({oneOf:[
    record({...cut,kind:{const:'hole'},diameter_mm:mm}),
    record({...cut,kind:{enum:['slot','mortise','tenon']},size_mm:arrayOf(mm,2)})]},0,16)
  part.properties.machining=machining
  joint.properties.fit=record({points_mm:arrayOf(xyz,2),tolerance_mm:{type:'number',minimum:0,maximum:100}})
  const frame=record({normal:xyz,tangent:xyz})
  const points=joint.properties.fit
  const world=record({world_point_mm:xyz,tolerance_mm:points.properties.tolerance_mm})
  const framed=fit=>record({...fit.properties,frames:arrayOf(frame,2),angle_deg:{type:'number',minimum:0,maximum:89}})
  joint.properties.fit={oneOf:[world,points,framed(points),framed(world)],
    description:'Prefer one world_point_mm at the joint in assembly XYZ. Alternatively provide two points_mm in the respective local stock axes. Optionally specify two perpendicular unit directions per end and an angular limit. Planar outward normals oppose, tangents align.'}
  const move={id,parts:arrayOf(id,1,32),steps:{type:'integer',minimum:2,maximum:36}}
  const motions=arrayOf({oneOf:[record({...move,delta_mm:xyz}),
    record({...move,pivot_mm:xyz,axis:xyz,angle_deg:{type:'number',minimum:-180,maximum:180}})]},0,16)
  route.properties.motions=motions
  const rear=record({feature:id,outline_mm:arrayOf(arrayOf(number,2),3,128)})
  rear.properties.tray={...record({feature:id,x_mm:number,diameter_mm:mm}),
    description:'Place a recessed circular tray on the horizontal mount edge spanning x_mm. Clear the body at every height.'}
  rear.properties.tray.properties.y_mm={...number,description:'Optional centre Y in project mm. Overlap the mount and check eccentric loading.'}
  const sliding=record({depth_mm:{...mm,minimum:120,maximum:2000,description:'Fixed track depth behind the fronts, not drawer clear depth. Check measured storage after promotion.'},scale_basis:label})
  const modes=arrayOf({enum:['SLIDE','FIXED']},1,16)
  const inside={...mm,maximum:2000,description:'Outer box depth. Maximum floor(0.74 * depth_mm) minus front_mm, 25 and gap_mm. Subtract two walls for clear depth.'}
  const exterior=record({shapes:arrayOf(record({id,geometry}),0,64),parts:arrayOf(part,0,64),joints:arrayOf(joint,0,128)})
  exterior.properties.bindings={...arrayOf(record({id,parts:arrayOf(id,1,64)}),1,32),
    description:'Explicit ID of body, curved_profile, finish or decoration and its exact part IDs. A separate exterior contour owns only its declared members.'}
  Object.assign(sliding.properties,{
    smooth_shell:{type:'boolean',description:'Fit cubic side cheeks and back through the front seams. Requires smooth_edges and at most seven bands.'},
    box_depth_mm:inside,
    pull_centers_mm:{...arrayOf(arrayOf(arrayOf(number,2),0,64),1,16),description:'Designed XZ handle centers in mm, grouped bottom to top. Preserve observed asymmetry.'},
    exterior:{...exterior,description:'Override local geometry by ID in shapes, e.g. Spine, Left, Right, Crown, Mount1, Foot1. Add independent authored exterior parts and joints. Keep all three lists, empty when unused.'},
    front_modes:{...modes,description:'Proposed use for each band, bottom to top. Match any specified front_use requirements.'},
    wall_mm:{...mm,minimum:4,maximum:40},front_mm:{...mm,minimum:6,maximum:50},gap_mm:{...mm,minimum:1,maximum:20},
    color:part.properties.color,pull_color:part.properties.color,
    foot_height_mm:{...mm,minimum:10,maximum:1000,description:'Support height under lowest seam. Uses foot feature count.'},
    cap:{...record({feature:id,rise_mm:mm}),description:'Arched shell above last seam. Link the cover feature.'},
    rear_profiles:{...arrayOf(rear,0,12),description:'Trace each arm or extension in the same X,Z frame, vertices around perimeter, no closing duplicate. Root must overlap back in projection. Add tray on supporting mount.'}})
  // Shared local schemas keep repeated solids out of each edit and each route.
  const schemas={geometry,part,joint,motions,sliding_storage:sliding}
  const refs=new Map(Object.entries(schemas).map(([name,s])=>[s,{$ref:'#/definitions/'+name}]))
  function inlineRefs(value,root=false){
    if(!root&&refs.has(value))return refs.get(value)
    if(Array.isArray(value))return value.map(x=>inlineRefs(x))
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,inlineRefs(v)]))
    return value
  }
  const construction={type:'object',oneOf:[record({sliding_storage:sliding}),
    record({scale_basis:label,selected:id,reason:label,routes:arrayOf(route,1,3)})],
    description:'For sliding bins prefer {sliding_storage:{scale_basis,depth_mm,...}} with one traced front_zone and handle_counts. Slide uses pocketed boxes on bottom guides. Describe measured net depth, travel and mounting from geometry_review.storage. Include observed cap, feet and rear_profiles. Otherwise use band for each traced front and XY recess for each real drawer or raised tray. Move a drawer, its front and handles together far enough to expose the opening. Use a request ID. Give ordered parts, connected joints and local mm coordinates. Compare distinct routes. Study geometry cannot authorize engineering delivery.'}
  list.find(t=>t.name==='i2p_project_start').inputSchema.properties.construction=construction
  const replace=record({route:id,replacements:arrayOf(record({id,geometry}),1,64)})
  replace.properties.motions=motions
  const translation=record({route:id,part:id,delta_mm:xyz})
  translation.properties.frame={...id,description:'Fixed reference part ID. Give delta_mm in its local solid axes. Omit for world XYZ.'}
  translation.properties.companions={...replace.properties.replacements,description:'Only directly attached free parts that need reshaping. All other independent parts are protected.'}
  const marks=list.find(t=>t.name==='i2p_project_start').inputSchema.properties.design_target.properties.features.items.properties
  const observations={type:'object',minProperties:1,maxProperties:32,additionalProperties:{
    type:'object',additionalProperties:false,minProperties:1,properties:{photo_trace:marks.photo_trace,visual:marks.visual}}}
  resume.inputSchema.properties.source_sha256={type:'string',pattern:'^[a-f0-9]{64}$',description:'Only with project_id environment. Get original_px before drawing. No local paths.'}
  resume.inputSchema.properties.visual_check={...observations,description:'For reference visual or geometry visual. Map feature IDs to fresh photo_trace or visual using the same source pixel frame. Reobserve independently of design coordinates.'}
  resume.inputSchema.properties.observation_id={type:'string',pattern:'^[a-f0-9]{64}$',description:'From reference original for this revision. Include with independent visual_check.'}
  resume.inputSchema.properties.recheck_notes={type:'object',minProperties:1,maxProperties:32,additionalProperties:{...label,minLength:6,maxLength:480},
    description:'Only alongside visual_check. For exactly matching measurements describe an independently observed landmark for each required feature.'}
  resume.inputSchema.properties.construction=construction
  const retrace=record({reason:label,retrace:{...observations,additionalProperties:{
    ...observations.additionalProperties,properties:{...observations.additionalProperties.properties,seams_mm:marks.seams_mm}}}})
  retrace.properties.sliding_storage=sliding
  const reframe=record({reframe:{const:true},reason:label})
  reframe.properties.source_sha256={type:'string',pattern:'^[a-f0-9]{64}$',description:'Bind a verified full-frame original to an unbound draft. Never change identity.'}
  const promote=record({promote:id})
  promote.properties.visual_review=record({view_id:{type:'string',pattern:'^[a-f0-9]{64}$'},notes:{type:'object',additionalProperties:{...label,maxLength:480}}})
  promote.properties.visual_review.properties.differences={type:'object',additionalProperties:{enum:['PERSPECTIVE','OCCLUSION','DESIGN_CHANGE','UNRESOLVED']},
    description:'One explanation category per required_differences feature. Keep open issues visible.'}
  const refit=record({route:id,reason:label,refit:arrayOf(record({id:{...id,description:"Joint ID from coordination.refit_joint_ids only. Never a part ID."},world_point_mm:xyz}),1,128)})
  refit.properties.replacements=replace.properties.replacements
  const bridge=record({route:id,reason:label,repair_joint:id,bridge:part,new_joint:id,methods:arrayOf(label,2)})
  bridge.properties.contact_points_mm={...arrayOf(xyz,2),description:'For an existing point fit only. Two world contact points in endpoint order. Retains the original tolerance.'}
  resume.inputSchema.properties.construction_edit={type:'object',oneOf:[
    record({route:id,reason:label,remount:arrayOf(record({id,delta_mm:xyz}),1,64)}),
    record({route:id,reason:label,remove_generated:arrayOf(id,1,24)}),reframe,promote,retrace,record({route:id,reason:label,repair_joint:id,replace_endpoint:id,anchor:id,method:label}),
    bridge,refit,
    record({route:id,reason:label,extend_cover:id,id:{...id,maxLength:29},method:label}),
    translation,record({route:id,part:id,material:label,process:label}),
    record({route:id,front_modes:modes,reason:label}),
    record({route:id,box_depth_mm:inside,reason:label}),
    record({route:id,front_modes:modes,box_depth_mm:inside,reason:label}),
    replace,
    record({route:id,part:id,machining}),record({route:id,motions}),
    record({select:id,reason:label}),record({route:id,part:id,quaternion_wxyz:quaternion}),
    record({restore_revision:{type:'integer',minimum:1}})],
    description:'Use remount for linked candidate translations, remove_generated only from duplicate_repair. One revision with selection and request ID. For corrected observations send retrace keyed by feature ID and reason. Include sliding_storage to regenerate changed seams_mm. For marked designs include visual_review with promote, using the current view_id and distinct notes for all required_notes. For a failed static contact use repair_joint with a new anchor or untagged bridge and two joint methods. For measured front or rear gaps use extend_cover with a new id and method. Use refit with assembly points and optional linked replacements. Never relax tolerance. Submit linked replacements and optional full motions together. Promoted edits reject regressions before saving. Promote the selected route to Product IR with promote, or rotate or translate a free profile in project XYZ, revise candidate stock and process, select a route or restore construction on the same panel model.'}
  for(const t of [list.find(t=>t.name==='i2p_project_start'),resume]){
    const spec=t.inputSchema
    spec.properties.construction=inlineRefs(construction)
    if(t===resume)spec.properties.construction_edit=inlineRefs(spec.properties.construction_edit)
    spec.definitions=Object.fromEntries(Object.entries(schemas).map(([k,v])=>[k,inlineRefs(v,true)]))
  }
}

// Return one tool fragment even when a host truncates its discovery payload.
function inputHelp(args,list){
  const invalid={ok:false,error:'Use only project_id environment and reply "input" or "input TOPIC".'}
  if(Object.keys(args).length!==2)return invalid
  const schema=list.find(t=>t.name==='i2p_project_continue').inputSchema
  const p=schema.properties
  const target=list.find(t=>t.name==='i2p_project_start').inputSchema.properties.design_target
  const {features,acceptance}=target.properties
  const compactTarget={...target,properties:{...target.properties,features:{...features,items:{description:'See input feature'}},acceptance:{description:'See input acceptance'}}}
  const topics=new Map(Object.entries({design_target:compactTarget,acceptance,...schema.definitions,observation_id:p.observation_id,visual_check:p.visual_check,recheck_notes:p.recheck_notes,
    selection:p.selection,construction:p.construction,design_result:p.design_result,rebuild:p.rebuild,observation:p.observation,
    feature:features.items}))
  for(const option of p.construction_edit.oneOf){
    for(const field of option.required){
      if(['reason','id','route','part','methods','new_joint','anchor','method','process'].includes(field))continue
      if(!topics.has(field))topics.set(field,[])
      const items=topics.get(field)
      if(Array.isArray(items))items.push(option)
    }
  }
  const key=args.reply.trim().slice(5).trim()
  const guide={topics:[...topics.keys()],instruction:'Use reply "input TOPIC" with project_id environment. Send params as an object. Resolve #/definitions/NAME via input NAME.'}
  if(!key)return {ok:true,...guide}
  if(!topics.has(key))return {...invalid,...guide}
  return {ok:true,topic:key,schema:topics.get(key),...guide}
}

function historicalTools(){
  const list=structuredClone([...tools,fieldTool])
  const resume=list.find(t=>t.name==='i2p_project_continue')
  resume.inputSchema.properties.search={type:'string',maxLength:120,description:'Local project name filter, only with project_id recent.'}
  const label={type:'string',minLength:1,maxLength:120}
  const pixels=n=>({type:'array',minItems:n,maxItems:n,items:{type:'number',minimum:0,maximum:100000}})
  list.find(t=>t.name==='i2p_project_start').inputSchema.properties.design_target={
    type:'object',additionalProperties:false,required:['subject','draft_only','features','acceptance'],
    description:'Use host vision only. Independently mark photo_trace on original pixels, count each visible handle once and record slanted seams. Then design seams_mm. Never infer image agreement from a successful build. Use smooth_edges for curved sides and handle_counts to cross-check knobs per row. Put proposed drawers in adaptation and set storage_count for usable sliding bins, rimmed_tray_count for raised rims. Never count a hidden drawer as observed. Supply selection.source_id and target_id. No files, paths or external recognizers.',
    properties:{subject:label,draft_only:{type:'boolean'},
      prior:{type:'object',additionalProperties:false,required:['project_id','revision_sha256','reason'],
        description:'For an alternate design of this subject retain the source and bind the previous revision. State why any goals or observations changed.',
        properties:{project_id:{type:'string',pattern:'^[a-f0-9]{32}$'},revision_sha256:{type:'string',pattern:'^[a-f0-9]{64}$'},reason:label}},
      source_sha256:{type:'string',pattern:'^[a-f0-9]{64}$',description:'Confirmed digest from environment reference sources. Required for marked visual promotion. Never guess.'},
      acceptance:{type:'object',additionalProperties:false,required:['use','adaptation','goals'],
        properties:{use:{...label,maxLength:480,description:'Intended use of the new product.'},
          adaptation:{...label,maxLength:480,description:'Describe the new construction, including hidden parts designed by the host. Preserve required functions.'},
          requirements:{type:'array',maxItems:32,items:{type:'object',additionalProperties:false,required:['text','features'],
            properties:{text:{...label,maxLength:480},features:{type:'array',minItems:1,maxItems:32,uniqueItems:true,items:{type:'string'}}}},
            description:'Original user demands and their critical feature IDs. Keep host assumptions separate.'},
          protect:{type:'array',maxItems:32,items:{type:'object',additionalProperties:false,required:['feature','mode'],
            properties:{feature:{type:'string'},mode:{enum:['SHAPE','PLACEMENT','COUNT','PROFILE']}}},
            description:'Choose one mode per feature. PROFILE preserves planar contour, orientation and in-plane location while allowing axial fit. SHAPE permits remounting. Never duplicate an ID in locked_features.'},
          locked_features:{type:'array',uniqueItems:true,maxItems:32,items:{type:'string',pattern:'^[A-Za-z][A-Za-z0-9_-]{0,31}$'},description:'Preserve exact profiles, machining and placement of these feature IDs across promoted edits.'},
          front_use:{type:'object',additionalProperties:false,required:['feature','modes'],properties:{
            feature:{type:'string',pattern:'^[A-Za-z][A-Za-z0-9_-]{0,31}$'},
            modes:{type:'array',minItems:1,maxItems:64,items:{enum:['SLIDE','FIXED','PROPOSE']}}},
            description:'Only user-required operations for a traced feature, bottom to top. Use PROPOSE for undecided bands.'},
          goals:{type:'array',minItems:1,maxItems:16,items:{type:'object',additionalProperties:false,
            required:['id','label','metric','operator','value'],properties:{
              id:{type:'string',pattern:'^[A-Za-z][A-Za-z0-9_-]{0,31}$'},label,
              basis:{enum:['HOST_PROPOSAL','USER_REQUIREMENT'],description:'Source of the goal. Do not attribute assumptions to the user.'},
              metric:{type:'string',enum:['width_mm','depth_mm','height_mm','clear_height_mm','clear_depth_mm','travel_mm','divider_count','front_count','support_count','part_count','storage_count','rimmed_tray_count']},
              operator:{type:'string',enum:['eq','min','max']},value:{type:'number',exclusiveMinimum:0,maximum:100000}}}}}},
      features:{type:'array',minItems:1,maxItems:32,items:{
      type:'object',additionalProperties:false,required:['id','kind','label','critical','basis'],
      properties:{id:{type:'string',pattern:'^[A-Za-z][A-Za-z0-9_-]{0,31}$'},label,critical:{type:'boolean',description:'True for a required group in the new product. Require distinctive or requested features. Use false for inspiration only. Group identical roles together.'},
        visual:{type:'object',additionalProperties:false,required:['size_px','paths'],properties:{
          max_error_ratio:{type:'number',minimum:0,maximum:0.25,description:'Optional maximum outer envelope error divided by traced front height. Requires a single front photo_trace and complete OUTER path. Use only for comparable front views.'},
          size_px:{type:'array',minItems:2,maxItems:2,items:{type:'integer',minimum:1,maximum:100000}},
          paths:{type:'array',minItems:1,maxItems:16,items:{type:'object',additionalProperties:false,required:['kind','points_px'],
            properties:{kind:{enum:['OUTER','INNER','EDGE','CENTERLINE','DIRECTION','POINT']},
              points_px:{type:'array',minItems:1,maxItems:128,items:pixels(2)}}}}},
          description:'Trace visible outlines, holes, axes and anchors in original pixels. Use EDGE for partial contours. Do not duplicate closing points.'},
        relations:{type:'array',minItems:1,maxItems:32,items:{type:'object',additionalProperties:false,required:['feature','relation'],
          properties:{feature:{type:'string'},relation:{enum:['LEFT_OF','RIGHT_OF','ABOVE','BELOW','INSIDE','TOUCHES','SUPPORTS','ALIGNED']}}}},
        proposal:{type:'object',additionalProperties:false,required:['count','reason'],properties:{count:{type:'integer',minimum:1,maximum:64},reason:label},
          description:'For foot, support, tray, arm or decoration, keep observed count separate from the new proposed count.'},
        photo_trace:{type:'object',additionalProperties:false,required:['size_px','seams_px','handles_px','max_error_ratio'],
          description:'Original image landmarks before design. Pixel origin top left, Y down. Supply bottom-to-top boundary rows [leftX,leftY,rightX,rightY] and a list of [x,y] handle centers per band in the same order. Propose a maximum front-view deviation as a fraction of traced height. Perspective still needs host review.',
          properties:{size_px:{type:'array',minItems:2,maxItems:2,items:{type:'integer',minimum:1,maximum:100000}},
            seams_px:{type:'array',minItems:2,maxItems:65,items:pixels(4)},
            handles_px:{type:'array',minItems:1,maxItems:64,items:{type:'array',maxItems:64,items:pixels(2)}},
            max_error_ratio:{type:'number',minimum:0,maximum:0.25}}},
        handle_counts:{type:'array',minItems:1,maxItems:64,items:{type:'integer',minimum:0,maximum:64},description:'Visible handles per traced band from bottom to top. Must sum to the handle feature count. Attach each with a joint to its front.'},
        smooth_edges:{type:'boolean',description:'Use true on curved fronts to interpolate side edges between traced seam endpoints with cubic Beziers.'},
        seams_mm:{type:'array',minItems:2,maxItems:65,items:{type:'array',minItems:4,maxItems:4,items:{type:'number',minimum:-100000,maximum:100000}},
          description:'For front_zone use count+1 lines traced from the image at proposed scale, bottom to top [left X,left Z,right X,right Z] in mm. Preserve changing offsets, slopes and silhouette. Each side rises strictly.'},
        basis:{type:'string',enum:['HOST_OBSERVATION']},count:{type:'integer',minimum:1,maximum:1000},
        kind:{enum:['body','curved_profile','front_zone','front','drawer','handle','tray','arm','foot','decoration','cover','finish','support','divider','other']}}}}}}
  constructionInputs(list,resume,label)
  const digest={type:'string',pattern:'^[a-f0-9]{64}$'}
  const note={type:'string',minLength:1,maxLength:480}
  resume.inputSchema.properties.review_stage={
    type:'string',enum:['concept','scheme','detail','process','delivery','inspection'],
    description:'Read collaborative_review for this stage separately with the project ID and optional expected_revision. Does not change the design. Follow collaborative_review.agent_step for the next read, failure or evidence group.'}
  resume.inputSchema.properties.host_review={
    type:'object',additionalProperties:false,
    description:'Record a local advisory host assessment only. Include review_stage, expected_revision, request_id and any selection. Copy both digests from collaborative_review. Never use to approve, certify or change calculations.',
    required:['revision_sha256','base_review_sha256','outcome','requirements','usability','risks','check_ids'],
    properties:{revision_sha256:digest,base_review_sha256:{anyOf:[digest,{type:'null'}]},
      outcome:{type:'string',enum:['NO_CONCERN','DISCUSS','REVISE']},requirements:note,usability:note,risks:note,
      feature_notes:{type:'object',minProperties:1,maxProperties:32,propertyNames:{pattern:'^[A-Za-z][A-Za-z0-9_-]{0,31}$'},additionalProperties:label,
        description:'For scheme NO_CONCERN only. Map every required feature ID in plugin.target.feature_links to a short observation about the linked parts and actual result. Omit for no required features.'},
      recheck:{type:'object',additionalProperties:false,required:['finding_sha256','owner','basis'],
        description:'Explicit same-stage follow-up on one open DISCUSS finding. Use identical check_ids. Only a verified in-scope check permits NO_CONCERN. Never closes REVISE or grants release.',
        properties:{finding_sha256:digest,owner:note,basis:note}},
      check_ids:{type:'array',maxItems:32,uniqueItems:true,items:{type:'string',pattern:'^V[0-9]{3,}$'}}}}
  const axis=maximum=>({type:'array',minItems:1,maxItems:15,items:{type:'number',minimum:1,maximum}})
  const scalar={type:['number','string']}
  const coordinate={type:'array',items:scalar,minItems:2,maxItems:2}
  const xyz={...coordinate,minItems:3,maxItems:3}
  const load={type:'object',additionalProperties:false,required:['id','point_mm','force_N'],
    properties:{id:{type:'string'},point_mm:xyz,force_N:xyz}}
  const scenario={type:'object',additionalProperties:false,required:['id','point_loads'],
    properties:{id:{type:'string'},point_loads:{type:'array',maxItems:32,items:load}}}
  const contacts={type:'array',minItems:3,maxItems:32,items:coordinate,description:'Sourced floor contact XY pairs in millimetres on Z=0, relative to the envelope minimum.'}
  const constraints={type:['object','null'],additionalProperties:false,minProperties:1,
    description:'Local requirements. Merge supplied fields. Use locked [] to release locks separately or null to clear. Priorities never authorize edits.',
    properties:{
      locked:{type:'array',uniqueItems:true,items:{type:'string',enum:['width_mm','height_mm','depth_mm','material','thickness_mm','dividers','interior_supports','divider_mount']}},
      min_clear_width_mm:{type:'number',minimum:0.001,maximum:10000},min_clear_height_mm:{type:'number',minimum:0.001,maximum:10000},
      budget:{type:'object',additionalProperties:false,required:['amount','currency'],properties:{amount:{type:'string'},currency:{type:'string',pattern:'^[A-Z]{3}$'}}},
      objective:{type:'string',enum:['deflection','cost','net_yield','features','hardware','balanced']}}}
  const face={type:'string',enum:['front','back','left','right']}
  const sizeList={type:'array',minItems:1,maxItems:4,uniqueItems:true,items:{type:'number',minimum:1,maximum:10000}}
  const length={type:'number',minimum:0.000001,maximum:100000}
  const concepts={
    type:'object',additionalProperties:false,required:['intent','surface','access','sections'],
    description:'Explore one horizontal service surface before choosing construction. Give the function, open faces below it, permitted seams and provisional sections. Use project width_mm, depth_mm, height_mm. Composes webs, beam/post lines and mixed systems, checks each locally and iterates. Read only on continue with expected_revision. Never authorizes production.',
    properties:{
      intent:{type:'string',minLength:1,maxLength:300,description:'Functional job in the user’s language. Translate it into explicit functional fields.'},
      surface:{type:'string',enum:['continuous','seams_allowed']},
      access:{type:'array',items:face,maxItems:4,uniqueItems:true,description:'Required open sides below the deck. Use [] if unrestricted.'},
      screen:{...face,description:'Required full-height web beneath the deck on this side.'},
      min_clear_height_mm:length,min_opening_mm:length,max_parts:{type:'integer',minimum:1,maximum:100000},
      sections:{type:'object',required:['deck_mm'],additionalProperties:false,
        description:'Provisional section sizes. Include web_mm for solid bearings and both post_mm (square) and rail_height_mm for frames. Supply both families to explore mixed systems.',
        properties:{deck_mm:sizeList,web_mm:sizeList,post_mm:sizeList,rail_height_mm:sizeList}},
      service:{type:'object',required:['source'],additionalProperties:false,minProperties:2,
        description:'Sourced values for this surface only. Uniform total deck load including deck self-weight. Use one effective modulus for all beams. Omit unknown values.',
        properties:{source:{type:'string',minLength:1,maxLength:240},load_N:{type:'number',minimum:1e-9,maximum:1e9},
          elastic_modulus_MPa:{type:'number',minimum:1e-9,maximum:1e9},deflection_limit_mm:length}},
      objective:{type:'string',enum:['volume','parts','deflection'],default:'volume'},
      solve_budget:{type:'integer',minimum:1,maximum:32,description:'Optional separate continuous single-bay study. Enumerate when possible, otherwise order coupled sections by inverse bending targets. Read-only D rows. Omit verify_grid. Replaces the round search for this call.'},
      verify_grid:{type:'boolean',description:'Separately replay up to 32 access-compatible single-bay combinations. Supplemental G IDs are read-only and never search winners.'},
      max_rounds:{type:'integer',minimum:1,maximum:4,default:3}
    }}
  resume.inputSchema.properties.concept_draft={
    type:'object',additionalProperties:false,required:['study_sha256','candidate_id'],
    description:'Only with edit authority, current guide.resume and fresh request_id. Recompute and draft one eligible all-panel concept. No approval or export.',
    properties:{study_sha256:digest,candidate_id:{type:'string',pattern:'^S[0-9]{2}$'}}}
  for(const tool of list){
    const observations=tool.inputSchema.properties.observations
    if(observations){
      tool.inputSchema.properties.concepts=concepts
      tool.inputSchema.properties.correction_scope={type:'object',minProperties:1,additionalProperties:false,
        description:'Host layouts only. Record user-authorized dimensional corrections with a sourced parameter update. Example {"width_mm":[550,850]} keeps the other layout choices and material fixed. The original envelope can be outside the range. The host can narrow an existing range only. It cannot remove or widen it.',
        properties:Object.fromEntries(['width_mm','height_mm','depth_mm','thickness_mm'].map(k=>[k,
          {type:'array',minItems:2,maxItems:2,items:{type:'number',minimum:1,maximum:k==='thickness_mm'?150:10000}}]))}
      observations.description='Provisional choices only. Supply the candidate panel layout explicitly. Put user requirements in changes. Read plugin.overridden_suggestions on the result. Never guess loads, limits, prices or evidence.'
      observations.properties={...observations.properties,
        construction:{type:'string',enum:['spans','sheet']},sides:{type:'integer',minimum:0,maximum:2},
        top:{type:'boolean'},bottom:{type:'boolean'},
        dividers:{type:'integer',minimum:0,maximum:10,description:'Number of interior shelf levels. Two shelves means 2, even with no vertical partitions.'},
        thickness_mm:{type:'number',minimum:1,maximum:150},band_mm:{type:'number',minimum:0,maximum:20},
        back_mm:{type:'number',minimum:0,maximum:150}}
    }
    const changes=tool.inputSchema.properties.changes
    if(!changes)continue
    changes.description='Reported requirements. They cannot confirm user authority, release a restriction or approve an export.'
    changes.properties={...changes.properties,design_constraints:constraints,floor_contacts_mm:contacts,stability:{type:'object',
      additionalProperties:false,required:['source','mass_kg','center_of_mass_mm','gravity_m_s2','min_tipping_margin_mm','load_cases'],
      properties:{source:{type:'string',minLength:1,maxLength:240},mass_kg:scalar,center_of_mass_mm:xyz,gravity_m_s2:scalar,
        min_tipping_margin_mm:scalar,friction_coefficient:scalar,load_cases:{type:'array',minItems:1,maxItems:8,items:scenario},
        contact_options_mm:{type:'array',maxItems:8,items:contacts}},
      description:'Local whole-assembly case. Supply source, mass_kg, center_of_mass_mm [x,y,z], gravity_m_s2, min_tipping_margin_mm, load_cases [{id,point_loads:[{id,point_mm,force_N}]}], optional friction_coefficient and contact_options_mm. Applied loads are additional to the mass. Use sourced values only.'}}
  }
  const metrics=['deflection','net_yield','cost','parts','hardware','features','reserve_N']
  resume.inputSchema.properties.optimization={
    type:'object',additionalProperties:false,
    description:'Local panel study only. Use separately. Compare automatically, then draft only inside user-authorized choices with guide.resume and a new request_id. Never approves or exports.',
    properties:{
      mode:{type:'string',enum:['compare','draft'],default:'compare'},
      max_rounds:{type:'integer',minimum:1,maximum:4,default:3,description:'Small explicit grids up to 16 combinations including the baseline are enumerated. Larger grids use failed checks to combine alternatives. Up to 15 per round. Use 1 for a single grid. Draft only within explicit authorized choices.'},
      min_gain:{type:'number',minimum:0,maximum:1000000000,default:0,description:'Minimum positive incremental gain in objective units or balanced points.'},
      reuse_experience:{type:'boolean',default:true,description:'Recheck compatible locally reviewed methods in automatic comparisons only.'},
      objective:{type:'string',enum:[...metrics,'balanced','stability_margin_mm','clearance_mm'],
        description:'Omit to follow the diagnosis. A failed span with available stock yield defaults to the balanced comparison unless a different priority or physical threshold applies. Read files.decision and decision.comparison for evidence. Use stability_margin_mm separately for floor patterns or balanced for tradeoffs. Maximize yield, clearance, stability margin and minimum rated joint reserve, minimize other metrics.'},
      weights:{type:'object',additionalProperties:false,minProperties:2,
        description:'Only for balanced. Set 2 or more priorities. Cost requires complete prices and reserve_N requires declared ratings.',
        properties:Object.fromEntries(metrics.map(k=>[k,{type:'integer',minimum:1,maximum:100}]))},
      choices:{type:'object',additionalProperties:false,
        description:'Alternatives, including keeping each current value. Up to 15 neighbors per round. A single grid permits 16 combinations including the baseline. Omit for read-only diagnosis and automatic comparisons.',
        properties:{floor_contacts_mm:{type:'array',items:contacts,minItems:1,maxItems:15},width_mm:axis(10000),height_mm:axis(10000),depth_mm:axis(10000),thickness_mm:axis(150),
          interior_supports:{type:'array',minItems:1,maxItems:3,items:{type:'integer',minimum:0,maximum:2},
            description:'Interior uprights dividing every shelf level into equal bays. Use full load per bay. Requires permission to change openings.'},
          divider_mount:{type:'array',minItems:1,maxItems:2,items:{type:'string',enum:['FIXED','REMOVABLE']}},
          joint_rules:{type:'array',minItems:1,maxItems:15,items:{type:'object',minProperties:1,maxProperties:120,additionalProperties:{type:'string'}},
            description:'Alternative maps of existing joint IDs to specific catalog SKUs. Preserve unlisted rules. Never infer capacities.'},
          material:{type:'array',minItems:1,maxItems:3,items:{type:'string',enum:['MDF','particleboard','plywood']}}}},
      study_sha256:{type:'string',pattern:'^[a-f0-9]{64}$',description:'Optional draft guard from compare with identical objective and choices.'}
    }}
  return list
}

// Keep the historical panel schema out of normal tool discovery.
function tool(name,description,properties,required,readOnlyHint=true){
  return {name,description,inputSchema:{type:'object',additionalProperties:false,properties,required},
    annotations:{readOnlyHint,openWorldHint:false}}
}

export function desktopTools(){
  const [start,resume]=structuredClone(tools)
  const p=resume.inputSchema.properties
  const text={type:'string',minLength:1,maxLength:160}
  const object={type:'object',additionalProperties:true}
  const context={project_id:{type:'string',pattern:'^[0-9a-f]{32}$'},expected_revision:p.expected_revision,expected_revision_sha256:p.expected_revision_sha256}
  const method={method:text,inputs:object}
  const project={...context,project_id:{type:'string',pattern:'^(?:[0-9a-f]{32}|recent|environment|workspace)$'},
    intent:p.intent,handoff:p.handoff,restore_revision:p.restore_revision,confirm_scale_sha256:p.confirm_scale_sha256,
    request_id:p.request_id,reply:{type:'string',maxLength:4000},design_result:p.design_result,rebuild:p.rebuild,observation:p.observation,
    search:{type:'string',maxLength:120},read:p.read,source_sha256:{type:'string',pattern:'^[a-f0-9]{64}$'},
    historical:{...object,description:'Existing panel revisions only. Pass historical continuation fields without project_id.'}}
  if(!p.read)delete project.read
  resume.inputSchema.properties=project
  resume.description='Use workspace alone for local access, recent to find a project, or reply resume or history with an ID. Use reply audit with guide.resume for a read-only snapshot digest check. Copy guide.resume including expected_revision_sha256. Use a fresh request_id to save design_result or rebuild, update intent, restore_revision or handoff. Older panel records can resume in place or use reply migrate with expected_revision to copy to a free project.'
  const operations=[
    tool('i2p_discover','List local engineering methods or describe one method with input structure, units, assumptions and example. No project needed.',
      {query:text,industry:{type:'string',enum:['general','panel_furniture']},method:text},[]),
    tool('i2p_compute','Run one discovered engineering method, including panel.analyze. Conditional result only. No project, file writes or production approval.',method,['method','inputs']),
    tool('i2p_observe','Observe a saved model. Use view for reference and model images, summary, ray, measure, section, compare, selection or appearance (only an explicitly shared request). Reacquire picks after each edit.',
      {...context,observation:p.observation},['project_id','expected_revision','observation']),
    tool('i2p_record','List/get evidence or save a recomputed result in a named slot. Save requires method, inputs, inputs_origin for every input and targets (model, part IDs or mesh IDs). Supply previous_id when replacing a slot. Optional geometry_inputs maps omitted mm inputs to {mesh,axis} or {picks:[two pinned ray picks]}. For engineering.floor_equilibrium supply geometry_inputs.bodies with support_basis, uncertainty_mm and groups of {id,targets,density_kg_m3,source} covering each mesh once.',
      {...context,...method,action:{type:'string',enum:['save','get','list']},slot:text,revision:{type:'integer',minimum:1},
       use:{type:'string',enum:['operating','excluded_boundary']},exclusion:text,
       dependencies:{type:"array",items:text},targets:{type:'array',items:text},previous_id:{type:'string',pattern:'^[a-f0-9]{64}$'},
       inputs_origin:{type:'object',additionalProperties:{type:'string',enum:['assumption','host_proposal','user_requirement','material_catalog','external_measurement']}},
       geometry_inputs:object},['action','project_id','expected_revision'],false),
    tool('i2p_artifact','Use panel.analyze for panel design files (STEP, GLB, drawings, BOM, DXF, layout, assembly and inspection), profile.design for shaped part sheets and joints, or cad.panel / cad.profile for CAD only. Explicit inputs, verify correspondence to the saved mesh. Does not change the design revision. Use i2p_discover for the method example.',
      {...context,method:{type:'string',enum:['cad.panel','cad.profile','panel.analyze','profile.design']},inputs:object},['project_id','expected_revision','method','inputs'],false)]
  return [start,resume,...operations,structuredClone(fieldTool)]
}

export async function createRuntime(options={}){
  const env=options.env??process.env
  const paths=localPaths(env,!options.probe||options.setup)
  const {dir,runs,home,config,knowledge}=paths
  const root=fileURLToPath(new URL('.',import.meta.url))
  const workspace=(open=false)=>refresh(paths,root,env.I2P_PYTHON,env.I2P_LOCAL_WEB,open)
  const list=()=>desktopTools().filter(t=>!options.softwareOnly||t.name!==fieldTool.name)
  // Registration and independent calculations do not open a workspace.
  const observe=observer(config,options.native||(options.stdio&&env.I2P_CONNECTOR))
  const ready=Promise.resolve()
  let opened=false,storage
  async function ensureStore(){
    storage??=prepareWorkspace(paths).catch(error=>{storage=null;throw error})
    await storage
  }
  const note=async stage=>{
    if(!observe)return
    try{await ready;await observe(stage)}catch{ /* Tool calls surface startup failures. */ }
  }
  async function call(name,args,signal){
    if(name==='i2p_discover'||name==='i2p_compute')return engineeringCall(env,null,name,args,signal)
    await ensureStore()
    if(name==='i2p_record'||name==='i2p_artifact'){
      const result=await engineeringCall(env,paths,name,args,signal)
      if(opened&&result.ok&&name==='i2p_record'&&args.action==='save'&&!options.probe)
        result.workspace=await workspace().catch(()=>({available:false}))
      return result
    }
    if(name==='i2p_observe'){
      if(!args?.observation||Object.keys(args).some(k=>!['project_id','expected_revision','expected_revision_sha256','observation'].includes(k)))
        return {ok:false,error:'OBSERVATION_ONLY'}
      return project(env,paths,'i2p_project_continue',args,signal)
    }
    if(name==='i2p_project_continue'&&args?.historical){
      const {historical,...scope}=args
      if(typeof historical!=='object'||Array.isArray(historical)||['project_id','expected_revision','design_result','rebuild','observation'].some(k=>Object.hasOwn(historical,k)))
        return {ok:false,error:'INVALID_HISTORICAL_REQUEST'}
      args={...historical,...scope}
    }
    if(!options.softwareOnly&&name==='i2p_project_continue'&&args?.project_id==='environment'&&
       typeof args.reply==='string'&&/^input( |$)/.test(args.reply))return inputHelp(args,historicalTools())
    if(name==='i2p_project_continue'&&args?.project_id==='workspace'){
      if(options.softwareOnly||Object.keys(args).length!==1)return {ok:false,error:'WORKSPACE_ONLY'}
      const view=await workspace()
      opened=true
      view.access=await workspaceAccess(view)
      await note('workspace')
      return {ok:true,execution:'local',version:pluginVersion,workspace:view}
    }
    const result=!options.softwareOnly&&name===fieldTool.name
      ?await capture(knowledge,root,env.I2P_PYTHON,args,signal)
      :await project(env,paths,name,args,signal)
    // A committed operation must not look retryable if only the subsequent refresh failed.
    if(opened&&result.ok&&!options.probe)result.workspace=await workspace().catch(error=>({available:false,error:error.message}))
    if(!options.softwareOnly&&name==='i2p_project_continue'&&/^[a-f0-9]{32}$/.test(args?.project_id)&&args.reply!=='resume')
      result.recover={project_id:args.project_id,reply:'resume'}
    return result
  }
  return {paths,home,note,ready,desktop:!options.softwareOnly,runsRoot:runs,workspaceRoot:dir,workspace,list,call,version:pluginVersion,
    check:async()=>({...await call('i2p_project_continue',{project_id:'environment'}),tools:list().map(t=>t.name),version:pluginVersion})}
}
