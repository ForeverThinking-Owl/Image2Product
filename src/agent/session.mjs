import {axisSchema} from '../design/axis-layout.mjs'
import {createWorkspaceTrigger} from './workspace-trigger.mjs'
import {visualState} from '../workspace/visual-interface.mjs'
import {localPaths,prepareWorkspace} from '../design/storage.mjs'
import {readHead} from '../design/store.mjs'
import {evidence} from '../design/journal.mjs'
import {observe} from '../design/observe.mjs'
import {execute} from '../engineering/execute.mjs'
import {createProductAgentRuntime} from '../design/runtime.mjs'
import pkg from '../../package.json' with {type:'json'}
export const pluginVersion=pkg.version,pluginDescription=pkg.description
function tool(name,description,properties,required,readOnlyHint=true){
  return {name,description,inputSchema:{type:'object',additionalProperties:false,properties,required},
    annotations:{readOnlyHint,openWorldHint:false}}
}

export function engineeringTools(){
  const p={expected_revision:{type:'integer',minimum:0},expected_revision_sha256:{type:'string'}}
  const text={type:'string',minLength:1,maxLength:160}
  const object={type:'object',additionalProperties:true}
  const context={project_id:{type:'string',pattern:'^[0-9a-f]{32}$'},expected_revision:p.expected_revision,expected_revision_sha256:p.expected_revision_sha256}
  const method={method:text,inputs:object}
  const operations=[
    tool('i2p_discover','List local engineering methods or describe one method with input structure, units, assumptions and example. No project needed.',
      {query:text,method:text},[]),
    tool('i2p_compute','Run one discovered engineering method. Conditional result only. No project, file writes or production approval.',method,['method','inputs']),
    tool('i2p_observe','Observe a saved model. Use view for paths, add render:true for an actual mesh projection, mesh for isolation and reference:true to include a pinned reference image if available. Check delivery and images before claiming visibility. Also supports summary, ray, measure, section, compare, selection or appearance (only an explicitly shared request). Reacquire picks after each edit.',
      {...context,observation:object},['project_id','expected_revision','observation']),
    tool('i2p_record','List/get evidence or save a recomputed result in a named slot. Save requires method, inputs, inputs_origin for every input and targets (model, part IDs or mesh IDs). Supply previous_id when replacing a slot. Keep method, targets, dependencies and geometry bindings for required checks. Optional geometry_inputs maps omitted mm inputs to {mesh,axis} or {picks:[two pinned ray picks]}. For a single span bind span_mm to {axis,from:{mesh,face:max},to:{mesh,face:min}}, ordered targets and divider_count 0. Use optional source_ref and an explicit criterion for geometry.even_openings. References to other slots are revision-bound.',
      {...context,...method,action:{type:'string',enum:['save','get','list']},slot:text,revision:{type:'integer',minimum:1},
       criterion:object,source_ref:text,use:{type:'string',enum:['operating','excluded_boundary']},exclusion:text,
       dependencies:{type:'array',items:{type:'object',additionalProperties:false,required:['type','id'],properties:{type:{enum:['slot','part','operation','feature','connection','parameter']},id:text}}},targets:{type:'array',items:text},previous_id:{type:'string',pattern:'^[a-f0-9]{64}$'},
       inputs_origin:{type:'object',additionalProperties:{type:'string',enum:['assumption','host_proposal','user_requirement','material_catalog','external_measurement']}},
       geometry_inputs:object},['action','project_id','expected_revision'],false),
  ]
  return operations
}

export function createSessionRuntime(env,trigger) {
  const {runs:runsRoot}=localPaths(env)
  return createProductAgentRuntime({
    runsRoot,version:pluginVersion,visualState,
    openWorkspace:async options=>(await import('../workspace/living-workspace.mjs')).startLivingWorkspaceServer({...options,trigger}),
    render:async (tris,cmf,view)=>(await import('../delivery/render.mjs')).renderMeshProjectionPng(tris,cmf,view,640),
    exportPdfProductPackage:async options=>(await import('../delivery/package.mjs')).exportPdfProductPackage(options)
  })
}
export function buildMcpToolDefinitions() {
  return [
    ...engineeringTools(),
    {
      name: 'start_product',
      description: 'Start a project with a brief. Record host observations through ingest_multimodal_intent.',
      inputSchema: {
        type: 'object',
        required: ['brief'],
        properties: {
          brief: { type: 'string' },
          source_type: { type: 'string', enum: ['project', 'simulation', 'unknown'] },
          request_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'ingest_multimodal_intent',
      description: 'Record reference images and scoped visual_observations. Separately send visual_review alone with request_id, candidate_id inside visual_review, two whole view_ids and one finding per observation. No approval.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          natural_language: { type: 'string' },
          images: { type: 'array', items: { type: 'object' } },
          cmf_options:{type:'object',required:['basis','options'],properties:{basis:{type:'object'},options:{type:'array',items:{type:'object'}}}},
          visual_review: {type:'object',required:['candidate_id','view_ids','findings'],properties:{
            candidate_id:{type:'string'},view_ids:{type:'array',items:{type:'string'},minItems:2,uniqueItems:true},
            findings:{type:'array',items:{type:'object',required:['observation_id','part_ids','status','difference','action'],
              properties:{observation_id:{type:'string'},part_ids:{type:'array',items:{type:'string'}},
                status:{type:'string',enum:['MATCH','DEVIATION','UNMODELED','UNCERTAIN']},
                difference:{type:'string'},action:{type:'string'}}}}
          }},
          visual_observations: { type: 'array', items: { type: 'object' } },
          requirements: { type: 'object' },
          sketch_notes: { type:'array', items:{type:'string'} },
          request_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    tool('workspace_receipt','Claim a saved request with a unique owner ID, then return the same generation. Include progress_text only with PROCESSING. Omit unused optional arguments. Use ANSWERED with plain answer_text for read-only consultations. Read outcome, decision_status and revision separately. Never approves a design.',
      {project_id:{type:'string'},request_id:{type:'string'},owner:{type:'string'},progress_text:{type:'string',minLength:1,maxLength:500},clarification_options:{type:'array',items:{type:'string'},maxItems:8},answer_text:{type:'string',minLength:1,maxLength:4000},claim_generation:{type:'integer'},decision_id:{type:'string'},preview_sha256:{type:'string'},status:{type:'string',enum:['RECEIVED','PROCESSING','AWAITING_CONFIRMATION','ANSWERED','DONE','FAILED']}},
      ['project_id','request_id','owner','status'],false),
    {
      name: 'get_product_state',
      description: 'Use project_id=recent for projects. Otherwise derive LivingProductState from formal DesignRevisions, active candidate, intent, and decisions. Pass detail_level="summary" or "local_compact" (with optional focus_part_id / focus_feature_id) for low-token neighborhood context. Use edit_history with candidate_id, edit_op, focus_part_id or focus_feature_id. Follow next_cursor as edit_cursor and clarify ambiguous results before selective_undo by target_op_id. For axis_preview pass the active candidate and all four expected revision and draft fields. Review changes before axis_apply.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          detail_level: { type: 'string', enum: ['full', 'summary', 'local_compact','inbox','edit_history'] },
          candidate_id:{type:'string'},edit_op:{type:'string'},edit_cursor:{type:'string'},
          expected_revision:{type:'integer'},expected_revision_sha256:{type:'string'},
          expected_draft_seq:{type:'integer'},expected_draft_digest:{type:'string'},
          axis_preview:axisSchema(false),
          after_request_id:{type:'string'},page_size:{type:'integer',minimum:1,maximum:100},
          focus_part_id: { type: 'string' },
          focus_feature_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
      name: 'inspect_product_capabilities',
      description: 'Inspect local deterministic calculation methods, OCCT WASM status, general CAD limits, explicit compatibility families, manufacturing process profiles and materials.',
      inputSchema: {
        type: 'object',
        properties: {
          probe_occt_manufacturing: { type: 'boolean' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
      name: 'create_candidate',
      description: 'Create an isolated parametric design candidate without advancing formal DesignRevision HEAD.',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'request_id', 'label','parameters'],
        properties: {
          project_id: { type: 'string' },
          request_id: { type: 'string' },
          candidate_id: { type: 'string' },
          label: { type: 'string' },
          summary: { type: 'string' },
          tradeoffs: { type: 'array', items: { type: 'string' } },
          parameters: {type:'object',required:['parts_spec'],properties:{parts_spec:{type:'array',minItems:1,items:{type:'object'}}}},
          activate: { type: 'boolean' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'construct_geometry',
      description: 'Compile active candidate ProductConstructionGraph and execute real OCCT WASM B-Rep solid generation (STEP + GLB).',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'candidate_id', 'request_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          expected_draft_seq: { type: 'integer' },
          expected_draft_digest: { type: 'string' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'update_parameter',
      description: 'Update parametric candidate inputs or execute a declarative local_op (move_feature, set_appearance, pin_parameter, selective_undo) with draft_seq monotonicity and idempotency. For selective_undo supply expected_revision and expected_revision_sha256 from edit_history, including 0 and the empty string at R0.',
      inputSchema: {
        type: 'object',
        required: ['project_id','candidate_id','request_id','expected_draft_seq','expected_draft_digest'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          axis_apply:axisSchema(true),
          changes: { type: 'object' },
          request_owner: {type:'string'},claim_generation:{type:'integer'},
          local_op: { type: 'object' },
          expected_draft_seq: { type: 'integer' },
          expected_draft_digest: { type: 'string' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'assign_material',
      description: 'Assign a catalog/engineering material, CMF finish, or part-level manufacturing process & constraints to a candidate and mark affected checks stale.',
      inputSchema: {
        type: 'object',
        required: ['project_id','candidate_id','request_id','expected_draft_seq','expected_draft_digest'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          request_owner:{type:'string'},claim_generation:{type:'integer'},
          material_id: { type: 'string' },
          finish: { type: 'string' },
          cmf_color_hex: { type: 'string' },
          temper: { type: 'string' },
          surface_treatment: { type: 'string' },
          coating_thickness_um: { type: 'number' },
          expected_draft_seq: { type:'integer' },
          expected_draft_digest: { type:'string' },
          part_id: { type: 'string' },
          process_id: { type: 'string' },
          manufacturing_constraints: { type: 'object' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'inspect_part',
      description: 'Inspect dimensions, material, outline, drills, and connected interfaces of a part on a candidate or committed revision.',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'part_id'],
        properties: {
          project_id: { type: 'string' },
          part_id: { type: 'string' },
          candidate_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
      name: 'render_view',
      description: 'For a draft always specify candidate_id. Render two distinct whole views, inspect the actual images, then submit view_ids in ingest_multimodal_intent.visual_review. Set include_images for native images, reference_sha256 to select a source. Omitting candidate_id prefers a committed revision.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          part_id: { type: 'string' },
          view_preset: { type: 'string', enum: ['iso', 'front', 'side', 'top', 'bottom'] },
          include_images: { type:'boolean' },
          reference_sha256: { type:'string' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
      name: 'run_geometry_check',
      description: 'Run independent OCCT WASM solid check (sealed STEP digest, solid count, closure, validity and volume).',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'candidate_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          expected_draft_seq: { type: 'integer' },
          expected_draft_digest: { type: 'string' },
          request_id: { type: 'string' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
      name: 'run_engineering_check',
      description: 'Run applicable deterministic engineering calculations and manufacturing DFM checks (scope: engineering | dfm | all) without guessing unconfirmed inputs. Both dfm and all require part_id.',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'request_id'],
        allOf:[{if:{required:['scope'],properties:{scope:{enum:['dfm','all']}}},then:{required:['part_id']}}],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          scope: { type: 'string', enum: ['engineering', 'dfm', 'all'] },
          part_id: { type: 'string',minLength:1,description:'Required for dfm and all, including separate studies.' },
          process_id: { type: 'string' },
          material_id: { type: 'string' },
          pull_direction: { type: 'array', items: { type: 'number' } },
          manufacturing_constraints: { type: 'object' },
          geometry_spec: { type: 'object' },
          only_stale: { type: 'boolean' },
          expected_draft_seq:{type:'integer'},
          expected_draft_digest:{type:'string'},
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'propose_revision',
      description: 'Compute two-phase preview_sha256 and impact diff without advancing HEAD; opens human approval DecisionRequest.',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'candidate_id', 'request_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          expected_draft_seq: { type: 'integer' },
          expected_draft_digest: { type: 'string' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'export_pdf_package',
      description: 'Export verified files of one confirmed revision. Request formats individually or all. Review only.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          output_dir: { type: 'string' },
          formats: {type:'array',minItems:1,items:{type:'string',enum:['all','step','stl','glb','3mf','pdf']}},
          allow_previous_valid_revision: {type:'boolean'},
          expected_revision: { type: 'integer' },
          export_revision_sha256: { type: 'string' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'open_living_workspace',
      description: 'Start or return the local loopback Living Product Workspace URL.',
      inputSchema: {
        type: 'object',
        properties: {
          project_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    }
  ]
}

function validateValue(value,schema,key) {
  const type=Array.isArray(value)?'array':value===null?'null':typeof value
  if (schema.type && !(schema.type==='integer'?Number.isSafeInteger(value):type===schema.type))
    throw Error('INVALID_TYPE '+key)
  if (schema.enum && !schema.enum.includes(value)) throw Error('INVALID_ENUM '+key)
  if (schema.items && Array.isArray(value)) value.forEach((v,i)=>validateValue(v,schema.items,key+'['+i+']'))
}
export async function createSession({env=process.env,workspaceTrigger}={}) {
  const paths=localPaths(env)
  const trigger=createWorkspaceTrigger(paths.runs,workspaceTrigger)
  const runtime=createSessionRuntime(env,trigger)
  const definitions = buildMcpToolDefinitions()
  async function call(name,args={},signal){
    if (!args || Array.isArray(args) || typeof args !== 'object') throw Error('JSON_OBJECT_REQUIRED')
    if (name === 'commit_revision' ||
        ['actor','user_confirmed','approve_commit','confirmed','authorization'].some(k=>Object.hasOwn(args,k)))
      throw Error('HUMAN_APPROVAL_REQUIRED: confirm the preview in open_living_workspace')
    const def=definitions.find(t=>t.name===name)
    if (!def) throw Error('UNKNOWN_TOOL ' + name)
    if (Object.hasOwn(args,'runsRoot') || Object.hasOwn(args,'agentRuntime')) throw Error('RESERVED_INPUT')
    for (const key of Object.keys(args)) {
      if (!Object.hasOwn(def.inputSchema.properties,key)) throw Error('UNSUPPORTED_INPUT '+key)
      validateValue(args[key],def.inputSchema.properties[key],key)
    }
    for (const key of def.inputSchema.required ?? []) if (args[key]==null) throw Error('MISSING_INPUT ' + key)
    if(name==='create_candidate'&&(!Array.isArray(args.parameters.parts_spec)||!args.parameters.parts_spec.length))
      throw Error('PARTS_SPEC_REQUIRED parameters.parts_spec')
    if(name==='run_engineering_check'&&['dfm','all'].includes(args.scope)&&!args.part_id)throw Error('DFM_PART_ID_REQUIRED part_id')
    if (Buffer.byteLength(JSON.stringify(args))>1024**2) throw Error('INPUT_LIMIT')
    if (signal?.aborted) return {ok:false,error:'CANCELLED'}
    if (name==='i2p_compute'||name==='i2p_discover')return execute(name,args,signal)
    if (name==='i2p_record')return evidence(paths.runs,args,signal)
    if (name==='i2p_observe'){
      const head=await readHead(paths.runs,args.project_id)
      return observe(head,{...args,expected_revision_sha256:args.expected_revision_sha256??head.doc.head??''})
    }
    try {
      return await runtime.callTool(name,args)
    } catch (error) {
      if (error.code==='ERR_MODULE_NOT_FOUND' || error.code==='MODULE_NOT_FOUND') {
        if(name==='render_view')throw Error('RENDER_COMPONENT_REQUIRED',{cause:error})
        if(name==='export_pdf_package') throw Error('OPTIONAL_PDF_COMPONENTS_REQUIRED',{cause:error})
      }
      throw error
    }
  }
  return {list:()=>definitions,call,...(trigger?.managed?{
    connectWorkspace:peer=>trigger.managed.connect(peer,definitions,call),
    bindingStatus:trigger.managed.status,dispatchClick:trigger.managed.click,isReserved:trigger.reserved,
    dispatchIdle:trigger.managed.idle,drainWorkspace:trigger.drain
  }:trigger?{resolveWorkspaceRequest:trigger.resolve}:{}),
    close(){trigger?.close();return runtime.close()}}
}

// Keep native image blocks separate from text and details across transports.
export function hostResult(name,value) {
  const {image_data,...details}=value
  const content=[{type:'text',text:JSON.stringify(details)}]
  if ((name==='render_view'||name==='i2p_observe') && image_data) {
    for (const [i,data] of image_data.entries()) content.push({type:'image',mimeType:value.images[i].mimeType,data})
  }
  return {content,details}
}
