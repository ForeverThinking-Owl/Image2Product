import {openProofSession} from './validation/proof-session.mjs'
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {digest} from '../skills/image2product/scripts/native/read-book.mjs'

const dir=process.argv[2]
const root=await mkdtemp(join(tmpdir(),'i2p-proof-test-'))
const get=async rev=>{
  const path=join(dir,'COUPON-R'+rev)
  const {input,solid,sections}=JSON.parse(await readFile(path+'.json'))
  return {state:{project:'TEST',input,scope:'TEST_ONLY',blockers:[],revision_sha256:digest(JSON.stringify(input)),
    evidence_sha256:digest(JSON.stringify([solid,sections])),formula_sha256:digest(await readFile(new URL('../skills/image2product/scripts/native/solid-worker.mjs',import.meta.url)))},
    bytes:await readFile(path+'.pdf')}
}
const a=await get(3),b=await get(4)
let state=structuredClone(a.state)
const server=await openProofSession(root,()=>state)
const {base,origin,prepare}=server
const post=(url,item,request_id,approve=true,from=origin)=>fetch(url+'confirm',{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},
  body:JSON.stringify({approved:approve,request_id,sha256:item.sha256,revision_sha256:item.revision_sha256})})
const expect=async(p,status)=>{const res=await p;assert.equal(res.status,status);return res}
try{
  const item=await prepare('prepare3',a.bytes)
  const url=base+item.ticket+'/'
  assert.deepEqual(await prepare('prepare3',a.bytes),item)
  await assert.rejects(prepare('prepare3',b.bytes),/REQUEST_ID_CONFLICT/)
  await expect(fetch(url+'download'),403)
  await expect(post(url,item,'approve3'),409)
  await expect(fetch(origin+'/other/'+item.ticket+'/preview'),403)
  await expect(fetch(url+'preview',{headers:{Origin:'https://invalid.example'}}),403)
  const preview=await expect(fetch(url+'preview'),200)
  assert.equal(digest(Buffer.from(await preview.arrayBuffer())),item.sha256)
  await expect(post(url,item,'approve3',true,'https://invalid.example'),403)
  await expect(post(url,item,'approve3',false),409)
  state.blockers=['MISSING_MATERIAL']
  await expect(post(url,item,'approve3'),409)
  state.blockers=[]
  const receipt=await (await expect(post(url,item,'approve3'),200)).json()
  assert.deepEqual(await (await expect(post(url,item,'approve3'),200)).json(),receipt)
  await assert.rejects(prepare('wrong-book',b.bytes),/MISSING_PAGE_CONTENT/)
  for(let i=0;i<2;i++){
    const res=await expect(fetch(url+'download'),200)
    assert.equal(res.headers.get('content-type'),'application/pdf')
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),a.bytes)
  }
  const file=join(server.dir,item.ticket+'.pdf')
  const tampered=Buffer.from(a.bytes)
  tampered[100]^=1
  await writeFile(file,tampered)
  await expect(fetch(url+'download'),409)
  await writeFile(file,a.bytes)
  for(const field of ['evidence_sha256','formula_sha256']){
    state[field]=digest('stale')
    await expect(fetch(url+'download'),409)
    state[field]=a.state[field]
  }
  state=b.state
  await expect(fetch(url+'preview'),409)
  await expect(fetch(url+'download'),409)
  await expect(post(url,item,'approve3'),409)
  const next=await prepare('prepare4',b.bytes)
  const fresh=base+next.ticket+'/'
  await expect(fetch(fresh+'download'),403)
  await expect(fetch(fresh+'preview'),200)
  const after=await (await expect(post(fresh,next,'approve4'),200)).json()
  assert.deepEqual(Buffer.from(await (await expect(fetch(fresh+'download'),200)).arrayBuffer()),b.bytes)
  await expect(fetch(url+'download'),409)
  console.log(JSON.stringify({scope:'isolated synthetic loopback',receipts:[receipt,after].map(({ticket,...safe})=>safe),exact_bytes:true,
    rejected:['missing preview','cross-origin','unauthorized','before confirmation','token mismatch','missing material',
      'failed replacement','same-size tampering','formula change','evidence change','stale preview, confirm and download']}))
}finally{
  await server.close()
  await rm(root,{recursive:true,force:true})
}
