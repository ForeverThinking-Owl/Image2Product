"""Local file implementation of the revision storage port.

Fixed paths only, no arbitrary filename operations, and no lock recovery.
The supported trust model is the user's local workspace, not a remote multi-tenant service.
"""
import os
import re
import stat
import tempfile
from pathlib import Path
from typing import Optional

from i2p_application.revisions import decode, is_digest, sha
from i2p_domain.contracts import require

MAX_RECORD_BYTES = 64 * 1024 * 1024
DIRECTORIES = {"revision": "revisions", "transition": "history", "review": "reviews"}


def unsafe(stat_result):
    # Reject symlinks and Windows reparse points, including junctions.
    return stat.S_ISLNK(stat_result.st_mode) or bool(getattr(stat_result, "st_file_attributes", 0) & 0x400)


class FileRevisionRepository:
    def __init__(self, root: str, run_id: str):
        require(isinstance(run_id, str) and re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}", run_id)
                and not run_id.endswith("."), "invalid run_id")
        declared = Path(root)
        require(declared.is_absolute() and declared.name == run_id and declared.resolve(strict=True) == declared,
                "invalid project root")
        mode = declared.lstat()
        require(stat.S_ISDIR(mode.st_mode) and not unsafe(mode), "unsafe project root")
        self.root = declared
        self.run_id = run_id
        manifest = decode(self._read(self.root / "manifest.json"))
        require(manifest.get("run_id") == run_id, "project identity mismatch")

    def _directory(self, relative: Path, create: bool) -> Path:
        current = self.root
        for name in relative.parts:
            require(name not in ("", ".", "..") and not Path(name).is_absolute(), "unsafe directory")
            current = current / name
            if create:
                try:
                    current.mkdir()
                except FileExistsError:
                    pass
            mode = current.lstat()
            require(stat.S_ISDIR(mode.st_mode) and not unsafe(mode), "unsafe directory " + name)
        return current

    def _file(self, kind: str, identity: Optional[str], create=False) -> Path:
        if kind in ("head", "lock"):
            require(identity is None, "pointer identity must be absent")
            folder = self._directory(Path("industrial"), create)
            return folder / ("HEAD.json" if kind == "head" else ".product.lock")
        require(kind in DIRECTORIES and is_digest(identity), "invalid revision record address")
        return self._directory(Path("industrial") / DIRECTORIES[kind], create) / (identity + ".json")

    def _read(self, file: Path) -> bytes:
        mode = file.lstat()
        require(stat.S_ISREG(mode.st_mode) and not unsafe(mode) and mode.st_size <= MAX_RECORD_BYTES,
                "unsafe/oversized file " + file.name)
        require(file.resolve(strict=True).is_relative_to(self.root) if hasattr(Path, "is_relative_to")
                else self.root in file.resolve(strict=True).parents, "file escapes project")
        # O_NOFOLLOW protects the final component on supported platforms.
        fd = os.open(str(file), os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, "rb") as stream:
            opened = os.fstat(stream.fileno())
            require(stat.S_ISREG(opened.st_mode), "unsafe file " + file.name)
            data = stream.read(MAX_RECORD_BYTES + 1)
        require(len(data) <= MAX_RECORD_BYTES, "oversized file " + file.name)
        return data

    def read(self, kind: str, identity: Optional[str] = None) -> bytes:
        return self._read(self._file(kind, identity))

    def require_lock(self, token: str) -> None:
        require(isinstance(token, str) and re.fullmatch(r"[a-f0-9-]{36}", token) is not None,
                "invalid product lock token")
        try:
            value = self.read("lock")
        except FileNotFoundError:
            raise ValueError("product lock not held") from None
        require(value == token.encode("ascii"), "product lock ownership changed")

    def _temporary(self, target: Path, data: bytes) -> Path:
        require(len(data) <= MAX_RECORD_BYTES, "record exceeds storage size limit")
        fd, name = tempfile.mkstemp(prefix=".i2p-", suffix=".tmp", dir=str(target.parent))
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            return Path(name)
        except BaseException:
            Path(name).unlink(missing_ok=True)
            raise

    def put_immutable(self, kind: str, identity: str, data: bytes) -> None:
        require(kind in ("revision", "transition") and is_digest(identity) and sha(data) == identity,
                "immutable record digest mismatch")
        target = self._file(kind, identity, create=True)
        temp = self._temporary(target, data)
        try:
            # Exclusive publication of a fully written file; never overwrite an immutable record.
            try:
                os.link(str(temp), str(target))
            except FileExistsError:
                require(self._read(target) == data, "immutable record changed: " + target.name)
        finally:
            temp.unlink(missing_ok=True)

    def replace_pointer(self, kind: str, identity: Optional[str], data: bytes) -> None:
        require(kind in ("head", "review"), "only revision pointers are replaceable")
        target = self._file(kind, identity, create=True)
        try:
            mode = target.lstat()
        except FileNotFoundError:
            mode = None
        require(mode is None or stat.S_ISREG(mode.st_mode) and not unsafe(mode), "unsafe pointer " + target.name)
        temp = self._temporary(target, data)
        try:
            os.replace(str(temp), str(target))
        finally:
            temp.unlink(missing_ok=True)
