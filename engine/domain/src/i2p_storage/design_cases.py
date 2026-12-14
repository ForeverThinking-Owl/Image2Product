"""Local, content-addressed case summaries shared only within one trusted runs root."""
import json
import os
import stat
import tempfile
from pathlib import Path

from i2p_application.revisions import decode, is_digest, sha
from i2p_domain.contracts import require
from .revisions import unsafe

MAX_BYTES = 32768
MAX_CASES = 512


def directory(root, create=False):
    if root is None and not create:
        return None
    folder = Path(root)
    require(folder.is_absolute() and folder.resolve(strict=True) == folder, "Expected a canonical runs root")
    for name in (".concepts", "design-experience-v1"):
        folder /= name
        if create:
            folder.mkdir(mode=0o700, exist_ok=True)
        try:
            info = folder.lstat()
        except FileNotFoundError:
            if not create:
                return None
            raise
        require(not unsafe(info) and stat.S_ISDIR(info.st_mode), "Unsafe design experience directory")
    return folder


def read(folder, pin):
    require(is_digest(pin), "Invalid case digest")
    require(folder is not None, "Unknown design case")
    file = folder / (pin+".json")
    try:
        info = file.lstat()
    except FileNotFoundError:
        raise ValueError("Unknown design case") from None
    require(not unsafe(info) and stat.S_ISREG(info.st_mode) and info.st_size <= MAX_BYTES, "Unsafe design case")
    fd = os.open(str(file), os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(fd, "rb") as stream:
        raw = stream.read(MAX_BYTES+1)
    require(len(raw) <= MAX_BYTES and sha(raw) == pin, "Design case integrity failure")
    return decode(raw)


def scan(folder):
    if folder is None:
        return
    count = 0
    for file in folder.iterdir():
        if file.suffix == ".json":
            count += 1
            require(count <= MAX_CASES, "Too many design cases to scan. Query one case by digest.")
            yield file.stem, read(folder, file.stem)


def publish(root, record):
    raw = json.dumps(record, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    require(len(raw) <= MAX_BYTES, "Design summary exceeds local size limit")
    pin = sha(raw)
    folder = directory(root, create=True)
    target = folder / (pin+".json")
    fd, name = tempfile.mkstemp(dir=str(folder), prefix=".pending-", suffix=".tmp")
    created = False
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        try:
            os.link(name, str(target))
            created = True
        except FileExistsError:
            pass
        require(read(folder, pin) == record, "Stored summary differs from the design case")
    finally:
        os.unlink(name)
    return pin, created
