import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createQoderWake} from '../adapters/qoderwake.mjs'

const ref='af'.repeat(16)
function fixture(settings={},overrides={}){
  const calls=[]
  const cfg={binary:process.execPath,cwd:process.cwd(),env:{},sessionId:'sess_local',wakerId:'agent',
    projectId:'project',bindingId:'local',epoch:1,...settings}
  const adapter=createQoderWake(cfg,{
    current:()=>true,
    verify:({status,detail,target})=>status.live===true&&detail.id===target.sessionId&&
      detail.worker===target.wakerId&&detail.project===target.projectId,
    authorize:t=>({...t,reserved:true,busy:false}),
    cursorFrom:({data})=>data.cursor,
    execute:async(binary,args,options)=>{
      calls.push({binary,args,options})
      const payload=args[0]==='status'?{live:true}:args[1]==='detail'?
        {id:'sess_local',worker:'agent',project:'project'}:{cursor:13,private:'NEVER_FORWARD'}
      return {stdout:JSON.stringify(payload)}
    },...overrides})
  return {...adapter,calls}
}
test('QoderWake sends only one reference using validated identity and argv',async()=>{
  const t=fixture()
  const result=await Promise.all([t.send(ref),t.send(ref)])
  assert.deepEqual(result.map(r=>r.state),['SUBMITTED','BLOCKED'])
  assert.equal((await t.send(ref)).state,'BLOCKED')
  assert.equal(t.calls.length,3)
  const {args,options}=t.calls.at(-1)
  assert.equal(options.shell,false)
  assert.deepEqual(args.slice(0,5),['session','send','--session-id','sess_local','--message'])
  assert(args[5].includes(ref))
  assert(!args[5].includes('NEVER_FORWARD'))
})
test('QoderWake refuses untrusted or stale input',async()=>{
  for(const cfg of [{binary:'qoderwake'},{binary:process.execPath+'.cmd'},{sessionId:'--help'}])
    assert.throws(()=>fixture(cfg))
  const t=fixture({wakerId:'wrong'})
  assert.equal((await t.send(ref)).state,'BLOCKED')
  assert.equal(t.calls.length,2)
  assert.equal((await t.send('bad')).state,'BLOCKED')
  assert.equal((await fixture({},{authorize:k=>({...k,epoch:99,reserved:true,busy:false})}).send(ref)).state,'BLOCKED')
})
test('QoderWake command failure is ambiguous and never automatically retried',async()=>{
  let n=0
  const t=fixture({},{verify:()=>true,execute:async(_,args)=>{
    if(args[1]==='send'){n++;throw Error('SECRET')}
    return {stdout:'{}'}
  }})
  assert.equal((await t.send(ref)).state,'UNKNOWN')
  assert.equal((await t.send(ref)).state,'BLOCKED')
  assert.equal(n,1)
})
test('QoderWake only exposes cursor, never event text or DONE',async()=>{
  const t=fixture()
  assert.deepEqual(await t.reconcile(5),{state:'OBSERVED',cursor:13,changed:true})
  assert.deepEqual(t.calls.at(-1).args.slice(-5),['--after-sequence-num','5','--limit','50','--json'])
  assert.equal((await t.reconcile(14)).state,'UNKNOWN')
  assert.equal((await t.reconcile(-1)).state,'BLOCKED')
  t.dispose()
  assert.equal((await t.probe()).state,'BLOCKED')
})
