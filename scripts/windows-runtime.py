"""Provision a per-user runtime from a verified offline kit or locked downloads."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

HERE = Path(__file__).resolve().parent
ENGINE = "win64-cq270-r1"
NODE = ("node-v24.24.0-win-x64.zip", "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc")
PYTHON = ("cpython-3.12.16+20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz",
          "51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da")
LOCK = HERE/"windows-wheels.sha256"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def wheels():
    result = {}
    for row in LOCK.read_text(encoding="ascii").splitlines():
        digest, name = row.split()
        require(re.fullmatch(r"[0-9a-f]{64}", digest) and
                re.fullmatch(r"[A-Za-z0-9_]+-[0-9.]+(?:post[0-9]+)?-(?:py(?:2\.py)?3-none-any|cp312-cp312-win_amd64|cp311-abi3-win_amd64)\.whl", name),
                "Invalid Windows wheel lock")
        key = name.split("-")[0].lower()
        require(key not in result, "Duplicate wheel")
        result[key] = (name, digest)
    require({"cadquery","cadquery_ocp","vtk","reportlab","ezdxf","pillow","pip"} <= result.keys(),
            "Missing required component")
    return result


def url_for(name, digest):
    if (name, digest) == NODE:
        return "https://nodejs.org/dist/v24.24.0/"+name
    if (name, digest) == PYTHON:
        return "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/"+name.replace("+","%2B")
    package, version = name.split("-")[:2]
    with urllib.request.urlopen(f"https://pypi.org/pypi/{package}/{version}/json", timeout=45) as response:
        files = json.loads(response.read(8*1024*1024))["urls"]
    for item in files:
        if item["filename"] == name and item["digests"]["sha256"] == digest and not item.get("yanked"):
            url = item["url"]
            require(url.startswith("https://files.pythonhosted.org/packages/"), "Unexpected wheel host")
            return url
    raise ValueError("Cannot verify "+name+" against PyPI")


def fetch(spec, cache, offline=None):
    name, expected = spec
    if offline is not None:
        source = offline/name
        require(source.is_file() and not source.is_symlink() and sha(source)==expected,
                "Missing or modified offline file: "+name)
        return source
    dest = cache/name
    if dest.is_file() and not dest.is_symlink() and sha(dest)==expected:
        return dest
    with tempfile.TemporaryDirectory(dir=cache) as temp:
        work = Path(temp)/name
        try:
            with urllib.request.urlopen(url_for(name,expected), timeout=90) as response, work.open("xb") as output:
                require(response.geturl().startswith("https://"), "HTTPS required")
                while chunk := response.read(1024*1024):
                    require(output.tell()+len(chunk) <= 150*1024**2, "Unexpected download size")
                    output.write(chunk)
        except OSError as exc:
            raise ValueError("Download failed for "+name+". Retry setup to resume. "+str(exc)) from exc
        require(sha(work)==expected, "Download verification failed for "+name)
        work.replace(dest)
    return dest


def acquire(specs, cache, offline=None):
    if offline is None:
        cache.mkdir(parents=True, exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        tasks = [pool.submit(fetch, spec, cache, offline) for spec in specs]
        for i, task in enumerate(concurrent.futures.as_completed(tasks), 1):
            print(f"[{i}/{len(tasks)}] Verified {task.result().name}", flush=True)
    return offline if offline is not None else cache


def inventory(root):
    result = {}
    for file in root.rglob("*"):
        require(not file.is_symlink() and not file.is_junction(), "Linked runtime entry")
        if file.is_file() and "__pycache__" not in file.parts and file != root/"installed.json":
            result[file.relative_to(root).as_posix()] = sha(file)
    return result


def check(python, node, env):
    require(subprocess.check_output([node, "--version"],env=env,timeout=30).strip()==b"v24.24.0","Wrong Node version")
    subprocess.run([python, "-IB", "-c",
                    "import sqlite3, tomllib, PIL.Image, cadquery as cq, ezdxf, reportlab, vtk, nlopt; "
                    "s=cq.Workplane('XY').box(10,20,30).val(); "
                    "sys_exit=0 if abs(s.Volume()-6000)<0.00001 else 1; raise SystemExit(sys_exit)"],
                   env=env, check=True, timeout=150)


def prepare(root, source, packages, locked, env):
    shutil.copytree(source, root/"python")
    node = root/"node/node.exe"
    node.parent.mkdir()
    with zipfile.ZipFile(packages/NODE[0]) as archive:
        for dest in [node, node.parent/"LICENSE"]:
            with archive.open("node-v24.24.0-win-x64/"+dest.name) as src, dest.open("xb") as out:
                shutil.copyfileobj(src,out)
    python = root/"python/python.exe"
    # Run the locked pip wheel directly. No machine pip, index, build scripts or user site.
    pip = packages/locked["pip"][0]
    requirements = root/"cad-requirements.txt"
    requirements.write_text("".join(f"{key}=={name.split('-')[1]} --hash=sha256:{digest}\n"
                                    for key,(name,digest) in locked.items() if key!="pip"),encoding="ascii")
    cmd = [python,"-X","utf8","-IB","-c","import runpy,sys;sys.path.insert(0,sys.argv.pop(1));"
           "runpy.run_module('pip',run_name='__main__')",pip,"--isolated","--disable-pip-version-check",
           "--no-cache-dir","install","--no-index","--find-links",packages,"--only-binary=:all:",
           "--no-compile","--ignore-installed","--no-warn-script-location","--require-hashes","-r",requirements]
    subprocess.run(cmd,env=dict(env,PIP_CONFIG_FILE=os.devnull),check=True,timeout=900)
    # NLopt imports the plain DLL name. The locked OCP wheel carries the same runtime
    # under a private name. Keep an application-local copy, never touch System32.
    cpp, = (root/"python/Lib/site-packages/cadquery_ocp.libs").glob("msvcp140-*.dll")
    require(sha(cpp)=="9057d39b36b6c7d054865ee2bf9cde7a490fe3b01ec4e82514687e24f576269f",
            "Unexpected C++ runtime in OCP")
    shutil.copyfile(cpp,python.parent/"msvcp140.dll")
    check(python,node,env)


def install(base, source, env):
    target = base/ENGINE
    locked = wheels()
    identity = {"engine":ENGINE,"wheel_lock":sha(LOCK),"python":PYTHON[1],"node":NODE[1]}
    if target.exists():
        require(target.resolve()==target and (target/"installed.json").is_file(), "Unrecognized runtime folder")
        previous = json.loads((target/"installed.json").read_bytes())
        require(previous.get("inputs")==identity and previous.get("files")==inventory(target),
                "Runtime differs. Preserve the existing folder and review it before reinstalling.")
        return target
    offline = HERE/"offline"
    require(shutil.disk_usage(base).free>=3*1024**3, "Free at least 3 GiB on the system drive.")
    packages = acquire([NODE,*locked.values()],base/"Downloads",offline if offline.exists() else None)
    print("Setting up CAD and drawing tools. This can take a few minutes.",flush=True)
    with tempfile.TemporaryDirectory(dir=base) as work:
        stage = Path(work)/"app"
        prepare(stage,source,packages,locked,env)
        (stage/"installed.json").write_text(json.dumps({"inputs":identity,"files":inventory(stage)},
                                                     sort_keys=True),encoding="utf8")
        require(not target.exists(),"Another installer is active")
        stage.rename(target)
    return target


def acceptance(base, python, args, env, version):
    print("Checking STEP, GLB, PDF, DXF and engineering calculations in a temporary workspace.",flush=True)
    with tempfile.TemporaryDirectory() as temp:
        home = Path(temp).resolve()/"Image2Project"
        env.update(I2P_OFFLINE="1",I2P_LOCAL_WEB="0",I2P_HOME=str(home))
        for key in ("I2P_WORKSPACE","I2P_RUNS_ROOT"):
            env.pop(key,None)
        subprocess.run([*args,"--no-open"],cwd=temp,env=env,check=True,timeout=120)
        plugin, = (home/"Runtime/plugins").glob("*/image2project-plugin")
        result = json.loads(subprocess.check_output(
            [python,"-IBS",HERE/"checks/check-local.py","--plugin",plugin,"--cad"],
            cwd=temp,env=env,timeout=1100))
        require(result.get("drawing_checks")=="PROFILE_AND_PANEL_PDF_DXF" and result.get("cad")=="2.7.0",
                "CAD or drawing checks missing")
        result.update(platform=sys.platform,lock_sha256=sha(LOCK),version=version,installer_sha256=sha(args[1]))
    receipt = base.parent/"CAD-check.json"
    with tempfile.TemporaryDirectory(dir=base) as space:
        report = Path(space)/"result.json"
        report.write_text(json.dumps(result,indent=2)+"\n",encoding="utf8")
        report.replace(receipt)
    print("PASS - STEP / GLB / PDF / DXF and engineering checks.",flush=True)
    print("Receipt:",receipt,flush=True)


def main():
    require(sys.platform=="win32" and sys.version_info[:3]==(3,12,16),"Use Install.cmd on x64 Windows")
    require(sys.argv[1:] in ([],["--verify-local"],["--check-cad"]), "Unknown setup option")
    verify = sys.argv[1:]==["--verify-local"]
    audit = sys.argv[1:]==["--check-cad"]
    if verify:
        require((HERE/"offline").is_dir() and os.environ.get("I2P_HOME"),"Offline verification needs a test home")
    env = {k:v for k,v in os.environ.items() if k.upper() not in
           {"NODE_OPTIONS","NODE_PATH","I2P_PYTHON","I2P_CAD_PYTHON","PYTHONHOME","PYTHONPATH"}}
    base = (Path(env["LOCALAPPDATA"])/"Image2Project/Engines").resolve()
    if audit:
        require((base/ENGINE/"installed.json").is_file(),
                "Run Install.cmd first.")
    root = install(base,Path(sys.executable).parent,env)
    python, node = root/"python/python.exe",root/"node/node.exe"
    env.update(I2P_PYTHON=str(python),I2P_CAD_PYTHON=str(python))
    check(python,node,env)
    args = [node,HERE/"Image2Project-G44.mjs"]
    info = json.loads(subprocess.check_output([*args,"--verify"],env=env,timeout=40))
    require(info["verified"],"Installer check failed")
    print("Image2Project",info["version"],"| CAD, drawing libraries and solid volume check passed.",flush=True)
    if audit:
        return acceptance(base,python,args,env,info["version"])
    if verify:
        env.update(I2P_OFFLINE="1",I2P_LOCAL_WEB="0")
    subprocess.run([*args,"--no-open" if verify else "--setup"],env=env,check=True)


if __name__=="__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError, zipfile.BadZipFile) as error:
        sys.exit("Setup incomplete. "+str(error))
