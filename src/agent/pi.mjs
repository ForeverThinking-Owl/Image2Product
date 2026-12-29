// Pi tool bridge. Use the same validated schemas, cancellation and storage as MCP.
import {createSession,hostResult} from './session.mjs'

export default async function imagine2product(pi) {
  const runtime=await createSession({env:{...process.env}})
  for (const tool of runtime.list()) {
    pi.registerTool({
      name:tool.name,
      label:tool.name.replace(/^i2p_/,'').replaceAll('_',' '),
      description:tool.description,
      parameters:tool.inputSchema,
      async execute(_id,args,signal) {
        const value=await runtime.call(tool.name,args,signal)
        if(value?.ok===false)throw new Error(JSON.stringify(value))
        return hostResult(tool.name,value)
      }
    })
  }
}
