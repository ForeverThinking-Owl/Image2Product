"""Axis-aligned trilinear bricks, full integration, small-strain thermoelasticity."""
from itertools import product
from math import dist, fsum, isfinite, prod, sqrt

from .contracts import exact, finite, integer, require, vector

ALGORITHM = "engineering.hex8_thermoelastic"
SIGNS = list(product((-1, 1), repeat=3))
ORDER = ("xx", "yy", "zz", "xy", "yz", "xz")
ZERO = (0., 0., 0.)


def grid(size_mm, divisions):
    sizes = vector(size_mm, 3, "size_mm", 0.01, 100000)
    require(isinstance(divisions, list) and len(divisions) == 3, "Three brick counts required")
    counts = [integer(x, "division", 1, 256) for x in divisions]
    h = [s/n for s, n in zip(sizes, counts)]
    aspect = max(h)/min(h)
    # Number along the longest index direction last in memory to bound fill.
    order = sorted(range(3), key=lambda i: -counts[i])
    width = 3*((counts[order[1]]+2)*(counts[order[2]]+1)+2)
    nodes = prod(n+1 for n in counts)
    require(prod(counts) <= 1200 and nodes <= 2300 and 3*nodes*width**2 <= 70000000, "Mesh work limit")
    require(aspect <= 20, "Brick aspect ratio exceeds 20")
    return dict(divisions=counts, element_count=prod(counts), node_count=nodes, spacing_mm=h,
                aspect_ratio=aspect, jacobian_mm3=prod(h)/8, half_bandwidth_bound=width, order=order)


def mesh(info):
    counts, order = info["divisions"], info["order"]
    indices = [tuple(t[order.index(i)] for i in range(3))
               for t in product(*(range(counts[i]+1) for i in order))]
    ids = {point: i for i, point in enumerate(indices)}
    cells = [[ids[tuple(v+(s+1)//2 for v, s in zip(p, signs))] for signs in SIGNS]
             for p in indices if all(i < n for i, n in zip(p, counts))]
    xyz = [[a*h for a, h in zip(p, info["spacing_mm"])] for p in indices]
    return indices, cells, xyz


def quadrature(h):
    for signs in SIGNS:
        q = [x/sqrt(3) for x in signs]
        N, grad = [], []
        for node in SIGNS:
            f = [(1+a*b)/2 for a, b in zip(node, q)]
            N.append(prod(f))
            grad.append([node[i]*f[(i+1)%3]*f[(i+2)%3]/h[i] for i in range(3)])
        # Rows of B transpose. Last three strains are engineering shear strains.
        bt = []
        for x, y, z in grad:
            bt.extend(((x, 0, 0, y, 0, z), (0, y, 0, x, z, 0), (0, 0, z, 0, y, x)))
        yield N, grad, bt


def dot(a, b):
    return fsum(map(float.__mul__, a, b))


def stress(eps, lam, mu, thermal):
    tr = lam*(sum(eps[:3])-3*thermal)
    return [tr+2*mu*(v-thermal) for v in eps[:3]]+[mu*v for v in eps[3:]]


def element(points, lam, mu, jac, conductivity):
    stiffness = [[0.]*24 for _ in range(24)]
    heat = [[0.]*8 for _ in range(8)]
    for _, grad, bt in points:
        for i, basis in enumerate(bt):
            s = stress(basis, lam, mu, 0.)
            for j in range(i+1):
                stiffness[i][j] += dot(s, bt[j])*jac
        if conductivity:
            for i in range(8):
                for j in range(i+1):
                    heat[i][j] += dot(grad[i], grad[j])*jac*conductivity
    return stiffness, heat


def assemble(nodes, cells, local, stride):
    width = max(max(c)-min(c) for c in cells)*stride+stride
    K = [[0.]*width for _ in range(nodes*stride)]
    for cell in cells:
        dofs = [stride*i+j for i in cell for j in range(stride)]
        for i, a in enumerate(dofs):
            for j in range(i+1):
                b = dofs[j]
                K[max(a, b)][abs(a-b)] += local[i][j]
    return K


def linear(K, rhs, fixed):
    """Eliminate imposed values and factor the symmetric lower band without pivoting."""
    n, width = len(K), len(K[0])
    L = [row[:] for row in K]
    x = list(rhs)
    for i, value in fixed.items():
        for j in range(max(0, i-width+1), min(n, i+width)):
            row, k = L[max(i, j)], abs(i-j)
            if j not in fixed:
                x[j] -= value*row[k]
            row[k] = 0.
        L[i][0], x[i] = 1., value
    for i, row in enumerate(L):
        end = min(width, i+1)
        for k in range(end-1, 0, -1):
            prev = L[i-k]
            row[k] = (row[k]-sum(map(float.__mul__, row[k+1:end], prev[1:end-k])))/prev[0]
        off = row[1:end]
        pivot = row[0]-dot(off, off)
        require(isfinite(pivot) and pivot > row[0]*1e-12, "Singular or ill-conditioned stiffness")
        row[0] = sqrt(pivot)
        x[i] = (x[i]-dot(off, reversed(x[i-end+1:i])))/row[0]
    for i in range(n-1, -1, -1):
        x[i] = (x[i]-fsum(L[j][j-i]*x[j] for j in range(i+1, min(i+width, n))))/L[i][0]
    residual = [fsum(K[max(i, j)][abs(i-j)]*x[j] for j in range(max(0, i-width+1), min(n, i+width)))
                - rhs[i] for i in range(n)]
    error = max((abs(v) for i, v in enumerate(residual) if i not in fixed), default=0.)
    return x, residual, error


def thermal_field(data, size, info, nodes, cells, heat):
    axis = "xyz".index(data["axis"])
    delta = [data[k]-data["reference_C"] for k in ("low_face_C", "high_face_C")]
    n = info["divisions"][axis]
    fixed = {i: delta[p[axis]//n] for i, p in enumerate(nodes) if p[axis] in (0, n)}
    field, residual, error = linear(assemble(len(nodes), cells, heat, 1), [0.]*len(nodes), fixed)
    reference = [delta[0]+(delta[1]-delta[0])*p[axis]/n for p in nodes]
    face = [fsum(residual[i] for i in fixed if nodes[i][axis] == j) for j in (0, n)]
    expected = data["conductivity_W_mK"]*prod(size)*(delta[0]-delta[1])/size[axis]**2/1000
    tolerance = 1e-7*max(1., abs(expected))
    mismatch = max(abs(x-y) for x, y in zip(field, reference))
    require(error <= tolerance and abs(face[0]-expected) <= tolerance and abs(sum(face)) <= tolerance
            and mismatch <= 1e-7, "Heat balance or slab reference mismatch")
    return field, dict(face_heat_in_W=face, slab_reference_W=expected, max_free_residual_W=error,
                       max_temperature_error_K=mismatch, temperature_C=[t+data["reference_C"] for t in field])


def constraints(kind, nodes, counts):
    fixed = {}
    for i, (x, y, z) in enumerate(nodes):
        if kind == "BEAM_X":
            if x in (0, counts[0]):
                fixed[3*i+2] = 0.
            # Locate the pin at mid-depth. Remove translation and yaw without clamping end rotation.
            if 2*z == counts[2] and y == 0 and x in (0, counts[0]):
                fixed[3*i+1] = 0.
                if x == 0:
                    fixed[3*i] = 0.
        elif z == 0:
            fixed[3*i+2] = 0.
            if kind == "CLAMP_Z" or (x == 0 and y == 0):
                fixed[3*i] = fixed[3*i+1] = 0.
            if x == counts[0] and y == 0:
                fixed[3*i+1] = 0.
    return fixed


def load_vector(nodes, cells, counts, weight, end, field, points, factor):
    rhs = [0.]*(3*len(nodes))
    for cell in cells:
        for i in cell:
            rhs[3*i+2] -= weight/(8*len(cells))
            if nodes[i][2] == counts[2]:
                for j in range(3):
                    rhs[3*i+j] += end[j]/(4*counts[0]*counts[1])
        if field:
            thermal_load(rhs, cell, [field[i] for i in cell], points, factor)
    return rhs


def thermal_load(rhs, cell, temperatures, points, factor):
    for N, grad, _ in points:
        q = factor*fsum(a*t for a, t in zip(N, temperatures))
        for i, g in zip(cell, grad):
            for j in range(3):
                rhs[3*i+j] += q*g[j]


def response(info, K, fixed, rhs, xyz, nodes, kind, weight, end):
    u, residual, error = linear(K, rhs, fixed)
    reactions = [fsum(residual[i] for i in sorted(fixed) if i%3 == j) for j in range(3)]
    imbalance = [reactions[j]+end[j]-(weight if j == 2 else 0.) for j in range(3)]
    scale = max(1., weight, *map(abs, end))
    sides = [n*h for n, h in zip(info["divisions"], info["spacing_mm"])]
    center = [v/2 for v in sides]
    moments = []
    for j in range(3):
        a, b = (j+1)%3, (j+2)%3
        # About the box center. Gravity has zero moment and the top resultant acts at Z max.
        external = (int(a == 2)*end[b]-int(b == 2)*end[a])*center[2]
        moments.append(external+fsum(residual[i]*((xyz[i//3][a]-center[a])*int(i%3 == b)
                                 -(xyz[i//3][b]-center[b])*int(i%3 == a)) for i in sorted(fixed)))
    require(max(map(abs, moments)) <= 1e-6*scale*max(sides), "Moment imbalance")
    require(error <= 1e-7*max(scale, max(map(abs, rhs))) and max(map(abs, imbalance)) <= 1e-6*scale,
            "Force residual outside numerical limits")
    disp = [u[i:i+3] for i in range(0, len(u), 3)]
    counts = info["divisions"]
    sample = [-v[2] for p, v in zip(nodes, disp)
              if (2*p[0] == counts[0] if kind == "BEAM_X" else p[2] == counts[2])]
    return disp, dict(response_mm=fsum(sample)/len(sample), max_displacement_mm=max(dist(d, ZERO) for d in disp),
                      reaction_N=reactions, moment_residual_N_mm=moments, force_residual_N=imbalance, max_free_residual_N=error,
                      fixed_reactions_N=[[i, residual[i]] for i in sorted(fixed)])


def recover(cells, points, disp, field, lam, mu, alpha):
    peaks, strain_peaks, tensors, strains = [], [], [], []
    for cell in cells:
        v = [a for i in cell for a in disp[i]]
        samples = []
        for N, _, bt in points:
            e = [dot(v, row) for row in zip(*bt)]
            temp = fsum(a*field[i] for a, i in zip(N, cell)) if field else 0.
            s = stress(e, lam, mu, alpha*temp)
            a, b, c, d, f, g = s
            vm = sqrt(((a-b)**2+(a-c)**2+(b-c)**2)/2+3*(d*d+f*f+g*g))
            samples.append((vm, s, e))
        vm, s, e = max(samples, key=lambda row: row[0])
        peaks.append(vm)
        tensors.append(s)
        strains.append(e)
        strain_peaks.append(max(abs(x) for _, _, ep in samples for x in ep))
    return dict(tensor_order=list(ORDER), peak_von_mises_MPa=peaks, stress_at_peak_MPa=tensors,
                total_strain_at_peak=strains, max_abs_strain=strain_peaks,
                max_von_mises_MPa=max(peaks), max_abs_strain_component=max(strain_peaks))


def validate(size_mm, divisions, kind, elastic_modulus_MPa, poisson_ratio, self_weight_N, face_force_N, thermal):
    info = grid(size_mm, divisions)
    counts = info["divisions"]
    require(kind in ("BEAM_X", "COLUMN_Z", "CLAMP_Z"), "Unsupported boundary")
    E = finite(elastic_modulus_MPa, "Young modulus", 0.01, 1e7)
    nu = finite(poisson_ratio, "Poisson ratio", -0.8, 0.45)
    weight = finite(self_weight_N, "weight", 0, 1e9)
    end = vector(face_force_N, 3, "top face resultant", -1e9, 1e9)
    if kind != "CLAMP_Z":
        require(end[0] == end[1] == 0 and end[2] <= 0, "Vertical downward force required")
    if kind == "BEAM_X":
        require(counts[0]%2 == counts[2]%2 == 0, "Even beam X and Z divisions required")
    alpha = conductivity = 0.
    if thermal is not None:
        exact(thermal, ("axis", "conductivity_W_mK", "expansion_per_K", "reference_C", "low_face_C", "high_face_C"))
        require(thermal["axis"] in ("x", "y", "z"), "Thermal axis")
        conductivity = finite(thermal["conductivity_W_mK"], "conductivity", 1e-6, 1e5)/1000
        alpha = finite(thermal["expansion_per_K"], "expansion", -0.01, 0.01)
        for key in ("reference_C", "low_face_C", "high_face_C"):
            finite(thermal[key], key, -273.15, 5000)
    return info, E, nu, weight, end, conductivity, alpha


def solve(size_mm, divisions, kind, elastic_modulus_MPa, poisson_ratio, self_weight_N, face_force_N, thermal):
    info, E, nu, weight, end, conductivity, alpha = validate(
        size_mm, divisions, kind, elastic_modulus_MPa, poisson_ratio, self_weight_N, face_force_N, thermal)
    counts = info["divisions"]
    nodes, cells, xyz = mesh(info)
    lam, mu = E*nu/((1+nu)*(1-2*nu)), E/(2*(1+nu))
    jac = info["jacobian_mm3"]
    points = list(quadrature(info["spacing_mm"]))
    ke, heat = element(points, lam, mu, jac, conductivity)
    K = assemble(len(nodes), cells, ke, 3)
    fixed = constraints(kind, nodes, counts)
    field, temperatures = None, None
    if thermal:
        field, temperatures = thermal_field(thermal, size_mm, info, nodes, cells, heat)

    def evaluate(t):
        rhs = load_vector(nodes, cells, counts, weight, end, t, points, (3*lam+2*mu)*alpha*jac)
        return response(info, K, fixed, rhs, xyz, nodes, kind, weight, end)

    disp, result = evaluate(field)
    cold = evaluate(None)[1] if field else result
    return dict(mesh=info, nodes_mm=xyz, cells=cells, displacement_mm=disp, thermal=temperatures,
                mechanical_only_response_mm=cold["response_mm"], response=result,
                fields=recover(cells, points, disp, field, lam, mu, alpha), production_release="NONE")
