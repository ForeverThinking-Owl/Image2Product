import {requireValue as check,range,integer} from './dimensions.mjs'
import {createHash} from 'node:crypto'

const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
export const views=['analyze','parts','connections','structure','assembly','materials','cost','quality'].map(k=>'panel.'+k)
const axis=['x','y','z']
const vec=([x,y,z])=>({x,y,z})
const box=(o,d)=>[o,o.map((n,i)=>n+d[i])].map(a=>a.map(n=>Math.round(n*1e7)))
const pad=i=>String(i).padStart(2,'0')
export const fields=['width_mm','depth_mm','height_mm','thickness_mm','material','top','bottom','sides','back_mm','band_mm','dividers',
 'load_N','deflection_limit_mm','elastic_modulus_MPa','density_kg_m3','width_limit_mm','height_limit_mm','depth_limit_mm','sheet_rates','currency_code']

// Compare complete cut trees for each stock family in both coordinate orientations.
// Unspecified purchasing inputs are strictly trial layouts, never supplier evidence.
function stock(groups,run,total){
  const plans=[]
  for(const [thickness_mm,rows] of groups){
    const material_id='M00'
    const stock=[[2440,1220],[2800,2070]]
    const viable=[]
    for(const options of [stock,...stock.map(x=>[x])]){
      const alternatives=[]
      for(const flip of [false,true]){
        const grain_axis=flip?'V':'U'
        const dims=([u,v])=>flip?{u_mm:v,v_mm:u}:{u_mm:u,v_mm:v}
        const pieces=rows.map(({id,blank_mm})=>({id,...dims(blank_mm),allow_rotate:true,grain_axis,thickness_mm,material_id}))
        const stock_options=options.map((pair,i)=>({stock_id:'S'+pad(i),kind:'NEW_STOCK',grain_axis,available_sheets:total,
          minimum_remnant_mm:{u_mm:200,v_mm:100},stock:{...dims(pair),thickness_mm,material_id,kerf_mm:3.2,
            trim_mm:{uMin:5,uMax:5,vMin:5,vMax:5},max_sheets:total}}))
        const request={stock_options,pieces}
        const solution=run('stock','manufacturing.nesting_optimize',{...request,max_search_evaluations:100000})
        if(solution.sheets)alternatives.push({data:{...request,sheets:solution.sheets},report:solution.report})
      }
      const rank=(a,b)=>a.report.sheets-b.report.sheets||a.report.raw_stock_area_mm2-b.report.raw_stock_area_mm2||a.report.cut_count-b.report.cut_count
      const option=alternatives.sort(rank)[0]
      if(option){
        const verified=run('stock','manufacturing.nesting_verify',option.data)
        check(verified.ok,'STOCK_REPLAY_FAILED')
        viable.push({...option,verified,rank})
      }
    }
    if(!viable.length){plans.push({thickness_mm,status:'INCOMPLETE'});continue}
    const best=viable.sort(viable[0].rank)[0]
    const {report,cut_sequence}=run('stock','manufacturing.nesting_verify',best.data)
    plans.push({thickness_mm,status:'TRIAL',sheets:best.data.sheets,stock_options:best.data.stock_options,report,cut_sequence})
  }
  return plans
}

export function analyze(input,compute,pricing=false,levels,sides={}){
  check(input&&Object.keys(input).every(k=>fields.includes(k)),'UNSUPPORTED_PANEL_FIELD')
  const {width_mm:w,height_mm:h,depth_mm:d,thickness_mm:t,back_mm:b,dividers:n,band_mm:band,top,bottom,material}=input
  for(const x of [w,h,d,t])range(x,1,10000)
  integer(n,0,11);range(b,0,d-1);range(band,0,Math.min(20,d-b-1))
  check(input.sides===2&&[top,bottom].every(k=>typeof k==='boolean')&&typeof material==='string'&&material.trim()&&material.length<=100,'PANEL_REQUIREMENTS')
  const left=sides.S01?.actual_mm??t,right=sides.S02?.actual_mm??t
  const span=w-left-right,depth=d-b,clear=h-t*(+top+ +bottom)
  check(span>0&&clear>t*n&&n+top+bottom>0,'NO_CLEAR_SPACE')
  const parts={},bindings=[],results=new Map(),connections={},operations=[],checks=[],loads={},criteria=[],groups=new Map()
  function run(target,method,args){
    const key=sha([method,args])
    if(!results.has(key))results.set(key,compute(method,args))
    const r=results.get(key)
    bindings.push({target,algorithm:method,input_sha256:r.input_sha256,result_sha256:r.result_sha256})
    return r.result
  }
  const review=(area,target,metric,ok,value=null,limit=null)=>checks.push({area,target,metric,value,limit,
    status:ok===null?'INCOMPLETE':ok?'WITHIN_ASSUMPTIONS':'FAIL'})
  function op(kind,part_ids,values={},predecessors=[]){
    const id='OP'+String(operations.length+1).padStart(4,'0')
    operations.push({id,kind,part_ids,values,quantity:1,predecessors})
    return id
  }
  const gap=n?run('layout','geometry.even_openings',{span_mm:clear,thickness_mm:t,divider_count:n}).value_mm:clear
  function add(id,role,origin,size,axes){
    const size_mm=vec(size),finished_mm=[...axes].map(k=>size_mm[k])
    parts[id]={id,role,origin_mm:vec(origin),size_mm,axes,finished_mm,material:role==='back'?'PENDING':material}
  }
  add('S01','support',[0,0,0],[left,depth,h],'zyx')
  add('S02','support',[w-right,0,0],[right,depth,h],'zyx')
  let index=0
  const shelf=(role,z)=>add('H'+pad(++index),role,[left,0,z],[span,depth,t],'xyz')
  if(top)shelf('upper_span',h-t)
  if(bottom)shelf('lower_span',0)
  if(levels)check(Array.isArray(levels)&&levels.length===n&&levels.every(Number.isFinite),'INVALID_DIVIDER_LEVELS')
  const positions=levels??Array.from({length:n},(_,i)=>(+bottom)*t+(i+1)*gap+i*t)
  const openings=positions.concat(h-(+top)*t).map((z,i)=>z-(i?positions[i-1]+t:(+bottom)*t))
  check(openings.every(x=>x>0),'NO_CLEAR_SPACE')
  for(const z of positions)shelf('divider',z)
  if(b)add('B01','back',[0,depth,0],[w,b,h],'zxy')
  const rows=Object.values(parts),ids=Object.keys(parts)
  const contacts=run('assembly','geometry.face_contacts',{parts:rows.map(({id,origin_mm,size_mm})=>({id,origin_mm,size_mm}))}).contacts
  const topology=run('assembly','geometry.contact_graph',{nodes:ids,edges:contacts.map(c=>[c.from,c.to])})
  const envelope={x:w,y:d,z:h}
  review('geometry','project','envelope',['width','height','depth'].every((k,i)=>!Object.hasOwn(input,k+'_limit_mm')||
    [w,h,d][i]<=range(input[k+'_limit_mm'])),envelope)
  const moves={},prepared={},trials=[]
  const boxes=rows.map(p=>box(Object.values(p.origin_mm),Object.values(p.size_mm)))
  for(const [i,p] of rows.entries()){
    const {id,finished_mm:[u,v,z]}=p
    const bands={uMin:0,uMax:0,vMin:p.axes==='xyz'?band:0,vMax:0}
    const blank=run(id,'manufacturing.panel_blank',{finished_u_mm:u,finished_v_mm:v,bands})
    p.bands=bands;p.blank_mm=[blank.blank_u_mm,blank.blank_v_mm,z]
    if(!groups.has(z))groups.set(z,[])
    groups.get(z).push(p)
    prepared[id]=op('PANEL_CUT',[id],{size_mm:p.blank_mm})
    if(bands.vMin)prepared[id]=op('EDGE_BAND',[id],{edge:'vMin',mm:band},[prepared[id]])
    // Process inspection and engineering acceptance have separate scopes.
    const offsets=axis.flatMap((k,j)=>[-1,1].map(sign=>axis.map((_,a)=>a===j?sign*Math.round((envelope[k]+60)*1e7):0)))
    moves[id]=run(id,'geometry.sweep_matrix',{mover:boxes[i],obstacles:boxes.filter((_,j)=>j!==i),offsets,workspace:null})
    if(p.role==='divider'){
      const args={span_mm:span,depth_mm:depth-band,thickness_mm:t,total_load_N:input.load_N,elastic_modulus_MPa:input.elastic_modulus_MPa}
      const r=args.total_load_N!=null&&args.elastic_modulus_MPa?run(id,'engineering.shelf_beam',args):null
      loads[id]={inputs:args,result:r}
      review('structure',id,'max_deflection',r&&input.deflection_limit_mm?r.max_deflection_mm<=input.deflection_limit_mm:null,
        r?.max_deflection_mm,input.deflection_limit_mm)
    }
  }
  for(const c of contacts){
    const pair=[c.from,c.to].sort(),key='J.'+pair.join('.')+'.'+c.normal_axis
    const rear=pair.includes('B01'),axisIndex=axis.indexOf(c.normal_axis)
    const bounds=[...c.face_bounds].sort((a,b)=>(b.max_mm-b.min_mm)-(a.max_mm-a.min_mm))
    const [long,short]=bounds
    const offset=rear?0:band,length=long.max_mm-long.min_mm-offset
    const usable=length-80,count=usable>=24?Math.ceil(usable/(rear?380:400))+1:0
    const positions=count?run(key,'geometry.centered_row',{span_mm:length,count,pitch_mm:usable/(count-1)}).positions_mm:[]
    const fittings=[]
    connections[key]={...c,id:key,parts:pair,joint_type:rear?'SCREW':'DOWEL',status:'CANDIDATE',fittings}
    for(const [i,position] of positions.entries()){
      const id=key+'.'+(i+1),point=axis.map(k=>k===long.axis?long.min_mm+offset+position:k===short.axis?(short.min_mm+short.max_mm)/2:c.coordinate_mm)
      const dependencies=pair.map((part,j)=>op(rear?(j?'THREAD_ENVELOPE':'COUNTERSINK'):'DOWEL_BORE',[part],
        {connection:key,fitting:id,point_mm:point,status:'PROPOSED'},[prepared[part]]))
      trials.push(op('TRIAL_FITTING',pair,{fitting:id},dependencies))
      const sign=rear||pair.includes('S02')?1:-1
      const access=[18,120].map(size=>{
        const lower=point.map((x,j)=>j===axisIndex?x+(sign===1?0:-size):x-9)
        const mover=box(lower,axis.map((_,j)=>j===axisIndex?size:18))
        return run(id,'geometry.sweep_matrix',{mover,obstacles:boxes.filter((_,j)=>!pair.includes(ids[j])),
          offsets:[axis.map((_,j)=>j===axisIndex?sign*600000000:0)],workspace:null})
      })
      fittings.push({id,point_mm:point,access})
    }
    review('assembly',key,'interface_variation',count?null:false)
  }
  for(const p of rows)review('material',p.id,'stock_match',null,p.material)
  const layouts=stock(groups,run,rows.length)
  const inspected=ids.map(id=>op('INSPECT',[id],{},[prepared[id]]))
  const assemble=op('ASSEMBLE',ids,{},[...inspected,...trials])
  op('INSPECT',ids,{},[assemble])
  const route=topology.connected&&Object.values(moves).some(r=>r.hits.some(x=>!x.length))
  review('manufacturing','project','features_exportable',null)
  review('assembly','project','installation_route',route?null:false)
  review('manufacturing','project','stock_layout',layouts.every(x=>x.report)?true:null)
  review('inspection','project','inspection_plan',null)
  for(const [key,v] of Object.entries({deflection_limit_mm:input.deflection_limit_mm,density_for_mass:input.density_kg_m3,
    fit_limits:null,fitting_qualification:null,stability:null,stock_specification:null,total_load_N:input.load_N})){
    if(v!=null)range(v,0,1e9)
    review('evidence','project',key,v==null?null:true,v)
  }
  const lines=layouts.map(({thickness_mm,report})=>{
    const rate=input.sheet_rates?.[thickness_mm],quantity=report?.sheets??null
    if(rate!=null)range(rate,0,1e9)
    return {thickness_mm,quantity,unit_cost:rate??null,amount:rate!=null&&quantity?rate*quantity:null}
  })
  if(input.sheet_rates)check(/^[A-Z]{3}$/.test(input.currency_code),'CURRENCY_REQUIRED')
  const cost={lines,currency:input.currency_code??null,stock_only:lines.every(r=>r.amount!=null)?lines.reduce((n,r)=>n+r.amount,0):null}
  criteria.push(...checks.filter(c=>['max_deflection','interface_variation'].includes(c.metric)))
  if(pricing)review('cost','project','stock_cost',cost.stock_only===null?null:true,cost.stock_only)
  const blockers=checks.filter(c=>c.status==='FAIL'||c.status==='INCOMPLETE')
  const status=blockers.some(r=>r.status==='FAIL')?'FAIL':blockers.length?'INCOMPLETE':'WITHIN_ASSUMPTIONS'
  const ir={schema_version:'i2p-product/2.0',parts,connections,operations,loads,criteria,layouts,envelope_mm:envelope,
    clear_height_mm:levels?Math.min(...openings):gap,...(levels?{openings_mm:openings}:{}),installation:{topology,moves},recipe:input,engineering_status:status,production_release:'NONE'}
  const summary={completion:{design:'COMPLETE',engineering:status,stock_basis:'TRIAL',production_release:'NONE'},status,
    areas:Object.fromEntries(checks.map(c=>[c.area,checks.some(q=>q.area===c.area&&q.status==='FAIL')?'FAIL':blockers.some(q=>q.area===c.area)?'INCOMPLETE':'WITHIN_ASSUMPTIONS'])),
    blockers,counts:{parts:rows.length,connections:contacts.length,operations:operations.length,loads:n,criteria:criteria.length},
    checks:checks.length,calculations:results.size,applications:bindings.length,model_sha256:sha(ir),report_sha256:sha(checks)}
  return {ir,bindings,summary,checks,cost}
}

export function panelView(method,input,compute){
  const {ir,bindings,summary,checks,cost}=analyze(input,compute,method==='panel.cost')
  const {parts,connections,operations,loads,criteria,layouts,installation}=ir
  const views={analyze:{review:checks},parts:{parts,drawings:Object.values(parts).map(({id,axes,finished_mm})=>({id,axes,finished_mm}))},
    connections:{connections,tolerances:checks.filter(c=>c.metric==='interface_variation')},structure:{loads,connections},
    assembly:{operations,sequence:operations.map(op=>op.id),installation},materials:{materials:layouts},cost:{cost},
    quality:{criteria,quality:{status:summary.status,criteria}}}
  return {...summary,...views[method.split('.')[1]]}
}
