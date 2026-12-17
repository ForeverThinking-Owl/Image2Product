"""Human-readable precision only. Internal arithmetic and revision bytes stay full precision."""
from decimal import Decimal, ROUND_HALF_UP, localcontext
from panel_contract import finite, integer

MAX_DECIMAL_PLACES = 8


def format_number(value, places=MAX_DECIMAL_PLACES):
    value = finite(value, "display value")
    places = integer(places, "display precision", 0, MAX_DECIMAL_PLACES)
    if value == 0:
        return "0"
    negative = value < 0
    with localcontext() as ctx:
        ctx.prec = 400
        raw = Decimal.from_float(abs(value))
        unit = Decimal(1).scaleb(-places)
        fixed = raw.quantize(unit, rounding=ROUND_HALF_UP)
        if abs(value) >= 1e21 or fixed == 0:
            exponent = raw.adjusted()
            mantissa = raw.scaleb(-exponent).quantize(unit, rounding=ROUND_HALF_UP)
            if mantissa >= 10:
                mantissa = mantissa / 10
                exponent += 1
            rendered = _trim(format(mantissa, "f")) + "e" + str(exponent)
        else:
            rendered = _trim(format(fixed, "f"))
    return ("-" if negative else "") + rendered


def _trim(value):
    return value.rstrip("0").rstrip(".") if "." in value else value
