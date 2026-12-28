// Local wire fixture. No credentials, model, tool invocation, or external side effects.
import {createInterface} from 'node:readline'
for await(const line of createInterface({input:process.stdin})){
  const {id,method,params}=JSON.parse(line)
  let result
  if(method==='initialize'&&params.protocolVersion===1)result={protocolVersion:1,agentCapabilities:{}}
  else if(method==='session/new'&&params.mcpServers.length===1)result={sessionId:'fixture-bound'}
  else if(method==='session/prompt'&&params.sessionId==='fixture-bound'&&params.prompt[0].text.includes('resolve_workspace_request')){
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:'fixture-bound',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'fixture'}}}})+'\n')
    result={stopReason:'end_turn'}
  }else process.exit(7)
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n')
}
