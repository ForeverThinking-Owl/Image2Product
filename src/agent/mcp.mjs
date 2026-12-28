// JSON-RPC 2.0 stdio MCP Server exposing Image2Product Phase 1 + Phase 2 AI-Native tools
// for Gemini / Antigravity, Codex, Claude Code, WorkBuddy, Qwen, and any MCP-compatible host.
import { createInterface } from 'node:readline'
import {readFile} from 'node:fs/promises'
import {createSession,pluginVersion,pluginDescription,hostResult} from './session.mjs'
const SUPPORTED_PROTOCOLS = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'])
export async function serveAiNativeMcp({ input = process.stdin, output = process.stdout, env = process.env } = {}) {
  const session=await createSession({env})
  const toolDefs=session.list()

  const write = msg => output.write(JSON.stringify(msg) + '\n')
  const rl = createInterface({ input, crlfDelay: Infinity })

  const pending=new Map()
  let queue=Promise.resolve()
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
    if (method === 'notifications/initialized') continue
    if (method === 'notifications/cancelled') {
      pending.get(params.requestId)?.abort()
      continue
    }
    try {
      if (method === 'initialize') {
        const proto = SUPPORTED_PROTOCOLS.has(params.protocolVersion) ? params.protocolVersion : '2025-06-18'
        const serverInfo = { name: 'image2product-ai-native', version: pluginVersion }
        if (proto >= '2025-06-18') serverInfo.title = 'Image2Product'
        if (proto >= '2025-11-25') {
          const png = await readFile(new URL('../workspace/assets/image2product.png', import.meta.url))
          serverInfo.description = pluginDescription
          serverInfo.icons = [{ src: 'data:image/png;base64,' + png.toString('base64'), mimeType: 'image/png', sizes: ['512x512'] }]
        }
        write({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: proto,
            capabilities: { tools: {} },
            serverInfo
          }
        })
      } else if (method === 'ping') {
        write({ jsonrpc: '2.0', id, result: {} })
      } else if (method === 'tools/list') {
        write({ jsonrpc: '2.0', id, result: { tools: toolDefs } })
      } else if (method === 'tools/call') {
        if (id==null || pending.has(id)) {
          write({jsonrpc:'2.0',id:id??null,error:{code:-32600,message:'Missing or duplicate request ID'}})
          continue
        }
        const controller=new AbortController()
        pending.set(id,controller)
        queue=queue.then(async()=>{
          try {
            const res=await session.call(params.name,params.arguments,controller.signal)
            write({jsonrpc:'2.0',id,result:{content:hostResult(params.name,res).content,isError:res?.ok===false}})
          } catch (err) {
            write({jsonrpc:'2.0',id,error:{code:-32603,message:err.message}})
          } finally {pending.delete(id)}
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
  await queue
  await session.close()
}
