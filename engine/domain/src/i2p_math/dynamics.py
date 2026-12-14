"""Full-basis linear dynamics on restrained, bonded G22 assemblies. Units N, mm and s."""
from cmath import exp
from math import fsum, hypot, log, pi, prod, sin, sqrt

from . import contact_fem as contact, solid_fem as brick
from .contracts import exact, finite, integer, require, vector
from .modal import dot, eigen

ALGORITHM = "engineering.bonded_modal_response"
AXES = "xyz"


def system(axes_mm, bodies, max_gap_mm, scenario):
    model, exposed = contact.topology(axes_mm, bodies, max_gap_mm)
    exact(scenario, ("materials", "gravity_m_s2", "interfaces", "forces_N", "prescribed_mm", "max_displacement_mm"))
    finite(scenario["max_displacement_mm"], "displacement limit", 1e-10, 1e5)
    links = contact.springs(model, scenario["interfaces"])
    require(all(row["method"] == "BOND" for row in scenario["interfaces"].values()),
            "Dynamics requires a single solid or exclusively bonded interfaces")
    K, rhs, fixed, index, cache = contact.assemble(model, exposed, scenario, links)
    require(not any(fixed.values()), "Only stationary zero restraints are supported")
    contact.apply_links(K, rhs, index, links, [(s["kn"], s["kt"]) for s in links])
    ids = [3*index[i]+j for i in range(len(index)) for j in range(3)]
    free = [i for i, k in enumerate(ids) if k not in fixed]
    require(1 <= len(free) <= 384, "Use a grid with 1 to 384 free translation DOFs")
    mass = [0.]*len(index)
    for el in model["elements"]:
        kg = prod(el["spacing_mm"])*scenario["materials"][el["part"]]["density_kg_m3"]/1e9
        for i in el["nodes"]:
            mass[i] += kg/8
    # Convert kg to N s²/mm, then transform K phi = omega² M phi.
    roots = [sqrt(mass[i//3]/1000) for i in free]
    def coefficient(i, j):
        a, b = ids[free[i]], ids[free[j]]
        d = abs(a-b)
        return K[max(a, b)][d]/(roots[i]*roots[j]) if d < len(K[0]) else 0.
    matrix = [[coefficient(i, j) for j in range(len(free))] for i in range(len(free))]
    pairs, residual, orthogonal = eigen(matrix)
    shapes = [[v/r for v, r in zip(q, roots)] for _, q in pairs]
    omega = [sqrt(value) for value, _ in pairs]
    mean = brick.linear(K, rhs, fixed)[0]
    snapshot = [[mean[3*index[i]+j] for j in range(3)] for i in range(len(index))]
    return dict(model=model, exposed=exposed, links=links, thermal=contact.thermal_strain(model, scenario["materials"]), cache=cache, index=index, free=free, ids=ids,
                shapes=shapes, omega=omega, mass=mass, residual=residual, orthogonal=orthogonal, mean=snapshot)


def expand(sys, values):
    result = [[0., 0., 0.] for _ in sys["mass"]]
    for i, v in zip(sys["free"], values):
        result[i//3][i%3] = v
    return result


def spectrum(sys, count):
    omega, free, mass = sys["omega"], sys["free"], sys["mass"]
    require(count <= len(free), "Requested more shapes than free coordinates")
    modes = []
    for j in range(count):
        v = sys["shapes"][j]
        participation = [fsum(x*mass[i//3] for i, x in zip(free, v) if i%3 == k) for k in range(3)]
        peak = max(map(abs, v))
        modes.append(dict(mode=j+1, frequency_Hz=omega[j]/(2*pi), effective_mass_kg=[x*x/1000 for x in participation],
                          relative_xyz=expand(sys, [x/peak for x in v])))
    return dict(modes=modes, total_mass_kg=fsum(mass), free_dofs=len(free), highest_Hz=omega[-1]/(2*pi),
                max_relative_eigen_residual=sys["residual"], max_mass_orthogonality_error=sys["orthogonal"],
                method="LUMPED_MASS_FULL_BASIS", production_release="NONE")


def modal_load(sys, forces):
    load = [0.]*len(sys["ids"])
    contact.apply_faces(sys["model"], sys["exposed"], dict(forces_N=forces, prescribed_mm={}),
                        sys["index"], load, {})
    f = [load[sys["ids"][i]] for i in sys["free"]]
    require(any(f), "No excitation on free coordinates")
    return [dot(v, f) for v in sys["shapes"]]


def harmonic(omega, load, damping, hz):
    w = 2*pi*hz
    return [p/complex(a*a-w*w, 2*damping*a*w) for a, p in zip(omega, load)]


def half_sine(omega, load, damping, duration, t):
    """Convolve the damped impulse response with a finite half sine, then ring down."""
    active = min(t, duration)
    b = pi/duration
    q, acceleration = [], []
    for a, p in zip(omega, load):
        wd = a*sqrt(1-damping*damping)
        pole = complex(-damping*a, wd)
        def integral(w):
            z = (pole-1j*w)*active
            # Avoid subtractive cancellation near the forcing frequency.
            ratio = 1+z*(0.5+z*(1/6+z/24)) if abs(z) < 1e-4 else (exp(z)-1)/z
            return active*exp(pole*(t-active)+1j*w*active)*ratio
        response = (integral(b)-integral(-b))/(2j)
        x = p*response.imag/wd
        v = p*(pole*response).imag/wd
        q.append(x)
        acceleration.append((p*sin(b*t) if t < duration else 0.)-2*damping*a*v-a*a*x)
    return q, acceleration


def amplitude(re, im):
    """Maximum vector norm over a cycle, keeping relative component phases."""
    a, b, c = dot(re, re), dot(im, im), dot(re, im)
    return sqrt(max(0., (a+b+hypot(a-b, 2*c))/2))


def stresses(sys, u, preload=False):
    for el in sys["model"]["elements"]:
        _, points, lam, mu = sys["cache"][el["part"], tuple(el["spacing_mm"])]
        local = [x for i in el["nodes"] for x in u[i]]
        for N, _, bt in points:
            eps = [dot(local, col) for col in zip(*bt)]
            expansion = fsum(n*sys["thermal"][i] for n, i in zip(N, el["nodes"])) if preload else 0.
            yield brick.stress(eps, lam, mu, expansion)


def deviator(s):
    x, y, z, xy, yz, xz = s
    return [(x-y)/sqrt(2), (y-z)/sqrt(2), (z-x)/sqrt(2), sqrt(3)*xy, sqrt(3)*yz, sqrt(3)*xz]


def check_curve(curve):
    exact(curve, ("axis", "mean_range_MPa", "sn"))
    require(curve["axis"] in tuple(AXES), "Expected a signed normal stress axis")
    low, high = vector(curve["mean_range_MPa"], 2, "mean range", -1e9, 1e9)
    require(low <= high, "Reversed mean range")
    raw = curve["sn"]
    require(isinstance(raw, list) and 2 <= len(raw) <= 32, "Supply 2 to 32 S-N points")
    for row in raw:
        vector(row, 2, "amplitude and cycles", 1e-12, 1e16)
        require(row[1] >= 1, "At least one cycle to failure")
    require(all(b[0] > a[0] and b[1] < a[1] for a, b in zip(raw, raw[1:])), "Expected a monotone S-N curve")


def damage(curve, mean, stress, cycles):
    if stress == 0:
        return 0.
    low, high = curve["mean_range_MPa"]
    if low <= mean <= high:
        for (a, n), (b, m) in zip(curve["sn"], curve["sn"][1:]):
            if a <= stress <= b:
                return cycles/(n*(m/n)**(log(stress/a)/log(b/a)))
    return None


def validate(excitation, parts):
    exact(excitation, ("damping_ratio", "forces_N", "spectrum", "pulse", "fatigue", "max_damage",
                       "max_acceleration_m_s2", "min_frequency_Hz"))
    finite(excitation["damping_ratio"], "damping ratio", 1e-5, 0.99)
    finite(excitation["max_damage"], "damage limit", 1e-10, 1)
    finite(excitation["max_acceleration_m_s2"], "acceleration limit", 1e-10, 1e10)
    finite(excitation["min_frequency_Hz"], "frequency limit", 0, 1e8)
    spectrum_rows, pulse = excitation["spectrum"], excitation["pulse"]
    require(isinstance(spectrum_rows, list) and len(spectrum_rows) <= 48 and (spectrum_rows or pulse is not None),
            "Expected harmonics or a pulse")
    previous = 0
    for case in spectrum_rows:
        exact(case, ("frequency_Hz", "cycles"))
        hz = finite(case["frequency_Hz"], "frequency", 1e-6, 1e8)
        require(hz > previous, "Supply increasing unique frequencies")
        previous = hz
        integer(case["cycles"], "cycles", 1, 10**12)
    if pulse is not None:
        exact(pulse, ("duration_s", "end_s", "intervals"))
        length = finite(pulse["duration_s"], "duration", 1e-8, 1000)
        finite(pulse["end_s"], "end time", length, 1000)
        integer(pulse["intervals"], "intervals", 16, 512)
    curves = exact(excitation["fatigue"], parts, "one fatigue decision per part")
    for curve in curves.values():
        if curve is not None:
            check_curve(curve)


def location(model, i):
    cell = model["elements"][i//8]
    corner = model["nodes_mm"][cell["nodes"][0]]
    point = [x+h*(1+sign/sqrt(3))/2 for x, h, sign in zip(corner, cell["spacing_mm"], brick.SIGNS[i%8])]
    return dict(part_id=cell["part"], element=i//8, gauss_point=i%8, point_mm=point)


def interface_bound(links, mean, re, im):
    peak = 0.
    for link in links:
        a, b, k = link["a"], link["b"], link["axis"]
        components = [[v[b][j]-v[a][j] for j in range(3)] for v in (mean, re, im)]
        normal = abs(components[0][k])+hypot(components[1][k], components[2][k])
        planar = [[x for j, x in enumerate(c) if j != k] for c in components]
        shear = hypot(*planar[0])+amplitude(*planar[1:])
        peak = max(peak, normal*link["kn"]/link["normal"]+shear*link["kt"]/link["shear"])
    return peak


def analyze(sys, scenario, ex):
    model, zeta = sys["model"], ex["damping_ratio"]
    forces = modal_load(sys, ex["forces_N"])
    basis = list(zip(*sys["shapes"]))
    def field(q):
        return expand(sys, [dot(row, q) for row in basis])

    mean = sys["mean"]
    initial = list(stresses(sys, mean, preload=True))
    curves = ex["fatigue"]
    accumulated = [0.]*len(initial)
    invalid, failures, concerns = set(), set(), set()
    rows, history = [], []
    pulse = ex["pulse"]
    samples = 2*len(ex["spectrum"])+(int(pulse["intervals"])+2 if pulse else 0)
    require(samples*len(model["elements"]) <= 18000 and samples*len(basis)**2 <= 40000000, "Reduce dynamic work")
    if sys["omega"][0]/(2*pi) < ex["min_frequency_Hz"]:
        failures.add("FIRST_FREQUENCY")
    def screen(peak, acc, bond, stress, periodic):
        if peak > scenario["max_displacement_mm"]:
            (concerns if periodic else failures).add("DISPLACEMENT_ENVELOPE" if periodic else "DISPLACEMENT")
        if acc > ex["max_acceleration_m_s2"]:
            failures.add("ACCELERATION")
        if bond > 1:
            (concerns if periodic else failures).add("BOND_ENVELOPE" if periodic else "BOND_CAPACITY")
        for i, value in enumerate(stress):
            pid = model["elements"][i//8]["part"]
            if value > scenario["materials"][pid]["max_von_mises_MPa"]:
                (concerns if periodic else failures).add(pid+(":STRESS_ENVELOPE" if periodic else ":STRESS"))

    contributions = [[] for _ in initial]
    for case in ex["spectrum"]:
        hz = case["frequency_Hz"]
        q = harmonic(sys["omega"], forces, zeta, hz)
        re, im = field([x.real for x in q]), field([x.imag for x in q])
        disp = [amplitude(a, b) for a, b in zip(re, im)]
        peak = max(disp)
        bound = max(hypot(*x)+v for x, v in zip(mean, disp))
        acc = peak*(2*pi*hz)**2/1000
        stresses_bound = []
        for i, (s0, a, b) in enumerate(zip(initial, stresses(sys, re), stresses(sys, im))):
            pid = model["elements"][i//8]["part"]
            amp = amplitude(deviator(a), deviator(b))
            stresses_bound.append(hypot(*deviator(s0))+amp)
            if amp > scenario["materials"][pid]["max_von_mises_MPa"]:
                failures.add(pid+":ALTERNATING_STRESS")
            curve = curves[pid]
            if curve is None:
                invalid.add(pid)
                continue
            axis = AXES.index(curve["axis"])
            alternating = hypot(a[axis], b[axis])
            d = damage(curve, s0[axis], alternating, case["cycles"])
            contributions[i].append(dict(frequency_Hz=hz, mean_MPa=s0[axis], amplitude_MPa=alternating, damage=d))
            if d is None:
                invalid.add(pid)
            else:
                accumulated[i] += d
        if peak > scenario["max_displacement_mm"]:
            failures.add("ALTERNATING_DISPLACEMENT")
        bond = interface_bound(sys["links"], mean, re, im)
        screen(bound, acc, bond, stresses_bound, True)
        hot = max(range(len(initial)), key=stresses_bound.__getitem__)
        rows.append(dict(case, peak_amplitude_mm=peak, peak_node=disp.index(peak), displacement_bound_mm=bound,
                         acceleration_m_s2=acc, bond_utilization_bound=bond,
                         stress_bound_MPa=stresses_bound[hot], critical=location(model, hot)))
    fatigue = {}
    if rows:
        for pid in curves:
            ids = [i for i in range(len(initial)) if model["elements"][i//8]["part"] == pid]
            worst = max(ids, key=accumulated.__getitem__)
            total = accumulated[worst]
            if total > ex["max_damage"]:
                failures.add(pid+":FATIGUE")
            if pid in invalid:
                concerns.add(pid+":FATIGUE_BASIS")
            fatigue[pid] = dict(status="FAIL" if total > ex["max_damage"] else "INCOMPLETE" if pid in invalid else "PASS",
                                critical=location(model, worst) if contributions[worst] else None,
                                blocks=contributions[worst], known_damage=total if contributions[worst] else None,
                                blocks_to_limit=ex["max_damage"]/total if total and pid not in invalid else None)
    if pulse:
        T, stop, n = pulse["duration_s"], pulse["end_s"], int(pulse["intervals"])
        # Exact modal response at the listed instants. Between-sample peaks are not certified.
        dt = stop/n
        threshold = 1e-9*max(map(abs, forces))
        active = [w for w, f in zip(sys["omega"], forces) if abs(f) >= threshold]
        if dt > min(T/10, 2*pi/max(active)/12):
            concerns.add("PULSE_RESOLUTION")
        zero = [[0., 0., 0.]]*len(mean)
        for t in sorted({stop*i/n for i in range(n+1)} | {T}):
            q, ddq = half_sine(sys["omega"], forces, zeta, T, t)
            u = [[x+y for x, y in zip(a, b)] for a, b in zip(field(q), mean)]
            disp = [hypot(*v) for v in u]
            acc = max(hypot(*v) for v in field(ddq))/1000
            stress = [hypot(*deviator(s)) for s in stresses(sys, u, preload=True)]
            bond = interface_bound(sys["links"], zero, u, zero)
            screen(max(disp), acc, bond, stress, False)
            history.append(dict(time_s=t, displacement_mm=max(disp), peak_node=disp.index(max(disp)),
                                acceleration_m_s2=acc, von_mises_MPa=max(stress), bond_utilization=bond,
                                critical=location(model, stress.index(max(stress)))))
    return dict(status="FAIL" if failures else "INCOMPLETE" if concerns else "PASS", failures=sorted(failures),
                unresolved=sorted(concerns), harmonics=rows, fatigue=fatigue, pulse_history=history,
                max_displacement_mm=max([x["displacement_bound_mm"] for x in rows]+[x["displacement_mm"] for x in history]),
                max_acceleration_m_s2=max(x["acceleration_m_s2"] for x in rows+history))


def solve(axes_mm, bodies, max_gap_mm, scenario, mode_count, excitation):
    count = integer(mode_count, "mode count", 1, 12)
    if excitation is not None:
        require(isinstance(scenario, dict) and isinstance(scenario.get("materials"), dict), "Expected materials")
        validate(excitation, scenario["materials"])
    sys = system(axes_mm, bodies, max_gap_mm, scenario)
    result = spectrum(sys, count)
    if excitation is not None:
        result["response"] = analyze(sys, scenario, excitation)
    return result
