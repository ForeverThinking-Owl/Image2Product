// JSON-RPC 2.0 stdio MCP Server exposing Image2Product Phase 1 + Phase 2 AI-Native tools
// for Gemini / Antigravity, Codex, Claude Code, WorkBuddy, Qwen, and any MCP-compatible host.
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createRuntime } from '../../skills/image2product/scripts/runtime.mjs'
import { createProductAgentRuntime } from './runtime.mjs'
import { getPackageVersion } from './installer.mjs'

const SUPPORTED_PROTOCOLS = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'])

export function buildMcpToolDefinitions() {
  return [
    {
      name: 'start_product',
      description: 'Start a new Image2Product project from natural language, images, or sketches.',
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
          sketch_notes: { type: 'array', items: { type: 'string' } },
          vision_provider: { type: 'string' },
          auto_create_candidates: { type: 'boolean' },
          product_type: { type: 'string' },
          request_id: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'get_product_state',
      description: 'Derive the current LivingProductState projection from formal DesignRevisions, active candidate, intent, and decisions. Pass detail_level="summary" or "local_compact" (with optional focus_part_id / focus_feature_id) for low-token neighborhood context.',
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
      description: 'Inspect local deterministic calculation methods, OCCT WASM status, supported multi-industry product families, orthogonal Product Domain & Manufacturing Process Profiles, materials, and visual backend audit.',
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
          construction_family: { type: 'string' },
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
        required: ['project_id', 'candidate_id', 'request_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          changes: { type: 'object' },
          local_op: { type: 'object' },
          expected_draft_seq: { type: 'integer' },
          expected_draft_digest: { type: 'string' },
          user_confirmed: { type: 'boolean' },
          actor: { type: 'string' },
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
        required: ['project_id', 'candidate_id', 'request_id', 'material_id'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          material_id: { type: 'string' },
          finish: { type: 'string' },
          cmf_color_hex: { type: 'string' },
          part_scope: { type: 'string' },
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
          start_workspace: { type: 'boolean' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
      name: 'run_geometry_check',
      description: 'Run independent OCCT WASM solid check (STEP round-trip, interference, volume, bounds).',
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
      name: 'commit_revision',
      description: 'Commit a previewed candidate as an immutable DesignRevision (confirm in the local workspace; model-supplied approval is ignored).',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'candidate_id', 'request_id', 'preview_sha256', 'authorization'],
        properties: {
          project_id: { type: 'string' },
          candidate_id: { type: 'string' },
          request_id: { type: 'string' },
          preview_sha256: { type: 'string' },
          authorization: { type: 'object' },
          expected_revision: { type: 'integer' },
          expected_revision_sha256: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, openWorldHint: false }
    },
    {
      name: 'evolve_product',
      description: 'Apply natural-language modification with automatic failure recovery, re-verification, and controlled new DesignRevision commit.',
      inputSchema: {
        type: 'object',
        required: ['project_id', 'natural_language_edit'],
        properties: {
          project_id: { type: 'string' },
          natural_language_edit: { type: 'string' },
          actor: { type: 'string' },
          selection_context: { type: 'object' }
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

export async function serveAiNativeMcp({ input = process.stdin, output = process.stdout, env = process.env, confirmPreview = null } = {}) {
  const coreRuntime = await createRuntime({ probe: true, env })
  const agentRuntime = createProductAgentRuntime({ coreRuntime, runsRoot: coreRuntime.paths.runs })
  const toolDefs = buildMcpToolDefinitions()
  const version = getPackageVersion()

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
        const args = { ...params.arguments }
        // MCP input is model-authored. A boolean or actor string is not user consent.
        if (params.name === 'evolve_product') args.approve_commit = false
        if (params.name === 'commit_revision' && !(await confirmPreview?.(args))) {
          throw new Error('HUMAN_APPROVAL_REQUIRED: open_living_workspace and confirm the preview there')
        }
        const res = await agentRuntime.callTool(params.name, args)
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
  await agentRuntime.close()
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await serveAiNativeMcp()
}
