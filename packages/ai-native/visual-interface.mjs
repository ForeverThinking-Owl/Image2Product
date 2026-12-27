// Projection metadata for the native WebGL 2 workspace.
import { createHash } from 'node:crypto'

export const VISUAL_INTERFACE_SCHEMA = 'i2p-visual-interface/1.0'

export function buildVisualInterfaceState({
  product_id,
  revision_id,
  part_id = null,
  material_id = null,
  selected_region = null,
  camera_state = null,
  visual_representation = null,
  diagnostics = null
} = {}) {
  if (!product_id || typeof product_id !== 'string') throw new Error('VISUAL_PRODUCT_ID_REQUIRED')
  if (!revision_id || typeof revision_id !== 'object' || typeof revision_id.revision_sha256 !== 'string') {
    throw new Error('VISUAL_REVISION_ID_REQUIRED')
  }

  const normalizedCamera = {
    projection: camera_state?.projection ?? 'orthographic',
    view_preset: camera_state?.view_preset ?? 'isometric',
    position_mm: camera_state?.position_mm ?? null,
    target_mm: camera_state?.target_mm ?? null,
    up: camera_state?.up ?? [0, 0, 1],
    fov_deg: camera_state?.fov_deg ?? 38,
    section_z_ratio: camera_state?.section_z_ratio ?? 1
  }

  const normalizedRegion = selected_region
    ? {
        selection_id: selected_region.selection_id ?? createHash('sha256')
          .update(JSON.stringify({ revision_sha256: revision_id.revision_sha256, part_id, selected_region }))
          .digest('hex')
          .slice(0, 16),
        kind: selected_region.kind ?? 'PART',
        part_id: selected_region.part_id ?? part_id,
        face_ref: selected_region.face_ref ?? null,
        point_mm: selected_region.point_mm ?? null,
        normal: selected_region.normal ?? null,
        bounds_mm: selected_region.bounds_mm ?? null,
        expires_with_revision_sha256: selected_region.expires_with_revision_sha256 ?? revision_id.revision_sha256
      }
    : null

  const normalizedVisual = {
    backend: visual_representation?.backend ?? 'local_projection',
    renderer_version: visual_representation?.renderer_version ?? 'observe-zbuffer',
    scene_digest: visual_representation?.scene_digest ?? null,
    glb_sha256: visual_representation?.glb_sha256 ?? null,
    part_count: visual_representation?.part_count ?? 0,
    triangle_count: visual_representation?.triangle_count ?? 0,
    bounds_mm: visual_representation?.bounds_mm ?? null,
    render_image_sha256: visual_representation?.render_image_sha256 ?? null,
    render_mime: visual_representation?.render_mime ?? null,
    workspace_url: visual_representation?.workspace_url ?? null,
    authority: 'DISPLAY_ONLY_NOT_ENGINEERING_EVIDENCE'
  }

  const normalizedDiag = {
    webgl_backend: diagnostics?.webgl_backend ?? 'native_webgl2',
    native_webgl2_ready: diagnostics?.native_webgl2_ready ?? false,
    fallback_2d: diagnostics?.fallback_2d ?? false,
    picking_mode: diagnostics?.picking_mode ?? 'cpu_raycaster_part_name_only',
    capabilities: diagnostics?.capabilities ?? {
      semantic_part_pick: true,
      semantic_face_pick: false,
      depth_normal_fbo: false,
      cmf_material_preview: false,
      ghost_revision_diff: false
    },
    warnings: diagnostics?.warnings ?? [
      'Renderer is read-only projection; geometry truth belongs to DesignRevision',
    ]
  }

  return {
    schema_version: VISUAL_INTERFACE_SCHEMA,
    product_id,
    revision_id: {
      revision: revision_id.revision ?? 0,
      revision_sha256: revision_id.revision_sha256,
      scope: revision_id.scope ?? 'committed_revision'
    },
    part_id,
    material_id,
    selected_region: normalizedRegion,
    camera_state: normalizedCamera,
    visual_representation: normalizedVisual,
    diagnostics: normalizedDiag
  }
}

export function validateSelectionNotStale(visualState, currentRevisionSha) {
  if (!visualState?.selected_region) return { valid: true }
  const bound = visualState.selected_region.expires_with_revision_sha256
  if (bound && currentRevisionSha && bound !== currentRevisionSha) {
    return {
      valid: false,
      error: 'STALE_VISUAL_SELECTION',
      expected_revision_sha256: currentRevisionSha,
      selection_revision_sha256: bound
    }
  }
  return { valid: true }
}
