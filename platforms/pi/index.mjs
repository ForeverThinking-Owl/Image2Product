// Pi tool bridge. Use the same validated schemas, cancellation and storage as MCP.
import {nativeEnv} from '../../skills/image2product/scripts/local.mjs'
import {createSession,buildMcpToolDefinitions} from '../../packages/ai-native/mcp-server.mjs'

export default async function image2product(pi) {
  const runtime=await createSession({env:nativeEnv()})
  for (const tool of runtime.list()) {
    pi.registerTool({
      name:tool.name,
      label:tool.name.replace(/^i2p_/,'').replaceAll('_',' '),
      description:tool.description,
      parameters:tool.inputSchema,
      async execute(_id,args,signal) {
        const value=await runtime.call(tool.name,args,signal)
        const text=JSON.stringify(value)
        if(value?.ok===false)throw new Error(text)
        return {content:[{type:'text',text}],details:value}
      }
    })
  }
}
