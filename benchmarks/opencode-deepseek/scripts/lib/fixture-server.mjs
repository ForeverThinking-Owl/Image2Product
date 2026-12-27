// Offline integration fixture only. Never used by an installed host.
import { serveAiNativeMcp } from '../../../../packages/ai-native/mcp-server.mjs'
import { resolve, relative, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
const root = resolve(process.env.I2P_HOME)
const inside = (dir, path) => {
  const rel = relative(dir, path)
  return rel && !rel.startsWith('..') && !isAbsolute(rel)
}
if (![tmpdir(), resolve('test-results')].some(dir => inside(dir, root)) ||
    !inside(root, resolve(process.env.I2P_RUNS_ROOT))) throw new Error('ISOLATED_TEST_DB_REQUIRED')
await serveAiNativeMcp({ confirmPreview: async args => Boolean(args.authorization?.approved && args.authorization.decision_ref) })
