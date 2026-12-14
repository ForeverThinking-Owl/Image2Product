// Transport only. The project service owns decisions, revision identity and export verification.
import fs from 'node:fs/promises'
import path from 'node:path'
import {sniffImage,MAX_IMAGE_BYTES} from '../../image.js'
import {reviewRuntime} from './studio.js'
import {sha} from './store.js'
import {componentCad} from '../connections/software/component-cad.js'
import {runConnector,runApplication} from '../python-domain.js'

const id={type:'string',pattern:'^[0-9a-f]{32}$'}
const text={type:'string',maxLength:4000}
const common={
  request_id:{type:'string',maxLength:96,description:'Optional unique id for a retried edit or start.'},
  observations:{type:'object',additionalProperties:true,description:'Optional tentative host observations, in project units. Never infer a measured size from pixels.'},
  changes:{type:'object',additionalProperties:true,description:'Optional explicit user values from the project vocabulary. Use null to remove a value. Supply sourced drawing_tolerances for dimensional callouts. Use sourced inspection_limits for band, finished edge, slot, radius and countersink opening. Use installation for sourced precedence, entry sides, workspace, fixtures and driver envelopes. Use stock, cutting, rates and inspected remnants for sheet planning and direct costs.'}
}

async function source(file){
  if(file===undefined)return null
  if(!path.isAbsolute(file))throw Error('Use an absolute local image path')
  const stat=await fs.lstat(file)
  if(!stat.isFile()||stat.size>MAX_IMAGE_BYTES)throw Error('Expected a regular image up to 20 MiB')
  const data=await fs.readFile(file)
  const meta=sniffImage(data)
  if(!meta?.width||!meta.height)throw Error('Expected PNG, JPEG or WebP with dimensions')
  return {...meta,path:file,sha256:sha(data)}
}

export function registerProjects({register,config,resolveEnv,output,safeResult}){
  function expose(operation,description,required,properties){
    register({
      name:'i2p_'+operation,description,output,timeoutMs:520000,isConcurrencySafe:()=>false,
      parameters:{type:'object',additionalProperties:false,required,properties:{...properties,...common}},
      async execute(input,exec){
        return safeResult(async()=>{
          const {runsRoot}=await resolveEnv(exec)
          const signal=exec?.signal
          await fs.mkdir(runsRoot,{recursive:true})
          const root=await fs.realpath(runsRoot)
          const runtime=await reviewRuntime()
          const call=(name,request,extra={})=>runApplication(name,{root,request,runtime,...extra},{configured:config.pythonPath,signal})
          const {image_path,...request}=input
          const configuration_values={pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}
          if(operation==='project_start'){
            const image=await source(image_path)
            const cad=await runConnector('component_probe',{configuration_values},{configured:config.pythonPath,signal})
              .catch(e=>({available:false,reason:e.message}))
            return call(operation,request,{image,environment:{node:process.version,storage:'READY',cad}})
          }
          const {export_task:task,...view}=await call(operation,request)
          if(!task)return view
          const {project_id}=view
          const publish=data=>call('project_publish',{project_id,pin:task.pin,job:task.job,...data},{configuration:configuration_values})
          try{
            const context={config,signal,store:null,runsRoot:root}
            const design_context={schema_version:'i2p-design/1.0',plan_sha256:task.pin,source_binding_sha256:null,target_id:project_id}
            const {component_id,component_sha256}=await componentCad({...context,args:{recipe:task.recipe,fabrication:task.fabrication,design_context}})
            const args={component_id,component_sha256}
            await componentCad({...context,args,check:true})
            return await publish(args)
          }catch(error){
            if(signal?.aborted)throw error
            const state=await publish({error:String(error.message||error)})
            return {...state,ok:false,error:state.last_error||'Export failed. Resume the current project.'}
          }
        })
      }
    })
  }
  expose('project_start','Start a persistent panel design from a brief. Optional local image and tentative host observations. Returns the project id, one review and local files. No automatic vision or external transfer.',
    ['brief'],{brief:text,image_path:{type:'string',maxLength:4096},reuse_project_id:id})
  expose('project_continue','Resume by project id. Use audit for grouped engineering risks, revision impact, live inspection evidence and delivery integrity. Forward a short edit, part id, finish request, copied I2P_EDIT, history, approve, approve and export, export or retry. Only send approvals explicitly given for the current design. An edit requires fresh review. Reviewed CAD packages include PDF, per-face DXF, SVG and BOM. Use a part ID to locate drawings and blanks, or assembly to inspect installation steps and obstacles, materials for stock and costs, or quality for inspection requirements. Keep specimen evidence separate from design edits.',
    ['project_id'],{project_id:id,reply:text,expected_revision:{type:'integer',minimum:1},
      inspection:{type:'object',required:['operation','case_id'],additionalProperties:true,
        properties:{operation:{type:'string',enum:['measure','append','review','execute','reinspect','get']},case_id:{type:'string'}},
        description:'Separate specimen record. Use expected_revision on writes and inspection.expected_event after measure. Never infer evidence or approval.'}})
}
