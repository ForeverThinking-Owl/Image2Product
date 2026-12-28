// Loaded with --import only by disposable market tests. No hooks ship in a skill.
import {subscribe} from 'node:diagnostics_channel'
import {once} from 'node:events'
import {syncBuiltinESMExports} from 'node:module'
import fs from 'node:fs'
import cp from 'node:child_process'

if(process.send){
  // Interrupt the real event sockets. Acknowledge only after the server has seen close.
  const active=new Set()
  let offline=false
  subscribe('http.server.request.start',({request,response})=>{
    if(!request.url.split('?')[0].endsWith('/events'))return
    if(offline){response.destroy();return}
    active.add(response)
    response.once('close',()=>active.delete(response))
  })
  process.on('message',async command=>{
    offline=command==='disconnect'
    const count=active.size
    if(offline)await Promise.all([...active].map(res=>{
      const done=once(res,'close')
      res.destroy()
      return done
    }))
    process.send({command,count,remaining:active.size})
  })
}else{
  const fault=process.env.I2P_INSTALL_FAULT
  const spawn=cp.spawnSync
  cp.spawnSync=(file,args,opts)=>{
    if(fault==='missing'&&args.includes('ci'))return {status:0}
    if(fault==='diagnosis'&&args.includes('diagnose'))return {status:1}
    return spawn(file,args,opts)
  }
  if(fault==='pointer')fs.renameSync=()=>{throw Error('POINTER_SWITCH_FAILED')}
  syncBuiltinESMExports()
}
