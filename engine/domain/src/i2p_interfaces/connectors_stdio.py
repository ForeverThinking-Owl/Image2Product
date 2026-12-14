"""Private, bounded connector protocol. Not an arbitrary filesystem or shell API."""
import subprocess
from i2p_connectors import registry, service, project_environment
from i2p_transport.json_stdio import serve

PROTOCOL = "i2p-python-connectors/1.0"
OPERATIONS = {"capabilities": registry.capabilities, "connection_lock": registry.connection_lock,
              "providers": service.providers, "describe": service.describe, "probe": service.probe,
              "structure_verify": service.structure_verify,
              "design_knowledge": service.design_knowledge,
              "design_prepare": service.design_prepare,
              "design_remember": service.design_remember,
              "design_reuse": service.design_reuse,
              "design_structures": service.design_structures,
              "design_search": service.design_search,
              "design_select": service.design_select,
              "supply_catalog": service.supply_catalog,
              "supply_select": service.supply_select,
              "supply_bom": service.supply_bom,
              "process_catalog": service.process_catalog,
              "process_plan": service.process_plan,
              "process_check": service.process_check,
              "assembly_model": service.assembly_model,
              "assembly_design": service.assembly_design,
              "assembly_check": service.assembly_check,
              "mechanics_model": service.mechanics_model,
              "mechanics_check": service.mechanics_check,
              "mechanics_feedback": service.mechanics_feedback,
              "simulation_model": service.simulation_model,
              "simulation_solve": service.simulation_solve,
              "simulation_optimize": service.simulation_optimize,
              "contact_mesh": service.contact_mesh,
              "contact_solve": service.contact_solve,
              "contact_refine": service.contact_refine,
              "dynamics_modes": service.dynamics_modes,
              "dynamics_response": service.dynamics_response,
              "dynamics_compare": service.dynamics_compare,
              "verification_plan": service.verification_plan,
              "verification_refine": service.verification_refine,
              "verification_assess": service.verification_assess,
              "engineering_plan": service.engineering_plan,
              "engineering_search": service.engineering_search,
              "engineering_select": service.engineering_select,
              "industry_plan": service.industry_plan,
              "design_requirements": service.design_requirements,
              "design_strategy": service.design_strategy,
              "design_compare": service.design_compare,
              "design_feedback": service.design_feedback,
              "design_optimize": service.design_optimize,
              "design_plan": service.design_plan,
              "structure_workflow": service.structure_workflow,
              "structure_preflight": service.structure_preflight,
              "structure_package": service.structure_package,
              "structure_process": service.structure_process,
              "topology_cad": service.topology_cad,
              "surface_cad": service.surface_cad,
              "project_environment": project_environment.inspect,
              "component_probe": service.component_probe,
              "component_cad": service.component_cad,
              "structure_cad": service.structure_cad, "execute_mesh": service.execute_mesh, "execute_model": service.execute_model,
              "validate_external_step": service.validate_external_step,
              "verify_rotating_shelf": service.verify_rotating_shelf,
              "verify_machined_step": service.verify_machined_step}


def dispatch(request):
    if not isinstance(request, dict) or set(request) != {"protocol", "operation", "arguments"} or request["protocol"] != PROTOCOL:
        raise ValueError("invalid connector request")
    operation, args = request["operation"], request["arguments"]
    if not isinstance(operation, str) or operation not in OPERATIONS or not isinstance(args, dict):
        raise ValueError("unknown connector operation")
    try:
        return OPERATIONS[operation](**args)
    except subprocess.TimeoutExpired:
        raise ValueError("professional software execution timed out") from None


def main():
    serve(PROTOCOL, dispatch, 2 * 1024 * 1024, 4 * 1024 * 1024)
