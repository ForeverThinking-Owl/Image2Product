import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { currentContext, selectionDigest } from '../guard.js'
import { nowIso, readJson, runDirOf, sha256File, toStoredPath, writeJson } from '../paths.js'
import { loadManifest, saveManifest } from '../manifest.js'
import { resolvePython, runEngine } from '../engine.js'
import { TEXT, CARD_SCRIPT, CROP_SCRIPT, summarize, checkedVariant } from './shared.js'

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const error = new Error('aborted')
      error.name = 'AbortError'
      reject(error)
      return
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      const error = new Error('aborted')
      error.name = 'AbortError'
      reject(error)
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

export function registerTripo({register, resolveEnv, config, requireTripoKey, tripoCall, configuredBase, tripoConnect}) {
  // ------------------------------------------------------------ tripo: balance
  register({
    name: 'i2p_tripo_balance',
    description: 'Read the Tripo credit balance and work out which site (.ai or .com) this API key belongs to. Read-only, costs nothing. Use it before proposing a paid generation.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'Tripo ' + value.domain + ' | balance ' + String(value.balance) + (value.currency ? ' ' + value.currency : ''),
          'key from ' + value.key_source,
          value.note ?? '',
        ])
        : 'balance unavailable: ' + value.error),
    },
    isConcurrencySafe: () => true,
    timeoutMs: 210000,
    async execute(args, exec) {
      const { repoRoot } = await resolveEnv(exec)
      const conn = await tripoConnect(exec)
      const balance = conn.balance ?? {}
      return {
        ok: balance.ok === true,
        domain: conn.domain,
        base_url: conn.baseUrl,
        balance: balance.ok ? balance.balance : null,
        currency: balance.ok ? balance.currency : null,
        frozen: balance.ok ? balance.frozen : null,
        key_source: conn.keySource,
        tried: balance.attempts ?? conn.tried ?? null,
        error: balance.ok ? null : (balance.error ?? 'balance unavailable'),
        note: balance.ok ? null : 'the key may still work for generation; balance is only a preflight',
      }
    },
  }, {readOnly:true, openWorld:true})

  // ------------------------------------------------------------- tripo: submit
  register({
    name: 'i2p_tripo_submit',
    description: 'Submit one paid Tripo image-to-model task from the archived photo. The user must authorize both the selected image transfer (whole image if crop=full) and the spend. Refuses to run without an explicit approval object carrying the user\'s own words, refuses when a task is already active, and refuses when the balance is known to be zero. Shows nothing here: ask the user first, then pass their answer.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'approval'],
      properties: {
        run_id: { type: 'string' },
        approval: {
          type: 'object',
          additionalProperties: false,
          required: ['confirmed', 'user_answer'],
          properties: {
            confirmed: { type: 'boolean', description: 'Must be true. Only after the user agreed in this turn.' },
            user_answer: { type: 'string', description: 'The user\'s own words approving the spend.' },
          },
        },
        model: { type: 'string', description: 'Tripo model id; defaults to the plugin config.' },
        crop: {
          type: 'string',
          enum: ['subject', 'full'],
          description: 'subject (default) sends only the confirmed subject so background objects are not modelled; full sends the whole photo.',
        },
        variant: {
          type: 'string',
          description: 'Which model slot this task fills; defaults to A. Use a new slot for a re-roll so the earlier model stays on disk.',
        },
        reroll: {
          type: 'boolean',
          description: 'Set true only when the user explicitly approved another paid generation for this run. The earlier attempt is archived, never overwritten.',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'submitted: task ' + value.task_id,
          'site ' + value.domain + ' | model ' + value.model + ' | balance before ' + String(value.balance_before ?? 'unknown'),
          'input ' + value.input.file + ' (' + value.input.sha256.slice(0, 12) + ', ' + value.input.bytes + ' bytes)',
          '',
          value.next_step,
        ])
        : 'not submitted: ' + value.error),
    },
    timeoutMs: 600000,
    async execute(args, exec, lockToken) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const approval = args.approval ?? {}
      if (approval.confirmed !== true) {
        return { ok: false, error: 'approval.confirmed must be true. Ask the user in this turn and pass their answer; nothing was submitted.' }
      }
      const userAnswer = typeof approval.user_answer==='string'?approval.user_answer.trim():''
      if (!userAnswer || userAnswer.length>4000) {
        return { ok: false, error: 'approval.user_answer is required: quote what the user actually said. Nothing was submitted.' }
      }

      if(!/^[a-f0-9]{32}$/.test(lockToken??''))throw Error('submission lock ownership required')
      const context = await currentContext(runsRoot, repoRoot, runId)
      const manifest = context.manifest
      const runDir = runDirOf(runsRoot, runId)
      const variant = checkedVariant(args.variant)
      const submissionPathAbs = path.join(runDir, 'submissions', variant + '.json')
      const previous = await readJson(submissionPathAbs).catch(error=>{if(error.code==='ENOENT')return null;throw error})
      const reroll = args.reroll === true
      for (const entry of await fs.readdir(path.dirname(submissionPathAbs))) {
        if (!entry.endsWith('.json')) continue
        const active = await readJson(path.join(path.dirname(submissionPathAbs), entry))
        if (['submitting', 'submission_outcome_unknown'].includes(active.status)) {
          return { ok: false, error: 'A submission outcome is unknown. Reconcile it in Tripo before any further paid call.' }
        }
        // Archived attempts from older versions may be present here.
        if (entry !== variant + '.json' && active.variant && entry !== active.variant + '.json') continue
        if (entry !== variant + '.json' && active.task_id &&
            !['downloaded', 'failed', 'expired', 'cancelled', 'canceled', 'banned'].includes(active.status)) {
          return { ok: false, error: 'Another variant already has a task. Poll it before another submission.', task_id: active.task_id }
        }
        if (entry !== variant + '.json' && active.status === 'downloaded' && !reroll) {
          return { ok: false, error: 'A new paid variant requires explicit reroll approval.' }
        }
      }
      if (previous && previous.task_id && !['failed', 'expired', 'cancelled', 'canceled'].includes(String(previous.status))) {
        if (!reroll || previous.status !== 'downloaded') {
          return {
            ok: false,
            error: 'this run already has a Tripo task (' + previous.task_id + ', status ' + previous.status + '). Poll it with i2p_tripo_status instead of paying twice. Pass reroll: true only when the user explicitly approved another paid generation.',
            task_id: previous.task_id,
          }
        }
        // keep the earlier attempt instead of overwriting it
        const archived = path.join(runDir, 'submissions', 'history', variant + '-' + String(previous.task_id).slice(0, 8) + '.json')
        await writeJson(archived, previous)
        const latest = await loadManifest(runsRoot, runId)
        latest.tripo_history = [...(latest.tripo_history ?? []), {
          task_id: previous.task_id,
          status: previous.status,
          model_file: previous.model_file ?? null,
          model_sha256: previous.model_sha256 ?? null,
          input_crop: previous.input_crop ?? null,
          superseded_at: nowIso(),
          superseded_by_variant: variant,
        }]
        await saveManifest(runsRoot, runId, latest)
      }

      const conn = await tripoConnect(exec)
      const balance = conn.balance ?? {}
      if (balance.ok && Number(balance.balance) <= 0) {
        return { ok: false, error: 'Tripo balance is ' + String(balance.balance) + '; top up before submitting. Nothing was submitted.' }
      }

      const inputSha = context.inputSha
      let inputAbs = context.original
      let cropRecord = null
      if (String(args.crop || 'subject') === 'subject') {
        // manifest.recognition is a reference record; the subject boxes live in the file it points at
        const recognitionFile = manifest.recognition?.file
        const recognitionDoc = recognitionFile
          ? await readJson(path.isAbsolute(recognitionFile) ? recognitionFile : path.resolve(repoRoot, recognitionFile)).catch(() => null)
          : null
        const chosen = (context.selection?.length ? context.selection : manifest.object_selection?.subject_ids) ?? []
        const boxes = (recognitionDoc?.subjects ?? [])
          .filter((subject) => chosen.includes(subject.id) && Array.isArray(subject.bbox_normalized))
          .map((subject) => subject.bbox_normalized)
        const fallback = recognitionDoc?.subject_scope?.bbox_normalized
        if (!boxes.length && context.scope.requires_target_crop) {
          return { ok: false, error: 'The selected subject needs its own bounding box; amend recognition and confirm again.' }
        }
        const usable = boxes.length > 0 ? boxes : (Array.isArray(fallback) ? [fallback] : [])
        if (usable.length > 0) {
          const union = usable.reduce((acc, box) => [
            Math.min(acc[0], box[0]), Math.min(acc[1], box[1]),
            Math.max(acc[2], box[2]), Math.max(acc[3], box[3]),
          ], [1, 1, 0, 0])
          const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
          if (!python.python) return { ok: false, error: 'cropping the input needs Python 3 with Pillow; install it or set pythonPath' }
          const cropPath = path.join(runDir, 'input', 'tripo-input-' + inputSha.slice(0, 8) + '-' + selectionDigest(context.selection).slice(0, 8) + '-' + context.recognitionSha.slice(0, 8) + '.png')
          cropRecord = await runEngine(python.python, CROP_SCRIPT, {
            args: ['--photo', context.original, '--out', cropPath],
            input: { bbox: union, margin: 0.08 },
            timeoutMs: 60000,
            signal: exec.signal,
          })
          cropRecord.file = toStoredPath(repoRoot, cropPath)
          inputAbs = cropPath
        }
      }
      const stat = await fs.stat(inputAbs)
      const uploadedSha = await sha256File(inputAbs)
      const model = String(args.model || config.tripoModel || 'v3.1-20260211')
      if(!/^[A-Za-z0-9._-]{1,128}$/.test(model))throw Error('invalid Tripo model id')
      const attemptId=randomBytes(16).toString('hex')
      // Preserve earlier attempts in run data outside Git, before replacing the active record.
      if(previous)await writeJson(path.join(runDir,'submissions','history',variant+'-'+attemptId+'.json'),previous)
      const pending={
        run_id:runId,variant,attempt_id:attemptId,mode:context.mode,status:'uploading',
        tool:'Tripo v3 OpenAPI (image-to-model)',domain:conn.domain,api_base:conn.baseUrl,model,
        source_input_sha256:inputSha,source_recognition_sha256:context.recognitionSha,
        selected_subject_ids:context.selection,prompt_sha256:manifest.prompt.text_sha256,
        input_file:toStoredPath(repoRoot,inputAbs),input_sha256:uploadedSha,input_bytes:stat.size,input_crop:cropRecord,
        approval:{confirmed:true,user_answer:userAnswer,recorded_at:nowIso()},
        balance_before:balance.ok?balance.balance:null,balance_currency:balance.ok?balance.currency:null,
        native_text_prompt_sent:false
      }
      // The approved input identity is durable before any external image transfer.
      await writeJson(submissionPathAbs,pending)
      const owned={base_url:conn.baseUrl,key:conn.key,configured_base:configuredBase(),run_dir:runDir,variant,attempt_id:attemptId,lock_token:lockToken}
      let uploaded
      try {
        uploaded=await tripoCall('upload',{...owned,input_path:inputAbs},exec.signal)
      }catch(error){
        await writeJson(submissionPathAbs,{...pending,status:'upload_failed',error:'Image upload failed or interrupted; no generation request was made.',failed_at:nowIso()})
        throw error
      }
      if(uploaded.bytes!==stat.size)throw Error('uploaded image size mismatch; no generation request was made')
      // Never dispatch before the paid intent has been persisted.
      await writeJson(submissionPathAbs,{...pending,status:'submitting',upload_token:uploaded.token})
      let created
      try {
        created=await tripoCall('submit',owned,exec.signal)
      }catch(error){
        // Python persists a task ID before returning. A broken response must not erase it.
        const current=await readJson(submissionPathAbs)
        if(current.attempt_id!==attemptId)throw Error('submission intent changed; reconcile before retrying')
        if(current.status==='queued'&&current.task_id) {
          created={taskId:current.task_id,requestBody:current.request_body}
        }else{
          if(current.status!=='submitting')throw Error('submission state changed; reconcile before retrying')
          const definitive=error.definitive===true
          await writeJson(submissionPathAbs,{...current,status:definitive?'failed':'submission_outcome_unknown',
            error:definitive?'Provider rejected the request.':'Paid outcome unknown; reconcile in the Tripo dashboard before retrying.',failed_at:nowIso()})
          throw Error('Tripo submission failed ('+(definitive?'rejected':'outcome unknown, check dashboard before retrying')+'): '+error.message)
        }
      }
      const record=await readJson(submissionPathAbs)
      if(record.attempt_id!==attemptId||record.status!=='queued'||record.task_id!==created.taskId)throw Error('persisted task identity mismatch; reconcile before retrying')
      const submittedAt=record.submitted_at

      const latest = await loadManifest(runsRoot, runId)
      latest.submissions = [...(latest.submissions ?? []), {
        variant,
        task_id: created.taskId,
        status: 'queued',
        submitted_at: submittedAt,
        input_sha256: uploadedSha,
        source_input_sha256: inputSha,
        domain: conn.domain,
        model,
      }]
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        task_id: created.taskId,
        status: 'queued',
        domain: conn.domain,
        model,
        balance_before: record.balance_before,
        input: { file: record.input_file, sha256: uploadedSha, bytes: stat.size },
        submission_file: toStoredPath(repoRoot, submissionPathAbs),
        next_step: 'call i2p_tripo_status to poll; generation usually takes 1-3 minutes.',
      }
    },
  }, {openWorld:true})

  // ------------------------------------------------------------- tripo: status
  register({
    name: 'i2p_tripo_status',
    description: 'Poll the Tripo task for this run, waiting up to wait_seconds. On success it downloads the GLB, verifies it is a GLB v2, records its sha256 and the credit delta. Safe to call repeatedly: a downloaded task is returned from disk without re-downloading.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        wait_seconds: { type: 'number', description: 'How long to wait inside this call (default 60, max 240).' },
        variant: { type: 'string', description: 'Which model slot to poll; defaults to A. Match the variant the task was submitted into.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'task ' + value.task_id + ' | ' + value.status + (value.progress !== undefined ? ' | ' + value.progress + '%' : ''),
          value.model_file ? 'model -> ' + value.model_file : '',
          value.model_sha256 ? 'sha256 ' + value.model_sha256 + ' | ' + value.bytes + ' bytes' : '',
          value.paid_credits !== null && value.paid_credits !== undefined ? 'observed credit delta ' + value.paid_credits : '',
          value.next_step ?? '',
        ])
        : 'status unavailable: ' + value.error),
    },
    timeoutMs: 750000,
    async execute(args, exec, lockToken) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const runDir = runDirOf(runsRoot, runId)
      const variant = checkedVariant(args.variant)
      const submissionPathAbs = path.join(runDir, 'submissions', variant + '.json')
      const submission = await readJson(submissionPathAbs).catch(error=>{if(error.code==='ENOENT')return null;throw error})
      if (!submission?.task_id) {
        throw new Error('this run has no Tripo task; call i2p_tripo_submit first (it needs the user\'s approval)')
      }
      if (submission.status === 'downloaded' && submission.model_file) {
        const abs = path.isAbsolute(submission.model_file) ? submission.model_file : path.resolve(repoRoot, submission.model_file)
        const exists = await fs.stat(abs).catch(() => null)
        if (exists?.isFile() && await sha256File(abs) === submission.model_sha256) {
          return {
            ok: true,
            run_id: runId,
            task_id: submission.task_id,
            status: 'downloaded',
            progress: 100,
            model_file: submission.model_file,
            model_sha256: submission.model_sha256,
            bytes: submission.model_bytes,
            paid_credits: submission.paid_credits ?? null,
            cached: true,
          }
        }
      }

      // Poll the account site recorded on the original submission; never switch sites.
      const found=await requireTripoKey()
      const recordedBase=submission.api_base||(submission.domain==='com'?'https://openapi.tripo3d.com/v3':'https://openapi.tripo3d.ai/v3')
      const remote={base_url:recordedBase,key:found.key,configured_base:configuredBase()}
      const waitMs = Math.min(Math.max(Number(args.wait_seconds ?? 60), 0), 240) * 1000
      const deadline = Date.now() + waitMs
      let task = null
      for (;;) {
        task = await tripoCall('poll',{...remote,task_id:submission.task_id},exec.signal)
        submission.last_poll = { at: nowIso(), status: task.status, progress: task.progress ?? null }
        if (task.terminal===true) break
        if (Date.now() + 3000 > deadline) break
        await sleep(3000, exec.signal)
      }

      const status = String(task.status)
      if (task.terminal!==true) {
        await writeJson(submissionPathAbs, submission)
        return {
          ok: true,
          run_id: runId,
          task_id: submission.task_id,
          status,
          progress: task.progress ?? null,
          model_file: null,
          next_step: 'still running; call i2p_tripo_status again',
        }
      }

      if (status !== 'success') {
        submission.status = status
        submission.error = 'task ended as ' + status
        submission.finished_at = nowIso()
        await writeJson(submissionPathAbs, submission)
        return { ok: false, error: 'Tripo task ended as ' + status, task_id: submission.task_id, status }
      }

      if (task.model_available!==true) {
        submission.status = 'success_no_model_url'
        submission.model_output = null
        await writeJson(submissionPathAbs, submission)
        return { ok: false, error: 'Tripo reported success but returned no model URL', task_id: submission.task_id, status }
      }

      const downloaded = await tripoCall('download',{key:found.key,configured_base:configuredBase(),lock_token:lockToken,run_dir:runDir,variant,task_id:submission.task_id},exec.signal)
      const after = await tripoCall('balance',remote,exec.signal).catch(() => null)
      let paidCredits = null
      if (after?.ok && typeof submission.balance_before === 'number' && typeof after.balance === 'number') {
        const delta = Number(submission.balance_before) - Number(after.balance)
        if (delta >= 0) paidCredits = delta
      }

      const at = nowIso()
      Object.assign(submission, {
        status: 'downloaded',
        model_file: toStoredPath(repoRoot, downloaded.path),
        model_sha256: downloaded.sha256,
        model_bytes: downloaded.bytes,
        model_output: {glb_downloaded:true},
        downloaded_at: at,
        balance_after: after?.ok ? after.balance : null,
        paid_credits: paidCredits,
      })
      await writeJson(submissionPathAbs, submission)

      const manifest = await loadManifest(runsRoot, runId)
      manifest.models = { ...(manifest.models ?? {}) }
      manifest.models[variant] = {
        variant,
        file: submission.model_file,
        model_file: submission.model_file,
        sha256: downloaded.sha256,
        model_sha256: downloaded.sha256,
        bytes: downloaded.bytes,
        model_bytes: downloaded.bytes,
        task_id: submission.task_id,
        downloaded_at: at,
        mode: submission.mode,
        source_input_sha256: submission.source_input_sha256,
        source_recognition_sha256: submission.source_recognition_sha256,
        selected_subject_ids: submission.selected_subject_ids,
        prompt_sha256: submission.prompt_sha256,
        checked_at: null,
        acceptance: null,
      }
      if (paidCredits !== null) {
        manifest.cost = {
          paid_credits: (manifest.cost?.paid_credits ?? 0) + paidCredits,
          currency: after?.currency ?? submission.balance_currency ?? null,
          note: 'observed account balance delta, not a task-specific invoice; concurrent account usage may affect it',
          measured_at: at,
          balance_before: submission.balance_before,
          balance_after: after?.balance ?? null,
        }
      }
      await saveManifest(runsRoot, runId, manifest)

      return {
        ok: true,
        run_id: runId,
        task_id: submission.task_id,
        status: 'downloaded',
        progress: 100,
        model_file: submission.model_file,
        model_sha256: downloaded.sha256,
        bytes: downloaded.bytes,
        paid_credits: paidCredits,
        next_step: 'call i2p_web_deliverable with purpose=candidate for early shape review and proportion inspection; then iterate before final locking',
      }
    },
  }, {openWorld:true})
}
