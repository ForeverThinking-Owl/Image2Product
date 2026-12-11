"""Registry-driven backend selection. No arbitrary expressions or commands."""
import os
from .contracts import exact, finite_tree, require
from .registry import lookup
from .backends import native, standard, scientific
from .knowledge import describe


def algorithms(group=None, knowledge_kind=None):
    result = describe(group, knowledge_kind)
    result["optional_backends"] = scientific.inventory()
    return result


def native_probe():
    file = native.resolve_kernel()
    return {"path": str(file) if file else None}


def native_check(algorithm_id, native_values):
    # The existing CAD parity check is a separate reviewed native consumer.
    require(algorithm_id == "furniture.open_cabinet", "unsupported independent native check")
    file = native.resolve_kernel()
    return native.execute(algorithm_id, native_values, file) if file else None


def execute(algorithm_id, inputs=None, native_values=None, host_fields=None):
    spec = lookup(algorithm_id)
    adapter = spec["input_adapter"]
    if adapter == "host_native":
        # The existing typed host codec validates the structured input and sends
        # a bounded flat numeric stream. Do not send a deep cut tree across JSON
        # twice or silently reduce the original native tree-depth limit.
        require(inputs is None and isinstance(host_fields, list) and
                all(isinstance(key, str) for key in host_fields) and
                sorted(host_fields) == sorted(spec["input_fields"]),
                "reviewed host input fields required")
    else:
        require(host_fields is None, "unexpected host input fields")
        exact(inputs, spec["input_fields"])
        finite_tree(inputs)
    if adapter == "host_compatibility":
        require(native_values is None, "unexpected native values")
        return {"route": "compatibility", "reason": "native port not implemented"}
    if adapter == "python":
        require(native_values is None, "unexpected host native values")
        values = standard.prepare(algorithm_id, inputs)
    else:
        require(isinstance(native_values, list), "reviewed host native adapter required")
        values = native_values
    file = native.resolve_kernel()
    if file is not None:
        result = native.execute(algorithm_id, values, file)
        if adapter == "python":
            result["result"] = standard.decorate(algorithm_id, result["result"], inputs)
        return {"route": "result" if adapter == "python" else "native_transport", **result}
    if spec["backend_policy"] == "native_required" or os.environ.get("I2P_REQUIRE_NATIVE") == "1":
        return {"route": "blocked", "error": "NATIVE_KERNEL_REQUIRED"}
    if spec["fallback_backend"] == "python_stdlib":
        result = standard.decorate(algorithm_id, standard.calculate(algorithm_id, values), inputs)
        return {"route": "result", "result": result,
                "execution_backend": {"kind": "python_stdlib", "reason": "native kernel not installed"}}
    return {"route": "compatibility", "reason": "native kernel not installed"}
