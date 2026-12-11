"""Unified connector discovery and execution-route validation."""
from .registry import lock,providers,capability_catalog,validate_execution
from .adapters.cadquery import probe as probe_cadquery
from .adapters.tripo import probe as probe_tripo

def dispatch(operation,arguments):
    if operation=="lock":
        return lock()
    if operation=="providers":
        return {"ok":True,"providers":providers(arguments.get("provider_kind"))}
    if operation=="capabilities":
        return capability_catalog(arguments.get("capability"),arguments.get("group"),arguments.get("binding"),
                                   arguments.get("provider_kind"),arguments.get("details") is True)
    if operation=="validate_execution":
        return validate_execution(arguments.get("provider_id"),arguments.get("capability_id"),
                                   arguments.get("provider_kind"),arguments.get("execution_route"))
    if operation=="probe":
        provider_id=arguments.get("provider_id")
        if provider_id=="cadquery.assembly":
            return {"provider_id":provider_id,**probe_cadquery(arguments.get("configuration"))}
        if provider_id=="tripo":
            return {"provider_id":provider_id,**probe_tripo(arguments.get("configuration"))}
        item=next((p for p in providers() if p["id"]==provider_id),None)
        if item is None:raise ValueError("unknown connector")
        return {"provider_id":provider_id,"available":None,
                "status":"PLANNED" if item.get("binding")=="planned" else "PROBE_NOT_IMPLEMENTED",
                "execution_route":item.get("execution_routes",[])}
    raise ValueError("unknown connector operation")
