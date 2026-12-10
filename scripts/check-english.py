"""Reject authored Han-script text in tracked repository files.

Language-neutral code, technical symbols and multilingual user evidence are allowed.
The small legacy recognition/color alias tables retain escaped Unicode for compatibility;
this is not permission to conceal authored prose in escapes. User runs and vendored
third-party sources are not authored repository text.
"""
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parent.parent
han = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U000323af]")
extensions = {".md", ".json", ".js", ".mjs", ".py", ".h", ".hpp", ".c", ".cpp", ".yml", ".yaml", ".txt", ".toml", ".html", ".svg", ".csv"}
files = subprocess.check_output(["git", "ls-files", "-z"], cwd=root).decode("utf-8").split("\0")
violations = []
for name in filter(None, files):
    if name.startswith(("packages/dsh-image2project/assets/three/", "third_party/")):
        continue
    file = root / name
    if file.suffix not in extensions and file.name not in {"VERSION", "LICENSE", ".gitignore", ".gitattributes", "CMakeLists.txt"}:
        continue
    for number, line in enumerate(file.read_text(encoding="utf-8").splitlines(), 1):
        if han.search(line):
            violations.append(f"{name}:{number}")
if violations:
    raise SystemExit("Non-English authored Han-script text found:\n" + "\n".join(violations))
print("English source audit passed (Han-script check; not a semantic language classifier).")
