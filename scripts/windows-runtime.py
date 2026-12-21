"""Install pinned Windows dependencies per user. Never write a host profile here."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

ENGINE = "win64-py31216-node24240-pil1300-r1"
NODE = ("https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip",
        "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc")
PIL = ("https://files.pythonhosted.org/packages/ff/cd/73a79ecdc822076002eb24b5e1e4a530b0bb5310fcb6d239abbec877110b/pillow-13.0.0-cp312-cp312-win_amd64.whl",
       "ff3fe9eb621fbb9db4c4be33ab946f6bac5f98ab50ca8d3260503653656c961b")
HERE = Path(__file__).resolve().parent


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(spec, cache):
    url, expected = spec
    name = url.rsplit("/", 1)[1]
    dest = cache/name
    if dest.is_file() and sha(dest) == expected:
        return dest
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        source = HERE/"offline"/name
        work = Path(tmp)/name
        if source.is_file():
            shutil.copyfile(source, work)
        else:
            print("Downloading", name, flush=True)
            with urllib.request.urlopen(url, timeout=60) as response, work.open("xb") as output:
                require(response.geturl().startswith("https://"), "HTTPS required")
                while chunk := response.read(1024*1024):
                    require(output.tell()+len(chunk) <= 100*1024**2, "Unexpected download size")
                    output.write(chunk)
        require(sha(work) == expected, "Download verification failed for "+name)
        work.replace(dest)
    return dest


def extract(archive, directory, node=False):
    with zipfile.ZipFile(archive) as z:
        for item in z.infolist():
            if item.is_dir():
                continue
            name = item.filename
            if node:
                if name not in ("node-v24.24.0-win-x64/node.exe", "node-v24.24.0-win-x64/LICENSE"):
                    continue
                name = name.split("/", 1)[1]
            require(not stat.S_ISLNK(item.external_attr >> 16) and not any(
                x in ("", ".", "..") for x in name.split("/")) and not set(name) & set(":\\"),
                "Unexpected runtime archive path")
            dest = directory/name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with z.open(item) as src, dest.open("xb") as out:
                shutil.copyfileobj(src, out)


def inventory(root):
    items = {}
    for file in root.rglob("*"):
        require(not file.is_symlink() and not file.is_junction(), "Linked runtime entry")
        if file.is_file() and "__pycache__" not in file.parts:
            items[file.relative_to(root).as_posix()] = sha(file)
    return items


def install(base, python_source):
    cache = base/"Downloads"
    cache.mkdir(parents=True, exist_ok=True)
    target = base/ENGINE
    with tempfile.TemporaryDirectory(dir=base) as temp:
        stage = Path(temp)/"stage"
        shutil.copytree(python_source, stage/"python")
        extract(fetch(NODE, cache), stage/"node", node=True)
        extract(fetch(PIL, cache), stage/"python/Lib/site-packages")
        require((stage/"node/LICENSE").is_file(), "Node license missing")
        if target.exists():
            require(target.resolve() == target and inventory(target) == inventory(stage),
                    "Existing runtime differs. Close clients and preserve the modified folder for review.")
        else:
            stage.rename(target)
    return target


def main():
    require(sys.platform == "win32" and sys.version_info[:3] == (3,12,16), "Use Install.cmd on x64 Windows")
    base = (Path(os.environ["LOCALAPPDATA"])/"Image2Project/Engines").resolve()
    root = install(base, Path(sys.executable).parent)
    python, node = root/"python/python.exe", root/"node/node.exe"
    installer = HERE/"Image2Project-G44.mjs"
    env = dict(os.environ, I2P_PYTHON=str(python))
    for key in ("NODE_OPTIONS", "NODE_PATH"):
        env.pop(key, None)
    subprocess.run([python, "-IB", "-c", "import sqlite3, PIL.Image, tomllib"], check=True, timeout=20)
    args = [node, installer]
    info = json.loads(subprocess.check_output([*args, "--verify"], env=env, timeout=40))
    require(info["verified"], "Installer check failed")
    print("Image2Project", info["version"], "| Python, SQLite, Pillow and Node verified.", flush=True)
    print("CAD and drawing workers are separate. No host is connected until you choose one.")
    subprocess.run([*args, "--setup"], env=env, check=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError, zipfile.BadZipFile) as error:
        sys.exit("Setup incomplete. "+str(error))
