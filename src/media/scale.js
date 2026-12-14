import { nowIso } from '../paths.js'
import { invalidateDeliverablesForSize, loadManifest, saveManifest } from '../manifest.js'
import { TEXT, summarize } from './shared.js'

export function registerScale({register, resolveEnv}) {
  // ------------------------------------------------------ declared real size
  register({
    name: 'i2p_set_size',
    description: 'Record the single size the user declared for this run: the largest edge in millimetres. Every other dimension is derived from it by proportion, so it is asked once and reused by print and engineering. Changing it marks existing print and drawing records stale, because their numbers came from the old value.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['run_id', 'target_mm'],
      properties: {
        run_id: { type: 'string' },
        target_mm: { type: 'number', description: 'Largest edge the user wants, in millimetres.' },
        axis: { type: 'string', enum: ['z', 'y', 'x'], description: 'Which edge that number refers to; defaults to z (height).' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
      render: (_args, value) => TEXT(value.ok
        ? summarize([
          'declared size: largest edge ' + value.target_mm + ' mm along ' + value.axis,
          value.width_mm + ' x ' + value.depth_mm + ' x ' + value.height_mm + ' mm derived from the model bounds',
          value.stale_deliverables > 0 ? 'marked ' + value.stale_deliverables + ' existing deliverable(s) stale' : '',
          'print and engineering no longer need a size argument.',
        ])
        : 'size not recorded: ' + value.error),
    },
    async execute(args, exec) {
      const { runsRoot } = await resolveEnv(exec)
      const runId = String(args.run_id)
      const targetMm = Number(args.target_mm)
      if (!Number.isFinite(targetMm) || targetMm <= 0) {
        return { ok: false, error: 'target_mm must be a positive number of millimetres.' }
      }
      const axis = ['x', 'y', 'z'].includes(String(args.axis)) ? String(args.axis) : 'z'
      const manifest = await loadManifest(runsRoot, runId)
      const previous = manifest.size ?? null
      const changed = !previous || Number(previous.target_mm) !== targetMm || String(previous.axis) !== axis

      manifest.size = {
        target_mm: targetMm,
        axis,
        recorded_at: nowIso(),
        source: 'user',
      }
      const staleCount = changed
        ? invalidateDeliverablesForSize(manifest, 'declared size ' + (previous ? previous.target_mm + ' mm → ' : '') + targetMm + ' mm')
        : 0
      await saveManifest(runsRoot, runId, manifest)

      const bounds = manifest.models?.[manifest.model?.variant || 'A']?.views?.bounds
      let widthMm = null
      let depthMm = null
      let heightMm = null
      if (bounds?.extent) {
        const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
        const unit = Number(bounds.extent[index])
        if (unit > 0) {
          const scale = targetMm / unit
          widthMm = Math.round(Number(bounds.extent[0]) * scale * 10) / 10
          depthMm = Math.round(Number(bounds.extent[1]) * scale * 10) / 10
          heightMm = Math.round(Number(bounds.extent[2]) * scale * 10) / 10
        }
      }

      return {
        ok: true,
        run_id: runId,
        target_mm: targetMm,
        axis,
        previous,
        width_mm: widthMm,
        depth_mm: depthMm,
        height_mm: heightMm,
        derived_from: bounds?.extent ? 'recorded model bounds' : 'model bounds not rendered yet; dimensions will appear after i2p_render_views',
        stale_deliverables: staleCount,
      }
    },
  })
}
