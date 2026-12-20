"""Stage a verified desktop release from a clean source. Never upload, tag or deploy."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

CLIENT = Path(__file__).resolve().parents[1]
LOCK = "skills/image2project/scripts/desktop.lock.json"
INSTALLER = "Image2Project-G44.mjs"


def require(value, message):
    if not value:
        raise ValueError(message)


def data(file):
    return json.loads(file.read_text(encoding="utf8"))


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def revision(directory, key):
    sha = os.environ.get(key)
    if (directory/".git").exists():
        def git(*args):
            return subprocess.check_output(["git", *args], cwd=directory, text=True).strip()
        require(not git("status", "--porcelain", "--untracked-files=all"), "Dirty release source "+directory.name)
        head = git("rev-parse", "HEAD")
        require(sha in (None, head), "Unexpected HEAD in "+directory.name)
        sha = head
    require(sha and re.fullmatch("[0-9a-f]{40}", sha), "Use clean Git checkouts or verified exports with "+key)
    return sha


def verify_release(out, expected):
    require(out == out.resolve() and out.is_dir() and not any(p.is_symlink() for p in out.rglob("*")),
            "Release contains a link")
    require({p.name for p in out.iterdir()} == {"client", "RELEASE.json"},
            "Unexpected release contents")
    index = out/"RELEASE.json"
    require(index.is_file() and digest(index) == expected, "Untrusted release receipt")
    receipt = data(index)
    require(receipt["schema"] == "i2p-desktop-release/1", "Wrong release schema")
    # A detached digest protects the indexes. Never execute code from a transferred release.
    target = out/"client"
    manifest = target/"BUILD.json"
    require(manifest.is_file() and digest(manifest)==receipt["client"]["manifest_sha256"],"Wrong client manifest")
    info = data(manifest)
    require(info["version"]==receipt["version"] and info["calculations"]==receipt["calculations"],"Version mismatch")
    actual = {}
    for file in target.rglob("*"):
        if file==manifest or file.is_dir():
            continue
        require(file.is_file(),"Unexpected file type")
        actual[file.relative_to(target).as_posix()] = digest(file)
    require(len(actual)==receipt["client"]["files"] and info["files"]==actual and
            actual[INSTALLER]==receipt["client"]["installer_sha256"],
            "Changed desktop release files")
    return dict(version=receipt["version"], sha256=expected, installer_sha256=receipt["client"]["installer_sha256"])


def release(out):
    require(not os.path.lexists(out) and out.resolve() == out and out.parent.is_dir() and
            CLIENT not in out.parents, "Use a new directory outside the source")
    app_sha = revision(CLIENT, "I2P_CLIENT_REVISION")
    calculations = data(CLIENT/LOCK)["calculations"]
    with tempfile.TemporaryDirectory(dir=out.parent) as folder:
        stage = Path(folder)/"set"
        stage.mkdir()
        client = json.loads(subprocess.check_output(["node", "scripts/build.mjs"], cwd=CLIENT))
        version = client["version"]
        shutil.copytree(CLIENT/"dist", stage/"client", symlinks=True)
        # Test the staged plugin with no site packages, host profile or sibling checkout.
        subprocess.run([sys.executable, "-IBS", CLIENT/"scripts/check-local.py",
                        "--plugin", stage/"client/image2project-plugin"], cwd=stage,
                       check=True, stdout=subprocess.DEVNULL, timeout=60)
        cli = data(stage/"client/BUILD.json")["cli"]
        connector = data(stage/"client/image2project-doubao/com.doubao/cli.json")["connectors"]["image2project"]
        require(cli["version"] == version and set(connector) == {"versionCheck"} and
                set(connector["versionCheck"]) == {"linux", "win32", "darwin", "default"} and
                all(commands == ["image2project --verify-client "+version+" "+cli["sha256"]]
                    for commands in connector["versionCheck"].values()), "Wrong desktop CLI reference")
        require(app_sha==revision(CLIENT,"I2P_CLIENT_REVISION"),"Source changed during build")
        receipt = dict(schema="i2p-desktop-release/1",version=version,client_revision=app_sha,calculations=calculations,client=client)
        index = stage/"RELEASE.json"
        index.write_text(json.dumps(receipt, indent=2, sort_keys=True)+"\n", encoding="utf8")
        result = verify_release(stage, digest(index))
        require(not os.path.lexists(out), "Destination already exists")
        stage.rename(out)
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", metavar="RECEIPT_SHA256")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    destination = Path(os.path.abspath(args.out))
    print(json.dumps(verify_release(destination, args.verify) if args.verify is not None
                     else release(destination)))
