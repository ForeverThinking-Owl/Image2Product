/**
 * The model-facing tool surface.
 *
 * Every tool is registered as a plain ToolDefinition (no @deepseek-ai import):
 * the registry only needs name/description/parameters/output/execute, and the
 * schema is hand-written JSON Schema so no host package has to resolve.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { classify } from './scope.js'
import { buildPrompt, artifactVersion, PROMPT_VERSION } from './prompt.js'
import { assembleRecognition, semanticKey, validateRecognition } from './recognition.js'
import { currentContext, selectionDigest } from './guard.js'
import {
  ensureRunDirs, nowIso, readJson, repoRootFrom, resolveRunsRoot, resolveRunArtifact, runDirOf, sha256File,
  sha256Text, stampLocal, toStoredPath, writeJson, writeTextFile,
} from './paths.js'
import {
  defaultManifest, invalidateForChoice, invalidateForPrompt, invalidateForRecognition, loadCurrentRecognition,
  loadManifest, nextRecognitionVersion, saveManifest,
} from './manifest.js'
import { MAX_IMAGE_BYTES, sniffImage } from './image.js'
import { blocksFromPrompt, buildCardSpec, cardPaths, CARD_RENDERER_VERSION } from './card.js'
import { resolvePython, runEngine } from './engine.js'

const execFileAsync = promisify(execFile)

const TEXT = (value) => [{ type: 'text', text: value }]

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CARD_SCRIPT = path.join(HERE, '..', 'engine', 'card.py')

function summarize(lines) {
  return lines.filter((line) => line !== undefined && line !== null && line !== '').join('\n')
}

function safeBaseName(filename, ext) {
  const raw = path.basename(String(filename || 'source'))
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '')
  const base = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'source'
  return base.toLowerCase().endsWith('.' + ext) ? base : base.replace(/\.[^.]*$/, '') + '.' + ext
}

function pythonProbeSource() {
  return [
    'import json,sys',
    'd={"python":sys.version.split()[0],"pillow":None}',
    'try:',
    '    import PIL',
    '    d["pillow"]=PIL.__version__',
    'except Exception:',
    '    pass',
    'print(json.dumps(d))',
  ].join('\n')
}

async function tryExec(file, args, timeoutMs) {
  try {
    const { stdout } = await execFileAsync(file, args, { timeout: timeoutMs, windowsHide: true })
    return { ok: true, stdout: String(stdout).trim() }
  } catch (error) {
    return { ok: false, error: error?.message ?? String(error) }
  }
}

/** Environment fact-finding. Nothing here changes the machine. */
export function registerTools(ctx, config) {
  const workingDirectory = ctx.get('workingDirectory')

  async function resolveEnv(exec) {
    let cwd = process.cwd()
    if (workingDirectory && exec?.agent) {
      try { cwd = await workingDirectory.ensure(exec.agent, exec.signal) } catch { /* fall back to process cwd */ }
    }
    const repoRoot = repoRootFrom(cwd)
    const runsRoot = resolveRunsRoot(repoRoot, config.runsRoot)
    return { cwd, repoRoot, runsRoot }
  }

  async function findPython() {
    const candidates = []
    if (config.pythonPath) candidates.push(config.pythonPath)
    if (process.env.I2P_PYTHON) candidates.push(process.env.I2P_PYTHON)
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const bundled = process.platform === 'win32'
      ? path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe')
      : path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'bin', 'python3')
    candidates.push(bundled, process.platform === 'win32' ? 'python' : 'python3')
    for (const candidate of [...new Set(candidates.filter(Boolean))]) {
      const probe = await tryExec(candidate, ['-c', pythonProbeSource()], 20000)
      if (probe.ok) {
        try {
          const info = JSON.parse(probe.stdout.split('\n').pop())
          return { path: candidate, ...info }
        } catch {
          return { path: candidate, python: 'unknown', pillow: null }
        }
      }
    }
    return null
  }

  async function findBlender() {
    const candidates = []
    if (config.blenderPath) candidates.push(config.blenderPath)
    if (process.env.I2O_BLENDER) candidates.push(process.env.I2O_BLENDER)
    if (process.platform === 'win32') {
      const root = 'C:\\Program Files\\Blender Foundation'
      const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
      const versions = entries
        .filter((e) => e.isDirectory() && /^Blender\s+\d/i.test(e.name))
        .map((e) => e.name)
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      for (const version of versions) candidates.push(path.join(root, version, 'blender.exe'))
    }
    candidates.push('blender')
    for (const candidate of [...new Set(candidates.filter(Boolean))]) {
      const probe = await tryExec(candidate, ['--version'], 30000)
      if (probe.ok) {
        const version = probe.stdout.split('\n')[0].trim()
        return { path: candidate, version }
      }
    }
    return null
  }

  function threeDirOf(repoRoot) {
    if (config.threeDir) return path.resolve(config.threeDir)
    return path.join(repoRoot, 'projects', 'lakeside-pavilion', 'web', 'node_modules', 'three')
  }

  async function tripoKey(repoRoot) {
    const envName = config.tripoApiKeyEnv || 'TRIPO_API_KEY'
    const fromEnv = process.env[envName]
    if (fromEnv && fromEnv.trim()) return { key: fromEnv.trim(), source: 'env:' + envName }
    const legacy = path.join(repoRoot, 'experiments', 'prompt-card', 'secrets', 'tripo_api_key.txt')
    const text = await fs.readFile(legacy, 'utf8').catch(() => null)
    if (text && text.trim()) return { key: text.trim(), source: 'legacy-secret-file' }
    return null
  }

  // ---------------------------------------------------------------- doctor
  ctx.tools.register({
    name: 'i2p_doctor',
    description: 'Report what this machine can actually do for Image2Project: runs root, Python+Pillow for the prompt card, Blender for renders/STL, three.js for the Web bundle, and whether a Tripo key is reachable. Read-only, no network, never prints a key.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          ok: { type: 'boolean' },
          runsRoot: { type: 'string' },
          capabilities: { type: 'object', additionalProperties: true },
          checks: { type: 'array', items: { type: 'object', additionalProperties: true } },
        },
      },
      render: (_args, value) => TEXT(value.checks.map((c) => '[' + c.status + '] ' + c.id + ': ' + c.detail).join('\n')),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const checks = []
      const capabilities = { recognize: true, prompt: true, web: false, card: false, render: false, print: false, engineering: false, generate: false }

      const probeFile = path.join(runsRoot, '.i2p-write-probe')
      let writable = true
      try {
        await fs.mkdir(runsRoot, { recursive: true })
        await fs.writeFile(probeFile, 'ok', 'utf8')
        await fs.rm(probeFile, { force: true })
      } catch (error) {
        writable = false
        checks.push({ id: 'runsRoot', status: 'fail', detail: runsRoot + ' (' + error.message + ')' })
      }
      if (writable) checks.push({ id: 'runsRoot', status: 'ok', detail: runsRoot })

      const python = await findPython()
      if (python?.pillow) {
        checks.push({ id: 'python', status: 'ok', detail: python.path + ' | python ' + python.python + ' | Pillow ' + python.pillow })
        capabilities.card = true
      } else if (python) {
        checks.push({ id: 'python', status: 'warn', detail: python.path + ' | python ' + python.python + ' | Pillow missing (prompt card unavailable)' })
      } else {
        checks.push({ id: 'python', status: 'warn', detail: 'no Python found; the prompt card is unavailable (everything else works)' })
      }

      const blender = await findBlender()
      if (blender) {
        checks.push({ id: 'blender', status: 'ok', detail: blender.path + ' | ' + blender.version })
        capabilities.render = true
        capabilities.print = true
        capabilities.engineering = true
      } else {
        checks.push({ id: 'blender', status: 'warn', detail: 'Blender not found: photoreal renders, STL and engineering sheets unavailable' })
      }

      const threeDir = threeDirOf(repoRoot)
      const threeOk = !!(await fs.stat(path.join(threeDir, 'build', 'three.module.js')).catch(() => null))
      if (threeOk) {
        const pkgJson = await readJson(path.join(threeDir, 'package.json')).catch(() => null)
        checks.push({ id: 'three', status: 'ok', detail: threeDir + ' | v' + (pkgJson?.version ?? 'unknown') })
        capabilities.web = true
      } else {
        checks.push({ id: 'three', status: 'warn', detail: 'three.js package not found at ' + threeDir + ' (Web deliverable unavailable)' })
      }

      const key = await tripoKey(repoRoot)
      if (key) {
        checks.push({ id: 'tripo', status: 'ok', detail: 'key present via ' + key.source + ' (' + key.key.length + ' chars, not shown)' })
        capabilities.generate = true
      } else {
        checks.push({ id: 'tripo', status: 'missing', detail: 'no Tripo key: set ' + (config.tripoApiKeyEnv || 'TRIPO_API_KEY') })
      }

      return {
        ok: capabilities.web && capabilities.generate,
        runsRoot,
        repoRoot,
        capabilities,
        checks,
        note: 'capabilities reflect local tooling only; Tripo credits are checked at submit time.',
      }
    },
  })

  // -------------------------------------------------------- create project
  ctx.tools.register({
    name: 'i2p_create_project',
    description: 'Start an Image2Project run: archive one photo read-only, record its real format/pixels/sha256, and create the run directory. Call this before looking at the image with read_image.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'image_path'],
      properties: {
        title: { type: 'string', description: 'Short project title shown in the run manifest.' },
        image_path: { type: 'string', description: 'Absolute path to the source photo (PNG/JPEG/WebP, max 20 MB).' },
        run_id: { type: 'string', description: 'Optional explicit run id; defaults to run-<timestamp>.' },
        source_note: { type: 'string', description: 'Where the photo came from, e.g. "user upload".' },
        user_dimensions: { type: 'string', description: 'A real dimension the user provided, if any. Never guess one.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' }, run_id: { type: 'string' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'run ' + value.run_id + ' ready',
          'image ' + value.image.filename + ' | ' + value.image.width + 'x' + value.image.height + ' ' + value.image.format + ' | ' + value.image.bytes + ' bytes',
          'sha256 ' + value.image.sha256,
          'next: read the photo with read_image, then call i2p_save_recognition',
        ])
        : 'error: ' + value.error),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const imagePath = path.resolve(String(args.image_path || '').trim())
      if (!path.isAbsolute(imagePath)) throw new Error('image_path must be an absolute path')
      const stat = await fs.stat(imagePath).catch(() => null)
      if (!stat?.isFile()) throw new Error('image not found: ' + imagePath)
      if (stat.size > MAX_IMAGE_BYTES) throw new Error('image is larger than 20 MB')

      const buf = await fs.readFile(imagePath)
      const sniffed = sniffImage(buf)
      if (!sniffed) throw new Error('unsupported image: content is not PNG, JPEG or WebP')
      if (sniffed.width <= 0 || sniffed.height <= 0) throw new Error('could not read pixel dimensions from the image header')

      const runId = args.run_id ? String(args.run_id) : 'run-' + stampLocal()
      const runDir = runDirOf(runsRoot, runId)
      const existing = await fs.stat(path.join(runDir, 'manifest.json')).catch(() => null)
      if (existing) throw new Error('run already exists: ' + runId)

      await ensureRunDirs(runsRoot, runId)
      const ext = sniffed.format === 'jpeg' ? 'jpg' : sniffed.format
      const filename = safeBaseName(imagePath, ext)
      const archived = path.join(runDir, 'original', filename)
      await fs.copyFile(imagePath, archived)
      const sha256 = await sha256File(archived)

      const meta = {
        filename,
        source_path: imagePath,
        archived_path: toStoredPath(repoRoot, archived),
        archived_at: nowIso(),
        bytes: stat.size,
        sha256,
        format: sniffed.format,
        width: sniffed.width,
        height: sniffed.height,
        user_dimensions: args.user_dimensions ?? '',
        readonly: true,
      }
      await writeJson(path.join(runDir, 'original', 'META.json'), meta)

      const manifest = defaultManifest(runId, String(args.title))
      manifest.input = meta
      manifest.logs = [{ at: nowIso(), event: 'intake', image: imagePath, sha256 }]
      await saveManifest(runsRoot, runId, manifest)

      return { ok: true, run_id: runId, run_dir: runDir, image: meta, manifest: path.join(runDir, 'manifest.json') }
    },
  })

  // ------------------------------------------------------ save recognition
  ctx.tools.register({
    name: 'i2p_save_recognition',
    description: 'Store what you actually saw in the photo as a structured recognition record. The tool owns identity fields (run id, image sha256, pixels, provenance) so you only supply the observed content. Returns validation errors instead of saving when the record is incomplete.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'recognition', 'observation'],
      properties: {
        run_id: { type: 'string' },
        recognition: {
          type: 'object',
          additionalProperties: true,
          description: 'Observed content: object_category (string[]), subject_scope {description,bbox_normalized[4],confidence}, subjects[] {id,name,category,must_keep,is_manmade,bbox_normalized,components[{id,name,type,must_keep,note}]}, spatial_relations[{from,relation,to}], key_structures[], visible_colors_textures[], simplifiable[], background_to_ignore[], unknown_or_invisible[], optional feature_evidence[{feature,evidence_status,importance}]',
        },
        observation: { type: 'string', description: 'Your own short account of what the photo shows and what stayed uncertain. Stored as the recognition evidence file; not parsed.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'recognition ' + value.version + ' saved (' + value.sha256.slice(0, 12) + ')',
          'scope ' + value.scope.status + ': ' + value.scope.reason,
          value.subjects.map((s) => '  [' + s.id + '] ' + s.name + ' | ' + s.category + ' | must_keep ' + s.must_keep + (s.components.length ? ' | parts: ' + s.components.join('、') : '')).join('\n'),
          '',
          value.next_step,
        ])
        : 'recognition not saved:\n  - ' + value.errors.join('\n  - ')),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      if (!manifest.input) throw new Error('this run has no archived photo yet; call i2p_create_project first')
      const runDir = runDirOf(runsRoot, runId)

      let current = null
      try { current = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest) } catch { current = null }

      const { record } = assembleRecognition(args.recognition, { runId, input: manifest.input, observation: null })
      const errors = validateRecognition(record, runId)
      if (errors.length > 0) {
        return { ok: false, errors, hint: 'fix these fields and call i2p_save_recognition again; nothing was written.' }
      }

      const unchanged = current ? semanticKey(current.data) === semanticKey(record) : false
      let version
      let outAbs
      if (unchanged) {
        version = manifest.recognition.version
        outAbs = current.abs
        const previous = current.data.provenance ?? {}
        record.provenance.review = previous.review ?? record.provenance.review
        record.provenance.vision_raw_file = previous.vision_raw_file ?? null
        record.provenance.vision_raw_sha256 = previous.vision_raw_sha256 ?? null
        record.provenance.authored_at = previous.authored_at ?? record.provenance.authored_at
      } else {
        version = await nextRecognitionVersion(runsRoot, runId)
        const observationAbs = path.join(runDir, 'recognition', 'observation-' + stampLocal() + '.md')
        const observationText = '# Agent observation\n\n' + String(args.observation).trim() + '\n'
        await writeTextFile(observationAbs, observationText)
        record.provenance.vision_raw_file = toStoredPath(repoRoot, observationAbs)
        record.provenance.vision_raw_sha256 = sha256Text(observationText)
        record.provenance.authored_at = nowIso()
        outAbs = path.join(runDir, 'recognition', 'recognition-v' + version + '.json')
      }

      await writeJson(outAbs, record)
      const digest = await sha256File(outAbs)

      const reviewRecord = {
        run_id: runId,
        version,
        status: record.provenance.review?.status ?? 'pending_user_review',
        reviewer: record.provenance.review?.reviewer ?? null,
        reviewed_at: record.provenance.review?.reviewed_at ?? null,
        file: toStoredPath(repoRoot, outAbs),
        file_sha256: digest,
        vision_raw_sha256: record.provenance.vision_raw_sha256,
      }
      await writeJson(path.join(runDir, 'recognition', 'review-record.json'), reviewRecord)

      const scope = classify(record, null)
      const scopeAbs = path.join(runDir, 'recognition', 'object-scope.json')
      await writeJson(scopeAbs, { run_id: runId, evaluated_at: nowIso(), ...scope })

      invalidateForRecognition(manifest, record)
      manifest.recognition = {
        version,
        file: toStoredPath(repoRoot, outAbs),
        sha256: digest,
        review_status: reviewRecord.status,
        vision_raw: record.provenance.vision_raw_file,
        subject_count: record.subject_count,
        object_category: record.object_category,
        authored_by: 'deepseek-flash@dsh-session',
      }
      manifest.object_scope = {
        status: scope.status,
        reason: scope.reason,
        file: toStoredPath(repoRoot, scopeAbs),
        sha256: await sha256File(scopeAbs),
        target_subject_ids: scope.target_subject_ids,
        evaluated_at: nowIso(),
        user_confirmation_required: scope.user_confirmation_required,
      }
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        version,
        file: manifest.recognition.file,
        sha256: digest,
        subjects: record.subjects.map((s) => ({
          id: String(s.id),
          name: String(s.name ?? ''),
          category: String(s.category ?? ''),
          must_keep: s.must_keep !== false,
          components: (s.components ?? []).map((c) => String(c?.name ?? c?.id ?? '')),
        })),
        scope: { status: scope.status, reason: scope.reason, target_subject_ids: scope.target_subject_ids },
        next_step: 'Show the subjects to the user and ask, in one message: which subject is the target, and STRUCTURE (structure-first) or TEXTURE (texture-first). Then call i2p_confirm with the user\'s exact words.',
      }
    },
  })

  // --------------------------------------------------------------- confirm
  ctx.tools.register({
    name: 'i2p_confirm',
    description: 'Record the human decision that unlocks reconstruction: which subjects are the target and whether this run is STRUCTURE- or TEXTURE-first. Requires the user\'s own words; the agent may not invent them. Re-run it whenever the choice changes.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'subject_ids', 'mode', 'user_answer'],
      properties: {
        run_id: { type: 'string' },
        subject_ids: { type: 'array', items: { type: 'string' }, description: 'Subject ids the user chose as the target.' },
        mode: { type: 'string', enum: ['STRUCTURE', 'TEXTURE'], description: 'STRUCTURE = geometry first; TEXTURE = keep visible colour/material. There is no default.' },
        user_answer: { type: 'string', description: 'The user\'s answer, quoted as they said it.' },
        reviewer: { type: 'string', description: 'Who confirmed; defaults to "user".' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(summarize([
        'confirmed: subjects ' + value.subject_ids.join(', ') + ' | mode ' + value.mode,
        'scope ' + value.scope.status + ': ' + value.scope.reason,
        value.next_step,
      ])),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const ids = (args.subject_ids ?? []).map((x) => String(x))
      if (ids.length === 0) throw new Error('subject_ids must list at least one subject id')
      const mode = String(args.mode)
      if (mode !== 'STRUCTURE' && mode !== 'TEXTURE') throw new Error('mode must be STRUCTURE or TEXTURE')
      const userAnswer = String(args.user_answer ?? '').trim()
      if (!userAnswer) throw new Error('user_answer is required: quote what the user actually said. Do not invent consent.')
      const reviewer = String(args.reviewer ?? 'user')

      const manifest = await loadManifest(runsRoot, runId)
      const runDir = runDirOf(runsRoot, runId)
      const current = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest)
      const recognition = current.data
      const known = new Set((recognition.subjects ?? []).map((s) => String(s?.id)))
      const unknown = ids.filter((id) => !known.has(id))
      if (unknown.length > 0) {
        throw new Error('unknown subject ids: ' + unknown.join(', ') + ' (known: ' + [...known].join(', ') + ')')
      }
      const scope = classify(recognition, ids)
      if (scope.status !== 'ACCEPT') throw new Error('对象准入未通过：' + scope.reason + '（' + scope.status + '）')

      const at = nowIso()
      recognition.provenance = recognition.provenance ?? {}
      const previousReview = recognition.provenance.review ?? {}
      recognition.provenance.review = {
        status: 'approved',
        reviewer,
        reviewed_at: at,
        channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
        changes: [...(previousReview.changes ?? []), 'confirmed in DSH: ' + userAnswer],
      }
      await writeJson(current.abs, recognition)
      const digest = await sha256File(current.abs)

      await writeJson(path.join(runDir, 'recognition', 'review-record.json'), {
        run_id: runId,
        version: manifest.recognition.version,
        status: 'approved',
        reviewer,
        reviewed_at: at,
        channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
        file: manifest.recognition.file,
        file_sha256: digest,
      })

      const scopeAbs = path.join(runDir, 'recognition', 'object-scope.json')
      await writeJson(scopeAbs, { run_id: runId, evaluated_at: at, ...scope })

      invalidateForChoice(manifest)
      manifest.recognition = { ...manifest.recognition, sha256: digest, review_status: 'approved' }
      manifest.object_selection = {
        subject_ids: ids,
        selected_at: at,
        selected_by: reviewer,
        channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
      }
      manifest.mode_choice = {
        mode,
        chosen_at: at,
        chosen_by: reviewer,
        approval_channel: 'dsh.ask_user_question',
        user_answer: userAnswer,
      }
      manifest.object_scope = {
        status: scope.status,
        reason: scope.reason,
        file: toStoredPath(repoRoot, scopeAbs),
        sha256: await sha256File(scopeAbs),
        selected_subject_ids: ids,
        evaluated_at: at,
        user_confirmation_required: scope.user_confirmation_required,
      }
      manifest.status = {
        ...(manifest.status ?? {}),
        human_review: 'approved',
        human_reviewer: reviewer,
        human_reviewed_at: at,
        review_channel: 'dsh.ask_user_question',
        recognition_version: manifest.recognition.version,
        recognition_sha256: digest,
      }
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        subject_ids: ids,
        mode,
        scope: { status: scope.status, reason: scope.reason, target_subject_ids: scope.target_subject_ids },
        next_step: 'call i2p_build_prompt to generate the constraint prompt, then show it to the user before any paid call.',
      }
    },
  })

  // ---------------------------------------------------------- build prompt
  ctx.tools.register({
    name: 'i2p_build_prompt',
    description: 'Generate the reviewable reconstruction-constraint prompt from the approved recognition record and the confirmed subject/mode choice. Deterministic: identical inputs reproduce the same text and sha256, and an unchanged prompt keeps its version.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        mode: { type: 'string', enum: ['STRUCTURE', 'TEXTURE'], description: 'Optional; must match the confirmed mode.' },
        version: { type: 'string', description: 'Requested artifact version like v3. Defaults to v3.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'prompt ' + value.version + ' -> ' + value.file,
          'sha256 ' + value.sha256 + ' | ' + value.chars + ' chars | category ' + value.category + ' | mode ' + value.mode,
          '',
          value.text,
        ])
        : 'prompt not generated:\n  - ' + value.errors.join('\n  - ')),
    },
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const context = await currentContext(runsRoot, repoRoot, runId, { requirePrompt: false })
      const mode = args.mode ? String(args.mode) : context.mode
      if (mode !== context.mode) {
        throw new Error('mode ' + mode + ' differs from the confirmed mode ' + context.mode + '; call i2p_confirm first')
      }

      const recognition = {
        ...context.recognition,
        _source_file: toStoredPath(repoRoot, context.recognitionPath),
        _source_sha256: context.recognitionSha,
      }
      const built = buildPrompt(recognition, mode, context.selection)
      if (built.meta.requires_recognition_update) {
        return { ok: false, errors: built.meta.warnings, hint: 'some observations are not bound to the selected subject; amend the recognition record and confirm again.' }
      }
      built.meta.source_input_sha256 = context.inputSha
      built.meta.selection_sha256 = selectionDigest(context.selection)

      const promptDir = path.join(runDirOf(runsRoot, runId), 'prompt')
      const chosen = await artifactVersion(promptDir, mode, args.version ?? 'v3', built.meta)
      if (!chosen.reused) {
        await writeTextFile(chosen.textPath, built.text)
        built.meta.text_file = toStoredPath(repoRoot, chosen.textPath)
        built.meta.artifact_version = chosen.version
        await writeJson(chosen.jsonPath, built.meta)
      }

      const manifest = await loadManifest(runsRoot, runId)
      const previous = manifest.prompt
      manifest.prompt = {
        mode,
        version: chosen.version,
        text_file: toStoredPath(repoRoot, chosen.textPath),
        text_sha256: built.meta.text_sha256,
        json_file: toStoredPath(repoRoot, chosen.jsonPath),
        source_recognition_file: toStoredPath(repoRoot, context.recognitionPath),
        source_recognition_sha256: context.recognitionSha,
        chars: built.meta.text_chars,
        category: built.meta.category,
        selected_subject_ids: built.meta.selected_subject_ids,
        source_input_sha256: built.meta.source_input_sha256,
        selection_sha256: built.meta.selection_sha256,
        requires_recognition_update: false,
        constraint_delivery: built.meta.constraint_delivery,
      }
      if (JSON.stringify(previous) !== JSON.stringify(manifest.prompt)) invalidateForPrompt(manifest)
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        mode,
        version: chosen.version,
        file: manifest.prompt.text_file,
        json_file: manifest.prompt.json_file,
        sha256: built.meta.text_sha256,
        chars: built.meta.text_chars,
        category: built.meta.category,
        title: built.meta.title,
        reused: chosen.reused,
        text: built.text,
      }
    },
  })

  // ---------------------------------------------------------------- status
  ctx.tools.register({
    name: 'i2p_status',
    description: 'Truthful run status derived from files and hashes (never from a stored "done" flag), or a list of recent runs. Use it before claiming any stage is finished.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        run_id: { type: 'string', description: 'Omit to list recent runs.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.listed
        ? value.runs.map((r) => r.run_id + ' | ' + (r.title ?? '-') + ' | ' + r.stage + ' | ' + (r.updated_at ?? '-')).join('\n')
        : value.stages.map((s) => '[' + s.status + '] ' + s.stage + ': ' + s.detail).join('\n') + '\n\nnext: ' + value.next_action),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)

      if (!args.run_id) {
        const entries = await fs.readdir(runsRoot, { withFileTypes: true }).catch(() => [])
        const runs = []
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith('.')) continue
          const manifest = await readJson(path.join(runsRoot, entry.name, 'manifest.json')).catch(() => null)
          if (!manifest) continue
          const stage = manifest.model?.sha256 ? 'model-locked'
            : manifest.prompt?.text_file ? 'prompt'
              : manifest.recognition?.file ? 'recognition'
                : 'intake'
          runs.push({ run_id: entry.name, title: manifest.title ?? null, updated_at: manifest.updated_at ?? null, stage })
        }
        runs.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        return { listed: true, ok: true, runs_root: runsRoot, runs: runs.slice(0, 30) }
      }

      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      const stages = []
      const push = (stage, status, detail) => stages.push({ stage, status, detail })

      // input
      if (!manifest.input?.archived_path) push('input', 'missing', 'no archived photo')
      else {
        const abs = path.isAbsolute(manifest.input.archived_path) ? manifest.input.archived_path : path.resolve(repoRoot, manifest.input.archived_path)
        const digest = await sha256File(abs).catch(() => null)
        push('input', digest === manifest.input.sha256 ? 'ok' : 'stale', (digest === manifest.input.sha256 ? 'photo verified ' : 'photo hash mismatch ') + manifest.input.sha256.slice(0, 12))
      }

      // recognition
      if (!manifest.recognition?.file) push('recognition', 'missing', 'no recognition record')
      else {
        const abs = path.isAbsolute(manifest.recognition.file) ? manifest.recognition.file : path.resolve(repoRoot, manifest.recognition.file)
        const digest = await sha256File(abs).catch(() => null)
        const review = manifest.recognition.review_status
        push('recognition', digest !== manifest.recognition.sha256 ? 'stale' : review === 'approved' ? 'ok' : 'pending',
          'v' + manifest.recognition.version + ' | ' + review + ' | ' + (digest === manifest.recognition.sha256 ? 'hash ok' : 'hash mismatch'))
      }

      // confirm
      if (manifest.object_selection?.subject_ids && manifest.mode_choice?.mode) {
        push('confirm', 'ok', 'subjects ' + manifest.object_selection.subject_ids.join(', ') + ' | ' + manifest.mode_choice.mode)
      } else {
        push('confirm', 'pending', 'subject/mode not confirmed by the user')
      }

      // prompt
      if (!manifest.prompt?.text_file) push('prompt', 'missing', 'no constraint prompt yet')
      else {
        const abs = path.isAbsolute(manifest.prompt.text_file) ? manifest.prompt.text_file : path.resolve(repoRoot, manifest.prompt.text_file)
        const digest = await sha256File(abs).catch(() => null)
        push('prompt', digest === manifest.prompt.text_sha256 && !manifest.prompt.stale ? 'ok' : 'stale',
          manifest.prompt.version + ' | ' + manifest.prompt.chars + ' chars | ' + (digest === manifest.prompt.text_sha256 ? 'hash ok' : 'hash mismatch'))
      }

      // card
      push('prompt_card', manifest.prompt_card?.card_file ? 'ok' : 'missing', manifest.prompt_card?.card_file ? manifest.prompt_card.card_file : 'not rendered')

      // model
      if (!manifest.model?.file) push('model', 'missing', 'no locked model')
      else {
        const abs = path.isAbsolute(manifest.model.file) ? manifest.model.file : path.resolve(repoRoot, manifest.model.file)
        const digest = await sha256File(abs).catch(() => null)
        push('model', digest === manifest.model.sha256 && !manifest.model.stale ? 'ok' : 'stale',
          'variant ' + (manifest.model.variant ?? '?') + ' | ' + (digest === manifest.model.sha256 ? 'hash ok' : 'hash mismatch') + ' | quality ' + (manifest.model.quality_status ?? 'unknown'))
      }

      // deliverables
      for (const kind of ['web', 'print', 'engineering']) {
        const record = manifest.deliverables?.[kind]
        if (!record) { push(kind, 'missing', 'not generated'); continue }
        const status = record.stale ? 'stale' : (record.status ?? 'generated')
        push(kind, record.stale ? 'stale' : 'ok', status + (record.quality ? ' / ' + record.quality : ''))
      }

      const firstGap = stages.find((s) => s.status !== 'ok')
      const nextAction = !firstGap ? 'all recorded stages verify; deliver or review remaining quality gates'
        : firstGap.stage === 'input' ? 'call i2p_create_project'
          : firstGap.stage === 'recognition' ? 'call i2p_save_recognition, then confirm with the user'
            : firstGap.stage === 'confirm' ? 'call i2p_confirm with the user\'s choice'
              : firstGap.stage === 'prompt' ? 'call i2p_build_prompt'
                : firstGap.stage === 'prompt_card' ? 'render the prompt card'
                  : firstGap.stage === 'model' ? 'generate with Tripo, check the model, then lock it'
                    : 'regenerate the stale deliverable'

      return { listed: false, ok: firstGap === undefined, run_id: runId, stages, next_action: nextAction }
    },
  })

  // ----------------------------------------------------------- prompt card
  ctx.tools.register({
    name: 'i2p_prompt_card',
    description: 'Render the current constraint prompt as a reviewable Prompt Card PNG (a text card, not a picture of the object). Renders the full prompt text with pixel-accurate wrapping, records text and card sha256, and is deterministic: the same prompt always produces the same PNG bytes. Call read_image on the returned path to show it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        font: { type: 'string', description: 'Optional absolute path to a CJK .ttf/.ttc; defaults to the system font the engine finds.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'prompt card -> ' + value.card_file,
          value.width + 'x' + value.height + ' px | ' + value.bytes + ' bytes | body font ' + value.body_font_px + 'px | ' + value.font,
          'prompt sha256 ' + value.prompt_sha256,
          'card   sha256 ' + value.card_sha256,
          '',
          'call read_image on card_file to show it to the user',
        ])
        : 'prompt card not rendered: ' + value.error),
    },
    timeoutMs: 120000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const context = await currentContext(runsRoot, repoRoot, runId)
      const manifest = context.manifest
      const mode = context.mode
      const version = String(manifest.prompt.version ?? 'v1')
      if (!/^v[0-9]+$/.test(version)) throw new Error('invalid prompt version: ' + version)
      const runDir = runDirOf(runsRoot, runId)

      let promptMeta = null
      if (manifest.prompt.json_file) {
        const metaAbs = path.isAbsolute(manifest.prompt.json_file)
          ? manifest.prompt.json_file
          : path.resolve(repoRoot, manifest.prompt.json_file)
        promptMeta = await readJson(metaAbs).catch(() => null)
      }
      const promptAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, manifest.prompt.text_file)
      const promptText = await fs.readFile(promptAbs, 'utf8')
      const blocks = blocksFromPrompt(promptMeta, promptText)
      if (blocks.length === 0) throw new Error('the current prompt has no sections to lay out')

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) {
        return {
          ok: false,
          error: 'no Python with Pillow + a CJK font was found. Install Pillow or set pythonPath. Tried: ' + python.failures.join(' | '),
        }
      }

      const paths = cardPaths(runDir, mode, version)
      const spec = buildCardSpec({
        runId,
        mode,
        version,
        promptSha: manifest.prompt.text_sha256,
        blocks,
        font: typeof args.font === 'string' && args.font.trim() ? args.font.trim() : undefined,
      })
      const rendered = await runEngine(python.python, CARD_SCRIPT, {
        args: ['--out', paths.png],
        input: spec,
        timeoutMs: 90000,
        signal: exec.signal,
      })
      const cardSha = await sha256File(paths.png)
      const cardFile = toStoredPath(repoRoot, paths.png)
      const record = {
        mode,
        version,
        prompt_file: manifest.prompt.text_file,
        prompt_sha256: manifest.prompt.text_sha256,
        card_file: cardFile,
        card_sha256: cardSha,
        card_width: rendered.width,
        card_height: rendered.height,
        card_bytes: rendered.bytes,
        body_font_px: rendered.body_font_px,
        font: rendered.font,
        renderer_version: CARD_RENDERER_VERSION,
        rendered_at: nowIso(),
        note: '文字卡片；正文按原提示词逐行排版，像素宽度换行，未删减字符；仅作审核副本，不进入重建输入。',
      }
      await writeJson(paths.json, { run_id: runId, ...record })

      const latest = await loadManifest(runsRoot, runId)
      latest.prompt_card = record
      latest.prompt_card_candidates = { ...(latest.prompt_card_candidates ?? {}), [mode]: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        mode,
        version,
        card_file: cardFile,
        card_sha256: cardSha,
        prompt_sha256: record.prompt_sha256,
        width: rendered.width,
        height: rendered.height,
        bytes: rendered.bytes,
        body_font_px: rendered.body_font_px,
        font: path.basename(rendered.font),
        renderer_version: CARD_RENDERER_VERSION,
      }
    },
  })
}
