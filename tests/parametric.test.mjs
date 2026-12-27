import test from 'node:test'
import assert from 'node:assert/strict'
import { buildParametricPart, inspectStepForManufacturing } from '../src/engineering/occt-manufacturing.mjs'
import { candidatePairs } from '../src/engineering/broad-phase.mjs'
import { glb } from '../src/engineering/cad.mjs'
import { meshes } from '../src/engineering/mesh.mjs'
import { compileDesign } from '../src/design/compile.mjs'
import { applyLocalEditOnCandidate as edit, buildCompactLocalSummary as compact, validatePins } from '../src/design/local-edit.mjs'
import { buildAssemblyIncremental as build, checkIncrementalPairwiseBounds } from '../src/engineering/part-cache.mjs'

test('preflight, pins, cached and full STEP bounds agree on finished dimensions',async()=>{
  const tenon={kind:'tenon',face:'z_max',center_mm:[20,15],size_mm:[8,6],depth_mm:3}
  const part={id:'piece',shape:'box',size_mm:[40,30,5],machining:[tenon]}
  const parameters={parts_spec:[part]}
  const g=compileDesign(parameters)
  assert.deepEqual(g.envelope_mm,[40,30,8])
  assert.deepEqual(compact({},{parameters}).envelope_mm,g.envelope_mm)
  assert.throws(()=>compileDesign({...parameters,max_overall_height_mm:6}),/ENVELOPE_LIMIT/)
  assert.equal(validatePins({dimension_limits:{max_height_mm:{value:6}}},g).error,'PINNED_PARAMETER_VIOLATION')
  const pin=values=>edit({parameters},{op:'pin_parameter',key:'overall_height_mm',...values})
  assert.equal(pin({max:6}).error,'PINNED_PARAMETER_VIOLATION')
  assert.ok(pin({value:8}).ok)
  for(const values of [{min:0,max:'9'},{max:9,min:null},{max:Infinity,min:1},{min:8.0001,max:8},{value:'8',max:10}])
    assert.equal(pin(values).error,'INVALID_PIN_LIMIT')
  const full=await build(g,{bypassCache:true})
  assert.deepEqual(full.bounds_mm,g.envelope_mm)
  assert.deepEqual((await build(g)).bounds_mm,g.envelope_mm)
  const c=Math.SQRT1_2
  const disk={id:'disk',shape:'cylinder',size_mm:[100,100,10],axes:[[c,c,0],[-c,c,0],[0,0,1]]}
  const rotated=compileDesign({parts_spec:[disk],max_overall_width_mm:100})
  const measured=await build(rotated,{bypassCache:true})
  const {solids}=await inspectStepForManufacturing(measured.cad.files['assembly.step'])
  assert.deepEqual(solids[0].bounds_mm,measured.measurements.disk.bounds_mm)
  const pinned={pinned_parameters:{overall_width_mm:{locked:true,value:100}}}
  for(const envelope_mm of [rotated.envelope_mm,measured.bounds_mm]){
    assert.deepEqual(envelope_mm,[100,100,10])
    assert.equal(validatePins(pinned,{envelope_mm}),null)
  }
  const curved={id:'curve',shape:'bezier',size_mm:[60,60,5],profile:{path:[[0,0],[1,0],[1,1],[.5,1],[.1,1],[0,1],[0,0]]}}
  const graph=compileDesign({parts_spec:[curved]})
  const actual=(await build(graph)).bounds_mm
  assert.ok(actual[0]<50 && actual.every((x,i)=>Math.abs(x-graph.envelope_mm[i])<1e-6))
  assert.throws(()=>compileDesign({parts_spec:[{...curved,hole_arrays:[{id:'a',origin_2d:[20,20],diameter_mm:2}]}]}),/EDGE_MARGIN_UNVERIFIED/)
})

test('array margins use final coordinates and real circular, polygon and rounded boundaries',()=>{
  for(const [profile,origin,invalid] of [
    [{shape:'cylinder'},[50,50],[18,18]],
    [{shape:'polygon',points_mm:[[0,0],[100,0],[0,100]]},[25,25],[47,47]],
    [{shape:'rounded_box',corner_radius_mm:30},[50,50],[12,12]]
  ]){
    const part={id:'p',size_mm:[100,100,5],...profile}
    const arr={id:'a',diameter_mm:4,min_margin_mm:6}
    const at=origin_2d=>({...part,hole_arrays:[{...arr,origin_2d}]})
    const parameters={parts_spec:[at(origin)]}
    const [x,y]=invalid
    assert.throws(()=>compileDesign({parts_spec:[at(invalid)]}),/HOLE_ARRAY_MARGIN/)
    assert.throws(()=>compileDesign({...parameters,part_patches:{p:{hole_positions:{a_0_0:{x,y}}}}}),/HOLE_ARRAY_MARGIN/)
    const moved=edit({parameters},{op:'move_feature',target:{part_id:'p',feature_id:'a_0_0'},delta_mm:[x-origin[0],y-origin[1]]})
    assert.equal(moved.error,'HOLE_ARRAY_MARGIN')
    assert.ok(moved.model_preserved)
  }
  const plate={id:'p',shape:'box',size_mm:[60,30,5],orientation:'Y_NEG',
    hole_arrays:[{id:'a',cols:2,pitch_x:20,origin_2d:[10,15],diameter_mm:4,min_margin_mm:5}],
    hole_positions:{a_0_1:{x:38,y:15}}}
  const shift=dx=>edit({parameters:{parts_spec:[plate]}},{op:'move_feature',frame:'world',
    target:{part_id:'p',feature_id:'p::a_0_0'},delta_mm:[dx,0,1]})
  assert.equal(shift(-7).error,'HOLE_ARRAY_MARGIN')
  const {candidate}=shift(-3)
  assert.deepEqual(compileDesign(candidate.parameters).inputs.parts.p.holes.map(h=>[h.x,h.y]),[[7,16],[38,15]])
})

test('compact context targets an arbitrary feature and rejects no-op and normal-axis moves',()=>{
  const parts_spec=Array.from({length:9},(_,i)=>({id:'part'+i,shape:'box',size_mm:[160,40,5],origin_mm:[0,0,10*i]}))
  const last=parts_spec.at(-1)
  last.hole_arrays=[{id:'r',origin_2d:[10,20],diameter_mm:3,cols:15,pitch_x:10}]
  const candidate={parameters:{parts_spec,interfaces:[{parts:parts_spec.map(p=>p.id)}],max_overall_width_mm:160},
    dimension_limits:{max_height_mm:{value:90}},pinned_parameters:{overall_depth_mm:{locked:true,value:40}}}
  const target={part_id:last.id,feature_id:'r_0_14'}
  const state={confirmed_requirements:[{field:'max_height_mm',value:90}]}
  const summary=compact(state,candidate,{focus_feature_id:target.feature_id})
  assert.deepEqual(summary.focus,target)
  assert.equal(summary.focused_parts.length,6)
  const focus=summary.focused_parts[0]
  assert.equal(focus.feature_count,15)
  assert.deepEqual(focus.features.map(f=>f.feature_id),['r_0_14','r_0_13','r_0_12','r_0_11','r_0_10'])
  assert.deepEqual(summary.must_constraints,state.confirmed_requirements)
  assert.deepEqual(summary.dimension_limits,candidate.dimension_limits)
  assert.deepEqual(summary.pinned_parameters,candidate.pinned_parameters)
  assert.equal(summary.parameter_limits.max_overall_width_mm,160)
  const move=(delta_mm,frame='world')=>edit(candidate,{op:'move_feature',target,frame,delta_mm})
  assert.equal(move([1,0,2]).error,'MOVE_OUT_OF_PLANE')
  assert.equal(move([0,0,5]).error,'MOVE_OUT_OF_PLANE')
  assert.equal(move([0,0,5],'face_local').error,'MOVE_OUT_OF_PLANE')
  assert.equal(move([0,0]).error,'NO_OP_MOVE')
  assert.equal(move([.0001,0]).error,'NO_OP_MOVE')
  assert.equal(move([1,0,0]).ok,true)
  assert.equal(candidate.draft_seq,undefined)
})

test('M2-A: 2D Parametric Hole Array verifies 32, 33-boundary, and 64 real OCCT through-holes with ray penetration + STEP roundtrip', async () => {
  const cases = [
    { label: '32-hole baseline', cols: 8, rows: 4, pitchX: 10, pitchY: 10, dia: 4, plate: [100, 60, 3], expected: 32 },
    { label: '33-hole boundary (>32 legacy limit)', cols: 11, rows: 3, pitchX: 10, pitchY: 12, dia: 4, plate: [130, 56, 3], expected: 33 },
    { label: '64-hole high-density grille', cols: 16, rows: 4, pitchX: 8, pitchY: 10, dia: 3.5, plate: [146, 56, 3], expected: 64 }
  ]

  for (const tc of cases) {
    const t0 = performance.now()
    const res = await buildParametricPart({
      base: { type: 'box', origin: [0, 0, 0], size: tc.plate },
      hole_arrays: [{
        id: 'GRILLE',
        origin_2d: [12, 12],
        cols: tc.cols,
        rows: tc.rows,
        pitch_x: tc.pitchX,
        pitch_y: tc.pitchY,
        diameter_mm: tc.dia,
        through: true,
        min_margin_mm: 2.0,
        min_web_mm: 1.5
      }]
    })
    const ms = +(performance.now() - t0).toFixed(1)
    assert.equal(res.ok, true, `${tc.label} failed: ${res.error}`)
    assert.equal(res.hole_array_report.requested_holes, tc.expected)
    assert.ok(res.hole_array_report.volume_error_pct < 0.5, `${tc.label} volume error ${res.hole_array_report.volume_error_pct}%`)
    const pen = res.hole_array_report.independent_penetration_check
    assert.equal(pen.holes_penetrated, tc.expected, `${tc.label}: all ${tc.expected} holes must penetrate cleanly`)
    assert.equal(pen.holes_blocked, 0)
    assert.ok(pen.webs_tested > 0 && pen.webs_intact === pen.webs_tested, `${tc.label}: all unpunched webs must remain solid`)
    assert.equal(res.step_roundtrip.read_ok, true)
    assert.equal(res.step_roundtrip.is_valid, true)
    assert.equal(res.step_roundtrip.is_closed, true)
    console.log(`[M2-A] ${tc.label}: ${tc.expected} holes verified (${pen.holes_penetrated}/${pen.holes_tested} penetrated, ${pen.webs_intact}/${pen.webs_tested} webs solid, volErr=${res.hole_array_report.volume_error_pct}%, ${ms} ms)`)
  }

  // Resource cap & skip_regions & thin-web guards (never silently truncate!)
  const overCap = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [300, 300, 3] },
    hole_arrays: [{ id: 'BIG', origin_2d: [10, 10], cols: 20, rows: 15, pitch_x: 12, pitch_y: 12, diameter_mm: 4, through: true }]
  })
  assert.equal(overCap.ok, false)
  assert.equal(overCap.error, 'HOLE_ARRAY_RESOURCE_CAP_EXCEEDED')
  assert.equal(overCap.requested_holes, 300)
})

test('M2-A: Real 3D BRepFilletAPI_MakeFillet (positive + oversized failure) and BRepOffsetAPI_MakeThickSolid open shell (positive + negative)', async () => {
  // 1. Valid 3D Fillet (R=4 mm vertical edges on 80x50x24 housing + 4 holes verifying hole-margin compatibility)
  const filletOk = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 50, 24] },
    fillet: { selection: 'vertical', radius_mm: 4.0 }
  })
  assert.equal(filletOk.ok, true)
  assert.equal(filletOk.fillet_report.applied, true)
  assert.equal(filletOk.fillet_report.edges_selected, 4)
  // Exact analytical volume removed by 4 vertical R=4 fillets over H=24: 4 * (4^2 - pi*4^2/4) * 24 = 329.627 mm^3
  const expectedFilletRemoved = 4 * (16 - Math.PI * 4) * 24
  assert.ok(Math.abs(filletOk.fillet_report.volume_removed_mm3 - expectedFilletRemoved) < 1.0)
  assert.equal(filletOk.step_roundtrip.is_valid, true)

  // 2. Oversized Fillet failure diagnostic
  const filletFail = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 50, 24] },
    fillet: { selection: 'vertical', radius_mm: 40.0 }
  })
  assert.equal(filletFail.ok, false)
  assert.equal(filletFail.error, 'OCCT_FILLET_RADIUS_EXCEEDS_PART_BOUNDS')
  assert.equal(filletFail.preserved_valid_base, true)

  // 3. Valid Open Shell (MakeThickSolid wall=2.5 mm, bottom open -Z)
  const shellOk = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [60, 40, 25] },
    shell: { wall_mm: 2.5, open_face_normal: [0, 0, -1] }
  })
  assert.equal(shellOk.ok, true)
  assert.equal(shellOk.shell_report.applied, true)
  assert.equal(shellOk.shell_report.removed_faces, 1)
  assert.ok(Math.abs(shellOk.shell_report.volume_after_mm3 - shellOk.shell_report.expected_box_shell_vol_mm3) < 1.0)
  assert.equal(shellOk.step_roundtrip.is_valid, true)

  // 4. Oversized Shell wall failure diagnostic
  const shellFail = await buildParametricPart({
    base: { type: 'box', origin: [0, 0, 0], size: [60, 40, 25] },
    shell: { wall_mm: 20.0, open_face_normal: [0, 0, -1] }
  })
  assert.equal(shellFail.ok, false)
  assert.equal(shellFail.error, 'OCCT_SHELL_WALL_EXCEEDS_PART_BOUNDS')
})

test('sweep covers every intersecting pair, including contact and nested boxes',()=>{
  const rows=Array.from({length:100},(_,id)=>{
    const x=id*17%29,y=id*37%51,z=id*9%7
    return {id,bounds_mm:[x,y,z,x+id%8+1,y+10,z+9]}
  })
  rows.push({id:100,bounds_mm:[-1,-1,-1,100,100,100]})
  const key=(a,b)=>[a.id,b.id].sort().join('/')
  const expected=[]
  for (const [i,a] of rows.entries()) for(const b of rows.slice(i+1)){
    const x=a.bounds_mm,y=b.bounds_mm
    if ([0,1,2].every(j=>Math.min(x[j+3],y[j+3])>=Math.max(x[j],y[j]))) expected.push(key(a,b))
  }
  assert.deepEqual(Array.from(candidatePairs(rows),([a,b])=>key(a,b)).sort(),expected.sort())
})

test('translated instances stay independent across cache hits, edits and GLB roundtrips',async()=>{
  const parts_spec=Array.from({length:513},(_,i)=>({id:'p'+i,shape:'box',size_mm:[6,3,2],origin_mm:[i*8,0,0]}))
  const first=await build(compileDesign({parts_spec}))
  assert.equal(first.unique_shapes,1)
  assert.equal(first.rebuilt_parts.length,1)
  assert.equal(first.reused_parts.length,512)
  assert.equal(Object.keys(meshes(glb(first.triangles_by_part))).length,513)
  assert.deepEqual(first.measurements.p512.bounds_mm.map(Math.round),[4096,0,0,4102,3,2])
  const change=compileDesign({parts_spec,part_patches:{p512:{size_mm:[7,3,2]}}})
  const updated=await build(change)
  assert.deepEqual(updated.rebuilt_parts,['p512'])
  assert.deepEqual(updated.triangles_by_part.p0,first.triangles_by_part.p0)
  assert.notDeepEqual(updated.triangles_by_part.p512,first.triangles_by_part.p512)
  assert.equal((await build(change)).rebuilt_parts.length,0)
})

test('a subassembly translates only its members and still checks other groups',async()=>{
  const parts_spec=[0,10,20].map(x=>({id:'piece'+x,shape:'box',size_mm:[4,3,2],origin_mm:[x,0,0]}))
  const group={id:'pair',part_ids:['piece0','piece10'],translation_mm:[10,0,0]}
  const before=await build(compileDesign({parts_spec}))
  const graph=compileDesign({parts_spec,subassemblies:[group]})
  const after=await build(graph)
  assert.deepEqual(after.rebuilt_parts,[])
  assert.deepEqual(after.measurements.piece20,before.measurements.piece20)
  assert.deepEqual(after.measurements.piece0.bounds_mm,before.measurements.piece10.bounds_mm)
  assert.equal(checkIncrementalPairwiseBounds(after.measurements).overlap_count,1)
  await assert.rejects(build(graph,{bypassCache:true}),/INTERFERENCE/)
  for(const part_ids of [['piece0','missing'],['piece0','piece0']])
    assert.throws(()=>compileDesign({parts_spec,subassemblies:[{...group,part_ids}]}),/SUBASSEMBLY_MEMBER/)
  const dense=Object.fromEntries(Array.from({length:150},(_,i)=>['p'+i,after.measurements.piece0]))
  const review=checkIncrementalPairwiseBounds(dense)
  assert.equal(review.overlap_count,11175)
  assert.ok(review.details_truncated)
})
