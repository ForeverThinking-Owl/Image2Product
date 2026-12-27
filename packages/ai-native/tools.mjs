import { computeDraftDigest } from './local-edit.mjs'

// Called inside the project write lock, after replay detection.
export async function checkDraftVersion(head, candidate, seq, digest) {
  if (!Number.isSafeInteger(seq) || !digest) throw Error('DRAFT_VERSION_REQUIRED')
  if ((await loadMeta(head)).active_candidate_id !== candidate.candidate_id) throw new Error('STALE_CANDIDATE')
  if ((seq != null && Number(seq) !== Number(candidate.draft_seq ?? 0)) ||
      (digest != null && digest !== computeDraftDigest(candidate))) throw new Error('STALE_DRAFT_CONFLICT')
}

import { createHash } from 'node:crypto'
import { locked, detail, pinned, bytesAt } from '../../skills/image2product/scripts/native/journal.mjs'
import { observe, meshes } from '../../skills/image2product/scripts/native/observe.mjs'
import { implemented } from '../../skills/image2product/scripts/native/dispatch.mjs'
import {
  buildVisualInterfaceState,
} from './visual-interface.mjs'
import { appendWorkLoopEntry, loadCandidate, loadMeta, saveVisualState } from './state.mjs'

export function assertExpectedRevision(head, expected_revision, expected_revision_sha256) {
  if (expected_revision !== undefined && expected_revision !== head.doc.revision) {
    throw new Error(`STALE_REVISION expected=${expected_revision} actual=${head.doc.revision}`)
  }
  if (expected_revision_sha256 !== undefined && expected_revision_sha256 !== (head.doc.head ?? '')) {
    throw new Error('STALE_REVISION_SHA256')
  }
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

// Private helpers only. Host tools are declared in mcp-server.mjs.
export function createEngineeringHelpers({ runtime, runsRoot }) {
  return {
    async inspect_product_capabilities() {
      return {ok:true,tool:'inspect_product_capabilities',runtime_version:runtime.version,environment:{ok:true,node:process.version,storage:'not_probed'},
        local_methods_count:implemented.length}
    },

    async inspect_part({ project_id, part_id, candidate_id = null }) {
      if (typeof part_id !== 'string' || !part_id.trim()) throw new Error('PART_ID_REQUIRED')
      return locked(runsRoot, project_id, async head => {
        const info = await detail(head, {
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head ?? '',
          reply: `part ${part_id}`
        })
        return {
          ok: true,
          tool: 'inspect_part',
          source: 'committed_revision',
          revision: head.doc.revision,
          revision_sha256: head.doc.head,
          part: info
        }
      })
    },

    async render_view({
      project_id,
      part_id = null,
      view_preset = 'isometric',
      start_workspace = false,
      expected_revision,
      expected_revision_sha256
    }) {
      return locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        if (!head.doc.head) throw new Error('NO_COMMITTED_REVISION_TO_RENDER')
        const viewResult = await observe(head, {
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head,
          observation: { operation: 'view', render: true }
        })
        const { item } = await pinned(head, {
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head
        })
        const glbBytes = await bytesAt(item, 'outputs/model.glb')
        const glbMeshes = meshes(glbBytes)
        const triangleCount = Object.values(glbMeshes).reduce((acc, arr) => acc + arr.length / 9, 0)
        const glbSha = sha256(glbBytes)
        const firstImage = viewResult.images?.[0] ?? null
        const imgSha = firstImage?.sha256 ?? null
        const wsUrl = null

        const meta = await loadMeta(head)
        const activeCand = meta.active_candidate_id
          ? await loadCandidate(head, meta.active_candidate_id).catch(() => null)
          : null

        const visual = buildVisualInterfaceState({
          product_id: project_id,
          revision_id: {
            revision: head.doc.revision,
            revision_sha256: head.doc.head,
            scope: 'committed_revision'
          },
          part_id,
          material_id: activeCand?.material_assignments?.default_material_id ?? null,
          selected_region: part_id
            ? {
                kind: 'PART',
                part_id,
                expires_with_revision_sha256: head.doc.head
              }
            : null,
          camera_state: {
            projection: 'orthographic',
            view_preset
          },
          visual_representation: {
            backend: 'observe_zbuffer_cpu_rasterizer',
            scene_digest: sha256(`${head.doc.head}:${glbSha}`),
            glb_sha256: glbSha,
            part_count: Object.keys(glbMeshes).length,
            triangle_count: triangleCount,
            bounds_mm: viewResult.bounds_mm ?? null,
            render_image_sha256: imgSha,
            render_mime: firstImage?.mimeType ?? null,
            workspace_url: wsUrl
          }
        })

        await saveVisualState(head, visual)
        await appendWorkLoopEntry(head, {
          stage: 'Observe',
          tool: 'render_view',
          revision: head.doc.revision,
          glb_sha256: glbSha,
          render_image_sha256: imgSha,
          workspace_url: wsUrl,
          outcome: 'RENDERED'
        })

        return {
          ok: true,
          tool: 'render_view',
          visual_interface: visual,
          has_rendered_png: Boolean(imgSha),
          workspace_url: wsUrl
        }
      })
    },
  }
}
