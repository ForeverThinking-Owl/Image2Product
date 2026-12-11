"""Fixed JSON operations for the host bridge and installed CLI."""
import json
import sys

from .contracts import require
from .proposals import normalize_proposals, complete_design, design_record
from .sources import normalize_sources, fill_sources, source_record
from .evidence import normalize_annotations
from .feedback import plan_iteration
from .product import build_cabinet_ir

PROTOCOL = "i2p-python-domain/1.0"
MAX_INPUT = 2 * 1024 * 1024
MAX_OUTPUT = 4 * 1024 * 1024

def probe():
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required for the domain core")
    return {"python_version": ".".join(map(str, sys.version_info[:3])), "domain_protocol": PROTOCOL}


OPERATIONS = {
    "probe": probe, "normalize_proposals": normalize_proposals, "complete_design": complete_design,
    "design_record": design_record, "normalize_sources": normalize_sources, "fill_sources": fill_sources,
    "source_record": source_record, "normalize_annotations": normalize_annotations,
    "plan_iteration": plan_iteration, "build_cabinet_ir": build_cabinet_ir
}


def dispatch(request):
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required for the domain core")
    require(isinstance(request, dict) and set(request) == {"protocol", "operation", "arguments"} and
            request["protocol"] == PROTOCOL, "invalid domain request protocol")
    operation, args = request["operation"], request["arguments"]
    require(isinstance(operation, str) and operation in OPERATIONS and isinstance(args, dict), "unknown domain operation")
    return OPERATIONS[operation](**args)


def reject_constant(value):
    raise ValueError("nonfinite JSON value: " + value)


def main():
    try:
        raw = sys.stdin.buffer.read(MAX_INPUT + 1)
        require(len(raw) <= MAX_INPUT, "domain request exceeds size limit")
        result = dispatch(json.loads(raw.decode("utf-8"), parse_constant=reject_constant))
        reply = {"protocol": PROTOCOL, "ok": True, "result": result}
        payload = json.dumps(reply, ensure_ascii=True, allow_nan=False, separators=(",", ":")).encode("ascii")
        require(len(payload) <= MAX_OUTPUT, "domain response exceeds size limit")
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError, UnicodeError, RecursionError) as error:
        payload = json.dumps({"protocol": PROTOCOL, "ok": False, "error": str(error)[:500]},
                             ensure_ascii=True).encode("ascii")
    sys.stdout.buffer.write(payload + b"\n")
