"""Small-displacement multi-solid bricks with nodal interface springs and unilateral bearing."""
from collections import defaultdict, deque
from itertools import product
from math import dist, fsum, hypot, prod

from . import solid_fem as fem
from .contracts import exact, finite, integer, require, vector

ALGORITHM = "engineering.assembly_contact_hex8"
AXES = "xyz"


def connected(cells):
    remaining = set(cells)
    require(len(remaining) == len(cells), "Repeated voxel")
    stack = [remaining.pop()]
    while stack:
        cell = stack.pop()
        for axis, sign in product(range(3), (-1, 1)):
            index = list(cell)
            index[axis] += sign
            key = tuple(index)
            if key in remaining:
                remaining.remove(key)
                stack.append(key)
    require(not remaining, "Disconnected solid mesh. Refine features or separate solids")


def topology(axes_mm, bodies, max_gap_mm):
    require(isinstance(axes_mm, list) and len(axes_mm) == 3, "Three coordinate axes")
    axes = []
    for axis in axes_mm:
        require(isinstance(axis, list) and 2 <= len(axis) <= 129, "Axis size")
        a = vector(axis, len(axis), "grid coordinates", -200000, 200000)
        require(all(y-x >= 1e-4 for x, y in zip(a, a[1:])), "Mesh axis spacing")
        axes.append(a)
    gap = finite(max_gap_mm, "contact search distance", 0, 100)
    require(isinstance(bodies, list) and 1 <= len(bodies) <= 8, "Solid count")
    nodes, elements, exposed, pairs, occupied = {}, [], defaultdict(list), {}, set()
    aspect = 1.
    registry = defaultdict(list)
    for i, body in enumerate(bodies, 1):
        exact(body, ("id", "cells", "faces"))
        pid = body["id"]
        require(pid == "P%02d" % i, "Invalid solid identity")
        raw = body["cells"]
        require(isinstance(raw, list) and 1 <= len(raw) <= 900-len(elements), "Total brick budget is 900")
        cells = []
        for ijk in raw:
            require(isinstance(ijk, list) and len(ijk) == 3, "Invalid voxel")
            p = tuple(integer(v, "index", 0, len(a)-2) for a, v in zip(axes, ijk))
            require(p not in occupied, "Overlapping voxel occupancy")
            occupied.add(p)
            cells.append(p)
            h = [a[v+1]-a[v] for a, v in zip(axes, p)]
            aspect = max(aspect, max(h)/min(h))
            ids = []
            for signs in fem.SIGNS:
                q = tuple(v+int(s > 0) for v, s in zip(p, signs))
                ids.append(nodes.setdefault((pid, q), len(nodes)))
            elements.append(dict(part=pid, nodes=ids, spacing_mm=h))
        connected(cells)
        start = len(elements)-len(cells)
        seen = set()
        require(isinstance(body["faces"], list) and len(body["faces"]) <= 6*len(cells), "Face count")
        for f in body["faces"]:
            require(isinstance(f, list) and len(f) == 3, "Face address")
            e, k, side = [integer(x, "face", 0, m) for x, m in zip(f, (len(cells)-1, 2, 1))]
            require((e, k, side) not in seen, "Repeated face")
            seen.add((e, k, side))
            p = cells[e]
            require(p[k] == (max if side else min)(c[k] for c in cells), "Expected an extreme plane")
            slot = AXES[k]+("+" if side else "-")
            el = elements[start+e]
            ids = [v for v, sign in zip(el["nodes"], fem.SIGNS) if (sign[k] > 0) == bool(side)]
            area = prod(h for j, h in enumerate(el["spacing_mm"]) if j != k)
            exposed[pid+":"+slot].append((ids, area))
            registry[k, p[:k]+p[k+1:]].append((p[k]+side, side, pid, ids, area))
    require(aspect <= 25, "Brick aspect exceeds 25. Adjust pitch and refinement planes")
    for (k, transverse), faces in registry.items():
        faces.sort(key=lambda f: (f[0], -f[1]))
        for a, b in zip(faces, faces[1:]):
            if a[1] != 1 or b[1] != 0 or a[2] == b[2]:
                continue
            distance = axes[k][b[0]]-axes[k][a[0]]
            if distance > gap:
                continue
            if any((transverse[:k]+(v,)+transverse[k:]) in occupied for v in range(a[0], b[0])):
                continue
            key = a[2]+":"+b[2]+":"+AXES[k]
            row = pairs.setdefault(key, dict(parts=[a[2], b[2]], axis=k, gap_mm=distance, nodes=defaultdict(float)))
            for v, w in zip(a[3], b[3]):
                row["nodes"][v, w] += a[4]/4
    for pair in pairs.values():
        pair["area_mm2"] = fsum(pair["nodes"].values())
        pair["nodes"] = [[v, w, area] for (v, w), area in sorted(pair["nodes"].items())]
    xyz = [[a[v] for a, v in zip(axes, q)] for _, q in nodes]
    return dict(nodes_mm=xyz, owners=[key[0] for key in nodes], elements=elements, interfaces=pairs,
                face_areas_mm2={k: fsum(a for _, a in rows) for k, rows in exposed.items()},
                max_aspect=aspect, production_release="NONE"), exposed


def springs(model, declarations):
    exact(declarations, model["interfaces"], "one decision per interface")
    result = []
    for key, face in model["interfaces"].items():
        row = declarations[key]
        require(isinstance(row, dict), "Expected contact declaration")
        method = row.get("method")
        require(method in ("FREE", "CONTACT", "BOND", "SCREW", "DOWEL"), "Interface method")
        if method == "FREE":
            exact(row, ("method",))
            continue
        bearing = method == "CONTACT"
        point = method in ("SCREW", "DOWEL")
        require(bearing or face["gap_mm"] == 0, "Bilateral links require coincident planes")
        fields = ("method", "normal_stiffness", "tangential_stiffness", "normal_limit", "shear_limit")
        exact(row, fields+(("friction", "max_penetration_mm") if bearing else ("points_mm",) if point else ()))
        kn, kt, normal, shear = [finite(row[k], k, 1e-10, 1e12) for k in fields[1:]]
        mu = finite(row["friction"], "friction", 0, 10) if bearing else None
        allowance = finite(row["max_penetration_mm"], "penetration", 0, 100) if bearing else None
        pairs = face["nodes"]
        if point:
            pts = row["points_mm"]
            require(isinstance(pts, list) and 1 <= len(pts) <= 32, "Connector count")
            chosen = {}
            for p in pts:
                pos = vector(p, 3, "connector coordinates", -200000, 200000)
                hits = [(i, j) for i, j, _ in pairs if dist(pos, model["nodes_mm"][i]) <= 1e-7]
                require(len(hits) == 1 and hits[0] not in chosen, "Need unique connector nodes on the interface")
                chosen[hits[0]] = 1
            pairs = [(i, j, 1.) for i, j in chosen]
        for a, b, area in pairs:
            result.append(dict(id=key, method=method, a=a, b=b, axis=face["axis"], gap=face["gap_mm"],
                               kn=area*kn, kt=area*kt, mu=mu, penetration=allowance,
                               normal=area*normal, shear=area*shear))
    return result


def ordering(model, links):
    """Choose a short band from graph traversal and coordinate sweeps."""
    nodes = model["nodes_mm"]
    adj = [set() for _ in nodes]
    for e in model["elements"]:
        for i in e["nodes"]:
            adj[i].update(e["nodes"])
    for link in links:
        a, b = link["a"], link["b"]
        adj[a].add(b)
        adj[b].add(a)
    def degree(i):
        return len(adj[i]), i
    remaining = set(range(len(nodes)))
    order = []
    while remaining:
        v = min(remaining, key=degree)
        remaining.remove(v)
        queue = deque([v])
        while queue:
            i = queue.popleft()
            order.append(i)
            for j in sorted(adj[i] & remaining, key=degree):
                remaining.remove(j)
                queue.append(j)
    def band(indices):
        r = {i: j for j, i in enumerate(indices)}
        return 3*(1+max(r[i]-r[j] for i, row in enumerate(adj) for j in row)), r
    options = [band(order)]
    for k in range(3):
        options.append(band(sorted(order, key=lambda i: nodes[i][k:]+nodes[i][:k])))
    width, mapping = min(options, key=lambda t: t[0])
    require(3*len(nodes)*width**2 <= 85000000, "Band work limit. Reduce mesh dimensions")
    return width, mapping


def operators(h, material):
    E, nu = material["elastic_modulus_MPa"], material["poisson_ratio"]
    lam, mu = E*nu/((1+nu)*(1-2*nu)), E/(2*(1+nu))
    points = list(fem.quadrature(h))
    return fem.element(points, lam, mu, prod(h)/8, 0.)[0], points, lam, mu


def thermal_strain(model, materials):
    """Interpolate a supplied through-body temperature profile in the reference configuration."""
    strain = [0.]*len(model["owners"])
    for pid, row in materials.items():
        if "thermal" not in row:
            continue
        profile = exact(row["thermal"], ("axis", "low_face_C", "high_face_C", "reference_C", "expansion_per_K"))
        require(profile["axis"] in tuple(AXES), "Expected temperature axis")
        k = AXES.index(profile["axis"])
        low, high, ref = [finite(profile[key], "temperature", -273.15, 5000)
                          for key in ("low_face_C", "high_face_C", "reference_C")]
        alpha = finite(profile["expansion_per_K"], "thermal expansion", -0.01, 0.01)
        require(max(abs(low-ref), abs(high-ref))*abs(alpha) <= 0.02, "Excessive free thermal strain")
        positions = {i: model["nodes_mm"][i][k] for i, owner in enumerate(model["owners"]) if owner == pid}
        start, end = min(positions.values()), max(positions.values())
        for i, x in positions.items():
            strain[i] = alpha*(low-ref+(high-low)*(x-start)/(end-start))
    return strain


def assemble(model, exposed, data, links):
    width, index = ordering(model, links)
    K = [[0.]*width for _ in range(3*len(index))]
    rhs, fixed, cache = [0.]*len(K), {}, {}
    gravity = finite(data["gravity_m_s2"], "gravity", 0, 100)
    materials = exact(data["materials"], set(model["owners"]), "one material per solid")
    for row in materials.values():
        require(isinstance(row, dict), "Expected a material")
        fields = ("elastic_modulus_MPa", "poisson_ratio", "density_kg_m3", "max_von_mises_MPa")
        exact(row, fields+(("thermal",) if "thermal" in row else ()))
        finite(row["elastic_modulus_MPa"], "modulus", 0.01, 1e7)
        finite(row["poisson_ratio"], "Poisson ratio", -0.8, 0.45)
        finite(row["density_kg_m3"], "density", 1e-5, 1e5)
        finite(row["max_von_mises_MPa"], "allowable", 1e-8, 1e7)
    strain = thermal_strain(model, materials)
    for el in model["elements"]:
        pid, h = el["part"], tuple(el["spacing_mm"])
        mat = materials[pid]
        if (pid, h) not in cache:
            cache[pid, h] = operators(h, mat)
        ke, points, lam, mu = cache[pid, h]
        if "thermal" in mat:
            fem.thermal_load(rhs, [index[i] for i in el["nodes"]], [strain[i] for i in el["nodes"]],
                             points, (3*lam+2*mu)*prod(h)/8)
        dofs = [3*index[i]+j for i in el["nodes"] for j in range(3)]
        for i, a in enumerate(dofs):
            if i%3 == 2:
                rhs[a] -= prod(h)*mat["density_kg_m3"]*gravity/8e9
            for j, b in enumerate(dofs[:i+1]):
                K[max(a, b)][abs(a-b)] += ke[i][j]
    apply_faces(model, exposed, data, index, rhs, fixed)
    require(fixed, "Declare at least one support")
    return K, rhs, fixed, index, cache


def apply_faces(model, exposed, data, index, rhs, fixed):
    for name in ("prescribed_mm", "forces_N"):
        rows = data[name]
        require(isinstance(rows, dict) and rows.keys() <= exposed.keys(), "Unknown boundary face")
        for face, value in rows.items():
            v = vector(value, 3, name, -1e8, 1e8)
            area = model["face_areas_mm2"][face]
            for ids, weight in exposed[face]:
                for i, j in product(ids, range(3)):
                    dof = 3*index[i]+j
                    if name == "prescribed_mm":
                        require(fixed.setdefault(dof, v[j]) == v[j], "Conflicting prescribed displacement")
                    else:
                        rhs[dof] += v[j]*weight/(4*area)


def constitutive(link, displacement):
    a, b, k = link["a"], link["b"], link["axis"]
    d = [v-u for u, v in zip(displacement[a], displacement[b])]
    gap = link["gap"]+d[k]
    kn, kt, state = link["kn"], link["kt"], "BILATERAL"
    slip = hypot(*(d[i] for i in range(3) if i != k))
    if link["mu"] is not None:
        if gap >= 0:
            kn = kt = 0.
            state = "OPEN"
        else:
            limit = -kn*gap*link["mu"]
            if kt*slip > limit:
                kt = limit/slip
                state = "SLIP"
            else:
                state = "STICK"
    force = [kn*gap if i == k else kt*v for i, v in enumerate(d)]
    return (kn, kt), force, state, gap, slip


def apply_links(matrix, loads, index, links, tangent):
    for link, (kn, kt) in zip(links, tangent):
        for j in range(3):
            a, b = (3*index[link[p]]+j for p in ("a", "b"))
            stiffness = kn if j == link["axis"] else kt
            matrix[a][0] += stiffness
            matrix[b][0] += stiffness
            matrix[max(a, b)][abs(a-b)] -= stiffness
            if j == link["axis"]:
                loads[a] += kn*link["gap"]
                loads[b] -= kn*link["gap"]


def iterate(K, rhs, fixed, index, links):
    # Start closed. Every iterate is checked against the actual unilateral and friction laws.
    tangent = [(link["kn"], link["kt"] if link["mu"] != 0 else 0.) for link in links]
    budget = min(40, 350000000//(len(K)*len(K[0])**2))
    for step in range(1, budget+1):
        matrix, loads = [row[:] for row in K], rhs[:]
        apply_links(matrix, loads, index, links, tangent)
        try:
            u, residual, error = fem.linear(matrix, loads, fixed)
        except ValueError:
            return dict(status="INCOMPLETE", reason="UNRESTRAINED_OR_ILL_CONDITIONED", iterations=step)
        disp = [u[3*index[i]:3*index[i]+3] for i in range(len(index))]
        updates = [constitutive(link, disp) for link in links]
        scale = max(1., max(map(abs, rhs)), max(abs(residual[i]) for i in fixed))
        mismatch = 0.
        changed = False
        for link, old, (new, force, state, gap, slip) in zip(links, tangent, updates):
            changed |= (old[0] == 0) != (new[0] == 0)
            mismatch = max(mismatch, abs((new[0]-old[0])*gap), abs((new[1]-old[1])*slip))
        if not changed and error+mismatch <= 1e-8*scale:
            return disp, updates, step, error, mismatch
        tangent = [row[0] for row in updates]
    return dict(status="INCOMPLETE", reason="CONTACT_ITERATION_LIMIT", iterations=budget)


def recover(model, data, cache, disp):
    strain = thermal_strain(model, data["materials"])
    parts = {k: dict(max_von_mises_MPa=0., max_displacement_mm=0., max_abs_strain=0.) for k in data["materials"]}
    peaks = []
    for i, el in enumerate(model["elements"]):
        pid, ids = el["part"], el["nodes"]
        _, points, lam, mu = cache[pid, tuple(el["spacing_mm"])]
        r = fem.recover([ids], points, disp, strain, lam, mu, 1.)
        peak = r["max_von_mises_MPa"]
        peaks.append(peak)
        p = parts[pid]
        if peak >= p["max_von_mises_MPa"]:
            p.update(max_von_mises_MPa=peak, critical_element=i, stress_MPa=r["stress_at_peak_MPa"][0])
        p["max_abs_strain"] = max(p["max_abs_strain"], r["max_abs_strain_component"])
        p["max_displacement_mm"] = max(p["max_displacement_mm"], *(dist(disp[j], fem.ZERO) for j in ids))
        p["stress_status"] = "FAIL" if p["max_von_mises_MPa"] > data["materials"][pid]["max_von_mises_MPa"] else "PASS"
    return parts, peaks


def balances(model, K, rhs, fixed, index, disp, links, updates):
    # Independent residual with the actual capped contact forces, including at prescribed nodes.
    external = rhs[:]
    for link, (_, force, *_) in zip(links, updates):
        for j in range(3):
            external[3*index[link["a"]]+j] += force[j]
            external[3*index[link["b"]]+j] -= force[j]
    u = [0.]*len(rhs)
    for i, v in enumerate(disp):
        u[3*index[i]:3*index[i]+3] = v
    width = len(K[0])
    residual = [fsum(K[max(i, j)][abs(i-j)]*u[j] for j in range(max(0, i-width+1), min(len(K), i+width)))
                - external[i] for i in range(len(K))]
    reactions = [[i, residual[3*index[i]:3*index[i]+3]] for i in range(len(index)) if 3*index[i] in fixed]
    for i in fixed:
        external[i] += residual[i]
    origin = model["nodes_mm"][0]
    size = max(dist(p, origin) for p in model["nodes_mm"])
    scale = max(1., max(map(abs, rhs)), max(abs(residual[i]) for i in fixed))
    free = max((abs(v) for i, v in enumerate(residual) if i not in fixed), default=0.)
    rows = {}
    for pid in sorted(set(model["owners"])):
        ids = [i for i, key in enumerate(model["owners"]) if key == pid]
        force = [fsum(external[3*index[i]+j] for i in ids) for j in range(3)]
        moment = []
        for k in range(3):
            a, b = (k+1)%3, (k+2)%3
            moment.append(fsum((model["nodes_mm"][i][a]-origin[a])*external[3*index[i]+b]
                               -(model["nodes_mm"][i][b]-origin[b])*external[3*index[i]+a] for i in ids))
        rows[pid] = dict(force_N=force, moment_N_mm=moment, passed=max(map(abs, force)) <= scale*1e-6
                         and max(map(abs, moment)) <= scale*size*1e-6)
    return dict(reactions_N=reactions, free_residual_N=free, parts=rows,
                passed=free <= scale*1e-7 and all(r["passed"] for r in rows.values()))


def solve(axes_mm, bodies, max_gap_mm, scenario):
    model, exposed = topology(axes_mm, bodies, max_gap_mm)
    if scenario is None:
        return model
    exact(scenario, ("materials", "gravity_m_s2", "interfaces", "forces_N", "prescribed_mm", "max_displacement_mm"))
    limit = finite(scenario["max_displacement_mm"], "displacement limit", 1e-10, 1e5)
    links = springs(model, scenario["interfaces"])
    K, rhs, fixed, index, cache = assemble(model, exposed, scenario, links)
    trial = iterate(K, rhs, fixed, index, links)
    if isinstance(trial, dict):
        return dict(trial, production_release="NONE")
    disp, updates, steps, error, mismatch = trial
    parts, peaks = recover(model, scenario, cache, disp)
    balance = balances(model, K, rhs, fixed, index, disp, links, updates)
    fail, unresolved, interfaces = [], [], {}
    if not balance["passed"]:
        unresolved.append("EQUILIBRIUM")
    for key, p in parts.items():
        if p["stress_status"] == "FAIL":
            fail.append(key+":STRESS")
        if p["max_displacement_mm"] > limit:
            fail.append(key+":DISPLACEMENT")
        if p["max_abs_strain"] > 0.02:
            unresolved.append(key+":LARGE_STRAIN")
    for link, (_, force, state, gap, slip) in zip(links, updates):
        key = link["id"]
        k = link["axis"]
        group = interfaces.setdefault(key, dict(method=link["method"], points=[], force_on_first_N=[0.]*3))
        group["force_on_first_N"] = [a+b for a, b in zip(group["force_on_first_N"], force)]
        shear = hypot(*(force[j] for j in range(3) if j != k))
        ratio = abs(force[k])/link["normal"]+shear/link["shear"]
        if ratio > 1:
            fail.append(key+":CAPACITY")
        if link["mu"] is not None:
            if -gap > link["penetration"]:
                fail.append(key+":PENETRATION")
            if state == "SLIP":
                unresolved.append(key+":SLIP")
            if shear > 1e-8*max(1., abs(force[k])) and link["gap"]:
                unresolved.append(key+":SHEAR_ACROSS_INITIAL_GAP")
        group["points"].append(dict(nodes=[link["a"], link["b"]], state=state, force_on_first_N=force,
                                    separation_mm=gap, tangential_motion_mm=slip, utilization=ratio))
    for key, face in model["interfaces"].items():
        method = scenario["interfaces"][key]["method"]
        if method in ("FREE", "SCREW", "DOWEL"):
            k = face["axis"]
            if any(face["gap_mm"]+disp[b][k]-disp[a][k] < -1e-8 for a, b, _ in face["nodes"]):
                if method == "FREE":
                    fail.append(key+":FREE_OVERLAP")
                else:
                    unresolved.append(key+":BEARING_NOT_MODELED")
    return dict(status="FAIL" if fail else "INCOMPLETE" if unresolved else "PASS", failures=sorted(set(fail)),
                unresolved=sorted(set(unresolved)), displacement_mm=disp, elements_von_mises_MPa=peaks, parts=parts,
                balance=balance, interfaces=interfaces, iterations=steps, linear_residual_N=error,
                contact_residual_N=mismatch, production_release="NONE")
