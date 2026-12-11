"""Nominal cabinet mesh intake contracts. A digital shape check is not a print release."""
import math

from .contracts import require
from .mesh_formats import MAX_BYTES, glb_panels, stl_triangles
from .mesh_geometry import MAX_TRIANGLES, boxes, validate_panels, validate_surface

GLB_TYPE = 'nominal_cabinet_appearance_glb'
STL_TYPE = 'nominal_cabinet_prototype_stl'
TYPES = (GLB_TYPE, STL_TYPE)


def describe(artifact_type):
    require(artifact_type in TYPES, 'EXTERNAL_ARTIFACT_TYPE_NOT_IMPLEMENTED')
    glb = artifact_type == GLB_TYPE
    return {
        'artifact_type': artifact_type, 'tool': 'i2p_external_artifact_import',
        'provider': {'id': 'image2project.external_glb_intake' if glb else 'image2project.external_stl_intake',
                     'version': '1.0.0', 'transport': 'file_exchange'},
        'capability_id': 'delivery.viewer' if glb else 'manufacturing.additive',
        'profile_id': 'frameless_open_equal_shelves', 'max_bytes': MAX_BYTES, 'max_triangles': MAX_TRIANGLES,
        'input_directory': 'work/external',
        'filename_pattern': r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.glb$' if glb else r'^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.stl$',
        'source_path': 'inputs/external-appearance.glb' if glb else 'inputs/external-prototype.stl',
        'output_path': 'web/model.glb' if glb else 'print/prototype.stl', 'output_kind': 'GLB' if glb else 'STL',
        'output_authority': 'CONCEPT' if glb else 'ENGINEERING_DRAFT',
        'units': 'm' if glb else 'mm', 'coordinate_system': 'glTF +Y up, +Z front' if glb else 'x right, y front to back, z up',
        'print_scale_required': not glb, 'source_units_required': not glb,
        'authority': 'ENGINEERING_DRAFT', 'production_release': 'NONE'
    }


def validate(artifact_type, revision, product_ir, source_sha256, raw, provenance, print_scale=None, source_units=None):
    contract = describe(artifact_type)
    parts = product_ir['nominal_geometry']['parts']
    if artifact_type == GLB_TYPE:
        require(print_scale is None and source_units is None, 'GLB units and scale are fixed by the contract')
        rows = validate_panels(glb_panels(raw), boxes(parts))
        geometry = {'parts': rows, 'panel_count': len(rows), 'triangles': sum(r['triangles'] for r in rows),
                    'units': 'm', 'comparison_units': 'mm', 'scale': 1, 'coordinate_system': contract['coordinate_system']}
        purpose = 'nominal appearance geometry only'
        scope = 'Static untextured GLB, one mesh instance per nominal panel, transformed to cabinet mm axes; opaque colors are not verified material or appearance acceptance.'
        warnings = ['GLB is a Web appearance concept only; no HTML viewer, CAD, print model or material approval is generated.']
    else:
        require(type(print_scale) in (int,float) and math.isfinite(print_scale) and .01 <= print_scale <= 1,
                'STL requires explicit print_scale from 0.01 to 1')
        require(source_units == 'mm', 'STL requires explicit source_units mm; the file format is unitless')
        geometry = {**validate_surface(stl_triangles(raw), boxes(parts,print_scale), exact_weld=True),
                    'units': 'mm', 'scale': print_scale, 'coordinate_system': contract['coordinate_system'],
                    'watertight_topology': True, 'winding_consistent': True, 'connected_components': 1,
                    'device_fit': 'NOT_CHECKED'}
        purpose = 'scaled nominal shape prototype only'
        scope = 'Binary STL; exact shared raw vertices and manifold topology, one connected outward surface matching the nominal scaled union. No physical print test.'
        warnings = ['STL units are declared by the host and checked against scaled nominal geometry, not embedded in the file.',
                    'No slicer, printer/material, minimum wall, process or physical print approval is performed.']
    return {
        'schema_version': 'i2p-external-artifact-validation/1.0', 'artifact_type': artifact_type,
        'validator': contract['provider'], 'revision_sha256': revision, 'source_sha256': source_sha256,
        'size_bytes': len(raw), 'purpose': purpose, 'geometry': geometry, 'provenance': provenance,
        'provenance_authority': 'HOST_DECLARED_NOT_INDEPENDENTLY_VERIFIED',
        'checks': [
            {'id':'external_digest','status':'PASS','method':'SHA256 of supplied bytes','scope':'Artifact identity only.'},
            {'id':'nominal_mesh_boundary','status':'PASS','method':'Snap to bounded nominal coordinate grid; compare oriented planar triangle boundary to the nominal surface and check edge/vertex manifold topology, winding, connectivity and measured volume','scope':scope},
            {'id':'manufacturing_validation','status':'NOT_RUN','method':'Not implemented for mesh intake','scope':'Material, joinery, tooling, device fit, physical validation and release.'}],
        'warnings':['External provider and original execution are host-declared, not independently verified.',
                    'Comparison thresholds are numerical checks, not manufacturing tolerances.', *warnings],
        'authority':'ENGINEERING_DRAFT','production_release':'NONE'
    }
