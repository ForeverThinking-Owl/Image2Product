"""Host-only fixed revision operations. No general filesystem RPC."""
import sys

from i2p_domain.contracts import require
from i2p_domain import external_artifacts, quality_control
from i2p_storage.revisions import FileRevisionRepository
from i2p_application.revisions import RevisionService
from i2p_transport.json_stdio import serve

PROTOCOL = "i2p-python-application/1.0"
MAX_INPUT = 8 * 1024 * 1024
MAX_OUTPUT = 16 * 1024 * 1024

OPERATIONS = {"revision_head": "head", "revision_read": "revision", "revision_review": "review",
              "revision_history": "history"}


def dispatch(request):
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required")
    require(isinstance(request, dict) and set(request) == {"protocol", "operation", "arguments"} and
            request["protocol"] == PROTOCOL, "invalid application request protocol")
    operation, args = request["operation"], request["arguments"]
    require(isinstance(operation, str) and isinstance(args, dict), "invalid application operation")
    if operation in ("project_start", "project_continue", "project_publish"):
        from i2p_application.projects import dispatch as project
        from i2p_storage.projects import Projects
        return project(Projects, operation, **args)
    if operation == "probe":
        require(not args, "unexpected probe arguments")
        return {"application_protocol": PROTOCOL}
    if operation == "external_intake_describe":
        if set(args) == {"provider_id"}:
            return external_artifacts.describe_provider(args["provider_id"])
        require(set(args) <= {"artifact_type"}, "unexpected intake description arguments")
        return external_artifacts.describe(**args)
    if operation == "quality_snapshot":
        return quality_control.snapshot(**args)
    if operation == "quality_case_replay":
        return quality_control.replay(**args)
    require(operation in OPERATIONS or operation == "external_intake_validate", "unknown application operation")
    # The trusted host supplies the configured project root, never a tool argument.
    args = dict(args)
    root, run_id = args.pop("root"), args.pop("run_id")
    service = RevisionService(FileRevisionRepository(root, run_id), run_id)
    if operation == "external_intake_validate":
        revision = args.pop("revision_sha256")
        doc = service.revision(revision)
        # Current revision/source and review are enforced by the host job boundary.
        # Historical receipt checks may also validate a previously reviewed revision.
        return external_artifacts.validate(revision, doc["product_ir"], **args)
    return getattr(service, OPERATIONS[operation])(**args)


def main():
    serve(PROTOCOL, dispatch, MAX_INPUT, MAX_OUTPUT)
