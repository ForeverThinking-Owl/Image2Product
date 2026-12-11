"""Shared connector contracts. Provider kind is independent from transport."""
from dataclasses import dataclass
from typing import Optional, Protocol, Any, Dict

PROVIDER_KINDS=("ai_model","engineering_software","data_service","hardware")
TRANSPORTS=("rest_api","mcp","python_cli","native_sdk","local_sdk_cli","file_exchange","host_tool")
BINDINGS=("existing_adapter","host_managed","planned")
ROUTES=("gateway","legacy_tools","internal_legacy","host","not_connected")


@dataclass(frozen=True)
class ProviderDescriptor:
    provider_id: str
    provider_kind: str
    preferred_transport: str
    actual_transport: str
    binding: str
    execution_route: str
    capability_ids: tuple
    tool_names: tuple
    pinned_version: Optional[str] = None


@dataclass(frozen=True)
class ExecutionContext:
    run_id: str
    job_id: Optional[str]
    capability_id: str
    provider_id: str
    input_revision_sha256: Optional[str]
    consent_id: Optional[str]
    execution_route: str


class ProviderAdapter(Protocol):
    """Common lifecycle contract; provider-specific protocols refine execute inputs."""
    provider_id: str
    def describe(self) -> Dict[str, Any]: ...
    def probe(self, configuration: Dict[str, Any]) -> Dict[str, Any]: ...
    def validate(self, context: ExecutionContext) -> Dict[str, Any]: ...
    def cancel(self, job_id: str) -> Dict[str, Any]: ...


class AIModelAdapter(ProviderAdapter, Protocol):
    async def execute(self, context: ExecutionContext, request: Dict[str, Any]) -> Dict[str, Any]: ...


class EngineeringSoftwareAdapter(ProviderAdapter, Protocol):
    async def execute(self, context: ExecutionContext, request: Dict[str, Any]) -> Dict[str, Any]: ...


class DataServiceAdapter(ProviderAdapter, Protocol):
    async def retrieve(self, context: ExecutionContext, query: Dict[str, Any]) -> Dict[str, Any]: ...
