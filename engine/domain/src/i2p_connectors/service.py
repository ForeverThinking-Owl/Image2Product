"""Single live provider registry and typed host-only operations."""
from . import registry
from .contracts import configuration
from .adapters import cadquery_adapter as cadquery, blender_adapter as blender, tripo_adapter as tripo
from .adapters import step_intake, machined_intake

_ADAPTERS = {cadquery.provider_id: ("gateway", cadquery),
             blender.provider_id: ("connector_tools", blender),
             tripo.provider_id: ("connector_tools", tripo)}


def providers():
    # Only revision-bound providers may execute through the public CAD gateway.
    return [registry.gateway_declaration(a.provider_id, a.capability_id)
            for route, a in _ADAPTERS.values() if route == "gateway"]


def adapter(provider_id, route):
    if not isinstance(provider_id, str) or provider_id not in _ADAPTERS:
        return None
    actual, value = _ADAPTERS[provider_id]
    if actual != route:
        return None
    if route == "gateway":
        registry.gateway_declaration(value.provider_id, value.capability_id)
    return value


def describe(provider_id):
    value = adapter(provider_id, "gateway")
    return {"ok": False, "error": "PROVIDER_NOT_IMPLEMENTED", "providers": providers()} if value is None else {
        "ok": True, "provider": registry.gateway_declaration(value.provider_id, value.capability_id)
    }


def probe(provider_id, configuration_values=None, profile_id=None):
    value = adapter(provider_id, "gateway")
    if profile_id is not None:
        if value is not cadquery or profile_id not in ("rotating_corner_shelf", "frameless_open_equal_shelves"):
            raise ValueError("unsupported probe profile")
        if profile_id == "rotating_corner_shelf":
            from .adapters import rotating_shelf_adapter
            return {"ok": True, **rotating_shelf_adapter.probe(configuration(configuration_values))}
    if value is None:
        value = adapter(provider_id, "connector_tools")
        if value is None:
            return describe(provider_id)
        if value is tripo:
            return {"ok": False, "error": "Use i2p_tripo_balance for the credential-aware live account probe."}
        registry.tool_declaration(value.provider_id, "render_views")
    return {"ok": True, **value.probe(configuration(configuration_values))}


def execute(provider_id, capability_id, job_dir, revision_sha256, configuration_values, environment):
    value = adapter(provider_id, "gateway")
    if value is None:
        raise ValueError("PROVIDER_NOT_IMPLEMENTED")
    if capability_id != value.capability_id:
        raise ValueError("provider/capability mismatch")
    return value.execute(job_dir, revision_sha256, configuration(configuration_values), environment)


def structure_cad(directory, inputs, profiles, configuration_values=None):
    from .adapters.structure_cad import generate
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return generate(directory, inputs, profiles, configuration(configuration_values))


def topology_cad(folder, pin, surface_folder, surface_pin, design, directory, configuration_values=None):
    from .adapters.topology_cad import process
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return process(folder, pin, surface_folder, surface_pin, design, directory, configuration(configuration_values))


def surface_cad(folder, pin, options, directory, configuration_values=None):
    from .adapters.surface_cad import process
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return process(folder, pin, options, directory, configuration(configuration_values))


def component_probe(configuration_values=None):
    from .adapters.component_cad import probe
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return probe(configuration(configuration_values))


def component_cad(folder, pin, recipe, directory, configuration_values=None, fabrication=None):
    from .adapters.component_cad import process
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return process(folder, pin, recipe, directory, configuration(configuration_values), fabrication)


def structure_process(folder, receipt_sha256, plan, directory, configuration_values=None):
    from .adapters.structure_process import generate
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return generate(folder, receipt_sha256, plan, directory, configuration(configuration_values))


def structure_verify(folder, receipt_sha256, study_id, study_sha256, scenario, configuration_values=None):
    from .adapters.structure_verification import verify
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return verify(folder, receipt_sha256, study_id, study_sha256, scenario, configuration(configuration_values))


def design_knowledge(request, source, root):
    from .adapters.design_experience import knowledge
    return knowledge(request, source, root)


def design_prepare(request, source):
    from .adapters.design_experience import prepare
    return prepare(request, source)


def design_remember(root, record, receipts):
    from .adapters.design_experience import remember
    return remember(root, record, receipts)


def design_reuse(request, source, root):
    from .adapters.design_experience import reuse
    return reuse(request, source, root)


def design_structures(request, source):
    from .adapters.design_structures import structures
    return structures(request, source)


def design_search(request, source):
    from .adapters.design_structures import search
    return search(request, source)


def design_select(request, source):
    from .adapters.design_structures import select
    return select(request, source)


def assembly_model(request, source, verified=None):
    from .adapters.assembly import model
    return model(request, source, verified)


def assembly_design(request, source, verified=None):
    from .adapters.assembly import design
    return design(request, source, verified)


def assembly_check(request, source, verified=None):
    from .adapters.assembly import check
    return check(request, source, verified)


def mechanics_model(request, source, verified=None):
    from .adapters.mechanics import model
    return model(request, source, verified)


def mechanics_check(request, source, verified=None):
    from .adapters.mechanics import check
    return check(request, source, verified)


def mechanics_feedback(request, source, verified=None):
    from .adapters.mechanics import feedback
    return feedback(request, source, verified)


def simulation_model(request, source, verified=None):
    from .adapters.simulation import model
    return model(request, source, verified)


def simulation_solve(request, source, verified=None):
    from .adapters.simulation import solve
    return solve(request, source, verified)


def simulation_optimize(request, source, verified=None):
    from .adapters.simulation import optimize
    return optimize(request, source, verified)


def contact_mesh(request, configuration, verified_step=None):
    from .adapters.contact import mesh
    return mesh(request, configuration, verified_step)


def contact_solve(request, configuration, verified_step=None):
    from .adapters.contact import solve
    return solve(request, configuration, verified_step)


def contact_refine(request, configuration, verified_step=None):
    from .adapters.contact import refine
    return refine(request, configuration, verified_step)


def dynamics_modes(request, configuration, verified_step=None):
    from .adapters.dynamics import modes
    return modes(request, configuration, verified_step)


def dynamics_response(request, configuration, verified_step=None):
    from .adapters.dynamics import response
    return response(request, configuration, verified_step)


def dynamics_compare(request, configuration, verified_step=None):
    from .adapters.dynamics import compare
    return compare(request, configuration, verified_step)


def verification_plan(request, configuration, verified_step=None):
    from .adapters.verification import plan
    return plan(request, configuration, verified_step)


def verification_refine(request, configuration, verified_step=None):
    from .adapters.verification import refine
    return refine(request, configuration, verified_step)


def verification_assess(request, configuration, verified_step=None):
    from .adapters.verification import assess
    return assess(request, configuration, verified_step)


def engineering_plan(request, configuration, verified_step=None, root=None):
    from .adapters.engineering import plan
    return plan(request, configuration, verified_step, root)


def engineering_search(request, configuration, verified_step=None, root=None):
    from .adapters.engineering import search
    return search(request, configuration, verified_step, root)


def engineering_select(request, configuration, verified_step=None, root=None):
    from .adapters.engineering import select
    return select(request, configuration, verified_step, root)


def process_catalog(request, source):
    from i2p_domain.process_plan import catalog
    return catalog(request, source)


def process_plan(request, source, verified=None):
    from .adapters.process import plan
    return plan(request, source, verified)


def process_check(request, source, verified=None):
    from .adapters.process import check
    return check(request, source, verified)


def supply_catalog(request, source):
    from i2p_domain.supply import catalog
    return catalog(request, source)


def supply_select(request, source):
    from i2p_domain.supply import select
    return select(request, source)


def supply_bom(request, source, verified=None):
    from .adapters.supply import bom
    return bom(request, source, verified)


def industry_plan(request, source):
    from i2p_domain.industry import plan
    return plan(request, source)


def design_requirements(request, source):
    from i2p_domain.design_requirements import requirements
    return requirements(request, source)


def design_strategy(request, source):
    from .adapters.design_decision import strategy
    return strategy(request, source)


def design_compare(request, source):
    from .adapters.design_decision import compare
    return compare(request, source)


def design_feedback(request, source, capture=False):
    from .adapters.design_feedback import feedback
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return feedback(request, source, capture)


def design_optimize(request, source):
    from .adapters.design_optimize import optimize
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return optimize(request, source)


def design_plan(request, source):
    from .adapters.design_plan import compile_plan
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return compile_plan(request, source)


def structure_workflow(request, source, folder, configuration_values=None):
    from .adapters.structure_workflow import workflow
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return workflow(request, source, folder, configuration(configuration_values))


def structure_preflight(folder, receipt_sha256, study_id, study_sha256, package_id, package_sha256, profile, trial):
    from .adapters.structure_preflight_intake import preflight
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return preflight(folder, receipt_sha256, study_id, study_sha256, package_id, package_sha256, profile, trial)


def structure_package(folder, receipt_sha256, study_id, study_sha256, stock, scenario, directory, configuration_values=None):
    from .adapters.structure_delivery import generate
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return generate(folder, receipt_sha256, study_id, study_sha256, stock, scenario, directory, configuration(configuration_values))


def execute_mesh(provider_id, operation, run_root, input_path, input_sha256, output_path,
                 parameters, configuration_values=None):
    value = adapter(provider_id, "connector_tools")
    if value is None:
        raise ValueError("PROVIDER_NOT_IMPLEMENTED")
    declaration = registry.tool_declaration(provider_id, operation)
    if declaration["provider_kind"] != "engineering_software" or value is not blender:
        raise ValueError("PROVIDER_OPERATION_NOT_IMPLEMENTED")
    return value.execute_mesh(operation, run_root, input_path, input_sha256, output_path, parameters,
                              configuration(configuration_values))


def execute_model(provider_id, operation, arguments):
    value = adapter(provider_id, "connector_tools")
    if value is not tripo:
        raise ValueError("PROVIDER_NOT_IMPLEMENTED")
    declaration = registry.tool_declaration(provider_id, operation)
    if declaration["provider_kind"] != "ai_model":
        raise ValueError("PROVIDER_OPERATION_NOT_IMPLEMENTED")
    return value.execute(operation, arguments)


def validate_external_step(root, run_id, job_id, revision_sha256, configuration_values=None):
    return step_intake.validate(root, run_id, job_id, revision_sha256, configuration(configuration_values))


def execute_machined_step(root, run_id, job_id, revision_sha256, configuration_values=None):
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return machined_intake.run(root, run_id, job_id, revision_sha256, configuration(configuration_values))


def verify_machined_step(root, run_id, job_id, revision_sha256, configuration_values=None):
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return machined_intake.run(root, run_id, job_id, revision_sha256, configuration(configuration_values), recheck=True)


def verify_rotating_shelf(root, run_id, job_id, revision_sha256, configuration_values=None):
    from .adapters import rotating_shelf_adapter
    registry.gateway_declaration(cadquery.provider_id, cadquery.capability_id)
    return rotating_shelf_adapter.verify(root, run_id, job_id, revision_sha256, configuration(configuration_values))
