import {exact,requireValue as check} from './dimensions.mjs'
import {Fraction,Q,input,vector,wire,sum} from './mechanics.mjs'

export {zero,one,two,Z,axes,add,sub,mul,neg,dot,norm,cross,min,max,abs,same,state}
const zero=Q(0),one=Q(1),two=Q(2),Z=[zero,zero,zero]
const axes=Z.map((_,i)=>Z.map((n,j)=>i===j?one:n))
const add=(a,b)=>a.map((x,i)=>x.plus(b[i]))
const sub=(a,b)=>a.map((x,i)=>x.minus(b[i]))
const mul=(a,n)=>a.map(x=>x.times(n))
const neg=a=>a.map(x=>x.neg())
const dot=(a,b)=>sum(a.map((x,i)=>x.times(b[i])))
const norm=a=>dot(a,a)
const cross=(a,b)=>Z.map((_,i)=>{
  const j=(i+1)%3,k=(i+2)%3
  return a[j].times(b[k]).minus(a[k].times(b[j]))
})
const min=(a,b)=>a.cmp(b)<=0?a:b,max=(a,b)=>a.cmp(b)>=0?a:b,abs=a=>max(a,a.neg())
const same=(a,b)=>a.every((n,i)=>!n.cmp(b[i]))
const within=(x,[l,h])=>x.cmp(l)>=0&&x.cmp(h)<=0
const state=test=>test?'PASS':'FAIL'
const aggregate=a=>a.includes('FAIL')?'FAIL':a.includes('INDETERMINATE')?'INDETERMINATE':'PASS'
const valid=k=>typeof k==='string'&&/^[A-Za-z0-9][\w:.-]{0,119}$/.test(k)
const pairs=keys=>keys.flatMap((k,i)=>keys.slice(i+1).map(v=>[k,v]))
function entries(list,lo,hi,fields){
  check(Array.isArray(list)&&list.length>=lo&&list.length<=hi,'invalid row count')
  const seen=new Set()
  for(const r of list){
    exact(r,['id',...fields])
    check(valid(r.id)&&!seen.has(r.id),'invalid identifier')
    seen.add(r.id)
  }
  return list
}
function rotation(q){
  check(Array.isArray(q)&&q.length===4&&q.every(x=>typeof x==='string'&&/^-?\d{1,7}$/.test(x)&&Math.abs(Number(x))<=1e6))
  const [w,x,y,z]=q.map(BigInt),d=w*w+x*x+y*y+z*z
  return [[d-2n*(y*y+z*z),2n*(x*y-w*z),2n*(x*z+w*y)],
    [2n*(x*y+w*z),d-2n*(x*x+z*z),2n*(y*z-w*x)],
    [2n*(x*z-w*y),2n*(y*z+w*x),d-2n*(x*x+y*y)]].map(row=>row.map(n=>new Fraction(n,d)))
}
function rootUp(x){
  const scale=10n**12n,n=x.n*scale*scale
  let lo=0n,hi=1n
  while(hi*hi*x.d<n)hi*=2n
  while(lo<hi){
    const m=(lo+hi)/2n
    if(m*m*x.d>=n)hi=m
    else lo=m+1n
  }
  return new Fraction(lo,scale)
}
const radius=(box,v)=>sum(box.axes.map((u,i)=>abs(dot(u,v)).times(box.half[i])))
function intersect(a,b){
  const t=sub(b.center,a.center)
  return [...a.axes,...b.axes,...a.axes.flatMap(u=>b.axes.map(v=>cross(u,v)))].every(v=>
    !v.some(x=>x.n)||abs(dot(t,v)).cmp(radius(a,v).plus(radius(b,v)))<0)
}
function envelope(a,b,r,k){
  return [a.map((n,i)=>min(n,b[i]).minus(i===k?zero:r)),a.map((n,i)=>max(n,b[i]).plus(i===k?zero:r))]
}
function parse(data){
  const parts=new Map(),joints=new Map(),anchor=data.anchor_part_id
  for(const {id,origin_mm,size_mm} of entries(data.parts,2,16,['origin_mm','size_mm'])){
    const o=vector(origin_mm),s=vector(size_mm)
    check(s.every(x=>x.n>0n&&x.cmp(Q(100000))<=0))
    parts.set(id,{o,s,bores:[]})
  }
  check(parts.has(anchor))
  const sizes=['pin_diameter_mm','pin_length_mm','from_embed_mm','from_bore_diameter_mm','to_bore_diameter_mm','from_depth_mm',
    'to_depth_mm','min_embed_mm','min_axial_clearance_mm','min_bottom_web_mm','min_edge_web_mm','min_between_holes_mm']
  const bands=['gap_limits_mm','from_clearance_limits_mm','to_clearance_limits_mm']
  for(const j of entries(data.joints,1,64,['part_ids','from_entry_mm','to_entry_mm','from_direction','to_direction',
    ...sizes,...bands,'max_entry_offset_mm','max_axis_sine_squared'])){
    const ids=j.part_ids
    check(Array.isArray(ids)&&ids.length===2&&ids[0]!==ids[1]&&ids.every(k=>parts.has(k)))
    const a=vector(j.from_entry_mm),b=vector(j.to_entry_mm),u=vector(j.from_direction),v=vector(j.to_direction)
    check(same(u,neg(v))&&axes.some(ax=>same(ax,u)||same(ax,v)),'invalid cardinal bore direction')
    const d=Object.fromEntries(sizes.map(k=>[k,input(j[k],0,200000,true)]))
    for(const k of bands){
      check(Array.isArray(j[k])&&j[k].length===2)
      d[k]=j[k].map(x=>input(x,-200000,200000))
      check(d[k][0].cmp(d[k][1])<=0)
    }
    d.max_entry_offset_mm=input(j.max_entry_offset_mm,0,100000)
    d.max_axis_sine_squared=input(j.max_axis_sine_squared,0,1)
    check(d.max_axis_sine_squared.cmp(one)<0&&d.gap_limits_mm[0].n>=0n)
    const k=u.findIndex(x=>x.n)
    for(const [i,side] of ['from','to'].entries()){
      const {o,s,bores}=parts.get(ids[i]),p=i?b:a,axis=i?v:u
      const depth=d[side+'_depth_mm'],r=d[side+'_bore_diameter_mm'].over(two)
      check(p[k].cmp(axis[k].n<0n?o[k].plus(s[k]):o[k])===0,'bore outside face')
      check(s[k].minus(depth).cmp(d.min_bottom_web_mm)>=0,'insufficient web')
      const [lo,hi]=envelope(p,add(p,mul(axis,depth)),r,k)
      check(o.every((x,l)=>l===k||lo[l].minus(x).cmp(d.min_edge_web_mm)>=0&&x.plus(s[l]).minus(hi[l]).cmp(d.min_edge_web_mm)>=0))
      for(const [low,high,gap] of bores){
        const limit=max(gap,d.min_between_holes_mm)
        check(lo.some((x,l)=>x.minus(high[l]).cmp(limit)>=0||low[l].minus(hi[l]).cmp(limit)>=0),'insufficient bore separation')
      }
      bores.push([lo,hi,d.min_between_holes_mm])
    }
    joints.set(j.id,{ids,a,b,u,v,d,k})
  }
  const seen=new Set([anchor])
  for(const key of seen)for(const {ids} of joints.values())if(ids.includes(key))ids.forEach(x=>seen.add(x))
  check(seen.size===parts.size,'disconnected assembly')
  return {parts,joints,anchor,panels:[...parts.keys()].sort(),pins:[...joints.keys()].sort()}
}
function fit(a,b,u,v,d){
  const e=d.from_embed_mm,L=d.pin_length_mm,r=d.pin_diameter_mm.over(two)
  const ra=d.from_bore_diameter_mm.over(two),rb=d.to_bore_diameter_mm.over(two)
  const w=neg(u),p=add(a,mul(u,e)),k=dot(v,w),sin2=one.minus(k.sq()),clearance=d.from_depth_mm.minus(e)
  const checks={from_embedding:state(d.min_embed_mm.cmp(e)<=0&&e.cmp(L)<0),from_bottom_clearance:state(clearance.cmp(d.min_axial_clearance_mm)>=0),
    from_radial:state(ra.cmp(r)>=0),from_clearance_range:state(within(ra.minus(r).times(two),d.from_clearance_limits_mm)),
    to_clearance_range:state(within(rb.minus(r).times(two),d.to_clearance_limits_mm)),
    opposed_axis:state(k.n>0n),angular_limit:state(k.n>0n&&sin2.cmp(d.max_axis_sine_squared)<=0)}
  const row={axis_cosine:k.wire(),axis_sine_squared:sin2.wire(),from_embed_mm:e.wire(),from_bottom_clearance_mm:clearance.wire(),checks}
  if(k.n>0n){
    const z0=dot(v,sub(p,b)),z1=z0.plus(k.times(L)),h2=r.sq().times(sin2),h=rootUp(h2)
    const fits=n=>n.n>=0n&&n.sq().cmp(h2)>=0
    checks.to_base_outside=state(fits(z0.neg()))
    checks.to_embedding=state(fits(z1.minus(d.min_embed_mm)))
    const bottom=d.to_depth_mm.minus(z1)
    checks.to_bottom_clearance=state(fits(bottom.minus(d.min_axial_clearance_mm)))
    const enter=z0.neg().over(k),gap=enter.minus(e)
    checks.centerline_gap=state(within(gap,d.gap_limits_mm))
    const delta=t=>sub(add(p,mul(w,t)),b)
    const offset=norm(delta(enter))
    checks.entry_offset=state(offset.cmp(d.max_entry_offset_mm.sq())<=0)
    const radial=t=>norm(sub(delta(t),mul(v,dot(v,delta(t)))))
    const lower=max(zero,h.neg().minus(z0).over(k)),limit=rb.minus(r)
    const upper=lower.cmp(L)<=0?max(radial(lower),radial(L)):null
    checks.to_radial=upper&&limit.n>=0n&&upper.cmp(limit.sq())<=0?'PASS':'INDETERMINATE'
    const cl=max(zero,enter),ch=min(L,d.to_depth_mm.minus(z0).over(k))
    if(cl.cmp(ch)<=0&&max(radial(cl),radial(ch)).cmp(rb.sq())>0||limit.n<0n&&fits(z1)&&fits(bottom))checks.to_radial='FAIL'
    Object.assign(row,{centerline_gap_mm:gap.wire(),to_tip_center_depth_mm:z1.wire(),cap_axial_half_extent_upper_mm:h.wire(),
      to_min_embed_lower_mm:z1.minus(h).wire(),to_min_bottom_clearance_lower_mm:bottom.minus(h).wire(),
      entry_offset_squared_mm2:offset.wire(),radial_center_bound_squared_mm2:upper?.wire()??null})
  }
  row.status=aggregate(Object.values(checks))
  return {row,p,w,L,r}
}
function candidate({parts,joints,panels,pins},poses){
  const boxes=new Map(),dowels=new Map(),rows={}
  for(const [id,{o,s}] of parts){
    const {rotation:R,t}=poses.get(id)
    const turn=v=>R.map(a=>dot(a,v))
    const point=x=>add(add(o,t),turn(sub(x,o)))
    const half=s.map(x=>x.over(two))
    boxes.set(id,{half,center:point(add(o,half)),axes:axes.map(turn),turn,point})
  }
  for(const [id,j] of joints){
    const [a,b]=j.ids.map(k=>boxes.get(k))
    const {row,p,w,L,r}=fit(a.point(j.a),b.point(j.b),a.turn(j.u),b.turn(j.v),j.d)
    rows[id]=row
    dowels.set(id,{center:add(p,mul(w,L.over(two))),axes:a.axes,half:Z.map((_,i)=>i===j.k?L.over(two):r)})
  }
  const overlap=pairs(panels).filter(([a,b])=>intersect(boxes.get(a),boxes.get(b)))
  const pp=pairs(pins).filter(([a,b])=>intersect(dowels.get(a),dowels.get(b)))
  const other=pins.flatMap(k=>panels.filter(p=>!joints.get(k).ids.includes(p)&&intersect(boxes.get(p),dowels.get(k))).map(p=>[k,p]))
  return {status:aggregate([...Object.values(rows).map(r=>r.status),state(!overlap.length),pp.length||other.length?'INDETERMINATE':'PASS']),
    joints:rows,panel_box_overlaps:overlap,unrelated_pin_panel_box_overlaps:other,pin_pin_box_overlaps:pp,motion_status:'NOT_RUN'}
}
function pose(data){
  const ctx=parse(data),results={}
  for(const {id,poses} of entries(data.candidates,1,8,['poses'])){
    exact(poses,ctx.panels)
    const transforms=new Map()
    for(const [k,row] of Object.entries(poses)){
      exact(row,['quaternion_wxyz','translation_mm'])
      const R=rotation(row.quaternion_wxyz),t=vector(row.translation_mm)
      check(k!==ctx.anchor||same(t,Z)&&R.every((r,i)=>same(r,axes[i])),'anchor must be fixed')
      transforms.set(k,{rotation:R,t})
    }
    results[id]=candidate(ctx,transforms)
  }
  const witness=Object.keys(results).sort().find(k=>results[k].status==='PASS')
  return {status:witness?'PASS':'INDETERMINATE',witness_candidate_id:witness??null,candidates:results,
    search_scope:'EXPLICIT_FINITE_SHARED_POSE_CANDIDATES_ONLY',no_witness_does_not_prove_continuous_infeasibility:true}
}
function sweep(a,b,velocity){
  let lo=zero,hi=one
  for(const [i,v] of velocity.entries()){
    if(!v.n){
      if(a[1][i].cmp(b[0][i])<=0||b[1][i].cmp(a[0][i])<=0)return null
    }else{
      const x=b[0][i].minus(a[1][i]).over(v),y=b[1][i].minus(a[0][i]).over(v)
      lo=max(lo,min(x,y))
      hi=min(hi,max(x,y))
      if(lo.cmp(hi)>=0)return null
    }
  }
  return [lo,hi]
}
const shift=(box,v)=>box.map(p=>add(p,v))
function duringInsertion(pin,relative,velocity,interval){
  const {base,tip,b,v,r,d}=pin
  const poses=interval.map(t=>add(relative,mul(velocity,t)))
  const ends=poses.map(o=>add(sub(base,b),o))
  const reach=max(...poses.map(o=>dot(v,add(sub(tip,b),o))))
  const radial=max(...ends.map(p=>norm(sub(p,mul(v,dot(v,p))))))
  const cap=max(...ends.map(p=>dot(v,p))),margin=d.to_bore_diameter_mm.over(two).minus(r)
  const ok=cap.n<=0n&&reach.cmp(d.to_depth_mm.minus(d.min_axial_clearance_mm))<=0&&margin.n>=0n&&radial.cmp(margin.sq())<=0
  return {status:ok?'PASS':'INDETERMINATE',base_depth_upper_mm:cap.wire(),tip_depth_upper_mm:reach.wire(),
    radial_center_bound_squared_mm2:radial.wire(),radial_margin_mm:margin.wire()}
}
function motion(data){
  const ctx=parse(data),{parts,panels,pins,joints,anchor}=ctx
  exact(data.initial_translations_mm,panels)
  const current=new Map(panels.map(k=>[k,vector(data.initial_translations_mm[k])]))
  check(same(current.get(anchor),Z),'fixed anchor required')
  const boxes=new Map(),dowels=new Map(),installed={}
  for(const [id,{o,s}] of parts)boxes.set(id,[o,add(o,s)])
  for(const [id,j] of joints){
    const {d,u,v,a,k}=j,e=d.from_embed_mm,L=d.pin_length_mm,r=d.pin_diameter_mm.over(two)
    const base=add(a,mul(u,e)),tip=add(base,mul(v,L))
    dowels.set(id,{...j,base,tip,r,box:envelope(base,tip,r,k)})
    installed[id]=state(d.min_embed_mm.cmp(e)<=0&&e.cmp(L)<0&&d.from_depth_mm.minus(e).cmp(d.min_axial_clearance_mm)>=0&&
      d.pin_diameter_mm.cmp(d.from_bore_diameter_mm)<=0)
  }
  function segment(mover,delta){
    const conflicts=[],receiving=[]
    let count=0
    const speed=k=>k===mover?delta:Z
    function window(a,pa,b,pb){
      if(mover!==null&&(pa===mover)===(pb===mover))return null
      count++
      return sweep(shift(a,current.get(pa)),shift(b,current.get(pb)),sub(speed(pa),speed(pb)))
    }
    for(const [a,b] of pairs(panels)){
      const iv=window(boxes.get(a),a,boxes.get(b),b)
      if(iv)conflicts.push({kind:'PANEL_BOX_OVERLAP',ids:[a,b],time_interval:wire(iv),status:'FAIL'})
    }
    for(const k of pins){
      const pin=dowels.get(k),[owner,receiver]=pin.ids
      for(const p of panels){
        if(p===owner)continue
        const iv=window(pin.box,owner,boxes.get(p),p)
        if(!iv)continue
        if(p===receiver)receiving.push({joint_id:k,time_interval:wire(iv),
          ...duringInsertion(pin,sub(current.get(owner),current.get(p)),sub(speed(owner),speed(p)),iv)})
        else conflicts.push({kind:'FOREIGN_PIN_ENVELOPE_OVERLAP',ids:[k,p],time_interval:wire(iv),status:'INDETERMINATE'})
      }
    }
    for(const [a,b] of pairs(pins)){
      const A=dowels.get(a),B=dowels.get(b),iv=window(A.box,A.ids[0],B.box,B.ids[0])
      if(iv)conflicts.push({kind:'PIN_ENVELOPE_OVERLAP',ids:[a,b],time_interval:wire(iv),status:'INDETERMINATE'})
    }
    return {status:aggregate([...conflicts,...receiving].map(r=>r.status)),pair_checks:count,conflicts,receiving_bore_checks:receiving}
  }
  const steps=entries(data.steps,1,32,['part_id','end_translation_mm'])
  const tools=entries(data.tool_access,0,32,['checkpoint','part_id','face_axis','face_side','target_mm','envelope_size_mm','approach_mm'])
  const checkpoints=new Set(['INITIAL',...steps.map(s=>s.id)])
  check(checkpoints.size===steps.length+1&&tools.every(t=>checkpoints.has(t.checkpoint)))
  const tool_checks=[]
  function access(checkpoint){
    for(const t of tools.filter(t=>t.checkpoint===checkpoint)){
      const {id,part_id,face_side:side}=t,i=['x','y','z'].indexOf(t.face_axis)
      check(i>=0&&parts.has(part_id)&&['min','max'].includes(side))
      const {o,s}=parts.get(part_id),point=vector(t.target_mm),size=vector(t.envelope_size_mm)
      const high=side==='max'
      check(size.every(v=>v.n>0n&&v.cmp(Q(100000))<=0)&&point.every((x,j)=>i===j?
        x.cmp(high?o[j].plus(s[j]):o[j])===0:within(x,[o[j],o[j].plus(s[j])])))
      const target=add(point,current.get(part_id)),travel=mul(axes[i],input(t.approach_mm,0,200000,true).times(Q(high?1:-1)))
      const low=target.map((x,j)=>x.minus(i===j?high?zero:size[j]:size[j].over(two)))
      const start=shift([low,add(low,size)],travel),conflicts=[]
      function inspect(kind,key,box,p){
        const iv=sweep(start,shift(box,current.get(p)),neg(travel))
        if(iv)conflicts.push({kind,id:key,time_interval:wire(iv)})
      }
      for(const p of panels)inspect('TOOL_PANEL_ENVELOPE_OVERLAP',p,boxes.get(p),p)
      for(const k of pins)inspect('TOOL_PIN_ENVELOPE_OVERLAP',k,dowels.get(k).box,dowels.get(k).ids[0])
      tool_checks.push({id,checkpoint,part_id,status:conflicts.length?'INDETERMINATE':'PASS',target_mm:wire(target),conflicts,
        scope:'DECLARED_TOOL_BOX_NORMAL_APPROACH_AND_REVERSE_ONLY'})
    }
  }
  const initial=segment(null,Z),reports=[]
  access('INITIAL')
  for(const {id,part_id:p,end_translation_mm} of steps){
    const end=vector(end_translation_mm),start=current.get(p)
    check(start&&p!==anchor&&!same(end,start),'invalid motion step')
    reports.push({id,part_id:p,start_translation_mm:wire(start),end_translation_mm:wire(end),...segment(p,sub(end,start))})
    current.set(p,end)
    access(id)
  }
  const final=candidate(ctx,new Map(panels.map(k=>[k,{rotation:axes,t:current.get(k)}])))
  const motion_status=aggregate([...Object.values(installed),initial.status,...reports.map(r=>r.status)])
  const tool_access_status=tools.length?aggregate(tool_checks.map(r=>r.status)):'NOT_RUN'
  return {status:aggregate([motion_status,final.status,tools.length?tool_access_status:'INDETERMINATE']),
    motion_status,tool_access_status,final_static_status:final.status,preinstalled_pin_checks:installed,initial,
    steps:reports,tool_checks,final_static_verification:final,final_translations_mm:Object.fromEntries(panels.map(k=>[k,wire(current.get(k))])),
    search_scope:'FIXED_ROTATION_SINGLE_PANEL_LINEAR_SEGMENTS_PREINSTALLED_DOWELS',alternative_paths_not_evaluated:true}
}
export const assembly={'assembly.pose':pose,'assembly.motion':motion}
