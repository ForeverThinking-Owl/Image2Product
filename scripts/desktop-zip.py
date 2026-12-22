"""Create the one-click desktop archive from a verified client build."""
import hashlib
import json
from pathlib import Path
import subprocess
import re
from tempfile import TemporaryDirectory
import zipfile

root = Path(__file__).resolve().parents[1]
dist = root/"dist"
installer = dist/"Image2Project-G44.mjs"
receipt = json.loads(subprocess.check_output(["node", "scripts/build.mjs", "--verify"],cwd=root))
# Integrity checks alone cannot detect a broken Python entry point.
for module in (dist/"image2project-plugin"/"skills"/"image2project"/"scripts").rglob("*.py"):
    compile(module.read_bytes(),str(module),"exec",dont_inherit=True)
payload = installer.read_bytes()
if hashlib.sha256(payload).hexdigest()!=receipt["installer_sha256"]:
    raise ValueError("Installer changed during packaging")

bootstrap = (root/"scripts/windows-runtime.py").read_bytes()
wheel_lock = (root/"scripts/windows-wheels.sha256").read_bytes()
compile(bootstrap, "windows-runtime.py", "exec", dont_inherit=True)
engine = re.search(rb'^ENGINE = "([a-z0-9-]+)"$', bootstrap, re.M)[1]
start = (dist/"image2project-plugin/Start.cmd").read_bytes()
if engine not in start:
    raise ValueError("Runtime and launcher do not match")
windows = (root/"scripts/windows-install.cmd").read_text(encoding="ascii")
checks = (root/"scripts/check-local.py").read_bytes()
cases = (root/"scripts/local-cases.json").read_bytes()
for label in ("ARCHIVE","HASH"):
    value = re.search(r'set "I2P_'+label+'=([^"]+)"', windows)[1]
    if value.encode() not in bootstrap:
        raise ValueError("Python bootstrap and installer disagree")
for key, content in [("@CHECKS@", checks), ("@CASES@", cases), ("@RUNTIME@", bootstrap), ("@PAYLOAD@", payload), ("@WHEELS@", wheel_lock)]:
    if windows.count(key) != 1:
        raise ValueError("Missing bootstrap verification")
    windows = windows.replace(key, hashlib.sha256(content).hexdigest())
unix = """#!/bin/sh
set -eu
cd "$(dirname "$0")"
exec node ./Image2Project-G44.mjs --setup
"""
archive = root/"build"/"Image2Project-G44.zip"
archive.parent.mkdir(exist_ok=True)
# A fixed timestamp and file modes keep the same input byte-for-byte reproducible.
entries = {installer.name:payload, "windows-runtime.py":bootstrap,
           "windows-wheels.sha256":wheel_lock,
           "checks/check-local.py":checks, "checks/local-cases.json":cases,
           "Check-CAD.cmd":b'@echo off\r\nsetlocal DisableDelayedExpansion\r\ncd /d "%~dp0" || exit /b 1\r\ncall Install.cmd --check-cad\r\nset "rc=%errorlevel%"\r\npause\r\nexit /b %rc%\r\n',
           "LICENSE":(root/"LICENSE").read_bytes(),
           "THIRD-PARTY.txt":(dist/"image2project-plugin/THIRD-PARTY.txt").read_bytes(),
           "Install.cmd":windows.replace("\n","\r\n").encode(),
           "Install.command":unix.encode(), "INSTALL.md":(root/"docs/INSTALL.md").read_bytes(),
           "LOCAL-RUNTIME.md":(root/"docs/LOCAL-RUNTIME.md").read_bytes()}
with TemporaryDirectory(dir=archive.parent) as temp:
    stage = Path(temp)/archive.name
    with zipfile.ZipFile(stage,"w") as z:
        for name,data in entries.items():
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = (0o100755 if name=="Install.command" else 0o100644) << 16
            z.writestr(entry,data,compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(stage) as z:
        if z.namelist()!=list(entries) or any(z.read(name)!=data for name,data in entries.items()):
            raise ValueError("Archive verification failed")
    if installer.read_bytes()!=payload:
        raise ValueError("Installer changed during packaging")
    digest = hashlib.sha256(stage.read_bytes()).hexdigest()
    if not archive.exists() or hashlib.sha256(archive.read_bytes()).hexdigest()!=digest:
        stage.replace(archive)
print(json.dumps(dict(file=str(archive),sha256=digest)))
