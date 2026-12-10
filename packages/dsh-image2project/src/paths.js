/**
 * Filesystem helpers for the Image2Project runs tree.
 *
 * A run is a self-describing directory: original/ recognition/ prompt/
 * prompt_card/ submissions/ models/ web/ print/ engineering/ reports/ logs/.
 * Every path that leaves this module is absolute; what we STORE in a manifest
 * is repo-relative when it is inside the repo (so old Python tools can still
 * read new runs) and absolute otherwise.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

export const SCHEMA_VERSION = 'i2p-run/1.0'
export const RUN_SUBDIRS = [
  'original', 'recognition', 'prompt', 'prompt_card', 'submissions',
  'models', 'web', 'print', 'engineering', 'reports', 'logs', 'work',
]

/** Walk up from start until a directory containing .git is found. */
export function repoRootFrom(start) {
  let dir = path.resolve(start)
  for (;;) {
    if (existsSync(path.join(dir, '.git'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return path.resolve(start)
    dir = parent
  }
}

/**
 * Where runs live. Kept compatible with the legacy experiment layout so that
 * existing runs are visible from the plugin without any migration.
 */
export function resolveRunsRoot(repoRoot, configured) {
  if (typeof configured === 'string' && configured.trim()) return path.resolve(configured.trim())
  // The legacy workspace keeps its experiment tree; this repository owns <repo>/runs.
  const legacy = path.join(repoRoot, 'experiments', 'prompt-card', 'runs')
  if (existsSync(legacy)) return legacy
  return path.join(repoRoot, 'runs')
}

const RUN_ID_RE = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/

export function assertRunId(runId) {
  if (typeof runId !== 'string' || !RUN_ID_RE.test(runId) || /[. ]$/.test(runId)) {
    throw new Error('invalid run_id: ' + JSON.stringify(runId))
  }
  return runId
}

export function runDirOf(runsRoot, runId) {
  assertRunId(runId)
  const root = path.resolve(runsRoot)
  const dir = path.resolve(root, runId)
  const rel = path.relative(root, dir)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('run_id escapes the runs root')
  }
  return dir
}

export async function ensureRunDirs(runsRoot, runId) {
  const dir = runDirOf(runsRoot, runId)
  for (const sub of RUN_SUBDIRS) await fs.mkdir(path.join(dir, sub), { recursive: true })
  return dir
}

/** Resolve a stored artifact path and prove it stays inside the run. */
export async function resolveRunArtifact(runsRoot, repoRoot, runId, value, opts = {}) {
  const mustExist = opts.mustExist !== false
  if (typeof value !== 'string' || !value.trim()) throw new Error('artifact path is empty')
  const dir = runDirOf(runsRoot, runId)
  const abs = path.isAbsolute(value) ? path.resolve(value) : path.resolve(repoRoot, value)
  const rel = path.relative(dir, abs)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('artifact must belong to the current run: ' + value)
  }
  if (mustExist) {
    const st = await fs.stat(abs).catch(() => null)
    if (!st || !st.isFile()) throw new Error('artifact file is missing: ' + path.basename(abs))
  }
  return abs
}

/** Manifest storage form: repo-relative inside the repo, absolute outside. */
export function toStoredPath(repoRoot, abs) {
  const rel = path.relative(repoRoot, abs)
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/')
  return path.resolve(abs)
}

export async function sha256File(abs) {
  const hash = createHash('sha256')
  const fh = await fs.open(abs, 'r')
  try {
    const buf = Buffer.allocUnsafe(1 << 20)
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, null)
      if (bytesRead === 0) break
      hash.update(buf.subarray(0, bytesRead))
    }
  } finally {
    await fh.close()
  }
  return hash.digest('hex')
}

export function sha256Text(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex')
}

export function nowIso() {
  const d = new Date()
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
    sign + pad(off / 60) + ':' + pad(off % 60)
}

export function stampLocal(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) + '-' +
    pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds())
}

export async function readJson(abs) {
  const text = await fs.readFile(abs, 'utf8')
  return JSON.parse(text.replace(/^\uFEFF/, ''))
}

/** Write JSON atomically: temp file in the same directory, then rename. */
export async function writeJson(abs, value, indent = 2) {
  await fs.mkdir(path.dirname(abs), { recursive: true })
  const tmp = abs + '.' + process.pid + '.' + Math.random().toString(16).slice(2) + '.tmp'
  const text = JSON.stringify(value, null, indent) + '\n'
  try {
    await fs.writeFile(tmp, text, 'utf8')
    await fs.rename(tmp, abs)
  } finally {
    await fs.rm(tmp, { force: true })
  }
  return abs
}

export async function writeTextFile(abs, text) {
  await fs.mkdir(path.dirname(abs), { recursive: true })
  const tmp = abs + '.' + process.pid + '.tmp'
  try {
    await fs.writeFile(tmp, text, 'utf8')
    await fs.rename(tmp, abs)
  } finally {
    await fs.rm(tmp, { force: true })
  }
  return abs
}

export function joinUnder(dir, ...parts) {
  const abs = path.resolve(dir, ...parts)
  const rel = path.relative(dir, abs)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('path escapes its base directory')
  return abs
}
