"""Fixed mathematical protocol; not an agent-supplied code execution interface."""
import sys
from subprocess import TimeoutExpired

from i2p_math.contracts import require
from i2p_math.execution import algorithms, execute, execute_standard, validate_stock_pieces, native_probe, native_check
from i2p_math.precision import format_number
from i2p_transport.json_stdio import serve

PROTOCOL = "i2p-python-math/1.0"
OPERATIONS = {"algorithms": algorithms, "execute": execute, "native_probe": native_probe,
              "native_check": native_check, "format_number": format_number,
              "execute_standard": execute_standard, "validate_stock_pieces": validate_stock_pieces}


def dispatch(request):
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required")
    require(isinstance(request, dict) and set(request) == {"protocol", "operation", "arguments"} and
            request["protocol"] == PROTOCOL, "invalid math request protocol")
    operation, args = request["operation"], request["arguments"]
    require(isinstance(operation, str) and operation in OPERATIONS and isinstance(args, dict), "unknown math operation")
    try:
        return OPERATIONS[operation](**args)
    except (TimeoutExpired, ArithmeticError) as error:
        raise ValueError("mathematical execution blocked: " + type(error).__name__) from None


def main():
    serve(PROTOCOL, dispatch, 16 * 1024 * 1024, 48 * 1024 * 1024)
