"""Single connector inventory with strict cross-checks against capability declarations."""
import copy
import json
from pathlib import Path
from .contracts import PROVIDER_KINDS, BINDINGS, ROUTES

_ROOT=Path(__file__).resolve().parent
_LOCK=json.loads((_ROOT/"lock.json").read_text(encoding="utf-8"))
_CATALOG=json.loads((_ROOT/"capabilities.json").read_text(encoding="utf-8"))


def lock():
    return copy.deepcopy(_LOCK)


def capability_records():
    return copy.deepcopy(_CATALOG["capabilities"])


def _matches(provider_id):
    found=[]
    for capability in _CATALOG["capabilities"]:
        for provider in capability.get("providers",[]):
            if provider.get("id")==provider_id:
                found.append((capability,provider))
    return found


def providers(provider_kind=None):
    if provider_kind is not None and provider_kind not in PROVIDER_KINDS:
        raise ValueError("unknown provider kind")
    result=[]
    for pin in _LOCK.get("providers",[]):
        if provider_kind and pin.get("kind")!=provider_kind:
            continue
        matches=_matches(pin["id"])
        routes=sorted({provider.get("execution_route","not_connected") for _,provider in matches})
        transports=sorted({provider.get("transport","") for _,provider in matches if provider.get("transport")})
        capability_ids=sorted({cap["id"] for cap,_ in matches})
        tools=sorted({tool for _,provider in matches for tool in provider.get("tool_names",[])})
        result.append({
            **copy.deepcopy(pin),
            "capability_ids":capability_ids,
            "execution_routes":routes,
            "capability_transports":transports,
            "tool_names":tools,
            "status":"DECLARED" if pin.get("binding")!="planned" else "PLANNED"
        })
    return result


def capability_catalog(capability=None,group=None,binding=None,provider_kind=None,details=False):
    if binding not in (None,"existing_adapter","host_managed","planned"):
        raise ValueError("invalid binding filter")
    if provider_kind is not None and provider_kind not in PROVIDER_KINDS:
        raise ValueError("invalid provider_kind filter")
    records=[]
    for item in _CATALOG["capabilities"]:
        if capability and item["id"]!=capability:continue
        if group and item["group"]!=group:continue
        providers=[]
        for provider in item.get("providers",[]):
            if binding and provider.get("binding")!=binding:continue
            if provider_kind and provider.get("kind")!=provider_kind:continue
            providers.append(copy.deepcopy(provider))
        if not providers:continue
        row={k:copy.deepcopy(v) for k,v in item.items() if details or k not in ("outputs","prerequisites","notes","references")}
        row["providers"]=providers
        records.append(row)
    return {"ok":True,"catalog_version":_CATALOG["catalog_version"],
            "provider_inventory":len(_LOCK.get("providers",[])),"capabilities":records}


def validate_execution(provider_id,capability_id,provider_kind,execution_route):
    if not all(isinstance(v,str) and v.strip() for v in (provider_id,capability_id,provider_kind,execution_route)):
        raise ValueError("provider, capability, kind and route are required")
    if provider_kind not in PROVIDER_KINDS or execution_route not in ROUTES:
        raise ValueError("invalid provider kind or execution route")
    pin=next((p for p in _LOCK.get("providers",[]) if p.get("id")==provider_id),None)
    if pin is None:
        raise ValueError("provider is not in the reviewed connector lock")
    if pin.get("kind")!=provider_kind:
        raise ValueError("provider kind does not match the reviewed connector")
    if pin.get("binding")=="planned":
        raise ValueError("provider is planned and cannot be executed")
    match=next(((c,p) for c,p in _matches(provider_id) if c.get("id")==capability_id),None)
    if match is None:
        raise ValueError("provider is not registered for capability "+capability_id)
    capability,provider=match
    if provider.get("kind")!=provider_kind or provider.get("execution_route")!=execution_route:
        raise ValueError("provider capability route/kind mismatch")
    if provider.get("binding")=="planned":
        raise ValueError("provider capability is planned and cannot be executed")
    if pin.get("binding") not in ("existing_adapter","host_managed"):
        raise ValueError("provider binding is not executable")
    return {"ok":True,"provider":copy.deepcopy(pin),"capability_id":capability_id,
            "execution_route":execution_route,"transport":provider.get("transport"),
            "tool_names":copy.deepcopy(provider.get("tool_names",[])),
            "authority":"DECLARED_ROUTE_NOT_LIVE_AVAILABILITY"}
