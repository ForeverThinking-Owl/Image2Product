"""Installer-only host setup. Never execute commands from an existing profile."""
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
TOOLS = {"i2p_project_start", "i2p_project_continue", "i2p_experience_capture"}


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
    if original == body:
        return {}
    safe_dir(file.parent)
    file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    backup = {}
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as stream:
        tmp = Path(stream.name)
        stream.write(body)
        stream.flush()
        os.fsync(stream.fileno())
    try:
        require(read(file) == original, "CONFIG_CHANGED")
        if original is None:
            # Publish without replacing a profile created by another process.
            os.link(tmp, file)
        else:
            with tempfile.NamedTemporaryFile(dir=file.parent, prefix=file.name+".i2p-",
                                             suffix=".bak", delete=False) as copy:
                copy.write(original)
                copy.flush()
                os.fsync(copy.fileno())
                backup["backup"] = copy.name
            require(read(file) == original, "CONFIG_CHANGED")
            os.replace(tmp, file)
        return backup
    finally:
        tmp.unlink(missing_ok=True)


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
    require(len(listing["tools"]) == 3 and {t["name"] for t in listing["tools"]} == TOOLS, "MCP_TOOLS")
    result = call.get("structuredContent", {})
    require(not call.get("isError") and result.get("ok") and result.get("execution") == "local" and
            result["workspace"]["index"] == index and Path(index).is_file(), "MCP_WORKSPACE")
    status = probe_result.get("structuredContent", {})
    require(not probe_result.get("isError") and status.get("ok") and status.get("execution")=="local"
            and status.get("workspace_writable") and status.get("engineering")=="local"
            and status.get("storage")=="local", "MCP_ENVIRONMENT")
    calculation = status.get("calculation", {})
    require(calculation.get("mode") == "http" and calculation.get("lifecycle") == "external", "MCP_ENVIRONMENT")
    if calculation.get("status") == "READY":
        require(calculation.get("api") == "i2p-calculation/1" and
                re.fullmatch("[0-9a-f]{64}", calculation.get("engine_sha256", "")), "MCP_ENVIRONMENT")
    else:
        require(calculation.get("status") == "PENDING" and calculation.get("error")
                and status.get("next") == "CHECK_CORE", "MCP_ENVIRONMENT")
    return dict(protocol=init["protocolVersion"], tools=sorted(TOOLS), workspace=index,
                calculation=calculation, cad=status["cad"]), Path(result["workspace"]["config"])


def update_binding(old, server):
    # Keep host-managed enablement, trust, restrictions and timeouts untouched.
    require(isinstance(old, dict) and old.get("type", "stdio") == "stdio" and
            not set(old).intersection(("url","httpUrl","serverUrl")))
    args, env = old.get("args"), old.get("env", {})
    require(isinstance(args, list) and len(args)==2 and args[1]=="project-mcp" and
            isinstance(args[0],str) and Path(args[0]).is_absolute() and
            Path(str(old.get("command",""))).name.lower() in ("node","node.exe") and
            isinstance(env, dict) and not set(env)-set(server["env"])-{"I2P_OFFLINE","I2P_LOCAL_WEB","I2P_PYTHON"})
    script = Path(args[0])
    require(script.parts[-3:] == ("image2project","scripts","image2project.mjs"))
    home = Path(server["env"]["I2P_HOME"])
    require("cwd" not in old and (script == Path(server["args"][0]) or
            (script.is_relative_to(home/"Runtime"/"plugins") and "image2project-plugin" in script.parts)))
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
    before = json.dumps(doc, allow_nan=False)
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
        require(not any(k!=NAME and (k.lower()==NAME or "image2project.mjs" in str(v.get("args","")))
                        for k,v in servers.items() if isinstance(v,dict)), "DUPLICATE_CONNECTOR")
        if NAME in servers:
            merged = update_binding(servers[NAME],server)
            server.update(merged)
        servers[NAME] = server
    if before == json.dumps(doc,allow_nan=False):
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


def workbuddy_guides(profile,plugin,check,report):
    """Install instructions only. A profile's old script tree is never a runtime."""
    src = plugin/"skills"/NAME
    dest = profile/"skills"/NAME
    files = ("references/workflow.md","SKILL.md")
    new = {name:read(src/name) for name in files}
    require(all(new.values()),"MISSING_GUIDE")
    current = {name:read(dest/name) for name in files}
    if current==new:
        report["skill"] = "unchanged"
        return
    # A recognizable prior installation may be upgraded. Preserve user-authored files.
    for name,body in current.items():
        if body is None or new[name]==body:
            continue
        known = False
        for sibling in plugin.parent.parent.iterdir():
            old = sibling/plugin.name/"skills"/NAME/name
            if old.resolve()==old and old.is_file() and read(old)==body:
                known = True
                break
        require(known,"CUSTOM_SKILL")
    if check:
        report["skill"] = "needs_setup"
        return
    for name,body in new.items():
        target = dest/name
        if current[name]!=body:
            backup = replace(target,current[name],body)
            if backup:
                report.setdefault("skill_backups",[]).append(backup["backup"])
        require(read(target)==body,"CONFIG_CHANGED")
    report["skill"] = "updated"


def run(spec, report):
    host = spec["host"]
    require(host in HOSTS)
    file = Path(spec["target"])
    plugin = Path(spec["plugin"])
    server = spec["server"]
    server["env"]["I2P_PYTHON"] = sys.executable
    server["env"]["I2P_CONNECTOR"] = host
    check = spec["check"]
    report["stage"] = "self_test"
    report["mcp"], config = probe(server,spec["index"])
    report["stage"] = "host_profile"
    safe_dir(file.parent)
    if host == "dsh":
        status = deepseek(file.parent,plugin.parent/"dsh-image2project",check,spec.get("launcher"))
    else:
        raw = read(file)
        if host == "workbuddy":
            server.update(type="stdio")
        body = codex_config(raw,server) if host=="codex" else json_config(raw,host,server,plugin)
        if host=="workbuddy":
            workbuddy_guides(file.parent,plugin,check,report)
        if raw==body:
            status = "needs_setup" if report.get("skill")=="needs_setup" else "unchanged"
        elif check:
            status = "needs_setup"
        else:
            report.update(replace(file,raw,body))
            status = "updated" if raw is not None else "installed"
    if server.get("disabled") is True or server.get("enabled") is False:
        report["disabled"] = True
    report.update(profile=status, offline=server["env"].get("I2P_OFFLINE")=="1")
    if not check:
        report["stage"] = "local_receipt"
        with tempfile.NamedTemporaryFile(dir=config,delete=False) as stream:
            stream.write(json.dumps(dict(build=spec["build"],at=int(time.time()*1000))).encode())
        os.replace(stream.name,config/(".setup-"+host+".json"))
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
