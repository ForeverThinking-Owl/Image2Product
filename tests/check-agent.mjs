import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'
import {compileDesign} from '../src/design/compile.mjs'

import {buildAssemblyIncremental} from '../src/engineering/part-cache.mjs'
import {meshes} from '../src/engineering/mesh.mjs'
import {bounds as meshBounds} from '../src/engineering/cad.mjs'
import {prepareWorkspace} from '../src/design/storage.mjs'

const dir=await mkdtemp(join(tmpdir(),'i2p-agent-'))
const env={...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'Workspace','Projects'),I2P_OFFLINE:'1'}
const session=await createSession({env})
function cli(args,input='',status=0){
  const result=spawnSync(process.execPath,['src/cli.mjs',...args],{env,input,encoding:'utf8',maxBuffer:16e6})
  assert.equal(result.status,status,result.stderr+result.stdout.slice(0,400))
  return JSON.parse(result.stdout)
}
try{
  assert.deepEqual((await session.call('get_product_state',{project_id:'recent'})).projects,[])
  await assert.rejects(readFile(join(env.I2P_RUNS_ROOT,'.imagine2product-v2')),{code:'ENOENT'})
  const oldStore=join(dir,'legacy')
  await mkdir(oldStore)
  await writeFile(join(oldStore,'.image2project-journal'),'Image2Project/1\n')
  await assert.rejects(prepareWorkspace({runs:oldStore}),/INVALID_PROJECT_STORE/)
  await assert.rejects(readFile(join(oldStore,'.imagine2product-v2')),{code:'ENOENT'})
  assert.equal(await readFile(join(oldStore,'.image2project-journal'),'utf8'),'Image2Project/1\n')
  const defs=cli(['tools'])
  const manifest=JSON.parse(await readFile('.codex-plugin/plugin.json','utf8'))
  await readFile(manifest.skills+'imagine2product/SKILL.md')
  await readFile(manifest.mcpServers)
  await assert.rejects(readFile('.agents/plugins/marketplace.json'),{code:'ENOENT'})
  const skill=await readFile('skills/imagine2product/SKILL.md','utf8')
  for(const def of defs)assert.ok(skill.includes(def.name),def.name)
  await assert.rejects(readFile(join(dir,'Workspace','.imagine2product-workspace')),{code:'ENOENT'})
  const caps=cli(['call','inspect_product_capabilities'],'{}')
  assert.equal(caps.default_construction_family,undefined)
  assert.equal(caps.general_construction_capabilities.max_parts,undefined)
  assert.ok(caps.environment.ok)
  assert.equal(caps.environment.storage,'not_probed')
  await assert.rejects(readFile(join(dir,'Workspace','.imagine2product-workspace')),{code:'ENOENT'})
  assert.deepEqual(cli(['mcp'],JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n').result.tools,defs)
  const host=join(dir,'host')
  assert.ok(cli(['link-skill',host]).linked)
  assert.ok(cli(['link-skill',host]).linked)
  assert.equal(cli(['unlink-skill',host]).linked,false)
  await mkdir(join(host,'imagine2product'))
  assert.match(cli(['link-skill',host],'',1).error,/PROTECTED/)
  const {project_id}=cli(['call','start_product'],JSON.stringify({brief:'Uncatalogued geometry fixture'}))
  assert.ok(project_id)
  let seq=0
  const candidate_id='freeform'
  const call=async(name,args={})=>{
    const props=defs.find(d=>d.name===name).inputSchema.properties
    const snapshot=['update_parameter','assign_material'].includes(name)?await state():null
    const c=snapshot?.active_candidate
    return session.call(name,{project_id,...(c?{expected_draft_seq:c.draft_seq,expected_draft_digest:c.draft_digest}:{}),...(props.candidate_id?{candidate_id}:{}),
      ...(args.local_op?.op==='selective_undo'?{expected_revision:snapshot.current_revision.revision,expected_revision_sha256:snapshot.current_revision.revision_sha256??''}:{}),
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
  await assert.rejects(call('create_candidate',{label:'empty'}),/MISSING_INPUT parameters/)
  await assert.rejects(call('create_candidate',{label:'empty',parameters:{}}),/PARTS_SPEC_REQUIRED parameters.parts_spec/)
  for(const scope of ['dfm','all'])await assert.rejects(call('run_engineering_check',{scope}),/DFM_PART_ID_REQUIRED/)
  await assert.rejects(call('update_parameter',{user_confirmed:true}),/APPROVAL_REQUIRED/)
  for (const key of ['product_type','construction_family','legacy_families','industry','product_category']) {
    assert.throws(()=>compileDesign({[key]:'custom_product'}),/UNSUPPORTED_PARAMETER/)
    await assert.rejects(call('create_candidate',{label:'invalid',[key]:'custom_product'}),/UNSUPPORTED_INPUT/)
  }
  assert.equal(caps.legacy_families,undefined)
  assert.equal(caps.product_domain_profiles,undefined)
  const block={id:'piece',shape:'box',size_mm:[10,20,30]}
  const compile=(p=block,other={})=>compileDesign({parts_spec:[p],...other})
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
  for(const invalid of [{shell_spec:{wall_mm:1}},{fillet_mm:1},{fillet_edges:[0]}])
    assert.throws(()=>compileDesign({parts_spec:[{...part,...invalid}]}),/ASSEMBLY_FEATURE_UNSUPPORTED/)
  const large=Array.from({length:137},(_,i)=>({id:'rail_'+i,shape:'box',size_mm:[4,2,2],origin_mm:[6*i,0,0]}))
  assert.equal(compileDesign({parts_spec:large}).parts_manifest.length,137)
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
  const ctx={candidate_id,draft_digest:current.active_candidate.draft_digest,draft_seq:current.active_candidate.draft_seq,revision_sha256:current.current_revision.revision_sha256,
    part_id:part.id,feature_id:'VENT_042',status:'RESOLVED'}
  const chat=await post('chat',{message:'移动这个孔',selection_context:ctx})
  assert.ok(chat.ok,JSON.stringify(chat))
  const retry={request_id:chat.request_id,message:'移动这个孔',selection_context:ctx}
  assert.deepEqual(await post('chat',retry),chat)
  assert.equal((await post('chat',{...retry,message:'changed'})).error,'REQUEST_ID_CONFLICT')
  assert.equal((await state()).workspace_messages.filter(m=>m.request_id===chat.request_id).length,1)
  assert.equal((await state()).workspace_messages.at(-1).selection_context.feature_id,'VENT_042')
  assert.equal((await post('chat',{message:'stale',selection_context:{...ctx,draft_seq:-1}})).ok,false)
  for(const bad of [{part_id:'missing'},{feature_id:'missing'},{draft_digest:'missing'},{revision:99},{status:'AMBIGUOUS'}])
    assert.equal((await post('chat',{message:'stale',selection_context:{...ctx,...bad}})).error,'STALE_SELECTION')
  const mesh=await post('mesh',{live_draft:true})
  const guard={expected_revision:mesh.revision,expected_revision_sha256:mesh.revision_sha256,
    expected_draft_seq:mesh.draft_seq,expected_draft_digest:mesh.draft_digest}
  assert.equal((await post('preview-draft',{...guard,expected_draft_seq:0})).ok,false)
  assert.equal((await post('preview-draft',guard)).error,'UNRESOLVED_LOCAL_EDIT')
  assert.equal((await post('preview-draft',{...guard,discard_failure_request_id:'wrong'})).error,'SEPARATE_DISCARD_REQUIRED')
  assert.equal((await post('discard-failure',{...guard,discard_failure_request_id:'wrong'})).error,'STALE_FAILURE')
  assert.ok((await post('discard-failure',{...guard,discard_failure_request_id:current.active_candidate.last_local_failure.request_id})).discarded)
  const pr=await post('preview-draft',guard)
  assert.deepEqual(pr.part_ids,[part.id])
  assert.ok(pr.preview_sha256,JSON.stringify(pr).slice(0,400))
  const key=({decision_id,preview_sha256})=>({decision_id,preview_sha256,...guard})
  const again=await post('preview-draft',guard)
  assert.equal(again.decision_id,pr.decision_id)
  assert.equal(again.preview_sha256,pr.preview_sha256)
  const same=await post('update-param',{...guard,changes:{width_scale:current.candidates_summary.find(c=>c.candidate_id===candidate_id).parameters.width_scale}})
  assert.ok(same.unchanged)
  assert.equal((await post('preview-draft',guard)).decision_id,pr.decision_id)
  const checked=await call('run_geometry_check')
  assert.ok(checked.ok,JSON.stringify(checked))
  const expected=(80*60-(4-Math.PI)*9-Math.PI*(4+6))*5
  assert.ok(Math.abs(checked.solids[0].volume_mm3-expected)<0.01)
  for(let i=0;i<2;i++) assert.ok((await post('reject-draft',{...key(pr),reason:'keep surface'})).rejected)
  for(const detail_level of ['summary','local_compact','full']){
    const {state}=await session.call('get_product_state',{project_id,detail_level})
    assert.equal(state.decision_feedback.filter(d=>d.decision_id===pr.decision_id&&d.reason==='keep surface').length,1)
  }
  assert.equal((await post('commit-draft',{...key(pr),confirmed:true})).ok,false)
  const ready=await post('preview-draft',guard)
  await call('run_geometry_check')
  assert.notEqual(pr.decision_id,ready.decision_id)
  assert.equal((await post('commit-draft',{...key(pr),confirmed:true})).ok,false)
  const saved=await post('commit-draft',{...key(ready),confirmed:true})
  assert.ok(saved.ok,JSON.stringify(saved).slice(0,400))
  const pin=saved.commit.revision_sha256
  const revision={project_id,expected_revision:1,expected_revision_sha256:pin}
  const summary=await session.call('i2p_observe',{...revision,observation:{operation:'summary'}})
  assert.deepEqual(Object.keys(summary.parts),[part.id])
  const slot={...revision,action:'save',slot:'gap',method:'geometry.even_openings',targets:[part.id],
    inputs:{thickness_mm:5,divider_count:0},geometry_inputs:{span_mm:{mesh:part.id,axis:'x'}},
    inputs_origin:{thickness_mm:'assumption',divider_count:'host_proposal'}}
  const evidence=await session.call('i2p_record',slot)
  assert.ok(evidence.record.id)
  await assert.rejects(session.call('i2p_record',slot),/SLOT_CONFLICT/)
  assert.equal((await session.call('i2p_record',{...revision,action:'list'})).records[0].id,evidence.record.id)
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
  const bounds=meshBounds(meshes(bytes)[node.name]).map(Math.round)
  assert.deepEqual(bounds,[995,-3000,2000,1000,-2940,2160])
  if(process.argv.includes('--pdf')){
    const image=await session.call('render_view',{project_id,view_preset:'front',part_id:part.id})
    assert.equal(image.visual_interface.revision_id.revision_sha256,pin)
    assert.equal(image.part_count,1)
    assert.equal(createHash('sha256').update(await readFile(image.image_path)).digest('hex'),image.image_sha256)
    const exported=await call('export_pdf_package')
    assert.ok(exported.ok,JSON.stringify(exported.audit))
    assert.equal(exported.step_sha256,digest)
  }
  const rendered=cli(['mcp'],JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',
    params:{name:'render_view',arguments:{project_id,candidate_id,view_preset:'front',include_images:true}}})+'\n').result.content
  assert.deepEqual(rendered.map(c=>c.type),['text','image'])
  const metadata=JSON.parse(rendered[0].text)
  assert.equal(metadata.image_data,undefined)
  assert.equal(rendered[1].mimeType,'image/png')
  assert.equal(createHash('sha256').update(Buffer.from(rendered[1].data,'base64')).digest('hex'),metadata.image_sha256)
  if(process.argv.includes('--minimal')){
    const partial=await call('export_pdf_package')
    assert.equal(partial.ok,false)
    assert.equal(partial.missing.pdf,'OPTIONAL_PDF_COMPONENTS_REQUIRED')
    assert.ok(partial.stl_paths?.length&&partial['3mf_path']&&partial.step_path&&partial.glb_path)
    assert.ok((await call('render_view')).image_bytes>0)
  }
  assert.ok((await session.call('get_product_state',{project_id:'recent'})).projects.some(p=>p.project_id===project_id))
  const changed=structuredClone(part)
  changed.hole_arrays[0].pitch_x=11
  await call('update_parameter',{changes:{parts_spec:[changed]}})
  assert.equal((await features()).find(f=>f.feature_id==='mesh_0_5').local_xy_mm[0],65)
  assert.deepEqual((await features())[0].local_xy_mm,[40,24])
  const expanded=large.map((p,i)=>({...p,origin_mm:[(i%10)*6,Math.floor(i/10)*4,0]}))
  await call('update_parameter',{changes:{parts_spec:expanded,part_patches:{},depth_scale:1}})
  const patch={rail_1:{_remove:true},extra:{shape:'box',size_mm:[4,2,2],origin_mm:[6,0,0]}}
  await call('update_parameter',{changes:{part_patches:patch}})
  const parts=(await state()).features_by_part
  assert.ok(parts.extra && !parts.rail_1)
  await assert.rejects(call('run_geometry_check'),/CONSTRUCT_GEOMETRY_REQUIRED/)
  const multi=await call('construct_geometry')
  assert.equal(multi.geometry.step_solids,137)
  assert.deepEqual(multi.geometry.static_pairs,{total:9316,exact:0,culled:9316})
  const second='alt'
  await session.call('create_candidate',{project_id,candidate_id:second,label:'B',request_id:'second',activate:false,parameters:{parts_spec:[block]}})
  assert.equal((await post('mesh',{candidate_id:second,live_draft:true})).error,'STALE_CANDIDATE')
  const alt=await post('mesh',{candidate_id:second,preview_candidate:true})
  const choose={...revision,candidate_id:second,previous_candidate_id:candidate_id,
    expected_draft_seq:alt.draft_seq,expected_draft_digest:alt.draft_digest}
  assert.equal((await post('select-candidate',{...choose,expected_draft_seq:-1})).ok,false)
  assert.equal((await post('select-candidate',choose)).ok,true)
  assert.equal((await state()).active_candidate.candidate_id,second)
  assert.equal((await post('select-candidate',choose)).ok,false)
  // Replay a workspace mesh through the renderer and record WebGL draw ranges, without a browser.
  const {createWebGL2StudioRenderer}=await import('../src/workspace/workspace-webgl2.js')
  const draws=[], background=Promise.withResolvers()
  const gl=new Proxy({
    NO_ERROR:0,getError:()=>0,isContextLost:()=>false,getExtension:()=>null,
    getShaderParameter:()=>true,getProgramParameter:()=>true,
    drawArrays:(_,first,count)=>{draws.push([first,count]); background.resolve()}
  },{get:(api,key)=>api[key]??(()=>{})})
  const canvas={getContext:()=>gl,dataset:{},clientWidth:800,clientHeight:600}
  globalThis.window={devicePixelRatio:1}
  try {
    const renderer=createWebGL2StudioRenderer({glCanvas:canvas,ovCanvas:canvas,assetBaseUrl:new URL('assets',ws)})
    await background.promise
    const tri=alt.meshes[block.id], vertices=tri.length/3
    for(const count of [65,128,193,513]){
      const ids=Array.from({length:count},(_,i)=>'piece_'+i)
      draws.length=0
      renderer.setMeshData({trisByPart:Object.fromEntries(ids.map(id=>[id,tri]))})
      renderer.assertRendered(ids)
      assert.deepEqual(draws.slice(1),Array.from({length:Math.ceil(count/64)},(_,i)=>
        [64*i*vertices,Math.min(64,count-64*i)*vertices]))
      assert.throws(()=>renderer.assertRendered(ids.with(-1,'missing')))
      assert.equal(renderer.selectedIndex,-1)
      renderer.setSelectedIndex(count-1)
    }
  } finally { delete globalThis.window }
  console.log(JSON.stringify({ok:true,tools:defs.length,solids:checked.solids,roundtrip_step:digest}))
}finally{
  await session.close()
  await rm(dir,{recursive:true,force:true})
}
