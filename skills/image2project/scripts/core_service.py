"""Manage only the local service explicitly registered by this user."""
from contextlib import contextmanager
import os
from pathlib import Path
import re
import subprocess
from threading import Thread
from time import monotonic, sleep

from core_client import API, SERVICE, CalculationError, require, valid_hash
from library import atomic, decode, encode, read, sha


def registration():
    home = Path.home().resolve()
    file = home / ".image2project" / "core-service.json"
    try:
        if not file.exists() and not file.is_symlink():
            return None
        if os.name != "nt":
            for target in (file.parent, file):
                info = target.stat()
                require(info.st_uid == os.getuid() and not info.st_mode & 0o022, "CORE_INVALID_REGISTRATION")
        data = decode(read(file, limit=16384))
        require(data["service"] == SERVICE and data["api"] == API, "CORE_PROTOCOL_MISMATCH")
        entry = Path(data["entry"])
        for key in ("entry", "python", "cad_python"):
            if key == "cad_python" and data[key] is None:
                continue
            path = Path(data[key])
            require(path.is_absolute() and path.is_file(), "CORE_INVALID_REGISTRATION")
        require(entry.name == "calculate.py" and valid_hash(data["engine_sha256"])
                and sha(read(entry, limit=65536)) == data["entry_sha256"]
                and type(data["idle_seconds"]) is int and 5 <= data["idle_seconds"] <= 86400,
                "CORE_INVALID_REGISTRATION")
        return file.parent, data
    except (OSError, TypeError, ValueError, KeyError, RecursionError) as exc:
        raise CalculationError("CORE_INVALID_REGISTRATION") from exc


@contextmanager
def exclusive(folder, deadline):
    # The OS releases the lock even when a spawning client crashes.
    path = folder / "core-start.lock"
    require(path.resolve() == path, "CORE_INVALID_REGISTRATION")
    with path.open("a+b") as lock:
        while True:
            try:
                if os.name == "nt":
                    import msvcrt
                    lock.seek(0)
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as exc:
                if monotonic() >= deadline:
                    raise CalculationError("CORE_START_TIMEOUT") from exc
                sleep(0.08)
        yield


@contextmanager
def launch(data, deadline):
    command = [data["python"], "-ISB", data["entry"], "--serve", "--idle-seconds", str(data["idle_seconds"])]
    if data["cad_python"]:
        command.extend(["--cad-python", data["cad_python"]])
    env = {key: value for key, value in os.environ.items() if key.upper() in
           {"PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TMPDIR", "TEMP", "TMP", "LANG", "LC_ALL", "WINDIR"}}
    child = subprocess.Popen(command, cwd=Path(data["entry"]).parent, env=env,
                             stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), start_new_session=os.name != "nt")
    try:
        lines = []
        reader = Thread(target=lambda: lines.append(child.stdout.readline(1024)), daemon=True)
        reader.start()
        reader.join(max(0, deadline - monotonic()))
        require(not reader.is_alive(), "CORE_START_TIMEOUT")
        require(lines and lines[0].endswith(b"\n"), "CORE_START_FAILED")
        receipt = decode(lines[0])
        require(receipt.get("api") == API and receipt.get("service") == SERVICE, "CORE_PROTOCOL_MISMATCH")
        yield receipt
    except BaseException:
        if child.poll() is None:
            child.kill()
        child.wait()
        raise
    finally:
        child.stdout.close()


def attach(client, config, deadline=None):
    folder, data = config
    state = folder / "core-endpoint.json"
    key = sha(encode(data))
    deadline = deadline or monotonic() + (40 if data["cad_python"] else 10)
    try:
        with exclusive(folder, deadline):
            cached = {}
            try:
                cached = decode(read(state, limit=2048))
            except (FileNotFoundError, ValueError, RecursionError):
                pass
            if cached.get("registration") == key and bind(client, cached, deadline):
                try:
                    client.ready(data["engine_sha256"], data["idle_seconds"], bool(data["cad_python"]))
                    return
                except CalculationError as exc:
                    # A live but saturated service must not cause duplicate launches.
                    if str(exc) == "CORE_REGISTRATION_CHANGED" or (str(exc) == "CORE_UNAVAILABLE"
                            and not isinstance(exc.__cause__, ConnectionRefusedError)):
                        raise
            with launch(data, deadline) as receipt:
                require(bind(client, receipt, deadline), "CORE_START_FAILED")
                client.ready(data["engine_sha256"], data["idle_seconds"], bool(data["cad_python"]))
                atomic(state, encode(dict(receipt, registration=key)))
    except (OSError, TypeError, ValueError, RecursionError) as exc:
        raise CalculationError("CORE_START_FAILED") from exc


def bind(client, receipt, deadline):
    match = re.fullmatch(r"http://127[.]0[.]0[.]1:([1-9][0-9]{0,4})", str(receipt.get("url")))
    instance = receipt.get("instance")
    if not (match and int(match[1]) <= 65535 and isinstance(instance, str)
            and re.fullmatch("[a-f0-9]{32}", instance)):
        return False
    client.port = int(match[1])
    client.instance = instance
    client.deadline = deadline
    return True
