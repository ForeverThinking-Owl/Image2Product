"""Check synchronized release metadata without network access."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
version = (ROOT / "VERSION").read_text().strip()
release = json.loads((ROOT / "RELEASE.json").read_text())
assert release["version"] == version
for path in ("package.json", "packages/dsh-image2project/package.json", "plugin.json",
             ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "platforms/doubao/plugin.json"):
    assert json.loads((ROOT / path).read_text())["version"] == version, path
manifest = (ROOT / "packages/dsh-image2project/src/manifest.js").read_text()
assert f"PLUGIN_VERSION = '{version}'" in manifest
assert f"## {version}" in (ROOT / "CHANGELOG.md").read_text()
core = ROOT / "packages/dsh-image2project/src"
import re
python_version = re.sub(r'-alpha\.(\d+)
for file in (core / "industrial/tools.js", core / "legacy/tools.js"):
    registered.extend(re.findall(r"name:\s*['\"](i2p_[^'\"]+)['\"]", file.read_text()))
active = [x for x in registered if x not in {"i2p_save_parts", "i2p_build_parts", "i2p_patterns"}]
assert len(active) == len(set(active)) == release["tools"]
catalog = json.loads((core / "industrial/catalog.json").read_text())
assert sum(len(c["providers"]) for c in catalog["capabilities"]) == release["provider_inventory"]
assert len(re.findall(r"^add\('", (core / "industrial/math/registry.js").read_text(), re.M)) == release["algorithms"]
knowledge = json.loads((core / "industrial/math/knowledge/catalog.json").read_text())
assert knowledge["catalog_version"] == release["math_knowledge"]["catalog_version"]
assert len(knowledge["kinds"]) == release["math_knowledge"]["kinds"]
assert len(knowledge["entries"]) == release["math_knowledge"]["entries"]
assert sum(e["kind"] == "empirical_formula" for e in knowledge["entries"]) == release["math_knowledge"]["empirical_formulas"]
assert knowledge["precision"]["max_decimal_places"] == release["math_knowledge"]["max_display_decimal_places"] == 8
native = release["native_kernel"]
dispatch_source = (core / "industrial/math/native-execution.js").read_text()
assert f"NATIVE_VERSION='i2p-native/{native}'" in dispatch_source
native_build = (ROOT / "packages/dsh-image2project/native/CMakeLists.txt").read_text()
assert f"VERSION {native}" in native_build
native_main = (ROOT / "packages/dsh-image2project/native/main.cpp").read_text()
assert f"i2p-native/{native}" in native_main
lock = json.loads((core / "industrial/connections/lock.json").read_text())
assert f'"native_kernel": "{native}"' in json.dumps(lock)
native_ids = re.findall(r"^\s*\['([^']+)',\{op:", dispatch_source, re.M)
assert len(native_ids) == len(set(native_ids))
native_only = re.search(r"const nativeOnly=new Set\(\[(.*?)\]\)", dispatch_source)
required_ids = re.findall(r"'([^']+)'", native_only.group(1))
assert set(required_ids) <= set(native_ids)
assert release["native_dispatch"] == {
    "preferred": len(native_ids) - len(required_ids),
    "required": len(required_ids),
    "compatibility_only": release["algorithms"] - len(native_ids),
}
print(f"Release metadata consistent: {version}, {len(active)} tools, native {native}")
, r'a\1', version)
python_version = re.sub(r'-beta\.(\d+)
for file in (core / "industrial/tools.js", core / "legacy/tools.js"):
    registered.extend(re.findall(r"name:\s*['\"](i2p_[^'\"]+)['\"]", file.read_text()))
active = [x for x in registered if x not in {"i2p_save_parts", "i2p_build_parts", "i2p_patterns"}]
assert len(active) == len(set(active)) == release["tools"]
catalog = json.loads((core / "industrial/catalog.json").read_text())
assert sum(len(c["providers"]) for c in catalog["capabilities"]) == release["provider_inventory"]
assert len(re.findall(r"^add\('", (core / "industrial/math/registry.js").read_text(), re.M)) == release["algorithms"]
knowledge = json.loads((core / "industrial/math/knowledge/catalog.json").read_text())
assert knowledge["catalog_version"] == release["math_knowledge"]["catalog_version"]
assert len(knowledge["kinds"]) == release["math_knowledge"]["kinds"]
assert len(knowledge["entries"]) == release["math_knowledge"]["entries"]
assert sum(e["kind"] == "empirical_formula" for e in knowledge["entries"]) == release["math_knowledge"]["empirical_formulas"]
assert knowledge["precision"]["max_decimal_places"] == release["math_knowledge"]["max_display_decimal_places"] == 8
native = release["native_kernel"]
dispatch_source = (core / "industrial/math/native-execution.js").read_text()
assert f"NATIVE_VERSION='i2p-native/{native}'" in dispatch_source
native_build = (ROOT / "packages/dsh-image2project/native/CMakeLists.txt").read_text()
assert f"VERSION {native}" in native_build
native_main = (ROOT / "packages/dsh-image2project/native/main.cpp").read_text()
assert f"i2p-native/{native}" in native_main
lock = json.loads((core / "industrial/connections/lock.json").read_text())
assert f'"native_kernel": "{native}"' in json.dumps(lock)
native_ids = re.findall(r"^\s*\['([^']+)',\{op:", dispatch_source, re.M)
assert len(native_ids) == len(set(native_ids))
native_only = re.search(r"const nativeOnly=new Set\(\[(.*?)\]\)", dispatch_source)
required_ids = re.findall(r"'([^']+)'", native_only.group(1))
assert set(required_ids) <= set(native_ids)
assert release["native_dispatch"] == {
    "preferred": len(native_ids) - len(required_ids),
    "required": len(required_ids),
    "compatibility_only": release["algorithms"] - len(native_ids),
}
print(f"Release metadata consistent: {version}, {len(active)} tools, native {native}")
, r'b\1', python_version)
python_version = re.sub(r'-rc\.(\d+)
for file in (core / "industrial/tools.js", core / "legacy/tools.js"):
    registered.extend(re.findall(r"name:\s*['\"](i2p_[^'\"]+)['\"]", file.read_text()))
active = [x for x in registered if x not in {"i2p_save_parts", "i2p_build_parts", "i2p_patterns"}]
assert len(active) == len(set(active)) == release["tools"]
catalog = json.loads((core / "industrial/catalog.json").read_text())
assert sum(len(c["providers"]) for c in catalog["capabilities"]) == release["provider_inventory"]
assert len(re.findall(r"^add\('", (core / "industrial/math/registry.js").read_text(), re.M)) == release["algorithms"]
knowledge = json.loads((core / "industrial/math/knowledge/catalog.json").read_text())
assert knowledge["catalog_version"] == release["math_knowledge"]["catalog_version"]
assert len(knowledge["kinds"]) == release["math_knowledge"]["kinds"]
assert len(knowledge["entries"]) == release["math_knowledge"]["entries"]
assert sum(e["kind"] == "empirical_formula" for e in knowledge["entries"]) == release["math_knowledge"]["empirical_formulas"]
assert knowledge["precision"]["max_decimal_places"] == release["math_knowledge"]["max_display_decimal_places"] == 8
native = release["native_kernel"]
dispatch_source = (core / "industrial/math/native-execution.js").read_text()
assert f"NATIVE_VERSION='i2p-native/{native}'" in dispatch_source
native_build = (ROOT / "packages/dsh-image2project/native/CMakeLists.txt").read_text()
assert f"VERSION {native}" in native_build
native_main = (ROOT / "packages/dsh-image2project/native/main.cpp").read_text()
assert f"i2p-native/{native}" in native_main
lock = json.loads((core / "industrial/connections/lock.json").read_text())
assert f'"native_kernel": "{native}"' in json.dumps(lock)
native_ids = re.findall(r"^\s*\['([^']+)',\{op:", dispatch_source, re.M)
assert len(native_ids) == len(set(native_ids))
native_only = re.search(r"const nativeOnly=new Set\(\[(.*?)\]\)", dispatch_source)
required_ids = re.findall(r"'([^']+)'", native_only.group(1))
assert set(required_ids) <= set(native_ids)
assert release["native_dispatch"] == {
    "preferred": len(native_ids) - len(required_ids),
    "required": len(required_ids),
    "compatibility_only": release["algorithms"] - len(native_ids),
}
print(f"Release metadata consistent: {version}, {len(active)} tools, native {native}")
, r'rc\1', python_version)
python_init = (ROOT / 'packages/dsh-image2project/engine/domain/src/i2p_domain/__init__.py').read_text()
assert f'__version__ = "{python_version}"' in python_init
registered = []
for file in (core / "industrial/tools.js", core / "legacy/tools.js"):
    registered.extend(re.findall(r"name:\s*['\"](i2p_[^'\"]+)['\"]", file.read_text()))
active = [x for x in registered if x not in {"i2p_save_parts", "i2p_build_parts", "i2p_patterns"}]
assert len(active) == len(set(active)) == release["tools"]
catalog = json.loads((core / "industrial/catalog.json").read_text())
assert sum(len(c["providers"]) for c in catalog["capabilities"]) == release["provider_inventory"]
assert len(re.findall(r"^add\('", (core / "industrial/math/registry.js").read_text(), re.M)) == release["algorithms"]
knowledge = json.loads((core / "industrial/math/knowledge/catalog.json").read_text())
assert knowledge["catalog_version"] == release["math_knowledge"]["catalog_version"]
assert len(knowledge["kinds"]) == release["math_knowledge"]["kinds"]
assert len(knowledge["entries"]) == release["math_knowledge"]["entries"]
assert sum(e["kind"] == "empirical_formula" for e in knowledge["entries"]) == release["math_knowledge"]["empirical_formulas"]
assert knowledge["precision"]["max_decimal_places"] == release["math_knowledge"]["max_display_decimal_places"] == 8
native = release["native_kernel"]
dispatch_source = (core / "industrial/math/native-execution.js").read_text()
assert f"NATIVE_VERSION='i2p-native/{native}'" in dispatch_source
native_build = (ROOT / "packages/dsh-image2project/native/CMakeLists.txt").read_text()
assert f"VERSION {native}" in native_build
native_main = (ROOT / "packages/dsh-image2project/native/main.cpp").read_text()
assert f"i2p-native/{native}" in native_main
lock = json.loads((core / "industrial/connections/lock.json").read_text())
assert f'"native_kernel": "{native}"' in json.dumps(lock)
native_ids = re.findall(r"^\s*\['([^']+)',\{op:", dispatch_source, re.M)
assert len(native_ids) == len(set(native_ids))
native_only = re.search(r"const nativeOnly=new Set\(\[(.*?)\]\)", dispatch_source)
required_ids = re.findall(r"'([^']+)'", native_only.group(1))
assert set(required_ids) <= set(native_ids)
assert release["native_dispatch"] == {
    "preferred": len(native_ids) - len(required_ids),
    "required": len(required_ids),
    "compatibility_only": release["algorithms"] - len(native_ids),
}
print(f"Release metadata consistent: {version}, {len(active)} tools, native {native}")
