"""Storage port for the immutable Product IR and reviewed revision chain."""
from typing import Optional, Protocol


class RevisionRepository(Protocol):
    """All records are the existing canonical UTF-8 bytes, never reserialized."""

    def read(self, kind: str, identity: Optional[str] = None) -> bytes:
        ...

    def put_immutable(self, kind: str, identity: str, data: bytes) -> None:
        ...

    def replace_pointer(self, kind: str, identity: Optional[str], data: bytes) -> None:
        ...

    def require_lock(self, token: str) -> None:
        ...
