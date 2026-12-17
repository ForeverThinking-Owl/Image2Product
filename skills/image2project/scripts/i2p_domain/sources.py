import calendar
import re
from urllib.parse import unquote, urlsplit
from .contracts import require, text

def source_url(value):
    value = text(value, "source URL", 2000)
    # Keep original spelling; the host additionally uses its historic WHATWG parser.
    match = re.match(r"^(https?):(.*)$", value, re.IGNORECASE | re.DOTALL)
    require(match is not None, "public HTTP(S) source URL required")
    rest = match.group(2).replace("\\", "/").replace("\r", "").replace("\n", "").replace("\t", "")
    try:
        parsed = urlsplit(match.group(1).lower() + "://" + rest.lstrip("/"))
        host = unquote(parsed.hostname or "").lower()
        port = parsed.port
        require(bool(host) and host != "localhost" and not parsed.username and not parsed.password
                and (port is None or 0 <= port <= 65535), "public HTTP(S) source URL required")
    except (ValueError, UnicodeError):
        raise ValueError("public HTTP(S) source URL required") from None
    return value


def source_date(value):
    value = text(value, "access date", 10)
    require(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) is not None, "invalid access date")
    year, month, day = map(int, value.split("-"))
    require(1 <= month <= 12 and 1 <= day <= calendar.monthrange(year, month)[1], "invalid access date")
    return value
