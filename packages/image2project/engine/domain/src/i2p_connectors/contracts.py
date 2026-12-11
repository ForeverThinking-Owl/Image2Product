"""Typed ports for provider adapters; no unreviewed dynamic discovery."""
from typing import Any, Dict, Optional, Protocol


class LocalEngineeringAdapter(Protocol):
    provider_id: str
    capability_id: str

    def probe(self, configuration: Dict[str, str]) -> Dict[str, Any]:
        ...

    def execute(self, job_dir: str, revision_sha256: str, configuration: Dict[str, str],
                environment: Dict[str, Any]) -> Dict[str, Any]:
        ...


def configuration(value: Optional[Dict[str, str]]) -> Dict[str, str]:
    if value is None:
        return {}
    if not isinstance(value, dict) or set(value) - {"pythonPath", "cadPythonPath", "blenderPath"}:
        raise ValueError("invalid connector configuration")
    if any(not isinstance(v, str) or len(v) > 4096 or "\0" in v for v in value.values()):
        raise ValueError("invalid interpreter configuration")
    return dict(value)
