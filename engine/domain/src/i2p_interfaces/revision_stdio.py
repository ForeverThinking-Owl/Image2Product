"""Host-only fixed revision operations. No general filesystem RPC."""
import sys

from i2p_domain.contracts import require
from i2p_storage.revisions import FileRevisionRepository
from i2p_application.revisions import RevisionService
from i2p_transport.json_stdio import serve

PROTOCOL = "i2p-python-application/1.0"
MAX_INPUT = 8 * 1024 * 1024
MAX_OUTPUT = 16 * 1024 * 1024

OPERATIONS = {"revision_head": "head", "revision_read": "revision", "revision_review": "review",
              "revision_history": "history", "revision_commit": "commit"}


def dispatch(request):
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required")
    require(isinstance(request, dict) and set(request) == {"protocol", "operation", "arguments"} and
            request["protocol"] == PROTOCOL, "invalid application request protocol")
    operation, args = request["operation"], request["arguments"]
    require(isinstance(operation, str) and isinstance(args, dict), "invalid application operation")
    if operation == "probe":
        require(not args, "unexpected probe arguments")
        return {"application_protocol": PROTOCOL}
    require(operation in OPERATIONS, "unknown application operation")
    # The trusted host supplies the configured project root, never a tool argument.
    args = dict(args)
    root, run_id = args.pop("root"), args.pop("run_id")
    service = RevisionService(FileRevisionRepository(root, run_id), run_id)
    return getattr(service, OPERATIONS[operation])(**args)


def main():
    serve(PROTOCOL, dispatch, MAX_INPUT, MAX_OUTPUT)
