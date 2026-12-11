"""Inspect the actual static mesh candidate; never infer original-object measurements."""
import json
import sys
from pathlib import Path


def main():
    import numpy as np
    import trimesh

    request = json.load(sys.stdin)
    model = Path(request["model"])
    scene = trimesh.load_scene(str(model), file_type="glb", process=False, allow_remote=False)
    low = np.full(3, np.inf)
    high = np.full(3, -np.inf)
    count = 0
    nodes = list(scene.graph.nodes_geometry)
    if not nodes or len(nodes) > 512:
        raise ValueError("expected 1..512 static geometry instances")
    for node in nodes:
        transform, name = scene.graph[node]
        mesh = scene.geometry[name]
        if not isinstance(mesh, trimesh.Trimesh) or len(mesh.faces) == 0:
            raise ValueError("candidate includes unsupported or empty geometry")
        vertices = np.asarray(mesh.vertices)
        count += len(vertices)
        if count > 5_000_000:
            raise ValueError("candidate exceeds vertex inspection limit")
        if not len(vertices):
            raise ValueError("empty mesh")
        # Measure referenced vertices only, in the imported scene coordinate system.
        points = trimesh.transform_points(vertices[np.unique(mesh.faces)], transform)
        if not np.isfinite(points).all():
            raise ValueError("nonfinite mesh vertices")
        low = np.minimum(low, points.min(axis=0))
        high = np.maximum(high, points.max(axis=0))
    extent = high - low
    if not np.isfinite(extent).all() or np.any(extent <= 0):
        raise ValueError("candidate has degenerate 3D extents")
    ratios = extent / np.max(extent)
    return {
        "ok": True,
        "inspector": "trimesh",
        "inspector_version": str(trimesh.__version__),
        "method": "STATIC_REFERENCED_VERTEX_SCENE_AABB",
        "axis_system": "imported scene x/y/z; semantic width, height and depth unconfirmed",
        "extent_model_units": extent.tolist(),
        "normalized_to_largest": ratios.tolist(),
        "mesh_instances": len(nodes),
        "vertices_examined_upper_bound": count,
        "authority": "GENERATED_SHAPE_PROPORTIONS_ONLY",
        "absolute_scale": "UNCONFIRMED",
    }


try:
    print(json.dumps(main(), allow_nan=False))
except Exception as exc:
    print(json.dumps({"ok": False, "error": {"code": "SHAPE_INSPECTION_UNAVAILABLE", "message": str(exc)[:500]}}))
    sys.exit(2)
