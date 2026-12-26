// Product Visual Interface contract (i2p-visual-interface/1.0), legacy Three.js viewer audit,
// and adapter boundary preparing clean migration to a zero-dependency Native WebGL 2 renderer.
import { createHash } from 'node:crypto'

export const VISUAL_INTERFACE_SCHEMA = 'i2p-visual-interface/1.0'

/**
 * Factual audit of the current Three.js viewer in skills/image2product/scripts/
 * recorded for Phase 2 Native WebGL 2 migration planning.
 * Three.js is NOT removed in Phase 1.
 */
export const THREE_JS_VIEWER_AUDIT = Object.freeze({
  audited_version: '0.73.0-rc.1',
  three_version_pinned: '0.187.0',
  bundle_footprint_bytes: {
    viewer_json_base64: 2899570,
    offline_math_mjs_three_core: 1445000,
    duplicated_total_per_package_approx: 4344570
  },
  coupled_files: [
    { path: 'skills/image2product/scripts/workspace.html', coupling: 'importmap mapping "three" -> ./three.module.js' },
    { path: 'skills/image2product/scripts/native/workspace.js', coupling: 'THREE.WebGLRenderer, PerspectiveCamera, OrbitControls, BufferGeometry, MeshStandardMaterial, Raycaster, Plane, Box3, Vector3' },
    { path: 'skills/image2product/scripts/native/web.mjs', coupling: 'serves three.core.js, three.module.js, OrbitControls.js from viewer.json' },
    { path: 'skills/image2product/scripts/native/import.mjs', coupling: 'uses offline/math.mjs (three.core.js) solely for Matrix4/Vector3/Quaternion' },
    { path: 'scripts/viewer.mjs', coupling: 'packs Three.js files into viewer.json and verifies SHA-256 against desktop.lock.json' },
    { path: 'scripts/offline-assets.mjs', coupling: 'copies three.core.js to offline/math.mjs and three LICENSE' },
    { path: 'skills/image2product/scripts/desktop.lock.json', coupling: 'SHA-256 lock for viewer.json' },
    { path: 'scripts/version.mjs', coupling: 'hard assert manifest.devDependencies.three === "0.187.0"' }
  ],
  current_capabilities: [
    'Perspective 3D rendering via THREE.WebGLRenderer (WebGL 2 default in r187)',
    'Orbit/pan/zoom via OrbitControls',
    'Uniform clay MeshStandardMaterial (#c7aa84) across all parts',
    'Part-name-only CPU THREE.Raycaster picking + green emissive highlight',
    'Single Z-axis clipping plane (renderer.clippingPlanes)',
    '2-point Euclidean distance readout (text only, no 3D overlay)',
    'Canvas 2D XZ wireframe fallback when WebGL is unavailable'
  ],
  missing_for_native_webgl2_target: [
    'GPU offscreen semantic picking FBO (part_id / face_ref / feature_id / material_id + depth + normal)',
    'Binary GLB/buffer streaming with normals and topological semantic IDs (currently POSITION-only GLB + JSON float array POST /mesh)',
    'Revision-bound SelectionContext beyond single part string',
    'Edge/crease technical rendering, CMF/surface finish preview, and 3D ghost revision diff',
    'Automated headless browser WebGL 2 regression tests'
  ],
  estimated_replacement_cost: {
    import_math_decoupling: 'Low (~100 LOC native mat4/vec3/quat module; removes 1.4 MB offline/math.mjs)',
    native_webgl2_core: 'Medium (~600-900 LOC modular ES WebGL 2 renderer + orbit camera + MRT picking FBO + shaders)',
    geometry_semantic_ids: 'Medium (extend cad.mjs + solid-worker.mjs binary payload with normals & face/part IDs)',
    packaging_cutover: 'Low (update viewer.mjs, desktop.lock.json, version.mjs only after automated WebGL 2 parity passes)'
  }
})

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
    backend: visual_representation?.backend ?? 'cpu_software_rasterizer_and_legacy_threejs_workspace',
    renderer_version: visual_representation?.renderer_version ?? 'three@0.187.0+observe-zbuffer',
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
    webgl_backend: diagnostics?.webgl_backend ?? 'three_webgl_legacy',
    three_js_active: diagnostics?.three_js_active ?? true,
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
      'Legacy Three.js viewer active until Phase 2 Native WebGL 2 renderer passes parity'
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
