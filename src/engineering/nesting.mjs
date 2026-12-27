import {exact,range,integer,requireValue as check} from './dimensions.mjs'

const eps=1e-7
const scope='bounded multi-start greedy rectangular guillotine planning with declared stock inventory, grain orientation, trim, kerf, sheet cost, cutting-tree sequence and candidate offcut accounting; no global optimum, irregular nesting, machine safety or release'
const grain=(p,o,r)=>p.grain_axis==='NONE'||o.grain_axis==='NONE'||(p.grain_axis===o.grain_axis)!==r
const compatible=(p,s)=>p.material_id===s.material_id&&p.thickness_mm===s.thickness_mm
const id=x=>typeof x==='string'&&/^[\w-][\w.-]{0,79}$/.test(x)&&!x.endsWith('.')
const price=n=>(n/100000000n).toString()+((n%100000000n)?'.'+String(n%100000000n).padStart(8,'0').replace(/0+$/,''):'')
const extent=({x,y,w,h})=>({x_mm:x,y_mm:y,u_mm:w,v_mm:h})
const list=(v,max)=>{check(Array.isArray(v)&&v.length&&v.length<=max);return v}
function inventory(p){
  const options=new Map(),pieces=new Map(),priced=p.cost_objective??false
  check(typeof priced==='boolean'&&p.cost_objective!==null)
  if(priced)check(typeof p.currency_code==='string'&&/^[A-Z]{3}$/.test(p.currency_code))
  function material(v){
    check(id(v.material_id))
    for(const k of ['u_mm','v_mm','thickness_mm'])range(v[k])
  }
  for(const r of list(p.stock_options,12)){
    const {stock:s,stock_id:k,kind,available_sheets:n,minimum_remnant_mm:min}=r
    exact({...r,cost_per_sheet:null},['stock_id','kind','stock','grain_axis','available_sheets','cost_per_sheet','minimum_remnant_mm'])
    exact(s,['material_id','thickness_mm','u_mm','v_mm','kerf_mm','trim_mm','max_sheets'])
    material(s)
    check(id(k)&&!options.has(k)&&['NEW_STOCK','REMNANT'].includes(kind)&&integer(n,1,1000)===s.max_sheets)
    check(['U','V','NONE'].includes(r.grain_axis))
    range(s.kerf_mm,0,100)
    const t=s.trim_mm
    exact(t,['uMin','uMax','vMin','vMax'])
    for(const x of Object.values(t))range(x,0,10000)
    const root={x:t.uMin,y:t.vMin,w:s.u_mm-t.uMin-t.uMax,h:s.v_mm-t.vMin-t.vMax}
    check(root.w>0&&root.h>0)
    exact(min,['u_mm','v_mm'])
    range(min.u_mm)
    range(min.v_mm)
    const value=priced?r.cost_per_sheet:kind==='NEW_STOCK'?'1':'0'
    check(typeof value==='string'&&/^\d{1,10}(\.\d{1,8})?$/.test(value),'invalid cost')
    const [whole,fraction='']=value.split('.')
    const cost=BigInt(whole+fraction.padEnd(8,'0'))
    check(cost<=100000000000000000n&&(kind==='NEW_STOCK'?cost>0n:cost===0n&&n===1))
    options.set(k,{...r,root,cost})
  }
  for(const r of list(p.pieces,16)){
    exact(r,['id','u_mm','v_mm','thickness_mm','material_id','allow_rotate','grain_axis'])
    material(r)
    check(id(r.id)&&!pieces.has(r.id)&&typeof r.allow_rotate==='boolean'&&['U','V','NONE'].includes(r.grain_axis))
    check([...options.values()].some(o=>compatible(r,o.stock)),'no compatible stock')
    pieces.set(r.id,r)
  }
  return {options,pieces,priced,currency_code:p.currency_code}
}
const fields=['raw_area_mm2','usable_area_mm2','part_area_mm2','free_area_mm2','kerf_area_mm2','trim_area_mm2','candidate_remnant_area_mm2']
function totals(rows){
  const result=Object.fromEntries(fields.map(k=>[k,rows.reduce((s,r)=>s+r[k],0)]))
  result.gross_utilization=result.part_area_mm2/result.raw_area_mm2
  result.usable_utilization=result.part_area_mm2/result.usable_area_mm2
  return result
}
const recovery=r=>r.free_area_mm2?r.candidate_remnant_area_mm2/r.free_area_mm2:0

// Reconstruct all cut rectangles from the untouched stock, independent of planner coordinates.
// Preserve low-order area terms across offcuts before subtracting from the tree total.
function remnantArea(rows){
  let sum=0,error=0
  for(const {u_mm,v_mm} of rows){
    const a=u_mm*v_mm,next=sum+a
    error+=Math.abs(sum)>=Math.abs(a)?(sum-next)+a:(a-next)+sum
    sum=next
  }
  return sum+error
}
function replay({options,pieces,priced,currency_code},sheets){
  const ids=new Set(),found=new Map(),stats=new Map(),usage=new Map(),cuts=[],remnants=[]
  let count=0,newSheets=0,cost=0n
  for(const sheet of list(sheets,pieces.size)){
    exact(sheet,['sheet_id','stock_id','tree'])
    const {stock_id,sheet_id}=sheet,o=options.get(stock_id)
    check(o&&Number.isSafeInteger(sheet_id)&&sheet_id>0&&!ids.has(sheet_id))
    ids.add(sheet_id)
    const {stock:s,minimum_remnant_mm:min,grain_axis,kind}=o
    const {material_id,thickness_mm,kerf_mm:k}=s
    if(kind==='NEW_STOCK')newSheets++
    cost+=o.cost
    const r=stats.get(stock_id)??{stock_id,kind,material_id,thickness_mm,sheets_used:0,
      raw_area_mm2:0,usable_area_mm2:0,part_area_mm2:0,kerf_area_mm2:0,free_area_mm2:0,candidate_remnant_area_mm2:0}
    check(++r.sheets_used<=o.available_sheets,'stock inventory exceeded')
    stats.set(stock_id,r)
    const previous=found.size
    function walk(node,box,depth){
      check(depth<=128&&++count<=8192&&box.w>0&&box.h>0,'cut tree limit')
      for(const key of ['x','y','w','h'])check(Number.isFinite(node[key])&&Math.abs(node[key]-box[key])<=eps*Math.max(1,Math.abs(box[key])),'rectangle mismatch')
      const area=box.w*box.h
      if(node.kind==='free'){
        exact(node,['x','y','w','h','kind'])
        r.free_area_mm2+=area
        if(box.w+eps>=min.u_mm&&box.h+eps>=min.v_mm){
          r.candidate_remnant_area_mm2+=area
          remnants.push({remnant_id:stock_id+'-S'+sheet_id+'-R'+(remnants.length+1),stock_id,sheet_id,...extent(box),
            material_id,thickness_mm,grain_axis,candidate_status:'REQUIRES_PHYSICAL_REMEASUREMENT'})
        }
        return
      }
      if(node.kind==='piece'){
        exact(node,['x','y','w','h','kind','piece_id','rotated'])
        const {piece_id,rotated}=node,p=pieces.get(piece_id)
        check(p&&!found.has(piece_id)&&typeof rotated==='boolean'&&(!rotated||p.allow_rotate)&&grain(p,o,rotated)&&compatible(p,s),'piece or grain mismatch')
        check(Math.abs(box.w-(rotated?p.v_mm:p.u_mm))<=eps&&Math.abs(box.h-(rotated?p.u_mm:p.v_mm))<=eps,'piece size mismatch')
        found.set(piece_id,{piece_id,stock_id,sheet_id,rotated,...extent(box)})
        r.part_area_mm2+=area
        return
      }
      exact(node,['x','y','w','h','kind','axis','offset_mm','kerf_mm','children'])
      const {axis,offset_mm:d,children}=node
      check(node.kind==='cut'&&['u','v'].includes(axis)&&Number.isFinite(node.kerf_mm)&&Math.abs(node.kerf_mm-k)<=eps&&
        Number.isFinite(d)&&d>0&&Array.isArray(children)&&children.length===2,'invalid cut')
      const [x,y,w,h]=axis==='u'?['x','y','w','h']:['y','x','h','w']
      const end=box[x]+d+k
      r.kerf_area_mm2+=k*box[h]
      cuts.push({sequence_no:cuts.length+1,sheet_id,stock_id,axis:axis.toUpperCase(),kerf_start_mm:box[x]+d,kerf_end_mm:end,
        span_start_mm:box[y],span_end_mm:box[y]+box[h],parent_rectangle_mm:extent(box)})
      walk(children[0],{...box,[w]:d},depth+1)
      walk(children[1],{...box,[x]:end,[w]:box[w]-d-k},depth+1)
    }
    walk(sheet.tree,o.root,0)
    check(found.size>previous,'empty stock sheet')
    r.raw_area_mm2+=s.u_mm*s.v_mm
    r.usable_area_mm2+=o.root.w*o.root.h
    r.trim_area_mm2=r.raw_area_mm2-r.usable_area_mm2
    check(Math.abs(r.part_area_mm2+r.free_area_mm2+r.kerf_area_mm2-r.usable_area_mm2)<=eps*r.usable_area_mm2,'area mismatch')
  }
  check(found.size===pieces.size,'missing pieces')
  const groups=new Map()
  const metrics=[...stats.keys()].sort().map(key=>{
    const r=stats.get(key),o=options.get(key)
    const {kind,sheets_used,material_id,thickness_mm}=r
    usage.set(key,{kind,sheets_used,available_sheets:o.available_sheets,
      ...(priced?{cost_per_sheet:price(o.cost),total_cost:price(o.cost*BigInt(sheets_used))}:{})})
    const k=material_id+':'+thickness_mm
    if(!groups.has(k))groups.set(k,[])
    groups.get(k).push(r)
    return {...r,...totals([r]),offcut_recovery_rate:recovery(r)}
  })
  const by_material_group=[...groups.values()].map(rows=>{
    const {material_id,thickness_mm}=rows[0]
    const total=rows.reduce((s,r)=>s+options.get(r.stock_id).cost*BigInt(r.sheets_used),0n)
    return {material_id,thickness_mm,...totals(rows),sheets:rows.reduce((s,r)=>s+r.sheets_used,0),...(priced?{total_cost:price(total)}:{})}
  }).sort((a,b)=>a.material_id===b.material_id?a.thickness_mm-b.thickness_mm:a.material_id<b.material_id?-1:1)
  const t=totals(metrics)
  t.candidate_remnant_area_mm2=remnantArea(remnants)
  const report={ok:true,pieces:pieces.size,sheets:sheets.length,new_stock_sheets:newSheets,remnant_sheets_used:sheets.length-newSheets,
    cut_count:cuts.length,...(priced?{currency_code,total_material_cost:price(cost)}:{}),
    raw_stock_area_mm2:t.raw_area_mm2,usable_stock_area_mm2:t.usable_area_mm2,part_area_mm2:t.part_area_mm2,
    kerf_area_mm2:t.kerf_area_mm2,trim_area_mm2:t.trim_area_mm2,free_area_mm2:t.free_area_mm2,
    candidate_remnant_area_mm2:t.candidate_remnant_area_mm2,nonrecoverable_free_area_mm2:t.free_area_mm2-t.candidate_remnant_area_mm2,
    gross_material_utilization:t.gross_utilization,usable_area_utilization:t.usable_utilization,offcut_recovery_rate:recovery(t),
    stock_option_usage:Object.fromEntries(usage),by_stock_option:metrics,by_material_group,piece_placements:Object.fromEntries(found),scope}
  return {report,cut_sequence:cuts,candidate_remnants:remnants}
}
const compare=(a,b)=>{
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i]?-1:1
  return 0
}
function *free(node){
  if(node.kind==='free')yield node
  if(node.kind==='cut')for(const child of node.children)yield* free(child)
}
function place(node,{p,w,h,rotated,k}){
  const {x,y}=node
  let leaf={x,y,w,h,kind:'piece',piece_id:p.id,rotated}
  if(node.h-h>eps)leaf={x,y,w,h:node.h,kind:'cut',axis:'v',offset_mm:h,kerf_mm:k,
    children:[leaf,{x,y:y+h+k,w,h:node.h-h-k,kind:'free'}]}
  if(node.w-w>eps)leaf={...node,kind:'cut',axis:'u',offset_mm:w,kerf_mm:k,
    children:[leaf,{x:x+w+k,y,w:node.w-w-k,h:node.h,kind:'free'}]}
  Object.assign(node,leaf)
}
function optimize(data,budget){
  const options=[...data.options.values()].sort((a,b)=>compare([a.stock_id],[b.stock_id]))
  const strategies=['AREA_DESC','LONG_SIDE_DESC','SHORT_SIDE_DESC','PERIMETER_DESC','U_DESC','V_DESC']
  integer(budget,1,100000)
  let attempts=0,completed=0,n=0,exhausted=false,best,score,blocking
  function plan(idx){
    const sheets=[]
    const rank=({u_mm:u,v_mm:v,id})=>{
      const a=-u*v,l=-Math.max(u,v),s=-Math.min(u,v)
      return [...[[a,l,s],[l,a,s],[s,a,l],[-2*(u+v),a],[-u,-v,a],[-v,-u,a]][idx],id]
    }
    for(const p of [...data.pieces.values()].sort((a,b)=>compare(rank(a),rank(b)))){
      let candidate
      function consider(o,node,sheet){
        const k=o.stock.kerf_mm
        for(const rotated of [false,true]){
          if(rotated&&(!p.allow_rotate||p.u_mm===p.v_mm&&grain(p,o,false))||!grain(p,o,rotated))continue
          if(n>=budget){exhausted=true;return}
          n++
          const w=rotated?p.v_mm:p.u_mm,h=rotated?p.u_mm:p.v_mm
          if(![node.w-w,node.h-h].every(d=>Math.abs(d)<=eps||d>=k+eps))continue
          const waste=node.w*node.h-w*h,dw=Math.max(0,node.w-w),dh=Math.max(0,node.h-h)
          const key=sheet?[waste,Math.max(dw,dh),Math.min(dw,dh),sheet.sheet_id,node.y,node.x,rotated]:
            [o.cost,o.stock.u_mm*o.stock.v_mm,node.w*node.h,waste,o.stock_id,rotated]
          if(!candidate||compare(key,candidate.key)<0)candidate={key,p,w,h,rotated,k,o,node,sheet}
        }
      }
      for(const sheet of sheets){
        const o=data.options.get(sheet.stock_id)
        if(compatible(p,o.stock))for(const node of free(sheet.tree))consider(o,node,sheet)
      }
      if(!candidate)for(const o of options)if(compatible(p,o.stock)&&sheets.filter(s=>s.stock_id===o.stock_id).length<o.available_sheets)
        consider(o,{...o.root,kind:'free'},null)
      if(!candidate||exhausted){
        blocking={piece_id:p.id,reason:exhausted?'SEARCH_BUDGET_EXHAUSTED':'NO_FITTING_STOCK_WITH_REMAINING_INVENTORY'}
        return null
      }
      if(!candidate.sheet)sheets.push({sheet_id:sheets.length+1,stock_id:candidate.o.stock_id,tree:candidate.node})
      place(candidate.node,candidate)
    }
    return sheets
  }
  for(const [i,strategy] of strategies.entries()){
    if(n>=budget){exhausted=true;break}
    attempts++
    const sheets=plan(i)
    if(exhausted)break
    if(!sheets)continue
    const verified=replay(data,sheets),r=verified.report
    const key=[sheets.reduce((c,s)=>c+data.options.get(s.stock_id).cost,0n),r.new_stock_sheets,r.sheets,
      r.nonrecoverable_free_area_mm2+r.kerf_area_mm2+r.trim_area_mm2,r.cut_count,i]
    completed++
    if(!best||compare(key,score)<0){score=key;best={sheets,strategy,...verified}}
  }
  const optimization={strategies_attempted:attempts,strategies_with_feasible_plan:completed,search_evaluations:n,search_budget:budget,
    search_budget_exhausted:exhausted,optimality_proven:false,objective:'MIN_COST_THEN_NEW_SHEETS_THEN_TOTAL_SHEETS_THEN_WASTE_THEN_CUTS'}
  return {schema_version:'i2p-nesting/1.0',optimization,authority:'ENGINEERING_DRAFT',production_release:'NONE',
    ...(best?{...best,status:'PASS',search_status:exhausted?'SEARCH_BUDGET_EXHAUSTED_WITH_FEASIBLE_PLAN':'STRATEGY_SET_COMPLETE',
      note:'Verified bounded heuristic plan; no global optimality or machine-execution claim.'}:
      {status:'INCOMPLETE',search_status:exhausted?'SEARCH_BUDGET_EXHAUSTED_NO_PLAN':'DECLARED_HEURISTICS_EXHAUSTED',blocking,
        note:'No feasible plan found within the declared bounded greedy strategy family; this is not proof of general infeasibility.'})}
}
function nesting(p,verify){
  const data=inventory(p)
  const result=verify?{ok:true,...replay(data,p.sheets)}:optimize(data,p.max_search_evaluations)
  if(!data.priced)result.cost_estimation='NOT_REQUESTED'
  return result
}
export const nestingMethods={'manufacturing.nesting_verify':p=>nesting(p,true),'manufacturing.nesting_optimize':p=>nesting(p,false)}
