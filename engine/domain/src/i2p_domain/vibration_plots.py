"""SVG projections from computed coordinates and samples. No external resources."""
from math import dist

HEADER = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 275" '
          'font-family="sans-serif" font-size="14" fill="#173452">'
          '<rect width="900" height="275" fill="#f6f9fb"/>')


def modes_svg(topology, modes):
    nodes = topology["nodes_mm"]
    edges = set()
    for element in topology["elements"]:
        ids = element["nodes"]
        for i, a in enumerate(ids):
            for jump in (1, 2, 4):
                if not i & jump:
                    edges.add((a, ids[i+jump]))
    edges = sorted(edges)
    center = [(max(c)+min(c))/2 for c in zip(*nodes)]
    radius = max(dist(center, p) for p in nodes)

    def project(p, v):
        x, y, z = [80*(a-b)/radius+10*d for a, b, d in zip(p, center, v)]
        return 0.8*x-0.6*y, 0.3*x+0.4*y-0.866*z

    columns = min(3, len(modes))
    svg = [HEADER, '<text x="450" y="256" text-anchor="middle">Gray: mesh | Teal: relative mode (exaggerated)</text>']
    for i, row in enumerate(modes[:columns]):
        svg.append(f'<g transform="translate({(i+0.5)*900/columns:.2f} 134)">'
                   f'<text text-anchor="middle" y="-108">Mode {i+1} / {row["frequency_Hz"]:.7g} Hz</text>')
        for vectors, color in (([(0, 0, 0)]*len(nodes), "#c1ccd6"), (row["relative_xyz"], "#087d79")):
            points = ["%.2f,%.2f" % project(p, v) for p, v in zip(nodes, vectors)]
            path = "".join(f"M{points[a]}L{points[b]}" for a, b in edges)
            svg.append(f'<path fill="none" stroke="{color}" d="{path}"/>')
        svg.append("</g>")
    return "".join(svg)+"</svg>"


def trace_svg(rows, x, y):
    low, high = rows[0][x], rows[-1][x]
    peak = max(r[y] for r in rows)
    svg = [HEADER, f'<text x="106" y="24">{y} / peak {peak:.7g}</text>',
           f'<text x="477" y="261" text-anchor="middle">{x}</text>']
    for i in range(5):
        level = 216-i*44
        svg.append(f'<path stroke="#d6dfe7" d="M106 {level}H848"/>'
                   f'<text x="98" y="{level+5}" text-anchor="end">{peak*i/4:.5g}</text>')
        if high > low or not i:
            svg.append(f'<text x="{106+i*185.5}" y="239" text-anchor="middle">{low+(high-low)*i/4:.5g}</text>')
    points = [(106+742*(r[x]-low)/(high-low or 1), 216-176*r[y]/(peak or 1)) for r in rows]
    data = " ".join("%.2f,%.2f" % p for p in points)
    svg.append(f'<polyline fill="none" stroke="#087d79" stroke-width="2.5" points="{data}"/>')
    if len(points) <= 48:
        svg.extend('<circle cx="%.2f" cy="%.2f" r="3" fill="#15476d"/>' % p for p in points)
    return "".join(svg)+"</svg>"
