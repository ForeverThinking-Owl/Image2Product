"""Stage one private release set from two clean sources. Never upload, tag or deploy."""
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
LOCK = "skills/image2project/scripts/core.lock.json"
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


def run(directory, *args, **env):
    output = subprocess.check_output(args, cwd=directory, env=dict(os.environ, **env), text=True)
    return json.loads(output)


def verify_release(out, expected):
    require(out == out.resolve() and out.is_dir() and not any(p.is_symlink() for p in out.rglob("*")),
            "Release contains a link")
    require({p.name for p in out.iterdir()} == {"client", "engineering", "field", "RELEASE.json"},
            "Unexpected release contents")
    index = out/"RELEASE.json"
    require(index.is_file() and digest(index) == expected, "Untrusted release receipt")
    receipt = data(index)
    require(receipt["schema"] == "i2p-release-set/1", "Wrong release schema")
    # A detached digest protects the indexes. Never execute code from a transferred release.
    for kind in ("client", "engineering", "field"):
        target = out/kind
        client = kind == "client"
        manifest = target/("BUILD.json" if client else "SHA256SUMS.json")
        sha = receipt["client"]["manifest_sha256"] if client else receipt["manifest_sha256"][kind]
        require(manifest.is_file() and digest(manifest) == sha, "Wrong "+kind+" manifest")
        files = data(manifest)["files"] if client else data(manifest)
        actual = {}
        for file in target.rglob("*"):
            if file == manifest or file.is_dir():
                continue
            require(file.is_file(), "Unexpected file type")
            actual[file.relative_to(target).as_posix()] = digest(file)
        require(files == actual, "Changed "+kind+" release files")
        info = data(target/"BUILD.json")
        require(info["version"] == receipt["version"] and info["core"] == receipt["core"], "Version mismatch")
        if client:
            require(files[INSTALLER] == receipt["client"]["installer_sha256"], "Wrong installer")
        else:
            require(info["kind"] == kind and info["revision"] == receipt["cloud_revision"], "Wrong service")
    return dict(version=receipt["version"], sha256=expected, installer_sha256=receipt["client"]["installer_sha256"])


def release(cloud, out):
    require(not os.path.lexists(out) and out.resolve() == out and out.parent.is_dir() and
            all(repo not in out.parents for repo in (cloud, CLIENT)), "Use a new directory outside both sources")
    app_sha = revision(CLIENT, "I2P_CLIENT_REVISION")
    cloud_sha = revision(cloud, "I2P_CLOUD_REVISION")
    version = run(CLIENT, "node", "scripts/version.mjs", "--cloud", str(cloud))["version"]
    core = data(CLIENT/LOCK)
    require(core == data(cloud/"core.lock.json"), "Client and service Core locks differ")
    with tempfile.TemporaryDirectory(dir=out.parent) as folder:
        stage = Path(folder)/"set"
        stage.mkdir()
        client = run(CLIENT, "node", "scripts/build.mjs")
        shutil.copytree(CLIENT/"dist", stage/"client", symlinks=True)
        verified = run(CLIENT, "node", "scripts/build.mjs", "--verify", I2P_VERIFY_DIR=str(stage/"client"))
        require(client == verified, "Client changed during build")
        cli = data(stage/"client/BUILD.json")["cli"]
        connector = data(stage/"client/image2project-doubao/com.doubao/cli.json")["connectors"]["image2project"]
        require(cli["version"] == version and set(connector) == {"versionCheck"} and
                set(connector["versionCheck"]) == {"linux", "win32", "darwin", "default"} and
                all(commands == ["image2project --verify-client "+version+" "+cli["sha256"]]
                    for commands in connector["versionCheck"].values()), "Wrong desktop CLI reference")
        require(client["installer_sha256"] == digest(stage/"client"/INSTALLER), "Installer mismatch")
        records = {}
        for kind in ("engineering", "field"):
            def command(action, *args):
                return run(cloud, sys.executable, "-IB", "ops/release.py", action, str(stage/kind),
                           "--kind", kind, *args, I2P_CLOUD_REVISION=cloud_sha)
            item = command("build")
            require(item == command("verify", "--sha256", item["sha256"]) and item["version"] == version
                    and item["revision"] == cloud_sha and item["core"] == core, "Incompatible "+kind)
            records[kind] = item["sha256"]
        require(app_sha == revision(CLIENT, "I2P_CLIENT_REVISION") and
                cloud_sha == revision(cloud, "I2P_CLOUD_REVISION"), "Sources changed during build")
        receipt = dict(schema="i2p-release-set/1", version=version, client_revision=app_sha,
                       cloud_revision=cloud_sha, core=core, client=client, manifest_sha256=records)
        index = stage/"RELEASE.json"
        index.write_text(json.dumps(receipt, indent=2, sort_keys=True)+"\n", encoding="utf8")
        result = verify_release(stage, digest(index))
        require(not os.path.lexists(out), "Destination already exists")
        stage.rename(out)
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--cloud", type=Path)
    mode.add_argument("--verify", metavar="RECEIPT_SHA256")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    destination = Path(os.path.abspath(args.out))
    print(json.dumps(verify_release(destination, args.verify) if args.verify is not None
                     else release(args.cloud.resolve(), destination)))
