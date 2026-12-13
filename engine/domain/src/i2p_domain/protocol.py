"""Fixed JSON operations for the host bridge and installed CLI."""
import sys
from i2p_transport.json_stdio import serve

from .contracts import require
from .structure import structure_draft
from .discovery import host_capabilities, recognition_guide, product_analysis
from .proposals import normalize_proposals, complete_design, design_record
from .sources import normalize_sources, fill_sources, source_record
from .evidence import normalize_annotations
from .feedback import plan_iteration
from .product import build_cabinet_ir
from .rotating_shelf import build_rotating_shelf_ir, rotating_shelf_inputs, rotating_shelf_reference
from .joinery import build_joinery_model
from .fit import build_fit_model
from .gdt import build_gdt_model
from .surface_inspection import build_surface_model
from .bore_inspection import build_bore_model

PROTOCOL = "i2p-python-domain/1.0"
MAX_INPUT = 2 * 1024 * 1024
MAX_OUTPUT = 4 * 1024 * 1024

def probe():
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required for the domain core")
    return {"python_version": ".".join(map(str, sys.version_info[:3])), "domain_protocol": PROTOCOL}


OPERATIONS = {
    "host_capabilities": host_capabilities,
    "recognition_guide": recognition_guide,
    "product_analysis": product_analysis,
    "structure_draft": structure_draft,
    "probe": probe, "normalize_proposals": normalize_proposals, "complete_design": complete_design,
    "design_record": design_record, "normalize_sources": normalize_sources, "fill_sources": fill_sources,
    "source_record": source_record, "normalize_annotations": normalize_annotations,
    "plan_iteration": plan_iteration, "build_cabinet_ir": build_cabinet_ir,
    "rotating_shelf_reference": rotating_shelf_reference, "rotating_shelf_inputs": rotating_shelf_inputs,
    "build_rotating_shelf_ir": build_rotating_shelf_ir,
    "build_joinery_model": build_joinery_model, "build_fit_model": build_fit_model, "build_gdt_model": build_gdt_model, "build_surface_model": build_surface_model, "build_bore_model": build_bore_model
}


def dispatch(request):
    require(sys.version_info >= (3, 8), "Python 3.8 or newer required for the domain core")
    require(isinstance(request, dict) and set(request) == {"protocol", "operation", "arguments"} and
            request["protocol"] == PROTOCOL, "invalid domain request protocol")
    operation, args = request["operation"], request["arguments"]
    require(isinstance(operation, str) and operation in OPERATIONS and isinstance(args, dict), "unknown domain operation")
    return OPERATIONS[operation](**args)


def main():
    serve(PROTOCOL, dispatch, MAX_INPUT, MAX_OUTPUT)
