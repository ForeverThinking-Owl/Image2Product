// JSON-RPC 2.0 stdio MCP Server exposing Image2Product Phase 1 + Phase 2 AI-Native tools
// for Gemini / Antigravity, Codex, Claude Code, WorkBuddy, Qwen, and any MCP-compatible host.
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createRuntime, pluginVersion, engineeringTools } from '../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from './runtime.mjs'

const SUPPORTED_PROTOCOLS = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'])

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
          product_type: { type: 'string' },
          source_type: { type: 'string', enum: ['project', 'simulation', 'unknown'] },
          request_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'ingest_multimodal_intent',
      description: 'Ingest natural language, single/multiple reference images, sketches, and structured host visual observations into 6-state ProductIntent.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          natural_language: { type: 'string' },
          images: { type: 'array', items: { type: 'object' } },
          visual_observations: { type: 'array', items: { type: 'object' } },
          requirements: { type: 'object' },
          sketch_notes: { type:'array', items:{type:'string'} },
          request_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'get_product_state',
      description: 'Use project_id=recent for projects. Otherwise derive LivingProductState from formal DesignRevisions, active candidate, intent, and decisions. Pass detail_level="summary" or "local_compact" (with optional focus_part_id / focus_feature_id) for low-token neighborhood context.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          detail_level: { type: 'string', enum: ['full', 'summary', 'local_compact'] },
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
        required: ['project_id', 'request_id', 'label'],
        properties: {
          project_id: { type: 'string' },
          request_id: { type: 'string' },
          candidate_id: { type: 'string' },
          label: { type: 'string' },
          summary: { type: 'string' },
          tradeoffs: { type: 'array', items: { type: 'string' } },
          construction_family: { type:'string',enum:['custom_product'] },
          parameters: { type: 'object' },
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
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'update_parameter',
      description: 'Update parametric candidate inputs or execute a declarative local_op (move_feature, set_appearance, pin_parameter, selective_undo) with draft_seq monotonicity and idempotency.',
      inputSchema: {
        type: 'object',
        required: ['project_id','candidate_id','request_id','expected_draft_seq','expected_draft_digest'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          changes: { type: 'object' },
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
          material_id: { type: 'string' },
          finish: { type: 'string' },
          cmf_color_hex: { type: 'string' },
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
      description: 'Render real geometry projection (supports both committed revisions and uncommitted candidate_id) and return PNG path + ProductVisualInterface state for visual observation and self-refinement.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          part_id: { type: 'string' },
          view_preset: { type: 'string', enum: ['iso', 'front', 'side', 'top'] },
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
          request_id: { type: 'string' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
      name: 'run_engineering_check',
      description: 'Run applicable deterministic engineering calculations and manufacturing DFM checks (scope: engineering | dfm | all) without guessing unconfirmed inputs.',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'request_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          scope: { type: 'string', enum: ['engineering', 'dfm', 'all'] },
          part_id: { type: 'string' },
          process_id: { type: 'string' },
          material_id: { type: 'string' },
          pull_direction: { type: 'array', items: { type: 'number' } },
          manufacturing_constraints: { type: 'object' },
          geometry_spec: { type: 'object' },
          only_stale: { type: 'boolean' },
          persist_revision_evidence: { type: 'boolean' },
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
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'export_pdf_package',
      description: 'Generate revision-bound PDF Product Package + independent machine file manifest (STEP/GLB) + readback verification.',
      inputSchema: {
        type: 'object',
        required: ['project_id'],
        properties: {
          project_id: { type: 'string' },
          output_dir: { type: 'string' },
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
export async function createSession({env=process.env}={}) {
  const core = await createRuntime({probe:true, env})
  const runtime = createProductAgentRuntime({coreRuntime:core, runsRoot:core.paths.runs})
  const definitions = buildMcpToolDefinitions()
  async function call(name,args={},signal){
    if (!args || Array.isArray(args) || typeof args !== 'object') throw Error('JSON_OBJECT_REQUIRED')
    if (name === 'commit_revision' ||
        ['actor','user_confirmed','approve_commit','confirmed','authorization'].some(k=>Object.hasOwn(args,k)))
      throw Error('HUMAN_APPROVAL_REQUIRED: confirm the preview in open_living_workspace')
    const def=definitions.find(t=>t.name===name)
    if (!def) throw Error('UNKNOWN_TOOL ' + name)
    for (const key of def.inputSchema.required ?? []) if (args[key]==null) throw Error('MISSING_INPUT ' + key)
    if (name.startsWith('i2p_')) return core.call(name,args,signal)
    if (Object.hasOwn(args,'runsRoot') || Object.hasOwn(args,'agentRuntime')) throw Error('RESERVED_INPUT')
    for (const key of Object.keys(args)) {
      if (!Object.hasOwn(def.inputSchema.properties,key)) throw Error('UNSUPPORTED_INPUT '+key)
      validateValue(args[key],def.inputSchema.properties[key],key)
    }
    try {
      return await runtime.callTool(name,args)
    } catch (error) {
      if (error.code==='ERR_MODULE_NOT_FOUND' || error.code==='MODULE_NOT_FOUND') {
        if(name==='render_view') throw Error('OPTIONAL_CANVAS_REQUIRED',{cause:error})
        if(name==='export_pdf_package') throw Error('OPTIONAL_PDF_COMPONENTS_REQUIRED',{cause:error})
      }
      throw error
    }
  }
  return {list:()=>definitions,call,close:()=>runtime.close()}
}

export async function serveAiNativeMcp({ input = process.stdin, output = process.stdout, env = process.env } = {}) {
  const session=await createSession({env})
  const toolDefs=session.list()
  const version=pluginVersion

  const write = msg => output.write(JSON.stringify(msg) + '\n')
  const rl = createInterface({ input, crlfDelay: Infinity })

  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let req
    try {
      req = JSON.parse(trimmed)
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      continue
    }
    const { id, method, params = {} } = req
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') continue
    try {
      if (method === 'initialize') {
        const proto = SUPPORTED_PROTOCOLS.has(params.protocolVersion) ? params.protocolVersion : '2025-06-18'
        write({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: proto,
            capabilities: { tools: {} },
            serverInfo: { name: 'image2product-ai-native', version }
          }
        })
      } else if (method === 'ping') {
        write({ jsonrpc: '2.0', id, result: {} })
      } else if (method === 'tools/list') {
        write({ jsonrpc: '2.0', id, result: { tools: toolDefs } })
      } else if (method === 'tools/call') {
        const res = await session.call(params.name,params.arguments)
        write({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(res) }],
            isError: res?.ok === false
          }
        })
      } else {
        write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
      }
    } catch (err) {
      write({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err.message }) }],
          isError: true
        }
      })
    }
  }
  await session.close()
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await serveAiNativeMcp()
}
