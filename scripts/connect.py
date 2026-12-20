"""Installer-only host setup. Never execute commands from an existing profile."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
import time

NAME = "image2project"
HOSTS = ("workbuddy", "pi", "dsh", "qwen", "claude-desktop", "codex")
TOOLS = {"i2p_project_start", "i2p_project_continue", "i2p_discover", "i2p_compute", "i2p_observe", "i2p_record", "i2p_artifact", "i2p_experience_capture"}


class Problem(Exception):
    pass


def require(condition, code="CUSTOM_CONFIG"):
    if not condition:
        raise Problem(code)


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "DUPLICATE_KEY")
    return result


def parse(data):
    return json.loads(data, object_pairs_hook=unique, parse_constant=lambda _: require(False, "INVALID_JSON"))


def safe_dir(directory):
    require(directory.is_absolute() and directory.resolve() == directory, "UNSAFE_DIRECTORY")


def read(file):
    safe_dir(file.parent)
    try:
        info = file.lstat()
    except FileNotFoundError:
        return None
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= 4*1024*1024
            and file.resolve() == file, "UNSAFE_CONFIG")
    return file.read_bytes()


def replace(file, original, body):
    safe_dir(file.parent)
    file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as stream:
        tmp = Path(stream.name)
        stream.write(body)
        stream.flush()
        os.fsync(stream.fileno())
    try:
        require(read(file) == original, "CONFIG_CHANGED")
        if original is None:
            os.link(tmp, file)
        else:
            os.replace(tmp, file)
    finally:
        tmp.unlink(missing_ok=True)


def publish(changes):
    """Restore only files this setup still owns if a later write fails."""
    written = []
    try:
        for file, before, after in changes:
            if before == after:
                continue
            replace(file, before, after)
            written.append((file, before, after))
            require(read(file) == after, "CONFIG_CHANGED")
    except BaseException:
        for file, before, after in reversed(written):
            if read(file) != after:
                continue
            if before is None:
                file.unlink()
            else:
                replace(file, after, before)
        raise


def probe(server, index):
    # Isolate the probe from the host session and keep even the viewer offline.
    args = {"name":"i2p_project_continue", "arguments":{"project_id":"workspace"}}
    hello = dict(protocolVersion="2025-06-18", capabilities={}, clientInfo=dict(name="i2p-setup",version="1"))
    messages = [dict(jsonrpc="2.0", id=1, method="initialize", params=hello),
                dict(jsonrpc="2.0", method="notifications/initialized"),
                dict(jsonrpc="2.0", id=2, method="tools/list"),
                dict(jsonrpc="2.0", id=3, method="tools/call", params=args),
                dict(jsonrpc="2.0", id=4, method="tools/call", params=dict(name=args["name"],
                     arguments=dict(project_id="environment")))]
    env = {**os.environ, **server["env"], "I2P_OFFLINE":"1", "I2P_LOCAL_WEB":"0"}
    env.pop("I2P_CONNECTOR", None)
    data = b"".join((json.dumps(m)+"\n").encode() for m in messages)
    reply = subprocess.run([server["command"], *server["args"]], input=data, env=env,
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=55)
    require(reply.returncode == 0, "MCP_START_FAILED")
    frames = [json.loads(line) for line in reply.stdout.splitlines()]
    require([f.get("id") for f in frames] == [1,2,3,4] and all("result" in f for f in frames), "MCP_PROTOCOL")
    init, listing, call, probe_result = [f["result"] for f in frames]
    require(init["serverInfo"]["name"] == NAME and init["protocolVersion"] == hello["protocolVersion"], "MCP_PROTOCOL")
    require(len(listing["tools"]) == len(TOOLS) and {t["name"] for t in listing["tools"]} == TOOLS, "MCP_TOOLS")
    result = call.get("structuredContent", {})
    require(not call.get("isError") and result.get("ok") and result.get("execution") == "local" and
            result["workspace"]["index"] == index and Path(index).is_file(), "MCP_WORKSPACE")
    status = probe_result.get("structuredContent", {})
    require(not probe_result.get("isError") and status.get("ok") and status.get("execution")=="local"
            and status.get("workspace_writable") and status.get("engineering")=="local"
            and status.get("storage")=="local", "MCP_ENVIRONMENT")
    calculation = status.get("calculation", {})
    require(calculation.get("mode") == "local" and calculation.get("lifecycle") == "in_process"
            and calculation.get("status") == "READY" and calculation.get("format") == "i2p-local-evidence/1"
            and calculation.get("backend") == "python_stdlib"
            and re.fullmatch("[0-9a-f]{64}", calculation.get("engine_sha256", "")), "MCP_ENVIRONMENT")
    return dict(protocol=init["protocolVersion"], tools=sorted(TOOLS), workspace=index,
                calculation=calculation, cad=status["cad"]), Path(result["workspace"]["config"])


def update_binding(old, server):
    # Keep host-managed enablement, trust, restrictions and timeouts untouched.
    require(isinstance(old, dict) and old.get("type", "stdio") == "stdio" and
            not set(old).intersection(("url","httpUrl","serverUrl")))
    args, env = old.get("args"), old.get("env", {})
    settings = {"I2P_CORE_URL","I2P_CORE_SHA256","I2P_CORE_MODE","I2P_CAD_MODE","I2P_CAD_PYTHON"}
    require(isinstance(args,list) and len(args) in (2,4) and args[-1]=="project-mcp" and
            isinstance(args[0],str) and Path(args[0]).is_absolute() and
            Path(str(old.get("command",""))).name.lower() in ("node","node.exe") and
            isinstance(env,dict) and not set(env)-set(server["env"])-settings-{"I2P_OFFLINE","I2P_LOCAL_WEB","I2P_PYTHON"})
    script = Path(args[0])
    home = Path(server["env"]["I2P_HOME"])
    runtime = home/"Runtime"
    require("cwd" not in old and ".." not in script.parts)
    if len(args)==4:
        require(server["env"]["I2P_CONNECTOR"]=="workbuddy" and script==runtime/"workbuddy.mjs"
                and re.fullmatch(r"[0-9][a-z0-9.-]*-[a-f0-9]{12}",args[1])
                and re.fullmatch("[a-f0-9]{64}",args[2]))
    else:
        require(script.parts[-5:]==("image2project-plugin","skills",NAME,"scripts","image2project.mjs")
                and script.parents[5]==runtime/"plugins")
    # Accept obsolete managed endpoint keys on upgrade, but never propagate them.
    if "I2P_CAD_PYTHON" in env:
        require(isinstance(env["I2P_CAD_PYTHON"],str))
        server["env"].setdefault("I2P_CAD_PYTHON",env["I2P_CAD_PYTHON"])
    for key in ("I2P_HOME","I2P_WORKSPACE","I2P_RUNS_ROOT"):
        require(key not in env or env[key] == server["env"].get(key))
    for key, restrictive in (("I2P_OFFLINE","1"),("I2P_LOCAL_WEB","0")):
        if env.get(key) == restrictive:
            server["env"][key] = restrictive
    return {**old,**server}


def patch(text, fields, value):
    """Change only the selected JSON value. Preserve unrelated bytes and numeric precision."""
    decoder = json.JSONDecoder()
    def skip(i):
        while i < len(text) and text[i].isspace():
            i += 1
        return i
    i = skip(0)
    for n, field in enumerate(fields):
        require(text[i] == "{")
        i = skip(i+1)
        comma = ""
        while text[i] != "}":
            key, end = decoder.raw_decode(text,i)
            i = skip(skip(end)+1)
            _, end = decoder.raw_decode(text,i)
            if key == field:
                if n == len(fields)-1:
                    return text[:i]+json.dumps(value,ensure_ascii=False)+text[end:]
                break
            comma = ","
            i = skip(end)
            if text[i] == ",":
                i = skip(i+1)
        else:
            for name in reversed(fields[n+1:]):
                value = {name:value}
            return text[:i]+comma+json.dumps(field)+": "+json.dumps(value,ensure_ascii=False)+text[i:]
    raise Problem("INVALID_JSON")


def json_config(raw, host, server, plugin):
    doc = parse(raw or b"{}")
    require(isinstance(doc, dict))
    before = json.dumps(doc, sort_keys=True, allow_nan=False)
    if host == "pi":
        require(NAME not in doc.get("mcpServers", {}),"DUPLICATE_CONNECTOR")
        packages = doc.setdefault("packages", [])
        require(isinstance(packages,list))
        matches = []
        for i, item in enumerate(packages):
            source = item.get("source") if isinstance(item,dict) else item
            require(isinstance(source,str))
            if Path(source).name == "image2project-plugin":
                require(isinstance(item,str) and Path(source).is_relative_to(plugin.parents[2]))
                matches.append(i)
        require(len(matches)<=1)
        if matches:
            packages[matches[0]] = str(plugin)
        else:
            packages.append(str(plugin))
    else:
        servers = doc.setdefault("mcpServers", {})
        require(isinstance(servers,dict))
        for key, entry in servers.items():
            if key == NAME or not isinstance(entry, dict):
                continue
            args = entry.get("args", [])
            duplicate = host == "workbuddy" and isinstance(args,list) and args[:1] == server["args"][:1]
            require(key.lower()!=NAME and "image2project.mjs" not in str(args) and not duplicate,
                    "DUPLICATE_CONNECTOR")
        if NAME in servers:
            merged = update_binding(servers[NAME],server)
            server.update(merged)
        servers[NAME] = server
    if before == json.dumps(doc,sort_keys=True,allow_nan=False):
        return raw
    if raw:
        fields = ["packages"] if host=="pi" else ["mcpServers",NAME]
        text = patch(raw.decode("utf-8-sig"),fields,packages if host=="pi" else server)
        body = (b"\xef\xbb\xbf" if raw.startswith(b"\xef\xbb\xbf") else b"")+text.encode()
    else:
        body = (json.dumps(doc, ensure_ascii=False, indent=2, allow_nan=False)+"\n").encode()
    require(parse(body)==doc,"MERGE_FAILED")
    return body


def codex_config(raw, server):
    try:
        import tomllib
    except ImportError:
        raise Problem("CODEX_NEEDS_PYTHON_311")
    original = (raw or b"").decode("utf-8")
    doc = tomllib.loads(original)
    servers = doc.get("mcp_servers", {})
    require(isinstance(servers,dict))
    start, end = "# Image2Project managed begin\n", "# Image2Project managed end\n"
    def block(entry):
        lines = ["[mcp_servers.image2project]", "command = "+json.dumps(entry["command"],ensure_ascii=False),
                 "args = "+json.dumps(entry["args"],ensure_ascii=False), "[mcp_servers.image2project.env]"]
        for key, value in sorted(entry["env"].items()):
            lines.append(key+" = "+json.dumps(value,ensure_ascii=False))
        return start+"\n".join(lines)+"\n"+end
    if NAME in servers:
        old = servers[NAME]
        require(set(old)=={"command","args","env"} and original.count(start)==1 and block(old) in original)
        update_binding(old,server)
        text = original.replace(block(old),block(server))
    else:
        require(start not in original and end not in original)
        text = original+("\n" if original else "")+block(server)
    require(tomllib.loads(text)["mcp_servers"][NAME] == server)
    return text.encode()


def deepseek(profile, package, check, launcher):
    # Delegate locking, plugin metadata, compatibility and installation to DSH.
    require(profile.is_dir(), "START_DSH_DESKTOP_ONCE")
    manifest = profile/"package.json"
    raw = read(manifest)
    require(raw, "START_DSH_DESKTOP_ONCE")
    deps = parse(raw).get("dependencies",{})
    current = deps.get("dsh-image2project")
    if current:
        source = current.removeprefix("link:").removeprefix("file:")
        old = (profile/source).resolve()
        if old == package:
            return "unchanged"
        require(old.name == package.name and old.is_relative_to(package.parents[2]))
    if check:
        return "needs_setup"
    require(launcher and Path(launcher).is_absolute() and Path(launcher).is_file(),"DSH_CLI_MISSING")
    cmd = [launcher, "plugin", "--profile", "desktop", "add", str(package)]
    if os.name=="nt" and Path(launcher).suffix.lower() in (".cmd",".bat"):
        require(not any(re.search(r'[%!&|<>^"\r\n()]',v) for v in cmd),"DSH_PATH")
    proc = subprocess.run(cmd, cwd=profile, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL, timeout=120, env={**os.environ,"npm_config_offline":"true"})
    require(proc.returncode==0, "DSH_ADD_FAILED")
    require(deepseek(profile,package,True,launcher)=="unchanged","DSH_VERIFY_FAILED")
    return "installed"


def workbuddy_guides(profile, plugin, managed, changes):
    """A matching installation receipt is the only authority to replace different content."""
    hashes = {}
    require(isinstance(managed,dict),"CUSTOM_SKILL")
    for name in ("references/workflow.md","SKILL.md"):
        source = read(plugin/"skills"/NAME/name)
        require(source,"MISSING_GUIDE")
        dest = profile/"skills"/NAME/name
        current = read(dest)
        hashes[name] = hashlib.sha256(source).hexdigest()
        if current != source:
            require(current is None or managed.get(name)==hashlib.sha256(current).hexdigest(),"CUSTOM_SKILL")
            changes.append((dest,current,source))
    return hashes


def run(spec, report):
    host = spec["host"]
    require(host in HOSTS)
    file = Path(spec["target"])
    plugin = Path(spec["plugin"])
    server = spec["server"]
    server["env"]["I2P_PYTHON"] = sys.executable
    server["env"]["I2P_CONNECTOR"] = host
    check = spec["check"]
    report["stage"] = "host_profile"
    safe_dir(file.parent)
    if host != "dsh":
        raw = read(file)
        if host == "workbuddy":
            server.update(type="stdio")
        body = codex_config(raw,server) if host=="codex" else json_config(raw,host,server,plugin)
    # Exercise the effective settings, including operator pins preserved during upgrade.
    report["stage"] = "self_test"
    report["mcp"], config = probe(server,spec["index"])
    receipt = config/(".setup-"+host+".json")
    prior = read(receipt)
    saved = parse(prior) if prior is not None else {}
    require(isinstance(saved,dict),"INVALID_RECEIPT")
    state = dict(build=spec["build"])
    changes = []
    if host == "dsh":
        status = deepseek(file.parent,plugin.parent/"dsh-image2project",check,spec.get("launcher"))
    else:
        report["stage"] = "host_profile"
        if host == "workbuddy":
            state["guides"] = workbuddy_guides(file.parent,plugin,saved.get("guides",{}),changes)
            report["skill"] = ("needs_setup" if check else "updated") if changes else "unchanged"
        status = "unchanged"
        if "backup" in saved:
            state["backup"] = saved["backup"]
        if raw!=body or changes:
            status = "needs_setup" if check else "installed" if raw is None else "updated"
        if not check and raw!=body:
            if raw is not None:
                backup = file.with_name(file.name+".i2p-previous.bak")
                previous = read(backup)
                require(previous is None or hashlib.sha256(previous).hexdigest()==saved.get("backup"),
                        "CUSTOM_BACKUP")
                changes.insert(0,(backup,previous,raw))
                state["backup"] = hashlib.sha256(raw).hexdigest()
                report["backup"] = str(backup)
            changes.append((file,raw,body))
    if server.get("disabled") is True or server.get("enabled") is False:
        report["disabled"] = True
    report.update(profile=status, offline=server["env"].get("I2P_OFFLINE")=="1")
    if not check and (changes or status!="unchanged" or state!={k:v for k,v in saved.items() if k!="at"}):
        state["at"] = int(time.time()*1000)
        changes.append((receipt,prior,json.dumps(state,sort_keys=True).encode()))
        publish(changes)
    report["local_settings"] = {key:value for key,value in server["env"].items()
                                if key in ("I2P_CAD_PYTHON","I2P_LOCAL_WEB")}
    report["stage"] = "complete"


if __name__=="__main__":
    os.umask(0o077)
    report = {}
    try:
        run(json.loads(sys.stdin.buffer.read()),report)
    except Problem as exc:
        report["error"] = str(exc)
    except subprocess.TimeoutExpired:
        report["error"] = "TIMEOUT"
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError):
        report["error"] = "INVALID_CONFIG_OR_PROTOCOL"
    except OSError as exc:
        report.update(error="LOCAL_IO", errno=exc.errno)
    print(json.dumps(report))
