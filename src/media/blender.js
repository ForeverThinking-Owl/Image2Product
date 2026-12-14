import { runConnector } from '../industrial/python-domain.js'

export function blenderClient(config) {
  const connectorConfig=()=>({pythonPath:config.pythonPath??'',blenderPath:config.blenderPath??''})
  const blenderCall=(operation,args,signal)=>runConnector(operation,{provider_id:'blender',configuration_values:connectorConfig(),...args},{configured:config.pythonPath,signal})
  const blenderExecute=(operation,run_root,input_path,input_sha256,output_path,parameters,signal)=>
    blenderCall('execute_mesh',{operation,run_root,input_path,input_sha256,output_path,parameters},signal)
  return {blenderCall,blenderExecute}
}
