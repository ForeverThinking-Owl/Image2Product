import {inspectSolids} from '../src/engineering/solid.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const catalog=JSON.parse(readFileSync(new URL('../src/engineering/data/tool_examples.json',import.meta.url)))
const P={id:'P',size_mm:[100,80,18],origin_mm:[0,0,0]}
const plain=await inspectSolids({parts:{P}})
assert.ok(Math.abs(plain.report[0].read_mm3-144000)<1e-6)
const drilled={...P,holes:[{face:'A',x:20,y:20,diameter:6,depth:10,through:false}]}
const test=await inspectSolids({parts:{P:drilled},sections:[{part:'P',origin:[0,0,10],normal:[0,0,1]}]})
assert.equal(test.sections[0].edges,5)
assert.ok(Math.abs(test.report[0].common_mm3-(144000-90*Math.PI))<1e-6)
assert.throws(()=>inspectSolids({parts:{P:drilled},readback:new Uint8Array(2**20)}),/INVALID_SOLID_JOB/)
const moved=structuredClone(drilled)
moved.holes[0].x=21
await assert.rejects(inspectSolids({parts:{P:moved},readback:test.step}),/STEP_MISMATCH/)
const motion=catalog['cad.profile']
const {collisions}=await inspectSolids(motion)
assert.deepEqual(collisions.map(c=>c.step),[5,6])
const contact=structuredClone(motion)
contact.motions=[]
contact.contacts=[{a:'A',b:'B',area_mm2:100}]
await assert.rejects(inspectSolids(contact),/CONTACT_LOST/)
contact.parts.B.origin_mm[0]=10
const touching=await inspectSolids(contact)
assert.equal(touching.interference.exact,1)
const embedded=structuredClone(contact)
embedded.parts.B.origin_mm[0]=9.999
await assert.rejects(inspectSolids(embedded),/INTERFERENCE/)
assert.ok(Math.abs(touching.contacts[0].area_mm2-100)<1e-6)
const design=catalog['profile.design']
const before=await inspectSolids(design)
const tab=design.connections.Tab
tab.anchor_mm=[55,72]
tab.size_mm=[30,10]
const after=await inspectSolids(design)
assert.deepEqual(before.report.filter((p,i)=>p.volume_mm3!==after.report[i].volume_mm3).map(p=>p.id),['Base','Cap'])
tab.anchor_mm=[1,1]
await assert.rejects(inspectSolids(design),/JOINT_OUTSIDE_STOCK/)
tab.anchor_mm=[55,72]
tab.side_gap_mm=0
await assert.rejects(inspectSolids(design),/NEGATIVE_WORST_CASE_CLEARANCE/)
await assert.rejects(inspectSolids(motion,{timeout:1}),/GEOMETRY_TIMEOUT/)
console.log(JSON.stringify({plain:plain.report,drilled:test.report,sections:test.sections,collisions,contact:touching.contacts,
  before:before.report,after:after.report,rejections:['moved hole','missing contact','outside anchor','zero gap','timeout']}))
