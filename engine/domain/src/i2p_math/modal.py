"""Bounded real symmetric eigensystems for mass-normalized structural modes."""
from math import copysign, fsum, hypot, isfinite, sqrt

from .contracts import require


def dot(x, y):
    return sum(map(float.__mul__, x, y))


def tridiagonal(matrix):
    """Symmetric rank-two Householder updates. Store reflectors for back transformation."""
    a = [row[:] for row in matrix]
    n = len(a)
    off, reflectors = [], []
    for k in range(n-1):
        m = k+1
        v = a[k][m:]
        if not any(v[1:]):
            off.append(v[0])
            continue
        alpha = -copysign(hypot(*v), v[0])
        off.append(alpha)
        v[0] -= alpha
        norm = hypot(*v)
        v = [x/norm for x in v]
        reflectors.append((m, v))
        w = [2*dot(row[m:], v) for row in a[m:]]
        shift = dot(w, v)
        w = [x-shift*y for x, y in zip(w, v)]
        for i in range(m, n):
            row, x, y = a[i], v[i-m], w[i-m]
            for j in range(i, n):
                row[j] -= x*w[j-m]+y*v[j-m]
                a[j][i] = row[j]
    return [row[i] for i, row in enumerate(a)], off+[0.], reflectors


def eigen(matrix):
    """Implicit shifted QL on a real tridiagonal, followed by residual and orthogonality checks."""
    n = len(matrix)
    require(1 <= n <= 384 and all(len(row) == n for row in matrix), "Expected 1 to 384 free DOFs")
    scale = max(max(map(abs, row)) for row in matrix)
    require(scale > 0 and isfinite(scale), "Invalid stiffness scale")
    a = [[v/scale for v in row] for row in matrix]
    d, e, reflectors = tridiagonal(a)
    vectors = [[float(i == j) for j in range(n)] for i in range(n)]
    for k in range(n):
        for _ in range(80):
            end = k
            while end+1 < n and abs(e[end]) > 2e-16*(abs(d[end])+abs(d[end+1])):
                end += 1
            if end == k:
                break
            q = (d[k+1]-d[k])/(2*e[k])
            g = d[end]-d[k]+e[k]/(q+copysign(hypot(q, 1.), q))
            s = c = 1.
            shift = 0.
            for i in range(end-1, k-1, -1):
                f, b = s*e[i], c*e[i]
                r = hypot(f, g)
                e[i+1] = r
                if r == 0:
                    d[i+1] -= shift
                    e[end] = 0.
                    break
                s, c = f/r, g/r
                g = d[i+1]-shift
                t = (d[i]-g)*s+2*c*b
                shift = s*t
                d[i+1] = g+shift
                g = c*t-b
                left, right = vectors[i], vectors[i+1]
                for j, (x, y) in enumerate(zip(left, right)):
                    left[j], right[j] = c*x-s*y, s*x+c*y
            else:
                d[k] -= shift
                e[k], e[end] = g, 0.
        else:
            raise ValueError("Modal iteration limit")
    pairs = []
    residual = orthogonality = 0.
    for k in sorted(range(n), key=d.__getitem__):
        value, v = d[k], vectors[k]
        require(value > 1e-12 and isfinite(value), "Unrestrained or poorly conditioned system")
        for start, h in reversed(reflectors):
            change = 2*dot(h, v[start:])
            v[start:] = [x-change*y for x, y in zip(v[start:], h)]
        sign = copysign(1., max(v, key=abs))
        v = [sign*x for x in v]
        residual = max(residual, sqrt(fsum((dot(row, v)-value*x)**2 for row, x in zip(a, v)))/value)
        orthogonality = max(orthogonality, abs(dot(v, v)-1),
                            max((abs(dot(v, old)) for _, old in pairs), default=0.))
        pairs.append((value*scale, v))
    require(residual <= 1e-6 and orthogonality <= 1e-8, "Unresolved modal accuracy")
    return pairs, residual, orthogonality
