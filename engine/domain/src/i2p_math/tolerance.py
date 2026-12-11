"""Exact decimal worst-case bounds for independent linear dimensional terms."""
import re
from decimal import Decimal, localcontext
from .contracts import exact, require

PATTERN = re.compile(r'-?[0-9]{1,12}(?:\.[0-9]{1,24})?')
ALGORITHM = 'engineering.worst_case_linear_chain'


def mm(value):
    require(isinstance(value, str) and PATTERN.fullmatch(value), 'bounded decimal millimetre string required')
    n = Decimal(value)
    require(abs(n) <= Decimal('1000000000'), 'dimension outside linear chain range')
    return n


def decimal_text(value):
    if not value:
        return '0'
    s = format(value, 'f')
    return s.rstrip('0').rstrip('.') if '.' in s else s


def linear_chain(inputs):
    exact(inputs, ('terms',))
    terms = inputs['terms']
    require(isinstance(terms, list) and 1 <= len(terms) <= 128, 'linear chain requires 1..128 independent terms')
    with localcontext() as ctx:
        ctx.prec = 64
        lower = upper = Decimal(0)
        for term in terms:
            exact(term, ('lower_mm', 'upper_mm', 'coefficient'), 'linear term')
            lo, hi = mm(term['lower_mm']), mm(term['upper_mm'])
            k = term['coefficient']
            require(lo <= hi and type(k) is int and 0 < abs(k) <= 100, 'invalid linear term interval/coefficient')
            a,b = lo*k, hi*k
            lower += min(a,b); upper += max(a,b)
        return {'lower_mm': decimal_text(lower), 'upper_mm': decimal_text(upper),
                'method': 'EXACT_DECIMAL_WORST_CASE_LINEAR', 'units': 'mm', 'production_release': 'NONE'}
