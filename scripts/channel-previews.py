"""Create private host candidates from the verified desktop build. No registry access."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT/"dist"
PORTABLE = "image2project-plugin"
DSH = "dsh-image2project"


def digest(body):
    return hashlib.sha256(body).hexdigest()


def build():
    summary = json.loads(subprocess.check_output(["node","scripts/build.mjs","--verify"],cwd=ROOT))
    manifest = (DIST/"BUILD.json").read_bytes()
    if digest(manifest) != summary["manifest_sha256"]:
        raise ValueError("Build changed")
    files = json.loads(manifest)["files"]
    version = summary["version"]
    common = {"LICENSE", "THIRD-PARTY.txt", "VERSION"}
    skill = {key.split("/", 1)[1] for key in files if key.startswith(PORTABLE+"/skills/image2project/")}
    channels = {
        "Codex": common | skill | {"plugin.json", "mcp.json", ".codex-plugin/plugin.json",
                                   ".agents/plugins/marketplace.json"},
        "WorkBuddy": common | skill,
        "Qwen-Code": common | skill | {"qwen-extension.json"},
        "Pi": common | skill | {"platforms/pi/index.mjs", "package.json"},
        "DeepSeek-Harness": {key.split("/", 1)[1] for key in files if key.startswith(DSH+"/")},
    }
    output = ROOT/"build"/("channels-"+version)
    output.parent.mkdir(exist_ok=True)
    receipts = {}
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp)/"packages"
        stage.mkdir()
        for host, paths in channels.items():
            source = DSH if host=="DeepSeek-Harness" else PORTABLE
            target = stage/("Image2Project-"+host+"-"+version+".zip")
            with zipfile.ZipFile(target, "w") as archive:
                for relative in sorted(paths):
                    key = source+"/"+relative
                    content = (DIST/key).read_bytes()
                    if digest(content) != files[key] or "claude" in relative.lower():
                        raise ValueError("Unexpected input "+key)
                    if host == "WorkBuddy":
                        relative = relative.removeprefix("skills/")
                        if relative in common:
                            relative = "image2project/"+relative
                    item = zipfile.ZipInfo(relative)
                    item.create_system = 3
                    item.external_attr = (0o100755 if relative.endswith("/image2project.mjs") else 0o100644)<<16
                    archive.writestr(item,content,compress_type=zipfile.ZIP_DEFLATED)
            with zipfile.ZipFile(target) as archive:
                if archive.testzip() or len(set(archive.namelist())) != len(paths):
                    raise ValueError("Invalid archive")
            receipts[target.name] = digest(target.read_bytes())
        report = dict(version=version, status="PRIVATE_HOST_TEST", build=summary, archives=receipts)
        (stage/"channels.json").write_text(json.dumps(report,indent=2)+"\n", encoding="utf8")
        if output.exists():
            if output.is_symlink() or {p.name for p in output.iterdir()} != {p.name for p in stage.iterdir()}:
                raise ValueError("Preserve the existing output before rebuilding")
            for path in stage.iterdir():
                if (output/path.name).is_symlink() or (output/path.name).read_bytes()!=path.read_bytes():
                    raise ValueError("Existing candidates differ. Preserve them and use a clean build directory.")
        else:
            stage.rename(output)
    print(json.dumps(report))


if __name__=="__main__":
    build()
