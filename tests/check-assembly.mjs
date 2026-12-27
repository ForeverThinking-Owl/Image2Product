import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { createSession } from '../src/agent/session.mjs'

const root=await mkdtemp(join(tmpdir(),'i2p-assembly-'))
const session=await createSession({env:{I2P_HOME:root}})
const parts_spec=[0,12].map((z,i)=>({
  id:'P'+i,shape:'box',size_mm:[55,42,12],origin_mm:[0,0,z],material_id:'ABS'
}))
const parts=parts_spec.map(p=>p.id)
const fit={id:'J',method:'mortise_tenon',parts,faces:['z_max','z_min'],anchor_mm:[22,20],
  engagement_mm:5,size_mm:[12,8],side_gap_mm:0.25,bottom_gap_mm:0.4,tolerance_mm:0.05}
async function build(brief,joint,interfaces=[]){
  const {project_id}=await session.call('start_product',{brief})
  const args={project_id,candidate_id:'pair'}
  const parameters={display_name:brief,parts_spec,connections:joint?{J:joint}:{},interfaces}
  await session.call('create_candidate',{...args,request_id:randomUUID(),label:brief,parameters})
  const {geometry}=await session.call('construct_geometry',{...args,request_id:randomUUID()})
  return geometry
}
try{
  const a=await build('Sample',fit)
  assert.equal(a.assembly.checked_connections,1)
  assert.equal(a.assembly.declared_connections,1)
  assert.equal(a.assembly.status,'CHECKED_WITHIN_SCOPE')
  const gap=a=>a.assembly.fits[0].minimum_side_gap_mm
  assert.equal(gap(a),0.15)
  for (const title of ['SAMPLE','任意名称']) {
    const renamed=await build(title,fit)
    for(const key of ['glb_sha256','step_sha256'])assert.equal(a[key],renamed[key])
  }
  const b=await build('Sample',{...fit,side_gap_mm:0.5})
  assert.equal(gap(b),0.4)
  assert.notEqual(b.step_sha256,a.step_sha256)
  await assert.rejects(build('Sample',{...fit,side_gap_mm:0.05}),/NEGATIVE_WORST_CASE_CLEARANCE J/)
  const unverified=await build('Sample',null,[{parts}])
  assert.equal(unverified.assembly.status,'UNVERIFIED')
  assert.equal(unverified.assembly.declared_interfaces,1)
  assert.equal(unverified.assembly.checked_connections,0)
  const {size_mm,...common}=fit
  const failed=await build('Sample',{...common,method:'dowel',material:'PP',diameter_mm:4,engagement_mm:[5,5],
    preinstall:{part:'P0',exposed_mm:5,limit:{min_depth_mm:'5',max_exposure_mm:'5.5',allowed_mm:'0.1'}}})
  assert.equal(failed.status,'FAIL')
  assert.equal(failed.assembly.failed_connections[0].metric,'AXIAL_CLOSURE')
  assert.equal(failed.assembly.checked_connections,1)
  console.log(JSON.stringify({positive:a.assembly,changed:gap(b),failed:failed.assembly,unverified:unverified.assembly}))
}finally{
  await session.close()
  await rm(root,{recursive:true,force:true})
}
