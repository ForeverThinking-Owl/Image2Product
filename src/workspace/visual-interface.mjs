// Describe the rendered, pinned scene. Draft projections do not enter revision metadata.
export function visualState(doc,image,glb_sha256,material_id){
  const {head:revision_sha256,revision,project_id}=doc
  return {
    product_id:project_id,revision_id:{revision,revision_sha256},material_id:material_id??null,
    camera_state:{projection:'orthographic',view_preset:image.view_preset},
    selected_region:image.part_id?{kind:'PART',part_id:image.part_id,expires_with_revision_sha256:revision_sha256}:null,
    visual_representation:{backend:'mesh_projection',glb_sha256,render_image_sha256:image.image_sha256,
      part_count:image.part_count,assembly_bounds_mm:image.bounds_mm}
  }
}
