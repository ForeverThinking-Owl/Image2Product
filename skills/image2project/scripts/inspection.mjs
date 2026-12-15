// Fixed operation for explicit, local workspace CSV imports. Never refresh the parent viewer.
import {readFileSync} from 'node:fs'
import {project} from './project.mjs'
import path from 'node:path'
const [root,runs]=process.argv.slice(2)
const args=JSON.parse(readFileSync(0,'utf8'))
if(!args.inspection?.acquisition?.csv)throw Error('Missing readings')
const result=await project(process.env,{config:root,runs,dir:path.dirname(runs)},'i2p_project_continue',args)
console.log(JSON.stringify({ok:result.ok,error:result.error}))
