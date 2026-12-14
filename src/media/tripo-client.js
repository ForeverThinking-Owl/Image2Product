import { runConnector } from '../industrial/python-domain.js'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export function tripoClient(config) {
  async function tripoKey() {
    if (typeof config.tripoApiKey === 'string' && config.tripoApiKey.trim()) {
      return { key: config.tripoApiKey.trim(), source: 'plugin-config' }
    }
    const envName = config.tripoApiKeyEnv || 'TRIPO_API_KEY'
    const fromEnv = process.env[envName]
    if (fromEnv && fromEnv.trim()) return { key: fromEnv.trim(), source: 'env:' + envName }
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const owned = path.join(dshHome, 'i2p', 'tripo_api_key.txt')
    const ownedText = await fs.readFile(owned, 'utf8').catch(() => null)
    if (ownedText && ownedText.trim()) return { key: ownedText.trim(), source: 'file:' + owned }
    return null
  }

  // Credentials are passed only through the private Python stdin transport.
  async function requireTripoKey() {
    const found=await tripoKey()
    if(!found)throw Error('no Tripo API key. Configure the key environment variable or the plugin credential file.')
    return found
  }
  async function tripoCall(operation,arguments_,signal) {
    const reply=await runConnector('execute_model',{provider_id:'tripo',operation,arguments:arguments_},{configured:config.pythonPath,signal})
    if(!reply?.ok) {
      const error=Error(reply?.error||'Tripo connector operation failed')
      error.definitive=reply?.definitive===true
      error.code=reply?.code;error.status=reply?.status
      throw error
    }
    return reply.result
  }
  const configuredBase=()=>config.tripoBaseUrl||null
  async function tripoConnect(exec) {
    const found=await requireTripoKey()
    const resolved=await tripoCall('connect',{key:found.key,preferred:config.tripoDomain||'ai',configured_base:configuredBase()},exec.signal)
    return {...resolved,key:found.key,keySource:found.source}
  }
  return {tripoKey,requireTripoKey,tripoCall,configuredBase,tripoConnect}
}
