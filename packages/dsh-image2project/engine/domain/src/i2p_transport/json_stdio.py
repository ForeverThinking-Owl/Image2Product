"""Bounded one-request JSON stdio transport; no subprocess or filesystem access."""
import json
import sys


def reject_constant(value):
    raise ValueError("nonfinite JSON value: " + value)


def serve(protocol, dispatch, max_input, max_output):
    try:
        raw = sys.stdin.buffer.read(max_input + 1)
        if len(raw) > max_input:
            raise ValueError("request exceeds size limit")
        result = dispatch(json.loads(raw.decode("utf-8"), parse_constant=reject_constant))
        reply = {"protocol": protocol, "ok": True, "result": result}
        data = json.dumps(reply, ensure_ascii=True, allow_nan=False, separators=(",", ":")).encode("ascii")
        if len(data) > max_output:
            raise ValueError("response exceeds size limit")
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError, UnicodeError,
            RecursionError, OSError) as error:
        data = json.dumps({"protocol": protocol, "ok": False, "error": str(error)[:500]},
                          ensure_ascii=True).encode("ascii")
    sys.stdout.buffer.write(data + b"\n")
