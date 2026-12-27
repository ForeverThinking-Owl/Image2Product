import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createSession} from '../packages/ai-native/mcp-server.mjs'
import {compileProductGraph} from '../packages/ai-native/construction-graph.mjs'

import {buildAssemblyIncremental} from '../packages/ai-native/part-cache.mjs'
import {captureModel} from '../skills/image2product/scripts/native/import.mjs'
import {storeEntry} from '../skills/image2product/scripts/local.mjs'

const dir=await mkdtemp(join(tmpdir(),'i2p-agent-'))
const env={...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'Workspace','Projects'),I2P_OFFLINE:'1'}
const session=await createSession({env})
function cli(args,input='',status=0){
  const result=spawnSync(process.execPath,['packages/ai-native/cli.mjs',...args],{env,input,encoding:'utf8',maxBuffer:16e6})
  assert.equal(result.status,status,result.stderr+result.stdout.slice(0,400))
  return JSON.parse(result.stdout)
}
try{
  const oldStore=join(dir,'legacy')
  await mkdir(oldStore)
  await writeFile(join(oldStore,'.image2project-journal'),'Image2Project/1\n')
  assert.equal((await storeEntry(oldStore,'-journal')).header,'Image2Project/1\n')
  await writeFile(join(oldStore,'.image2product-journal'),'Image2Product/1\n')
  await assert.rejects(storeEntry(oldStore,'-journal'),/Ambiguous/)
  const defs=cli(['tools'])
  const manifest=JSON.parse(await readFile('.codex-plugin/plugin.json','utf8'))
  await readFile(manifest.skills+'image2product/SKILL.md')
  await readFile(manifest.mcpServers)
  await assert.rejects(readFile('.agents/plugins/marketplace.json'),{code:'ENOENT'})
  const skill=await readFile('skills/image2product/SKILL.md','utf8')
  for(const def of defs)assert.ok(skill.includes(def.name),def.name)
  await assert.rejects(readFile(join(dir,'Workspace','.image2product-workspace')),{code:'ENOENT'})
  const caps=cli(['call','inspect_product_capabilities'],'{}')
  assert.equal(caps.default_construction_family,'custom_product')
  assert.ok(caps.environment.ok)
  assert.equal(caps.environment.storage,'not_probed')
  await assert.rejects(readFile(join(dir,'Workspace','.image2product-workspace')),{code:'ENOENT'})
  assert.deepEqual(cli(['mcp'],JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n').result.tools,defs)
  const host=join(dir,'host')
  assert.ok(cli(['link-skill',host]).linked)
  assert.ok(cli(['link-skill',host]).linked)
  assert.equal(cli(['unlink-skill',host]).linked,false)
  await mkdir(join(host,'image2product'))
  assert.match(cli(['link-skill',host],'',1).error,/PROTECTED/)
  const {project_id}=cli(['call','start_product'],JSON.stringify({brief:'Uncatalogued geometry fixture'}))
  assert.ok(project_id)
  let seq=0
  const candidate_id='freeform'
  const call=async(name,args={})=>{
    const props=defs.find(d=>d.name===name).inputSchema.properties
    const c=['update_parameter','assign_material'].includes(name)?(await state()).active_candidate:null
    return session.call(name,{project_id,...(c?{expected_draft_seq:c.draft_seq,expected_draft_digest:c.draft_digest}:{}),...(props.candidate_id?{candidate_id}:{}),
      ...(props.request_id?{request_id:'agent-'+(++seq)}:{}),...args})
  }
  const fromMcp=cli(['mcp'],JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',
    params:{name:'get_product_state',arguments:{project_id}}})+'\n')
  assert.equal(JSON.parse(fromMcp.result.content[0].text).state.product_id,project_id)
  const state=async()=>(await call('get_product_state')).state
  const mm=await call('ingest_multimodal_intent',{natural_language:'做一个书架，有七个孔，移动中间孔'})
  assert.deepEqual(mm.intent.fields,{})
  assert.equal((await state()).active_candidate,null)
  await assert.rejects(call('ingest_multimodal_intent',{requirements:{width:{status:'USER_CONFIRMED',value:99}}}),/INVALID_REQUIREMENT_STATUS/)
  await assert.rejects(call('create_candidate',{label:'empty'}),/PARTS_SPEC_REQUIRED/)
  await assert.rejects(call('update_parameter',{user_confirmed:true}),/APPROVAL_REQUIRED/)
  assert.throws(()=>compileProductGraph('lighting',{}),/UNSUPPORTED/)
  assert.equal(caps.legacy_families,undefined)
  assert.equal(caps.product_domain_profiles,undefined)
  const block={id:'piece',shape:'box',size_mm:[10,20,30]}
  const compile=(p=block,other={})=>compileProductGraph('custom_product',{parts_spec:[p],...other})
  assert.throws(()=>compile(block,{parts_spec:[block,{...block,id:' piece '}]}),/PART_ID/)
  assert.throws(()=>compile({...block,shape:'cylinder'}),/CYLINDER/)
  assert.throws(()=>compile(block,{max_overall_height_mm:15}),/ENVELOPE_LIMIT/)
  assert.throws(()=>compile(block,{interfaces:[{parts:['piece','missing']}]}),/INTERFACE/)
  assert.throws(()=>compile(block,{width_mm:15}),/UNSUPPORTED_PARAMETER/)
  assert.deepEqual(compile({...block,orientation:'X_POS'},{width_scale:2}).envelope_mm,[60,10,20])
  await assert.rejects(call('ingest_multimodal_intent',{visual_observations:[{field:'finish',value:'satin',image_sha256:'unbound'}]}),/OBSERVATION_IMAGE/)
  await assert.rejects(call('ingest_multimodal_intent',{natural_language:'under 80 mm',requirements:{max_width_mm:{status:'USER_STATED',quote:'80 mm',unit:'mm',value:800}}}),/QUOTE/)
  await assert.rejects(call('create_candidate',{activate:'false',label:'x',parameters:{parts_spec:[block]}}),/TYPE/)
  await assert.rejects(call('run_engineering_check',{scope:'random'}),/ENUM/)
  const part={id:'wave_9',shape:'rounded_box',corner_radius_mm:3,size_mm:[80,50,5],origin_mm:[0,0,0],
    holes:[{id:'VENT_042',x:40,y:20,diameter:4,through:true}],
    hole_arrays:[{id:'mesh',origin_2d:[10,8],rows:1,cols:6,pitch_x:10,diameter_mm:2}]}
  const parameters={parts_spec:[part],depth_scale:1.2}
  const unsupported=compileProductGraph('custom_product',{parts_spec:[{...part,shell_spec:{wall_mm:1}}]})
  await assert.rejects(buildAssemblyIncremental(unsupported),/ASSEMBLY_FEATURE_UNSUPPORTED/)
  await assert.rejects(buildAssemblyIncremental(unsupported,{bypassCache:true}),/ASSEMBLY_FEATURE_UNSUPPORTED/)
  const large=Array.from({length:33},(_,i)=>({id:'rail_'+i,shape:'box',size_mm:[4,2,2],origin_mm:[6*i,0,0]}))
  assert.equal(compileProductGraph('custom_product',{parts_spec:large}).parts_manifest.length,33)
  await call('ingest_multimodal_intent',{natural_language:'Width at most 80 mm',
    requirements:{max_width_mm:{status:'USER_STATED',value:80,unit:'mm',quote:'80 mm'}}})
  await call('create_candidate',{label:'Freeform',parameters})
  await assert.rejects(call('update_parameter',{changes:{width_scale:2}}),/PINNED/)
  await assert.rejects(call('update_parameter',{expected_revision:1,changes:{height_scale:2}}),/STALE_REVISION/)
  await assert.rejects(call('run_geometry_check'),/CONSTRUCT_GEOMETRY_REQUIRED/)
  const features=async()=> (await state()).features_by_part.wave_9.features
  assert.equal((await features()).length,7)
  const move={op:'move_feature',target:{part_id:part.id,feature_id:'VENT_042'},delta_mm:[0,5]}
  const edit=local_op=>call('update_parameter',{local_op})
  const ws=new URL((await call('open_living_workspace')).workspace_url)
  const post=async(op,data={})=>(await fetch(new URL(op,ws),{method:'POST',headers:{Origin:ws.origin,'Content-Type':'application/json'},
    body:JSON.stringify({project_id,candidate_id,...data})})).json()
  const old=await post('mesh',{live_draft:true})
  assert.equal(old.features_by_part.wave_9.features[0].local_xy_mm[1],24)
  const moved=await edit({...move,op_id:'shift'})
  assert.ok(moved.ok,JSON.stringify(moved).slice(0,450))
  assert.deepEqual((await features())[0].local_xy_mm,[40,29])
  const stale=await post('preview-draft',{expected_revision:old.revision,expected_revision_sha256:old.revision_sha256,
    expected_draft_seq:old.draft_seq,expected_draft_digest:old.draft_digest})
  assert.equal(stale.error,'STALE_DRAFT_CONFLICT')
  assert.equal((await state()).active_candidate.pending_preview_sha256,null)
  assert.equal((await post('mesh',{live_draft:true})).features_by_part.wave_9.features[0].local_xy_mm[1],29)
  assert.equal((await edit({...move,delta_mm:[0,90]})).ok,false)
  assert.deepEqual((await features())[0].local_xy_mm,[40,29])
  const undo=await edit({op:'selective_undo',target_op_id:'shift'})
  assert.ok(undo.ok,JSON.stringify(undo).slice(0,400))
  assert.deepEqual((await features())[0].local_xy_mm,[40,24])
  assert.ok((await edit({op:'pin_parameter',key:'overall_depth_mm',max:60})).ok)
  await assert.rejects(call('update_parameter',{changes:{depth_scale:2}}),/PINNED/)
  const current=await state()
  const ctx={candidate_id,draft_seq:current.active_candidate.draft_seq,revision_sha256:current.current_revision.revision_sha256,
    part_id:part.id,feature_id:'VENT_042'}
  const chat=await post('chat',{message:'移动这个孔',selection_context:ctx})
  assert.ok(chat.ok,JSON.stringify(chat))
  assert.equal((await state()).workspace_messages.at(-1).selection_context.feature_id,'VENT_042')
  assert.equal((await post('chat',{message:'stale',selection_context:{...ctx,draft_seq:-1}})).ok,false)
  const mesh=await post('mesh',{live_draft:true})
  const guard={expected_revision:mesh.revision,expected_revision_sha256:mesh.revision_sha256,
    expected_draft_seq:mesh.draft_seq,expected_draft_digest:mesh.draft_digest}
  assert.equal((await post('preview-draft',{...guard,expected_draft_seq:0})).ok,false)
  const pr=await post('preview-draft',guard)
  assert.ok(pr.preview_sha256,JSON.stringify(pr).slice(0,400))
  const key=({decision_id,preview_sha256})=>({decision_id,preview_sha256,...guard})
  const checked=await call('run_geometry_check')
  assert.ok(checked.ok,JSON.stringify(checked))
  const expected=(80*60-(4-Math.PI)*9-Math.PI*(4+6))*5
  assert.ok(Math.abs(checked.solids[0].volume_mm3-expected)<0.01)
  assert.ok((await post('reject-draft',key(pr))).rejected)
  assert.equal((await post('commit-draft',{...key(pr),confirmed:true})).ok,false)
  const ready=await post('preview-draft',guard)
  await call('run_geometry_check')
  assert.notEqual(pr.decision_id,ready.decision_id)
  assert.equal((await post('commit-draft',{...key(pr),confirmed:true})).ok,false)
  const saved=await post('commit-draft',{...key(ready),confirmed:true})
  assert.ok(saved.ok,JSON.stringify(saved).slice(0,400))
  const pin=saved.commit.revision_sha256
  const direct=await fetch(new URL('download/'+project_id+'/step?revision='+pin,ws))
  assert.equal(direct.status,200)
  const digest=createHash('sha256').update(Buffer.from(await direct.arrayBuffer())).digest('hex')
  // Exercise GLB import with a parent transform and a non-identity child TRS.
  const glb=Buffer.from(await (await fetch(new URL('download/'+project_id+'/glb?revision='+pin,ws))).arrayBuffer())
  const end=20+glb.readUInt32LE(12)
  const doc=JSON.parse(glb.toString('utf8',20,end))
  const scene=doc.scenes[doc.scene??0]
  const original=scene.nodes[0]
  const node=doc.nodes[original]
  node.rotation=[0,0,Math.SQRT1_2,Math.SQRT1_2]
  node.scale=[2,1,1]
  delete node.matrix
  scene.nodes=[doc.nodes.push({children:[original],matrix:[1,0,0,0,0,1,0,0,0,0,1,0,1,2,3,1]})-1]
  const json=Buffer.from(JSON.stringify(doc))
  const padded=Buffer.alloc(Math.ceil(json.length/4)*4,32)
  json.copy(padded)
  const bytes=Buffer.concat([glb.subarray(0,20),padded,glb.subarray(end)])
  bytes.writeUInt32LE(bytes.length,8)
  bytes.writeUInt32LE(padded.length,12)
  const imported=await captureModel(null,{source:'model.json',model:'test.glb'},{},async k=>k.startsWith('outputs/')?bytes:Buffer.from('{}'))
  const bounds=imported.result.measurements.M001.bounds_mm.map(Math.round)
  assert.deepEqual(bounds,[995,-3000,2000,1000,-2940,2160])
  if(process.argv.includes('--pdf')){
    const exported=await call('export_pdf_package')
    assert.ok(exported.ok,JSON.stringify(exported.audit))
    assert.equal(exported.step_sha256,digest)
  }
  if(process.argv.includes('--minimal')){
    await assert.rejects(call('export_pdf_package'),/OPTIONAL_PDF_COMPONENTS_REQUIRED/)
    await assert.rejects(call('render_view'),/OPTIONAL_CANVAS_REQUIRED/)
  }
  assert.ok((await session.call('get_product_state',{project_id:'recent'})).projects.some(p=>p.project_id===project_id))
  const changed=structuredClone(part)
  changed.hole_arrays[0].pitch_x=11
  await call('update_parameter',{changes:{parts_spec:[changed]}})
  assert.equal((await features()).find(f=>f.feature_id==='mesh_0_5').local_xy_mm[0],65)
  assert.deepEqual((await features())[0].local_xy_mm,[40,24])
  const expanded=large.map((p,i)=>({...p,origin_mm:[(i%10)*6,Math.floor(i/10)*6,0]}))
  await call('update_parameter',{changes:{parts_spec:expanded,part_patches:{},depth_scale:1}})
  const patch={rail_1:{_remove:true},extra:{shape:'box',size_mm:[4,2,2],origin_mm:[6,0,0]}}
  await call('update_parameter',{changes:{part_patches:patch}})
  const parts=(await state()).features_by_part
  assert.ok(parts.extra && !parts.rail_1)
  await assert.rejects(call('run_geometry_check'),/CONSTRUCT_GEOMETRY_REQUIRED/)
  const multi=await call('construct_geometry')
  assert.equal(multi.geometry.step_solids,33)
  console.log(JSON.stringify({ok:true,tools:defs.length,solids:checked.solids,roundtrip_step:digest}))
}finally{
  await session.close()
  await rm(dir,{recursive:true,force:true})
}
