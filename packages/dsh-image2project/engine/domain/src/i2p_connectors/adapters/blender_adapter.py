"""Fixed Blender operations for the guarded mesh workflow.

Only packaged scripts run; input identity and output framing are checked before
publication. Digital file checks are not visual, manufacturing or print approval.
"""
import hashlib
import json
import math
import os
import re
import shutil
import stat
import subprocess
import tempfile
import time
from pathlib import Path

provider_id = "blender"
SCRIPTS = Path(__file__).with_name("blender_scripts")
OPERATIONS = {"render_views": "render_views.py", "export_stl": "export_stl.py",
              "silhouette_relief": "relief.py"}
VIEWS = ("front", "right", "top", "back", "left", "axon")
MAX_ARTIFACT = 512 * 1024 * 1024
MAX_LOG = 64 * 1024 * 1024
TAIL = 64 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def candidates(configuration):
    explicit = configuration.get("blenderPath") or os.environ.get("I2P_BLENDER")
    if explicit:
        choices = [explicit]
    else:
        choices = []
        if os.name == "nt":
            roots = [Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Blender Foundation",
                     Path.home() / "AppData/Local/Programs/Blender Foundation"]
            for root in roots:
                if root.is_dir():
                    dirs = sorted(root.glob("Blender*"),
                                  key=lambda p: tuple(int(n) for n in re.findall(r"\d+", p.name)), reverse=True)
                    choices.extend(str(p / "blender.exe") for p in dirs if p.is_dir())
        elif __import__("sys").platform == "darwin":
            choices.append("/Applications/Blender.app/Contents/MacOS/Blender")
        choices.append("blender")
    result = []
    for choice in choices:
        executable = shutil.which(choice)
        if executable:
            executable = os.path.abspath(executable)
            if executable not in result:
                result.append(executable)
    return result


def run_process(command, timeout):
    """Trusted local process; bounded elapsed time and capture, reap on interruption."""
    with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr,
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        deadline = time.monotonic() + timeout
        try:
            while child.poll() is None:
                if time.monotonic() >= deadline:
                    raise subprocess.TimeoutExpired(command[0], timeout)
                require(all(os.fstat(f.fileno()).st_size <= MAX_LOG for f in (stdout, stderr)),
                        "Blender diagnostic output exceeds limit")
                try:
                    child.wait(timeout=min(0.2, max(0.001, deadline-time.monotonic())))
                except subprocess.TimeoutExpired:
                    pass
        finally:
            if child.poll() is None:
                child.kill()
                child.wait()
        require(all(os.fstat(f.fileno()).st_size <= MAX_LOG for f in (stdout, stderr)),
                "Blender diagnostic output exceeds limit")
        stdout.seek(max(0, os.fstat(stdout.fileno()).st_size-TAIL))
        stderr.seek(max(0, os.fstat(stderr.fileno()).st_size-TAIL))
        return child.returncode, stdout.read(TAIL).decode("utf-8", "replace"), stderr.read(TAIL).decode("utf-8", "replace")


def probe(configuration):
    deadline = time.monotonic() + 60
    for executable in candidates(configuration):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            code, stdout, _ = run_process([executable, "--version"], min(30, remaining))
            version = next((line.strip() for line in stdout.splitlines()
                            if re.match(r"^Blender [45]\.\d+", line)), None)
            if code == 0 and version:
                return {"available": True, "path": executable, "version": version,
                        "scope": "EXECUTABLE_VERSION_ONLY"}
        except (OSError, ValueError, subprocess.TimeoutExpired):
            continue
    return {"available": False, "version": "unavailable",
            "reason": "Blender 4.x/5.x executable not found; configure blenderPath or I2P_BLENDER. No automatic installation."}


def safe_path(root, value, output=False):
    require(isinstance(value, str) and len(value) <= 4096 and "\0" not in value, "invalid Blender path")
    target = Path(value)
    require(target.is_absolute() and target != root and root in target.parents and
            ".." not in target.parts, "Blender path escapes run")
    current = root
    parts = target.relative_to(root).parts
    for index, name in enumerate(parts):
        current = current / name
        final = index == len(parts)-1
        if output and not final:
            current.mkdir(exist_ok=True)
        try:
            mode = current.lstat()
        except FileNotFoundError:
            if output and final:
                return target
            raise
        require(not stat.S_ISLNK(mode.st_mode) and not (getattr(mode, "st_file_attributes", 0) & 0x400),
                "unsafe Blender artifact path")
        if not final:
            require(stat.S_ISDIR(mode.st_mode), "invalid Blender artifact parent")
        else:
            require(stat.S_ISREG(mode.st_mode), "invalid Blender artifact type")
    return target


def size_of(file):
    mode = file.lstat()
    require(stat.S_ISREG(mode.st_mode) and not (getattr(mode, "st_file_attributes", 0) & 0x400)
            and 0 < mode.st_size <= MAX_ARTIFACT, "invalid Blender artifact")
    return mode.st_size


def digest(file):
    size_of(file)
    sha = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024*1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def header(file, kind, expected_size=None):
    size = size_of(file)
    with file.open("rb") as stream:
        first = stream.read(84)
        if kind == "glb":
            require(size >= 20 and first[:4] == b"glTF" and int.from_bytes(first[4:8], "little") == 2
                    and int.from_bytes(first[8:12], "little") == size, "invalid GLB framing")
        elif kind == "png":
            require(size >= 45 and first[:8] == b"\x89PNG\r\n\x1a\n" and first[12:16] == b"IHDR"
                    and int.from_bytes(first[8:12], "big") == 13, "invalid PNG framing")
            width, height = int.from_bytes(first[16:20], "big"), int.from_bytes(first[20:24], "big")
            require(width > 0 and height > 0 and (expected_size is None or width == height == expected_size),
                    "PNG size mismatch")
            stream.seek(-12, os.SEEK_END)
            require(stream.read() == b"\0\0\0\0IEND\xaeB\x60\x82", "incomplete PNG")
        elif kind == "stl":
            triangles = int.from_bytes(first[80:84], "little")
            require(size >= 134 and triangles > 0 and size == 84 + 50*triangles, "invalid binary STL framing")
        else:
            raise ValueError("unknown artifact format")
    return size


def number(value, label, low, high):
    require(type(value) in (int, float) and math.isfinite(value) and low <= value <= high, "invalid " + label)
    return value


def arguments(operation, parameters, source, staged):
    require(isinstance(parameters, dict), "invalid Blender parameters")
    if operation == "render_views":
        require(set(parameters) == {"size"}, "invalid render parameters")
        size = number(parameters["size"], "size", 256, 2000)
        require(int(size) == size, "render size must be integral")
        return ["--glb", str(source), "--out-dir", str(staged), "--size", str(int(size))]
    if operation == "export_stl":
        require(set(parameters) == {"target_mm", "axis"}, "invalid STL parameters")
        value = number(parameters["target_mm"], "target_mm", 0, 1000000)
        require(value > 0 and parameters["axis"] in ("x", "y", "z"), "invalid print size or axis")
        return ["--glb", str(source), "--stl", str(staged), "--target-mm", str(value), "--axis", parameters["axis"]]
    if operation == "silhouette_relief":
        require(set(parameters) == {"thickness", "segments", "colour"}, "invalid relief parameters")
        thickness = number(parameters["thickness"], "thickness", 0.05, 0.6)
        segments = number(parameters["segments"], "segments", 96, 640)
        require(int(segments) == segments, "segments must be integral")
        colour = parameters["colour"]
        require(isinstance(colour, list) and len(colour) == 3 and all(type(c) is int and 0 <= c <= 255 for c in colour),
                "invalid relief colour")
        return ["--mask", str(source), "--glb", str(staged), "--thickness", str(thickness),
                "--segments", str(int(segments)), "--colour", ",".join(map(str, colour))]
    raise ValueError("unregistered Blender operation")


def validate_output(operation, staged, payload, parameters):
    if operation == "render_views":
        rows = payload.get("views")
        require(isinstance(rows, list) and len(rows) == len(VIEWS) and payload.get("size") == parameters["size"],
                "incomplete Blender render result")
        for name in VIEWS:
            matches = [row for row in rows if isinstance(row, dict) and row.get("view") == name]
            filename = "view_" + name + ".png"
            require(len(matches) == 1 and matches[0].get("file") == filename, "missing rendered view: " + name)
            require(matches[0].get("bytes") == header(staged / filename, "png", int(parameters["size"])),
                    "rendered view byte count mismatch")
        require(set(p.name for p in staged.iterdir()) == {"view_" + n + ".png" for n in VIEWS},
                "unexpected render artifacts")
    else:
        kind = "stl" if operation == "export_stl" else "glb"
        require(payload.get("file") == staged.name and payload.get("bytes") == header(staged, kind),
                "Blender output identity mismatch")
        require(type(payload.get("watertight")) is bool, "missing mesh checks")
        if operation == "export_stl":
            require(payload.get("declared_axis") == parameters["axis"] and
                    type(payload.get("scale")) in (int, float) and math.isfinite(payload["scale"]) and payload["scale"] > 0,
                    "invalid STL scale report")
            dims = payload.get("bbox_mm", {})
            axis = {"x": "width", "y": "depth", "z": "height"}[parameters["axis"]]
            require(all(type(dims.get(k)) in (int, float) and math.isfinite(dims[k]) and dims[k] >= 0
                        for k in ("width", "depth", "height")) and
                    abs(dims[axis] - parameters["target_mm"]) <= 0.001, "STL declared size mismatch")
            mesh = payload.get("mesh", {})
            require(all(type(mesh.get(k)) is int and mesh[k] >= 0 for k in
                        ("triangles", "vertices", "boundary_edges", "non_manifold_edges", "loose_vertices"))
                    and mesh["triangles"] > 0 and mesh["vertices"] > 0, "invalid STL mesh report")
        else:
            require(all(type(payload.get(k)) is int and payload[k] > 0 for k in ("triangles", "vertices")),
                    "empty relief mesh")


def execute_mesh(operation, run_root, input_path, input_sha256, output_path, parameters, configuration):
    require(operation in OPERATIONS, "unregistered Blender operation")
    root = Path(run_root)
    require(root.is_absolute() and root.is_dir() and root.resolve(strict=True) == root, "invalid Blender run root")
    manifest = safe_path(root, str(root / "manifest.json"))
    require(size_of(manifest) <= 4 * 1024 * 1024 and json.loads(manifest.read_text(encoding="utf-8")).get("run_id") == root.name,
            "invalid Blender run identity")
    source = safe_path(root, input_path)
    require(isinstance(input_sha256, str) and re.fullmatch(r"[a-f0-9]{64}", input_sha256)
            and digest(source) == input_sha256, "Blender input digest mismatch")
    header(source, "png" if operation == "silhouette_relief" else "glb")
    target = safe_path(root, output_path, output=True)
    require(target != source, "Blender output conflicts with input")
    if operation == "render_views":
        require(not target.exists(), "render staging directory already exists")
    else:
        require(target.suffix.lower() == (".stl" if operation == "export_stl" else ".glb"), "invalid Blender output extension")
    with tempfile.TemporaryDirectory(prefix=".i2p-blender-", dir=str(target.parent)) as work:
        staged = Path(work) / target.name
        argv = arguments(operation, parameters, source, staged)
        environment = probe(configuration)
        require(environment["available"], environment.get("reason", "Blender unavailable"))
        script = SCRIPTS / OPERATIONS[operation]
        code, stdout, stderr = run_process([environment["path"], "-b", "--factory-startup",
                                          "--disable-autoexec", "--python", str(script), "--", *argv], 300)
        line = next((line for line in reversed(stdout.splitlines()) if line.startswith("I2P_RESULT ")), None)
        require(line is not None, "Blender returned no result (exit " + str(code) + ")")
        payload = json.loads(line[len("I2P_RESULT "):])
        require(isinstance(payload, dict), "invalid Blender response")
        if payload.get("ok") is not True:
            detail = payload.get("error")
            raise ValueError("Blender operation failed: " + str(detail)[:350])
        require(code == 0, "Blender process failed (exit " + str(code) + ")")
        json.dumps(payload, allow_nan=False)
        validate_output(operation, staged, payload, parameters)
        require(digest(source) == input_sha256, "Blender input changed during execution")
        safe_path(root, str(target), output=True)
        if operation == "render_views":
            require(not target.exists(), "render target appeared during execution")
        os.replace(staged, target)
    return {**payload, "blender_version": environment["version"], "input_sha256": input_sha256,
            "verification_scope": "OUTPUT_FRAMING_AND_REPORT_NOT_PHYSICAL_VALIDATION"}
