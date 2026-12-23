import assert from 'node:assert/strict'
import {readdir,readFile,writeFile,cp,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {openRequest,readHead} from '../dist/image2project-plugin/skills/image2project/scripts/native/store.mjs'

const original=join(process.argv[2],'old-project')
const id=(await readdir(original)).find(x=>/^[a-f0-9]{32}$/.test(x))
const home=await mkdtemp(join(tmpdir(),'i2p-history-'))
const root=join(home,'journal')
try{
  await cp(original,root,{recursive:true})
  const head=await readHead(root,id)
  const {doc,base}=head
  const request={project_id:id,reply:'audit',expected_revision:doc.revision,expected_revision_sha256:doc.head}
  const check=async changes=>openRequest(root,false,{...request,...changes})
  const report=await check()
  assert.deepEqual(report.history.map(h=>h.revision),[2,1])
  assert.equal(report.production_release,'NONE')
  await assert.rejects(check({expected_revision:1}),/STALE_REVISION/)
  const saved=join(base,'history',doc.head)
  const manifest=join(saved,'manifest.json')
  const bytes=await readFile(manifest)
  const row=JSON.parse(bytes)
  for(const file of [manifest,join(saved,'design',row.source),join(saved,'outputs',row.model),join(saved,'preview.html')]){
    const buffer=await readFile(file)
    await writeFile(file,Buffer.concat([buffer,Buffer.from(' ')]))
    await assert.rejects(check(),/PROJECT_DIGEST_MISMATCH/)
    await writeFile(file,buffer)
  }
  row.files['assets/../../outside']=row.preview_sha256
  const forged=JSON.stringify(row)
  const pin=createHash('sha256').update(forged).digest('hex')
  const dir=join(base,'history',pin)
  await cp(saved,dir,{recursive:true})
  await writeFile(join(dir,'manifest.json'),forged)
  await writeFile(join(base,'project.json'),JSON.stringify({...doc,head:pin}))
  await assert.rejects(check({expected_revision_sha256:pin}),/UNSAFE_FILE_NAME/)
  assert.deepEqual((await readHead(original,id)).raw,head.raw)
  console.log(JSON.stringify({...report,rejected:['stale pin','manifest','source','model','preview','out-of-scope asset']}))
}finally{
  await rm(home,{recursive:true,force:true})
}
