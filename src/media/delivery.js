import fs from 'node:fs/promises'
import path from 'node:path'
import { lockedSource } from '../guard.js'
import { nowIso, resolveRunArtifact, runDirOf, sha256File, toStoredPath, writeJson } from '../paths.js'
import { loadCurrentRecognition, loadManifest, saveManifest } from '../manifest.js'
import { resolvePython, runEngine } from '../engine.js'
import { buildWebPage, INLINE_MODEL_LIMIT, loadViewerAssets } from '../web.js'
import { formatEngineeringNumber } from '../industrial/product/display-number.js'
import { buildCandidatePreview } from '../industrial/connections/models/candidate-preview.js'
import { TEXT, CARD_SCRIPT, DRAWING_SCRIPT, VIEWER_ASSET_DIR, summarize, checkedVariant } from './shared.js'

/**
 * One number, one place. The caller may pass it, otherwise the run's recorded
 * size is used; if neither exists the tool must ask rather than invent.
 */
function resolveDeclaredSize(manifest, args) {
  const hasExplicit = args !== undefined && args !== null && args.target_mm !== undefined && args.target_mm !== null
  if (hasExplicit) {
    const explicit = Number(args.target_mm)
    if (!Number.isFinite(explicit) || explicit <= 0) {
      return { error: 'target_mm must be a positive number of millimetres' }
    }
    return { targetMm: explicit, axis: String(args.axis || manifest?.size?.axis || 'z'), source: 'call' }
  }
  const stored = manifest?.size
  if (stored && Number(stored.target_mm) > 0) {
    return { targetMm: Number(stored.target_mm), axis: String(stored.axis || 'z'), source: 'run' }
  }
  return null
}


export function registerDelivery({register, resolveEnv, config, blenderExecute}) {
  // -------------------------------------------------------- web deliverable
  register({
    name: 'i2p_web_deliverable',
    description: 'Build a Web viewer. Use purpose=candidate immediately after downloading a current model, before final locking; archive a separate unapproved preview and inspect static mesh proportions when local trimesh is available. Default purpose=final requires the existing accepted locked model. Candidate review never approves engineering or final delivery.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        variant: { type: 'string', description: 'Model variant; defaults to A.' },
        purpose: { type: 'string', enum: ['candidate','final'], description: 'Candidate preview before approval; final is the default.' },
        inspect_proportions: { type: 'boolean', description: 'For candidate preview, inspect static mesh extents when available (default true).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          (value.purpose==='candidate'?'UNAPPROVED shape preview -> ':'web deliverable -> ') + value.file,
          value.bytes + ' bytes | model ' + (value.model_inline ? 'embedded (opens offline)' : 'external model.glb (needs a server)'),
          'sha256 ' + value.sha256,
          '',
          value.purpose==='candidate'?'Review in a browser; not accepted or released.':'Open it in a browser, or publish the folder as-is.',
          value.purpose==='candidate'?'shape proportions: '+JSON.stringify(value.proportions):'',
        ])
        : 'web deliverable not built: ' + value.error),
    },
    timeoutMs: 180000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      if(args.purpose==='candidate'){
        try{return await buildCandidatePreview({runsRoot,repoRoot,runId,variant,config,signal:exec?.signal,inspect:args.inspect_proportions!==false})}
        catch(error){return {ok:false,error:String(error.message||error),purpose:'candidate'}}
      }
      const manifest = await loadManifest(runsRoot, runId)
      const lock = manifest.model
      if (!lock?.file) {
        return { ok: false, error: 'no locked model for this run; call i2p_lock_model first. The deliverable must show bytes a human accepted.' }
      }
      if (lock.variant && String(lock.variant) !== variant) {
        return { ok: false, error: 'the locked model is variant ' + lock.variant + ', not ' + variant }
      }
      const verified = await lockedSource(runsRoot, repoRoot, runId)
      const modelAbs = verified.path
      const modelSha = verified.sha256
      if (modelSha !== lock.sha256) {
        return { ok: false, error: 'the locked model no longer matches its sha256; re-lock it before publishing' }
      }
      const stat = await fs.stat(modelAbs)

      const assets = await loadViewerAssets(VIEWER_ASSET_DIR)
      const inline = stat.size <= INLINE_MODEL_LIMIT
      const model = inline
        ? { inline: true, base64: (await fs.readFile(modelAbs)).toString('base64') }
        : { inline: false, url: './model.glb' }

      let sheet = null
      if (lock.views?.sheet) {
        const sheetAbs = await resolveRunArtifact(runsRoot, repoRoot, runId, lock.views.sheet).catch(() => null)
        if (sheetAbs) {
          const sheetStat = await fs.stat(sheetAbs).catch(() => null)
          if (sheetStat?.isFile() && sheetStat.size <= 6 * 1024 * 1024) {
            sheet = (await fs.readFile(sheetAbs)).toString('base64')
          }
        }
      }

      const runDir = runDirOf(runsRoot, runId)
      const outDir = path.join(runDir, 'deliverables', 'web')
      await fs.mkdir(outDir, { recursive: true })

      const rec = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest)
      const appearances = Array.isArray(rec?.data?.visible_colors_textures)
        ? rec.data.visible_colors_textures.map((entry) => (typeof entry === 'string'
          ? { name: entry }
          : { name: entry?.name ?? '', color: entry?.color ?? '', where: entry?.where ?? '', texture: entry?.texture ?? '' }))
        : []
      const html = buildWebPage({
        assets,
        model,
        sheet,
        materials: appearances,
        meta: {
          title: manifest.title || runId,
          runId,
          variant,
          sha256: modelSha,
          file: lock.file,
          bytes: stat.size,
          mode: lock.mode ?? null,
          lockedAt: lock.locked_at ?? null,
          acceptance: lock.acceptance?.user_answer ?? '',
          viewer: assets.version,
          note: 'Review copy - ' + (lock.task_id ? 'Tripo-generated model' : 'Silhouette-relief fallback, not full reconstruction') + ' · quality_status ' + (lock.quality_status ?? 'unknown')
            + ' · Print readiness not evaluated (' + (lock.checks?.print_readiness ?? 'not evaluated') + ')',
        },
      })
      const indexPath = path.join(outDir, 'index.html')
      await fs.writeFile(indexPath, html, 'utf8')
      if (!inline) await fs.copyFile(modelAbs, path.join(outDir, 'model.glb'))

      const htmlSha = await sha256File(indexPath)
      const htmlBytes = (await fs.stat(indexPath)).size
      const at = nowIso()
      const record = {
        status: 'built',
        file: toStoredPath(repoRoot, indexPath),
        sha256: htmlSha,
        bytes: htmlBytes,
        model_sha256: modelSha,
        model_inline: inline,
        includes_sheet: Boolean(sheet),
        viewer: assets.version,
        built_at: at,
        stale: false,
      }
      await writeJson(path.join(outDir, 'web.json'), { run_id: runId, variant, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.deliverables = { ...(latest.deliverables ?? {}), web: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        variant,
        file: record.file,
        sha256: htmlSha,
        bytes: htmlBytes,
        model_inline: inline,
        model_sha256: modelSha,
        includes_sheet: Boolean(sheet),
        viewer: assets.version,
      }
    },
  }, {software:true})

  // ------------------------------------------------------ print deliverable
  register({
    name: 'i2p_print_deliverable',
    description: 'Export a binary STL at a size the user declares, and report what the mesh really is: triangle count, boundary edges, non-manifold edges, loose vertices, and the millimetres that follow from the declared size. Never claims print readiness: an open shell is reported as an open shell.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        target_mm: { type: 'number', description: 'Largest edge in millimetres. Optional: defaults to the size recorded by i2p_set_size.' },
        axis: { type: 'string', enum: ['z', 'y', 'x'], description: 'Which edge target_mm applies to; defaults to the recorded axis or z (height).' },
        variant: { type: 'string' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'STL -> ' + value.file,
          value.bbox_mm.width + ' x ' + value.bbox_mm.depth + ' x ' + value.bbox_mm.height + ' mm | '
            + value.mesh.triangles + ' triangles | ' + value.bytes + ' bytes',
          'watertight: ' + (value.watertight ? 'yes' : 'NO — ' + value.mesh.boundary_edges + ' boundary edges, '
            + value.mesh.non_manifold_edges + ' non-manifold edges'),
          value.note,
        ])
        : 'no STL: ' + value.error),
    },
    timeoutMs: 420000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const variant = checkedVariant(args.variant)
      const manifest = await loadManifest(runsRoot, runId)
      const declared = resolveDeclaredSize(manifest, args)
      if (declared?.error) return { ok: false, error: declared.error }
      if (!declared) {
        return {
          ok: false,
          error: 'no size declared for this run. Ask the user one number — the largest edge in millimetres — then call i2p_set_size, or pass target_mm here.',
        }
      }
      const targetMm = declared.targetMm
      const lock = manifest.model
      if (!lock?.file) {
        return { ok: false, error: 'no locked model; lock the model before exporting print files' }
      }
      const verified = await lockedSource(runsRoot, repoRoot, runId)
      const modelAbs = verified.path
      const modelSha = verified.sha256
      if (modelSha !== lock.sha256) {
        return { ok: false, error: 'the locked model no longer matches its sha256; re-lock it first' }
      }
      const runDir = runDirOf(runsRoot, runId)
      const outDir = path.join(runDir, 'deliverables', 'print')
      await fs.mkdir(outDir, { recursive: true })
      const stlPath = path.join(outDir, 'model.stl')
      const result = await blenderExecute('export_stl',runDir,modelAbs,modelSha,stlPath,{target_mm:targetMm,axis:declared.axis},exec.signal)

      const stlSha = await sha256File(stlPath)
      const at = nowIso()
      const record = {
        status: 'exported',
        file: toStoredPath(repoRoot, stlPath),
        sha256: stlSha,
        bytes: result.bytes,
        model_sha256: modelSha,
        variant,
        target_mm: targetMm,
        declared_via: declared.source,
        declared_axis: result.declared_axis,
        scale_units_to_mm: result.scale,
        bbox_mm: result.bbox_mm,
        mesh: result.mesh,
        watertight: result.watertight,
        readiness: result.watertight ? 'closed shell' : 'open shell — needs repair before slicing',
        built_at: at,
        stale: false,
        note: 'Dimensions derived from declared ' + targetMm + ' mm, not measured or evidence of print readiness.',
      }
      await writeJson(path.join(outDir, 'print-report.json'), { run_id: runId, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.deliverables = { ...(latest.deliverables ?? {}), print: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        variant,
        file: record.file,
        sha256: stlSha,
        bytes: record.bytes,
        bbox_mm: result.bbox_mm,
        mesh: result.mesh,
        watertight: result.watertight,
        readiness: record.readiness,
        note: result.watertight
          ? 'closed shell; the size still comes from your declared value, not from a measurement.'
          : 'this mesh is an open shell: ' + result.mesh.boundary_edges + ' boundary edges. A slicer will either refuse it or fill it in ways you did not choose. Say this plainly.',
      }
    },
  }, {software:true})

  // ------------------------------------------------ engineering deliverable
  register({
    name: 'i2p_engineering_deliverable',
    description: 'Compose an A3 landscape drawing sheet (PNG + PDF) from the rendered views, with dimension lines and a record block. Dimensions come from the size the user declares, because the model carries no units; the sheet says so in its notes and never presents them as measurements.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id'],
      properties: {
        run_id: { type: 'string' },
        target_mm: { type: 'number', description: 'Largest edge in millimetres. Optional: defaults to the size recorded by i2p_set_size.' },
        axis: { type: 'string', enum: ['z', 'y', 'x'], description: 'Which edge target_mm applies to; defaults to the recorded axis or z.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'engineering sheet -> ' + value.png,
          'pdf -> ' + value.pdf,
          value.width_mm + ' x ' + value.depth_mm + ' x ' + value.height_mm + ' mm (from the declared ' + value.target_mm + ' mm)',
          '',
          'open the PNG or send the PDF; the notes say the dimensions are derived, not measured.',
        ])
        : 'no drawing: ' + value.error),
    },
    timeoutMs: 180000,
    async execute(args, exec) {
      const { repoRoot, runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const manifest = await loadManifest(runsRoot, runId)
      const declared = resolveDeclaredSize(manifest, args)
      if (declared?.error) return { ok: false, error: declared.error }
      if (!declared) {
        return {
          ok: false,
          error: 'no size declared for this run. Ask the user one number — the largest edge in millimetres — then call i2p_set_size, or pass target_mm here.',
        }
      }
      const targetMm = declared.targetMm
      const lock = manifest.model
      if (!lock?.file) return { ok: false, error: 'no locked model; lock it before drawing the sheet' }
      const views = lock.views?.files
      if (!views || views.length < 4) {
        return { ok: false, error: 'no rendered views for this model; call i2p_render_views first, the sheet is drawn from them' }
      }
      const verified = await lockedSource(runsRoot, repoRoot, runId)
      const modelAbs = verified.path
      const modelSha = verified.sha256
      if (modelSha !== lock.sha256) {
        return { ok: false, error: 'the locked model no longer matches its sha256; re-lock it' }
      }
      const bounds = manifest.models?.[lock.variant || 'A']?.views?.bounds
      if (!bounds?.extent) {
        return { ok: false, error: 'the model bounds were not recorded; re-run i2p_render_views to capture them' }
      }

      const axis = declared.axis
      const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
      const unitExtent = Number(bounds.extent[index])
      if (!(unitExtent > 0)) return { ok: false, error: 'the recorded bounds are degenerate; re-run i2p_render_views' }
      const scale = targetMm / unitExtent
      const widthMm = Math.round(Number(bounds.extent[0]) * scale * 10) / 10
      const depthMm = Math.round(Number(bounds.extent[1]) * scale * 10) / 10
      const heightMm = Math.round(Number(bounds.extent[2]) * scale * 10) / 10

      const byName = Object.fromEntries(views.map((entry) => [entry.view, entry]))
      const need = ['front', 'top', 'right', 'axon']
      const missing = need.filter((name) => !byName[name])
      if (missing.length > 0) return { ok: false, error: 'the sheet needs these views: ' + missing.join(', ') }
      const paths = {}
      for (const name of need) {
        const entry = byName[name]
        const abs = await resolveRunArtifact(runsRoot, repoRoot, runId, entry.file)
        const sha = await sha256File(abs).catch(() => null)
        if (sha !== entry.sha256) return { ok: false, error: 'view ' + name + ' no longer matches its digest; re-render the views' }
        paths[name] = abs
      }

      const runDir = runDirOf(runsRoot, runId)
      const outDir = path.join(runDir, 'deliverables', 'engineering')
      await fs.mkdir(outDir, { recursive: true })
      const pngPath = path.join(outDir, 'sheet.png')
      const pdfPath = path.join(outDir, 'sheet.pdf')

      const python = await resolvePython({ configured: config.pythonPath, engineScript: CARD_SCRIPT, signal: exec.signal })
      if (!python.python) {
        return { ok: false, error: 'the drawing sheet needs Python 3 with Pillow; install it or set pythonPath' }
      }
      const mm = (value) => value.toFixed(1) + ' mm'
      const spec = {
        title: (manifest.title || runId) + ' · Engineering views',
        subtitle: runId + ' · variant ' + (lock.variant || 'A') + ' · ' + (lock.mode || '') + ' · Orthographic views and axonometric',
        views: [
          { path: paths.front, label: 'Front', h_label: mm(widthMm), v_label: mm(heightMm) },
          { path: paths.top, label: 'Top', h_label: mm(widthMm), v_label: mm(depthMm) },
          { path: paths.right, label: 'Right', h_label: mm(depthMm), v_label: mm(heightMm) },
          { path: paths.axon, label: 'Axonometric' },
        ],
        fields: [
          ['Run', runId],
          ['Model SHA256', String(modelSha).slice(0, 16)],
          ['Variant / mode', (lock.variant || 'A') + ' / ' + (lock.mode || '-')],
          ['Dimension basis', 'Declared largest dimension ' + targetMm + ' mm'],
          ['Scale factor', formatEngineeringNumber(scale) + ' units to mm'],
          ['Date', nowIso().slice(0, 10)],
        ],
        notes: [
          'Dimensions derive from the declared largest dimension, not measurements.',
          'Orthographic outlines; labels identify camera positions, not verified object orientation.',
          'Not a production drawing; check wall thickness and closure before printing.',
        ],
      }
      const rendered = await runEngine(python.python, DRAWING_SCRIPT, {
        args: ['--png', pngPath, '--pdf', pdfPath],
        input: spec,
        timeoutMs: 120000,
        signal: exec.signal,
      })

      const at = nowIso()
      const record = {
        status: 'drawn',
        png: toStoredPath(repoRoot, pngPath),
        png_sha256: await sha256File(pngPath),
        png_bytes: rendered.bytes,
        pdf: toStoredPath(repoRoot, pdfPath),
        pdf_sha256: await sha256File(pdfPath),
        pdf_bytes: rendered.pdf_bytes ?? null,
        model_sha256: modelSha,
        target_mm: targetMm,
        declared_via: declared.source,
        declared_axis: axis,
        scale_units_to_mm: scale,
        width_mm: widthMm,
        depth_mm: depthMm,
        height_mm: heightMm,
        built_at: at,
        stale: false,
        note: 'Dimensions derived from declared values, not measured; not a production drawing.',
      }
      await writeJson(path.join(outDir, 'drawing.json'), { run_id: runId, ...record })
      const latest = await loadManifest(runsRoot, runId)
      latest.deliverables = { ...(latest.deliverables ?? {}), engineering: record }
      await saveManifest(runsRoot, runId, latest)

      return {
        ok: true,
        run_id: runId,
        png: record.png,
        pdf: record.pdf,
        png_sha256: record.png_sha256,
        target_mm: targetMm,
        width_mm: widthMm,
        depth_mm: depthMm,
        height_mm: heightMm,
      }
    },
  }, {software:true})
}
