from library import require

JS_SPACE = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def trim(value):
    return value.strip(JS_SPACE)


def length(value):
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def text(value, label, maximum):
    require(isinstance(value, str) and trim(value) and length(value) <= maximum, "invalid " + label)
    return trim(value)


def _name(value, label, limit=128):
    require(text(value, label, limit) == value and value.isprintable(), "Invalid " + label)
    return value


def _items(value, maximum, label):
    require(isinstance(value, list) and len(value) <= maximum, "Invalid " + label)
    return value
