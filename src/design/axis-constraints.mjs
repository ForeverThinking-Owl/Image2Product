import {scaled,requireValue as check} from '../engineering/dimensions.mjs'
import {layoutMethods} from '../engineering/layout.mjs'

const axes=['x','y','z']
const numeric={type:'number',minimum:0,maximum:1e5}
const positive={...numeric,minimum:1e-6}
const id={type:'string',pattern:'^[a-zA-Z][a-zA-Z0-9_-]{0,63}$'}
const identifier=new RegExp(id.pattern)
const segment={
  id,after:{anyOf:[id,{type:'null'}]},gap_mm:numeric,lock_position:{type:'boolean'},
  part_ids:{type:'array',items:id,minItems:1,maxItems:64,uniqueItems:true}
}
const properties={
  frame:{type:'string',const:'world'},unit:{type:'string',const:'mm'},axis:{type:'string',enum:axes},start_mm:{...numeric,minimum:-1e5},
  span_mm:positive,min_edge_mm:numeric,
  segments:{type:'array',minItems:2,maxItems:30,items:{type:'object',additionalProperties:false,
    description:'One serial occupancy per group. Use size_mm for fixed segments and min_size_mm for the single remainder. after is null at the first segment. gap_mm precedes this segment.',
    properties:{...segment,size_mm:positive,min_size_mm:positive},required:Object.keys(segment),
    oneOf:[{required:['size_mm']},{required:['min_size_mm']}]}}
}

export function axisSchema(apply){
  return structuredClone({type:'object',additionalProperties:false,
    description:'Supply candidate_id and all four expected revision/draft stamps. Reuse the saved layout if omitted. Axis-aligned boxes, world millimetres only.',
    properties:{layout:{type:'object',properties:{...properties,end_gap_mm:{...numeric,description:'Optional trailing boundary gap. Omit for zero.'}},
      additionalProperties:false,required:Object.keys(properties)},
      target_span_mm:positive,...(apply?{preview_sha256:{type:'string',pattern:'^[0-9a-f]{64}$'}}:{})},
    required:apply?['target_span_mm','preview_sha256']:['target_span_mm']})
}

export function fields(value,keys){
  check(value&&typeof value==='object'&&!Array.isArray(value),'AXIS_OBJECT_REQUIRED')
  for(const k of keys)check(Object.hasOwn(value,k),'AXIS_MISSING '+k)
  for(const k of Object.keys(value))check(keys.includes(k),'AXIS_UNKNOWN '+k)
}
function dimension(x,name,lo=0){
  check(Number.isFinite(x)&&x>=lo&&x<=1e5,'AXIS_INVALID '+name)
  return x
}
function sum(terms){
  const {ticks,number}=scaled(terms)
  return number(ticks.reduce((s,v)=>s+v,0n))
}

// Project one occupancy per segment into the existing member layout solver.
// Its two transverse dimensions are normalized; physical parts retain theirs.
export function solveAxis(layout){
  fields(layout,[...Object.keys(properties),...(layout?.end_gap_mm!==undefined?['end_gap_mm']:[])])
  const {axis,frame,unit,start_mm,span_mm,segments,end_gap_mm=0}=layout
  check(unit==='mm'&&frame==='world'&&axes.includes(axis),'AXIS_REQUIRE_WORLD_MM_X_Y_Z')
  dimension(start_mm,'start_mm',-1e5)
  dimension(span_mm,'span_mm',1e-6)
  dimension(layout.min_edge_mm,'min_edge_mm')
  // 3 envelope parameters, N widths and N-1 gaps must fit the 64-name method limit.
  check(Array.isArray(segments)&&segments.length>=2&&segments.length<=30,'AXIS_REQUIRE_2_TO_30_SEGMENTS')
  const valid=s=>typeof s==='string'&&identifier.test(s)
  const names=new Set(),parts=new Set(),next=new Map(),costs=[dimension(end_gap_mm,'end_gap_mm')]
  let free
  for(const row of segments){
    const fixed=Object.hasOwn(row??{},'size_mm')
    fields(row,[...Object.keys(segment),fixed?'size_mm':'min_size_mm'])
    check(valid(row.id)&&!names.has(row.id),'AXIS_UNIQUE_SEGMENT_REQUIRED')
    names.add(row.id)
    check((row.after===null||valid(row.after))&&!next.has(row.after),'AXIS_REQUIRE_SERIAL_ANCHORS')
    next.set(row.after,row)
    check(typeof row.lock_position==='boolean','AXIS_INVALID lock_position')
    check(Array.isArray(row.part_ids)&&row.part_ids.length&&row.part_ids.length<=64,'AXIS_PART_IDS_REQUIRED')
    for(const part of row.part_ids){
      check(valid(part)&&!parts.has(part),'AXIS_UNIQUE_PART_REQUIRED')
      parts.add(part)
    }
    costs.push(dimension(row.gap_mm,'gap_mm'))
    if(fixed)costs.push(dimension(row.size_mm,'size_mm',1e-6))
    else{
      check(!free,'AXIS_REQUIRE_ONE_REMAINDER')
      dimension(row.min_size_mm,'min_size_mm',1e-6)
      free=row
    }
  }
  check(free,'AXIS_REQUIRE_ONE_REMAINDER')
  const order=[]
  for(let row=next.get(null);row;row=next.get(row.id))order.push(row)
  check(order.length===segments.length,'AXIS_MISSING_ANCHOR_OR_CYCLE')
  const free_mm=sum([span_mm,...costs.map(x=>-x)])
  check(free_mm>=free.min_size_mm,'AXIS_INCREASE_SPAN minimum_mm='+sum([...costs,free.min_size_mm]))
  const first=order[0].gap_mm
  const values_mm={width:sum([span_mm,-first,-end_gap_mm]),depth:1,height:1}
  const clearances=[]
  const members=order.map((row,i)=>{
    const w='w'+i,g='g'+i
    values_mm[w]=row.size_mm??free_mm
    if(i){
      values_mm[g]=row.gap_mm
      clearances.push({from:'m'+(i-1),to:'m'+i,axis:'x',minimum:g})
    }
    return {id:'m'+i,size:[w,'depth','height'],relative_to:i?'m'+(i-1):'envelope',
      align:[i?'after':'min','min','min'],offset:[i?g:'0','0','0']}
  })
  const result=layoutMethods['geometry.member_layout']({definition:{members,arcs:[],clearances},values_mm})
  check(!result.geometry_error&&!result.missing_parameters,'AXIS_LAYOUT '+(result.geometry_error??result.missing_parameters))
  check(result.clearances.every(c=>c.actual_mm>=c.minimum_mm),'AXIS_CLEARANCE_CONFLICT')
  const targets=new Map()
  for(const [i,p] of result.parts.entries()){
    const row=order[i],origin=sum([start_mm,first,p.origin_mm.x])
    for(const part of row.part_ids)targets.set(part,{origin,size:p.size_mm.x,lock_position:row.lock_position})
  }
  return {targets,free_mm,index:axes.indexOf(axis)}
}

// Recheck on every compilation, including direct patches and selective undo.
export function verifyAxis(graph,layout,edgeClearance){
  const {targets,index}=solveAxis(layout)
  const p=graph.parameters
  check([p.width_scale,p.depth_scale,p.height_scale].every(s=>s===1),'AXIS_UNSUPPORTED_SCALE')
  for(const group of p.subassemblies)
    check(!group.part_ids.some(id=>targets.has(id)),'AXIS_UNSUPPORTED_GROUP_TRANSLATION')
  for(const connection of Object.values(p.connections))
    check(!connection.parts.some(id=>targets.has(id)),'AXIS_REVIEW_CONNECTION')
  for(const [id,t] of targets){
    const part=graph.inputs.parts[id]
    check(part&&Object.hasOwn(graph.inputs.parts,id),'AXIS_UNKNOWN_PART '+id)
    check(part.profile.type==='box'&&!part.drills&&!part.machining&&
      part.axes.every((v,i)=>v.every((x,j)=>x===Number(i===j))),'AXIS_UNSUPPORTED_FRAME_OR_SHAPE '+id)
    check(part.origin_mm[index]===t.origin&&part.size_mm[index]===t.size,'AXIS_CONSTRAINT_MISMATCH '+id)
    const stock=graph.cmf_by_part[id].thickness_mm
    check(stock==null||Math.abs(stock-part.size_mm[2])<=1e-6,'MATERIAL_THICKNESS_MISMATCH '+id)
    for(const h of part.holes??[]){
      const edge=edgeClearance(part.profile,part.size_mm,h.x,h.y,h.diameter/2)
      check(edge!==null&&edge>=layout.min_edge_mm,'AXIS_HOLE_MARGIN '+id+' '+h.id)
    }
  }
  return {targets,index}
}
