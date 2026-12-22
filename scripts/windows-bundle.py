"""Build an offline Windows kit and exercise the extracted installer on Windows."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT/"build"
R = runpy.run_path(str(ROOT/"scripts/windows-runtime.py"))
sha, require = R["sha"], R["require"]


def bundle(cache):
    subprocess.run([sys.executable, "-IB", ROOT/"scripts/desktop-zip.py"],check=True,cwd=ROOT)
    version = (ROOT/"VERSION").read_text().strip()
    specs = [R["PYTHON"],R["NODE"],*R["wheels"]().values()]
    R["acquire"](specs,cache)
    out = BUILD/f"Image2Project-{version}-Windows-x64.zip"
    with TemporaryDirectory(dir=BUILD) as temp:
        kit = Path(temp)/out.name
        with zipfile.ZipFile(BUILD/"Image2Project-G44.zip") as source, zipfile.ZipFile(kit,"w") as z:
            for entry in source.infolist():
                if entry.filename != "Install.command":
                    data = source.read(entry)
                    if entry.filename=="Install.cmd":
                        marker = b'if not defined LOCALAPPDATA goto fail'
                        guard = br'if not exist "%I2P_SOURCE%offline\." goto fail'
                        require(data.count(marker)==1,"Missing offline guard location")
                        data = data.replace(marker,marker+b"\r\n"+guard)
                    z.writestr(entry,data)
            for name,digest in specs:
                data = (cache/name).read_bytes()
                require(hashlib.sha256(data).hexdigest()==digest,"Runtime changed while staging "+name)
                entry = zipfile.ZipInfo("offline/"+name)
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                z.writestr(entry,data)
        with zipfile.ZipFile(kit) as z:
            require(not z.testzip(),"Corrupt desktop archive")
        kit.replace(out)
    return out


def verify(kit):
    require(sys.platform=="win32","Run actual installation checks on Windows x64")
    with TemporaryDirectory() as temp:
        root = Path(temp).resolve()
        app = root/"Desktop CAD – test"
        with zipfile.ZipFile(kit) as z:
            z.extractall(app)
        user = root/"Test user A"
        data = user/"Local"
        home = user/"Image2Project"
        data.mkdir(parents=True)
        system = Path(os.environ["SystemRoot"])
        env = dict(SystemRoot=str(system),WINDIR=str(system),USERPROFILE=str(user),TEMP=temp,TMP=temp,
                   LOCALAPPDATA=str(data),APPDATA=str(user/"Roaming"),I2P_HOME=str(home),
                   PROCESSOR_ARCHITECTURE=os.environ["PROCESSOR_ARCHITECTURE"],
                   PATH=str(system/"System32"),COMSPEC=str(system/"System32/cmd.exe"),
                   PATHEXT=".COM;.EXE;.BAT;.CMD",I2P_LOCAL_WEB="0",I2P_OFFLINE="1")
        for _ in range(2):
            subprocess.run([env["COMSPEC"],"/d","/c","Install.cmd","--verify-local"],cwd=app,env=env,
                           check=True,timeout=1200,stdin=subprocess.DEVNULL)
        engine = data/"Image2Project/Engines"/R["ENGINE"]
        python = engine/"python/python.exe"
        env.update(I2P_PYTHON=str(python),I2P_CAD_PYTHON=str(python))
        plugin, = (home/"Runtime/plugins").glob("*/image2project-plugin")
        require((python.parent/"msvcp140.dll").is_file(),"Application-local C++ runtime missing")
        subprocess.run([env["COMSPEC"],"/d","/c","Check-CAD.cmd"],cwd=app,env=env,
                       check=True,timeout=1300,stdin=subprocess.DEVNULL)
        result = json.loads((data/"Image2Project/CAD-check.json").read_bytes())
        require(result["installer_sha256"]==sha(app/"Image2Project-G44.mjs")
                and result["version"]==(plugin/"VERSION").read_text().strip()
                and result["drawing_checks"]=="PROFILE_AND_PANEL_PDF_DXF" and result["cad"]=="2.7.0",
                "CAD or drawing checks missing")
        result.update(installed_twice=True,desktop_sha256=sha(kit),revision=os.environ.get("GITHUB_SHA"))
        print(json.dumps(result))
        kit.with_suffix(".json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8")


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,default=BUILD/"windows-downloads")
    parser.add_argument("--verify",action="store_true",help="Install twice and run the actual Windows CAD checks")
    args = parser.parse_args()
    kit = bundle(args.cache.resolve())
    print(kit,sha(kit),flush=True)
    if args.verify:
        verify(kit)
