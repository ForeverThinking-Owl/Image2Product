"""Read-only capability inventory and execution admission.

A declaration is not a callable adapter, an installed dependency or a live probe.
The application composition supplies its actual adapter registry.
"""
import copy
import json
from pathlib import Path
from i2p_domain.external_artifacts import describe as describe_external_intake, descriptors as external_intake_descriptors

_INVENTORY = json.loads(Path(__file__).with_name("inventory.json").read_text(encoding="utf-8"))
_CATALOG = _INVENTORY["catalog"]
_LOCK = _INVENTORY["connection_lock"]


def connection_lock():
    return copy.deepcopy(_LOCK)


def capabilities(capability=None, group=None, details=False, binding=None, provider_kind=None):
    selected = []
    for item in _CATALOG["capabilities"]:
        if capability and item["id"] != capability or group and item["group"] != group:
            continue
        providers = [p for p in item["providers"]
                     if (not binding or p["binding"] == binding)
                     and (not provider_kind or p["provider_kind"] == provider_kind)]
        if not providers:
            continue
        if details or capability:
            row = {**item, "providers": providers}
        else:
            row = {key: item[key] for key in ("id", "group", "role", "authority", "priority")}
            row["providers"] = [
                dict({key: p[key] for key in ("id", "label", "transport", "binding", "availability",
                                         "provider_kind", "execution_route", "tool_names")},
                     **({"structure_candidate": p["structure_candidate"]} if "structure_candidate" in p else {}),
                     **({"cad_modes": p["cad_modes"]} if "cad_modes" in p else {}))
                for p in providers
            ]
        selected.append(row)
    if any((capability, group, binding, provider_kind)) and not selected:
        return {"ok": False, "error": "No matching capability. Call i2p_capabilities without filters for the inventory."}
    return copy.deepcopy({
        "ok": True, "schema_version": _CATALOG["schema_version"], "as_of": _CATALOG["as_of"],
        "policy": _CATALOG["policy"], "count": len(selected),
        "groups": list(dict.fromkeys(c["group"] for c in _CATALOG["capabilities"])),
        "provider_kinds": list(_CATALOG["policy"]["provider_kinds"]), "capabilities": selected,
        "external_artifact_intake": describe_external_intake(),
        "external_artifact_intakes": external_intake_descriptors()
    })


def gateway_declaration(provider_id, capability_id):
    matches = [(c, p) for c in _CATALOG["capabilities"] for p in c["providers"]
               if p["id"] == provider_id and p["execution_route"] == "gateway"]
    pins = [p for p in _LOCK["providers"] if p["id"] == provider_id]
    if len(matches) != 1 or len(pins) != 1:
        raise ValueError("PROVIDER_NOT_IMPLEMENTED")
    capability, provider = matches[0]
    pin = pins[0]
    if capability["id"] != capability_id or provider["binding"] != "existing_adapter" or pin["binding"] != "existing_adapter":
        raise ValueError("provider/capability mismatch")
    if provider["provider_kind"] != pin["kind"]:
        raise ValueError("provider kind mismatch")
    return {"id": provider_id, "capability_id": capability_id,
            "provider_kind": provider["provider_kind"], "transport": "cli",
            "side_effects": "local files only",
            **({"cad_modes": provider["cad_modes"]} if "cad_modes" in provider else {})}


def tool_declaration(provider_id, operation):
    matches = [(c, p) for c in _CATALOG["capabilities"] for p in c["providers"]
               if p.get("adapter_id") == provider_id and p["execution_route"] == "connector_tools"
               and operation in p.get("operations", [])]
    pins = [p for p in _LOCK["providers"] if p["id"] == provider_id]
    if len(matches) != 1 or len(pins) != 1:
        raise ValueError("PROVIDER_OPERATION_NOT_IMPLEMENTED")
    capability, provider = matches[0]
    pin = pins[0]
    if provider["binding"] != "existing_adapter" or pin["binding"] != "existing_adapter" or provider["provider_kind"] != pin["kind"]:
        raise ValueError("provider operation binding mismatch")
    return {"id": provider_id, "capability_id": capability["id"], "operation": operation,
            "provider_kind": provider["provider_kind"], "transport": provider["transport"]}
