"""Trusted local C++ kernel execution; fixed registered operations only."""
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

from ..contracts import finite, finite_tree, require
from ..registry import NATIVE_VERSION, lookup

MAX_OUTPUT = 32 * 1024 * 1024
MAX_VALUES = 1000000


def resolve_kernel():
    explicit = os.environ.get("I2P_NATIVE_KERNEL")
    if explicit:
        file = Path(explicit)
        require(file.is_absolute() and file.is_file(), "I2P_NATIVE_KERNEL must be an operator-selected absolute executable path")
        return file
    # Source bundle has a known package layout. Installed wheels need an
    # operator-selected path; never search PATH or the current working directory.
    here = Path(__file__).resolve()
    if len(here.parents) < 6 or here.parents[3].name != "domain" or here.parents[4].name != "engine":
        return None
    root = here.parents[5]
    bin_name = "i2p-native.exe" if os.name == "nt" else "i2p-native"
    candidates = [root / "native/bin" / bin_name, root.parent.parent / "build/native" / bin_name,
                  root.parent.parent / "build/native/Release" / bin_name]
    return next((file for file in candidates if file.is_file()), None)


def file_sha256(file):
    digest = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def invoke(file, args, data=None, output_limit=MAX_OUTPUT):
    # Use temporary streams to avoid holding an unbounded native output in RAM.
    # The registered kernel also bounds its numeric input and algorithm sizes.
    with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        completed = subprocess.run([str(file)] + args, input=data if data is not None else b"",
                                   stdout=stdout, stderr=stderr, timeout=15,
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        stdout.seek(0)
        result = stdout.read(output_limit + 1)
        require(len(result) <= output_limit, "native response exceeds size limit")
        if completed.returncode != 0:
            stderr.seek(0)
            error = stderr.read(500).decode("utf-8", "replace").strip()
            raise ValueError("native calculation failed: " + (error or str(completed.returncode)))
        return result


def execute(algorithm_id, values, executable):
    record = lookup(algorithm_id)
    op, transport = record["native_operation"], record["native_transport"]
    require(op is not None and transport in ("stdin", "argv"), "algorithm has no native backend")
    require(isinstance(values, list) and len(values) <= MAX_VALUES, "invalid native numeric array")
    tokens = [repr(finite(value, "native argument")) for value in values]
    if transport == "argv":
        require(len(tokens) <= 512, "native argument count exceeds limit")
    data = (" ".join(tokens) + "\n").encode("ascii") if transport == "stdin" else None
    digest = file_sha256(executable)
    version = invoke(executable, ["--version"], output_limit=1024).decode("ascii").strip()
    require(version == NATIVE_VERSION, "native kernel version mismatch: expected " + NATIVE_VERSION)
    raw = invoke(executable, [op] if data is not None else [op] + tokens, data)
    result = json.loads(raw.decode("utf-8"))
    require(isinstance(result, dict), "invalid native response")
    finite_tree(result)
    require(file_sha256(executable) == digest, "native kernel changed during execution")
    return {"result": result, "execution_backend": {"kind": "native_cpp", "version": version, "binary_sha256": digest}}
