/**
 * Tripo v3 client.
 *
 * Only what this product needs: upload one image, request image-to-model, poll
 * the task, download the GLB, read the balance. No retries that could double
 * charge: a create call that fails ambiguously is reported, never resent.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }

export class TripoError extends Error {
  constructor(message, { code, status, payload } = {}) {
    super(message)
    this.name = 'TripoError'
    this.code = code
    this.status = status
    this.payload = payload
  }
}

export function baseUrlFor(domain) {
  return domain === 'com' ? 'https://openapi.tripo3d.com/v3' : 'https://openapi.tripo3d.ai/v3'
}

function headers(key) {
  return { Authorization: 'Bearer ' + key, 'User-Agent': 'image2project/1.0' }
}

async function tripoFetch(url, init, { signal, timeoutMs = 60000 } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const composed = signal ? AbortSignal.any([signal, timeout]) : timeout
  return fetch(url, { ...init, signal: composed })
}

async function parsePayload(response, what) {
  let payload = null
  try { payload = await response.json() } catch { payload = null }
  if (!payload || typeof payload !== 'object') {
    throw new TripoError('Tripo returned non-JSON for ' + what + ' (HTTP ' + response.status + ')', { status: response.status })
  }
  let message = typeof payload.message === 'string' ? payload.message : ''
  const suggestion = typeof payload.suggestion === 'string' ? payload.suggestion : ''
  if (suggestion && !message.includes(suggestion)) message = (message.replace(/[. ]+$/, '') + '. ' + suggestion).trim()
  const code = payload.code
  if (response.status === 401 || code === 1000 || code === 1001) {
    throw new TripoError('Tripo rejected the API key (check the key and whether it belongs to .ai or .com)', { code, status: response.status, payload })
  }
  if (code === 2010) throw new TripoError(message || 'Tripo credits are insufficient', { code, status: response.status, payload })
  if (code === 2000) throw new TripoError(message || 'Tripo concurrency limit reached; wait and retry', { code, status: response.status, payload })
  if (code === 1007 || response.status === 429) throw new TripoError(message || 'Tripo rate limit reached', { code, status: response.status, payload })
  if (!response.ok) throw new TripoError(message || ('Tripo request failed with HTTP ' + response.status), { code, status: response.status, payload })
  if (code !== 0 && code !== undefined && code !== null) throw new TripoError(message || 'Tripo request failed', { code, status: response.status, payload })
  const data = payload.data
  if (!data || typeof data !== 'object') throw new TripoError('Tripo response has no data', { status: response.status, payload })
  return { data, payload }
}

export async function uploadFile({ baseUrl, key, filePath, signal }) {
  const ext = path.extname(filePath).toLowerCase()
  const mime = IMAGE_TYPES[ext]
  if (!mime) throw new TripoError('Tripo accepts JPEG/PNG/WEBP only, got ' + ext)
  const stat = await fs.stat(filePath)
  if (stat.size > MAX_UPLOAD_BYTES) throw new TripoError('image is larger than the 20 MB Tripo limit')
  const bytes = await fs.readFile(filePath)
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: mime }), path.basename(filePath))
  const response = await tripoFetch(baseUrl + '/files', { method: 'POST', headers: headers(key), body: form }, { signal, timeoutMs: 180000 })
  const { data } = await parsePayload(response, 'upload')
  const token = data.file_token || data.image_token
  if (!token) throw new TripoError('upload succeeded but Tripo returned no file_token')
  return { token, bytes: stat.size }
}

export async function imageToModel({ baseUrl, key, token, model, texture = true, pbr = true, signal }) {
  const body = { model, input: token, texture: Boolean(texture), pbr: Boolean(pbr) }
  const response = await tripoFetch(baseUrl + '/generation/image-to-model', {
    method: 'POST',
    headers: { ...headers(key), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, { signal, timeoutMs: 120000 })
  const { data, payload } = await parsePayload(response, 'image-to-model')
  if (!data.task_id) throw new TripoError('Tripo accepted the request but returned no task_id', { payload })
  return { taskId: data.task_id, requestBody: body, response: payload }
}

export async function getTask({ baseUrl, key, taskId, signal }) {
  const response = await tripoFetch(baseUrl + '/tasks/' + encodeURIComponent(taskId), {
    method: 'GET',
    headers: headers(key),
  }, { signal, timeoutMs: 60000 })
  const { data } = await parsePayload(response, 'task')
  return {
    taskId: data.task_id || taskId,
    status: data.status,
    progress: data.progress,
    output: data.output || {},
  }
}

export function modelUrlFromOutput(output) {
  if (!output || typeof output !== 'object') return null
  for (const key of ['model_url', 'pbr_model', 'model']) {
    const value = output[key]
    if (typeof value === 'string' && /^https?:\/\//.test(value)) return value
    if (value && typeof value === 'object' && typeof value.url === 'string' && /^https?:\/\//.test(value.url)) return value.url
  }
  return null
}

export const TERMINAL_STATES = new Set(['success', 'failed', 'cancelled', 'canceled', 'expired', 'banned'])

export async function tryBalance({ baseUrl, key, signal }) {
  const paths = ['/account/balance', '/user/balance', '/balance']
  const attempts = []
  for (const suffix of paths) {
    try {
      const response = await tripoFetch(baseUrl + suffix, { method: 'GET', headers: headers(key) }, { signal, timeoutMs: 30000 })
      const entry = { path: suffix, status: response.status }
      attempts.push(entry)
      if (!response.ok) continue
      const payload = await response.json().catch(() => null)
      const data = payload && typeof payload === 'object' ? payload.data : null
      if (data && typeof data === 'object' && (data.balance !== undefined || data.credits !== undefined)) {
        return {
          ok: true,
          balance: data.balance !== undefined ? data.balance : data.credits,
          frozen: data.frozen ?? null,
          currency: data.currency ?? null,
          balance_amount: data.balance_amount ?? null,
          path: suffix,
          attempts,
        }
      }
    } catch (error) {
      attempts.push({ path: suffix, error: error?.name || String(error) })
    }
  }
  const unauthorised = attempts.filter((a) => a.status === 401)
  if (unauthorised.length === attempts.length && attempts.length > 0) {
    return { ok: false, error: 'Tripo rejected the API key (401)', attempts }
  }
  return { ok: false, error: 'Tripo balance endpoint unavailable; the key may still work for generation', attempts }
}

/** Probe both sites and return the one this key actually belongs to. */
export async function resolveDomain({ key, preferred = 'ai', signal }) {
  const order = preferred === 'com' ? ['com', 'ai'] : ['ai', 'com']
  const tried = {}
  for (const domain of order) {
    const result = await tryBalance({ baseUrl: baseUrlFor(domain), key, signal })
    tried[domain] = { ok: result.ok, balance: result.balance ?? null, error: result.error ?? null }
    if (result.ok) return { ok: true, domain, baseUrl: baseUrlFor(domain), balance: result, tried }
  }
  return { ok: false, error: 'this key could not read a balance on either Tripo site', tried }
}

export function isGlb(buffer) {
  return buffer.length > 20 && buffer.toString('ascii', 0, 4) === 'glTF' && buffer.readUInt32LE(4) === 2
}

/** Download a finished task's model; refuses anything that is not a GLB v2. */
export async function downloadModel({ url, dest, signal, timeoutMs = 300000 }) {
  const response = await tripoFetch(url, { method: 'GET', headers: { 'User-Agent': 'image2project/1.0' } }, { signal, timeoutMs })
  if (!response.ok) throw new TripoError('model download failed with HTTP ' + response.status, { status: response.status })
  const buffer = Buffer.from(await response.arrayBuffer())
  if (!isGlb(buffer)) throw new TripoError('downloaded file is not a GLB v2 model')
  await fs.mkdir(path.dirname(dest), { recursive: true })
  const tmp = dest + '.' + process.pid + '.part'
  await fs.writeFile(tmp, buffer)
  await fs.rename(tmp, dest)
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  return { path: dest, bytes: buffer.length, sha256 }
}
