"""Create the one-click desktop archive from a verified client build."""
import hashlib
import json
from pathlib import Path
import subprocess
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

windows = r"""@echo off
setlocal
chcp 65001 >nul
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 20+ and Python 3.10+ first.
  pause
  exit /b 1
)
node.exe "%~dp0Image2Project-G44.mjs" --setup
set result=%errorlevel%
pause
exit /b %result%
"""
unix = """#!/bin/sh
set -eu
cd "$(dirname "$0")"
exec node ./Image2Project-G44.mjs --setup
"""
archive = root/"build"/"Image2Project-G44.zip"
archive.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(archive,"w",compression=zipfile.ZIP_DEFLATED) as z:
    z.writestr(installer.name,payload)
    z.writestr("Install.cmd",windows.replace("\n","\r\n"))
    script = zipfile.ZipInfo("Install.command")
    script.create_system = 3
    script.external_attr = 0o100755 << 16
    z.writestr(script,unix)
    z.write(root/"docs/INSTALL.md","INSTALL.md")
    z.write(root/"docs/LOCAL-RUNTIME.md","LOCAL-RUNTIME.md")
with zipfile.ZipFile(archive) as z:
    if z.testzip() or z.read(installer.name)!=payload:
        raise ValueError("Archive verification failed")
print(json.dumps(dict(file=str(archive),sha256=hashlib.sha256(archive.read_bytes()).hexdigest())))
