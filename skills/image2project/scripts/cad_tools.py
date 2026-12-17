"""Bounded, fixed local CAD worker execution and output handling."""
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from library import packaged_scripts, read, require, sha as digest

WORKERS = packaged_scripts()/"kernel"/"i2p_connectors"/"adapters"
MAX_PROCESS_OUTPUT = 8 * 1024 * 1024


def candidates(configuration):
    explicit = os.environ.get("I2P_CAD_PYTHON") or configuration.get("cadPythonPath")
    choices = [explicit] if explicit else [configuration.get("pythonPath"), os.environ.get("I2P_PYTHON"),
                                          "python" if os.name == "nt" else "python3"]
    result = []
    for choice in choices:
        if choice:
            executable = shutil.which(choice)
            if executable:
                # Do not resolve a venv interpreter symlink to its base installation.
                executable = os.path.abspath(executable)
                if executable not in result:
                    result.append(executable)
    return result


def run_process(python, script, arguments, timeout, cwd=None, isolated=False):
    with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        flags = ["-I", "-B"] if isolated else ["-B"]
        child = subprocess.Popen([python, *flags, str(script), *arguments], cwd=cwd,
                                 stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr,
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        try:
            child.wait(timeout=timeout)
        except BaseException:
            if child.poll() is None:
                child.kill()
            child.wait()
            raise
        stdout.seek(0)
        stderr.seek(0)
        out, err = stdout.read(MAX_PROCESS_OUTPUT + 1), stderr.read(MAX_PROCESS_OUTPUT + 1)
        require(len(out) <= MAX_PROCESS_OUTPUT and len(err) <= MAX_PROCESS_OUTPUT,
                "CAD process output exceeds size limit")
        if child.returncode != 0:
            message = "CAD process failed with exit code " + str(child.returncode)
            if isolated:
                try:
                    detail = parse_report(out).get("error")
                    if isinstance(detail, str):
                        message += " (" + detail[:500] + ")"
                except (ValueError, IndexError):
                    pass
            raise ValueError(message)
        return out, err


def parse_report(output):
    from library import decode
    return decode(output.strip().splitlines()[-1])


def regular(root, relative, limit=64*1024*1024):
    require(Path(relative).name==relative and relative not in (".",".."),"Invalid CAD filename")
    return read(root/relative,limit=limit)


def write_json(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=True, allow_nan=False, indent=2)
        stream.write("\n")
