import fs from 'node:fs/promises'
import path from 'node:path'
import { classify } from '../scope.js'
import { assembleRecognition, semanticKey, validateRecognition } from '../recognition.js'
import { ensureRunDirs, nowIso, runDirOf, sha256File, sha256Text, stampLocal, toStoredPath, writeJson, writeTextFile } from '../paths.js'
import { defaultManifest, invalidateForChoice, invalidateForRecognition, loadCurrentRecognition, loadManifest, nextRecognitionVersion, saveManifest } from '../manifest.js'
import { MAX_IMAGE_BYTES, sniffImage } from '../image.js'
import { TEXT, summarize } from './shared.js'

function safeBaseName(filename, ext) {
  const raw = path.basename(String(filename || 'source'))
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '')
  const base = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'source'
  return base.toLowerCase().endsWith('.' + ext) ? base : base.replace(/\.[^.]*$/, '') + '.' + ext
}

export function registerRecognition({register, resolveEnv}) {
  // -------------------------------------------------------- create project
  register({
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
      const imagePath = String(args.image_path || '').trim()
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
  register({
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
        vision_model: { type: 'string', description: 'Optional actual host model label, if known; never guess it.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'recognition ' + value.version + ' saved (' + value.sha256.slice(0, 12) + ')',
          'scope ' + value.scope.status + ': ' + value.scope.reason,
          value.subjects.map((s) => '  [' + s.id + '] ' + s.name + ' | ' + s.category + ' | must_keep ' + s.must_keep + (s.components.length ? ' | parts: ' + s.components.join(', ') : '')).join('\n'),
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

      const visionModel=typeof args.vision_model==='string'&&args.vision_model.trim()?args.vision_model.trim().slice(0,200):undefined
      const { record } = assembleRecognition(args.recognition, { runId, input: manifest.input, observation: null, visionModel })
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
        authored_by: record.provenance.vision_model,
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
  register({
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
      if (scope.status !== 'ACCEPT') throw new Error('Object admission failed:' + scope.reason + ' (' + scope.status + ')')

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
}
