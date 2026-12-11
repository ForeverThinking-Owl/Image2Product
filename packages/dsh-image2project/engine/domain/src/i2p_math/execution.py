"""Python-owned algorithm registry dispatch and reviewed backend selection."""
import os
from .contracts import exact,finite_tree
from .registry import lookup
from .backends import native,standard,scientific
from .knowledge import describe

def algorithms(group=None,knowledge_kind=None):
    result=describe(group,knowledge_kind);result["optional_backends"]=scientific.inventory();return result

def native_probe():
    file=native.resolve_kernel();return {"path":str(file) if file else None}

def native_check(algorithm_id,native_values):
    file=native.resolve_kernel()
    if file is None:return None
    return native.native_check(algorithm_id,native_values,file)

def execute(algorithm_id,inputs):
    spec=lookup(algorithm_id);exact(inputs,spec["input_fields"]);finite_tree(inputs)
    standard.validate_inputs(algorithm_id,inputs)
    file=native.resolve_kernel() if spec["native_operation"] else None
    if file is not None:
        # A present but failed/mismatched binary blocks; never silently downgrade.
        return {"route":"result",**native.execute(algorithm_id,inputs,file)}
    if spec["backend_policy"]=="native_required" or (spec["native_operation"] and os.environ.get("I2P_REQUIRE_NATIVE")=="1"):
        return {"route":"blocked","error":"NATIVE_KERNEL_REQUIRED"}
    result=standard.execute(algorithm_id,inputs)
    return {"route":"result","result":result,"execution_backend":{"kind":"python_stdlib","reason":"native kernel not installed" if spec["native_operation"] else "registered Python implementation"}}


def execute_standard(algorithm_id, inputs):
    """Explicit standard-library verification, not an automatic fallback."""
    spec=lookup(algorithm_id)
    exact(inputs,spec["input_fields"]);finite_tree(inputs)
    if spec["fallback_backend"]!="python_stdlib":
        return {"route":"blocked","error":"NATIVE_KERNEL_REQUIRED"}
    result=standard.execute(algorithm_id,inputs)
    finite_tree(result)
    return {"route":"result","result":result,"execution_backend":{"kind":"python_stdlib","reason":"explicit numerical verification"}}


def validate_stock_pieces(stock,pieces):
    from .manufacturing.guillotine import validate_stock,validate_pieces
    validate_stock(stock);validate_pieces(pieces,stock)
    return {"ok":True}
