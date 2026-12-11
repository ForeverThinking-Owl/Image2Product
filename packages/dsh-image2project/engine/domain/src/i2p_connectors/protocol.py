"""Fixed bounded connector registry protocol."""
import sys
from i2p_domain.contracts import require
from i2p_transport.json_stdio import serve
from .service import dispatch

PROTOCOL="i2p-python-connectors/1.0"
def route(request):
    require(sys.version_info >= (3,8),"Python 3.8 or newer required")
    require(isinstance(request,dict) and set(request)=={"protocol","operation","arguments"} and request["protocol"]==PROTOCOL,
            "invalid connector request protocol")
    require(isinstance(request["operation"],str) and isinstance(request["arguments"],dict),"invalid connector request")
    return dispatch(request["operation"],request["arguments"])

def main():
    serve(PROTOCOL,route,4*1024*1024,16*1024*1024)
