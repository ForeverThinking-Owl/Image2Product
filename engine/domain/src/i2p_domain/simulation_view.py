"""Self-contained longitudinal XZ slices on the undeformed local frame."""
from math import dist


def plot(result, kind):
    info, xyz, cells = result["mesh"], result["nodes_mm"], result["cells"]
    nx, ny, nz = info["divisions"]
    dx, dy, dz = info["spacing_mm"]
    layer = (ny-1)//2
    selected = [i for i, cell in enumerate(cells) if round(xyz[cell[0]][1]/dy) == layer]
    vertical = kind != "BEAM_X"
    width, height = (nz, nx) if vertical else (nx, nz)
    sx, sy = 660/width, 154/height
    displacement = [dist(row, (0, 0, 0)) for row in result["displacement_mm"]]
    fields = [("von_mises", "Peak von Mises (MPa)", result["fields"]["peak_von_mises_MPa"]),
              ("strain", "Peak absolute strain component", result["fields"]["max_abs_strain"]),
              ("displacement", "Maximum nodal displacement (mm)", [max(displacement[i] for i in c) for c in cells])]
    if result["thermal"]:
        t = result["thermal"]["temperature_C"]
        fields.append(("temperature", "Mean nodal temperature (C)", [sum(t[i] for i in c)/8 for c in cells]))
    palette = ("#243763", "#275f8f", "#138994", "#27aca4", "#80c8a2", "#d8d791",
               "#fed171", "#fa9f50", "#ed653e", "#b93639")
    plots = {}
    axis = "+Z right, +X up" if vertical else "+X right, +Z up"
    for key, label, data in fields:
        lo, hi = min(data[i] for i in selected), max(data[i] for i in selected)
        bins = [[] for _ in palette]
        for i in selected:
            x, _, z = xyz[cells[i][0]]
            u, v = round(x/dx), round(z/dz)
            if vertical:
                u, v = v, u
            bucket = min(9, int(10*(data[i]-lo)/(hi-lo))) if hi-lo > 1e-12*max(1., abs(hi)) else 0
            bins[bucket].append(f"M{u} {height-1-v}h1v1h-1z")
        svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 270" role="img">',
               f'<title>{label}</title><rect width="720" height="270" fill="#fff"/>',
               '<g font-family="sans-serif" font-size="14" fill="#193346">',
               f'<text x="30" y="25">{label}</text><text x="690" y="25" text-anchor="end">Y layer {layer+1}/{ny}</text>',
               f'<g transform="translate(30 42) scale({sx:.8f} {sy:.8f})" shape-rendering="crispEdges">']
        svg.extend(f'<path d="{"".join(paths)}" fill="{color}"/>' for color, paths in zip(palette, bins) if paths)
        svg.append('</g>')
        svg.extend(f'<rect x="{230+26*i}" y="211" width="26" height="12" fill="{c}"/>' for i, c in enumerate(palette))
        svg.append(f'<text x="218" y="223" text-anchor="end">{lo:.6g}</text><text x="502" y="223">{hi:.6g}</text>'
                   f'<text x="360" y="251" text-anchor="middle">{axis} | axes scaled independently | slice extrema</text></g></svg>')
        plots[key] = "".join(svg)
    # Project the low-Y face of the selected layer. Amplify both displacement components equally.
    u, v = (2, 0) if vertical else (0, 2)
    scale = (sx/info["spacing_mm"][u], sy/info["spacing_mm"][v])
    disp = result["displacement_mm"]
    ids = [[cells[i][j] for j in (0, 1, 5, 4)] for i in selected]
    motion = max(abs(disp[i][k])*ratio for face in ids for i in face for k, ratio in zip((u, v), scale))
    gain = min(1000., max(1., 20/max(1e-12, motion)))
    paths = []
    for face in ids:
        coords = []
        for i in face:
            x = 40+(xyz[i][u]+gain*disp[i][u])*scale[0]
            y = 215-(xyz[i][v]+gain*disp[i][v])*scale[1]
            coords.append(f"{x:.4f},{y:.4f}")
        paths.append("M"+" ".join(coords)+"Z")
    plots["deformation"] = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 740 280" role="img">'
        '<title>Projected deformed grid</title><rect width="740" height="280" fill="#fff"/>'
        '<g font-family="sans-serif" font-size="14" fill="#193346">'
        f'<text x="40" y="26">Displacement x{gain:.6g} | {axis} | axes scaled independently</text>'
        f'<path d="{"".join(paths)}" fill="none" stroke="#138994" stroke-width=".8"/>'
        '<rect x="40" y="61" width="660" height="154" stroke="#843320" stroke-dasharray="5 4" fill="none"/>'
        f'<text x="40" y="264">Dashed original outline | Y layer {layer+1}/{ny}, low face | XZ components</text></g></svg>')
    return plots
