"""Fixed Tripo v3 transport. The trusted host owns user interaction and project state.

Credentials are accepted through private stdio only. API redirects are forbidden;
model downloads are credential-free, bounded and restricted to public HTTPS.
"""
import hashlib
import http.client
import ipaddress
import json
import math
import os
import re
import socket
import ssl
import stat
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit
from uuid import uuid4

provider_id = "tripo"
BASES = {"ai": "https://openapi.tripo3d.ai/v3", "com": "https://openapi.tripo3d.com/v3"}
TERMINAL = {"success", "failed", "cancelled", "canceled", "expired", "banned"}
IMAGE_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
MAX_UPLOAD = 20 * 1024 * 1024
MAX_MODEL = 256 * 1024 * 1024
MAX_JSON = 2 * 1024 * 1024
OPERATIONS = {"connect", "balance", "upload", "submit", "poll", "download"}


class TripoError(ValueError):
    def __init__(self, message, code=None, status=None, definitive=False):
        super().__init__(message)
        self.code, self.status, self.definitive = code, status, definitive


def require(condition, message):
    if not condition:
        raise ValueError(message)


def identifier(value, label, maximum=128):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{1," + str(maximum) + "}", value), "invalid " + label)
    return value


def https_url(value):
    require(isinstance(value, str) and 0 < len(value) <= 8192 and not any(ord(c) <= 32 or ord(c) == 127 for c in value), "invalid HTTPS URL")
    p = urlsplit(value)
    require(p.scheme == "https" and p.hostname and not p.username and not p.password and not p.fragment
            and p.port in (None, 443), "public HTTPS URL required")
    return p


def api_base(value, configured=None):
    p = https_url(value)
    require(not p.query and not value.endswith("/") and (value in BASES.values() or value == configured),
            "Tripo endpoint must be official or explicitly configured")
    return value


def credential(key):
    require(isinstance(key, str) and 0 < len(key) <= 4096 and all(33 <= ord(c) <= 126 for c in key), "invalid Tripo credential")
    return key


def public_address(value):
    ip = ipaddress.ip_address(value)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_loopback or ip.is_link_local or ip.is_unspecified)


class PublicHTTPSConnection(http.client.HTTPSConnection):
    def connect(self):
        # Resolve once, reject local/private destinations and connect to that exact IP.
        addresses = socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM)
        require(addresses and all(public_address(item[4][0]) for item in addresses), "non-public network destination refused")
        deadline = time.monotonic() + self.timeout
        for family, kind, proto, _, addr in addresses:
            raw = socket.socket(family, kind, proto)
            try:
                raw.settimeout(max(0.001, deadline-time.monotonic()))
                raw.connect(addr)
                self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
                return
            except OSError:
                raw.close()
                if time.monotonic() >= deadline:
                    break
            except BaseException:
                raw.close()
                raise
        raise OSError("public HTTPS connection unavailable")


def request(url, method="GET", key=None, body=None, content_type=None, timeout=30):
    require(os.environ.get("I2P_OFFLINE") != "1", "network disabled by I2P_OFFLINE")
    p = https_url(url)
    connection = PublicHTTPSConnection(p.hostname, 443, timeout=timeout, context=ssl.create_default_context())
    headers = {"User-Agent": "image2project/1.0", "Accept-Encoding": "identity"}
    if key is not None:
        headers["Authorization"] = "Bearer " + credential(key)
    if content_type:
        headers["Content-Type"] = content_type
    try:
        connection.request(method, (p.path or "/") + ("?" + p.query if p.query else ""), body=body, headers=headers)
        response = connection.getresponse()
        return connection, response
    except (OSError, http.client.HTTPException, ValueError):
        connection.close()
        # No URL, header, provider body or secret in diagnostics.
        raise TripoError("Tripo HTTPS request failed or was blocked") from None
    except BaseException:
        connection.close()
        raise


def reject_constant(_value):
    raise ValueError("nonfinite provider JSON")


def api_json(base, suffix, key, method="GET", body=None, content_type=None, timeout=30):
    connection, response = request(base + suffix, method, key, body, content_type, timeout)
    status = response.status
    try:
        raw = response.read(MAX_JSON + 1)
        require(len(raw) <= MAX_JSON, "Tripo response too large")
        data = json.loads(raw, parse_constant=reject_constant)
        require(isinstance(data, dict), "invalid Tripo response")
        return status, data
    except (ValueError, OSError, http.client.HTTPException):
        raise TripoError("Invalid or incomplete Tripo response", status=status) from None
    finally:
        connection.close()


def payload(status, document):
    code = document.get("code")
    code = code if type(code) is int else None
    messages = {1000: "Tripo rejected the API key", 1001: "Tripo rejected the API key",
                2010: "Tripo credits are insufficient", 2000: "Tripo concurrency limit reached", 1007: "Tripo rate limit reached"}
    if status == 401 or code in (1000, 1001):
        raise TripoError("Tripo rejected the API key", code, status, status == 401 or status == 200)
    if not 200 <= status < 300 or document.get("code") not in (None, 0):
        definite = code in messages and (status == 200 or 400 <= status < 500 and status != 408)
        raise TripoError(messages.get(code, "Tripo request rejected or outcome uncertain"), code, status, definite)
    data = document.get("data")
    require(isinstance(data, dict), "Tripo response has no data")
    return data


def balance(base_url, key, configured_base=None):
    base = api_base(base_url, configured_base)
    credential(key)
    attempts = []
    for suffix in ("/account/balance", "/user/balance", "/balance"):
        try:
            status, doc = api_json(base, suffix, key)
            attempts.append({"path": suffix, "status": status})
            data = payload(status, doc)
            value = data.get("balance", data.get("credits"))
            if type(value) in (int, float, str) and len(str(value)) <= 128 and math.isfinite(float(value)):
                result = {"ok": True, "balance": value, "path": suffix, "attempts": attempts}
                for name in ("frozen", "currency", "balance_amount"):
                    v = data.get(name)
                    result[name] = v if type(v) in (int, float, str) and len(str(v)) <= 128 else None
                return result
        except (ValueError, OverflowError, OSError):
            if not attempts or attempts[-1]["path"] != suffix:
                attempts.append({"path": suffix, "error": "REQUEST_UNAVAILABLE"})
    return {"ok": False, "error": "Tripo rejected the API key (401)" if all(a.get("status") == 401 for a in attempts)
            else "Tripo balance endpoint unavailable; the key may still work for generation", "attempts": attempts}


def connect(key, preferred="ai", configured_base=None, recorded_base=None):
    preferred = "com" if preferred == "com" else "ai"
    if recorded_base or configured_base:
        base = api_base(recorded_base or configured_base, configured_base)
        domain = next((d for d, url in BASES.items() if base == url), preferred)
        return {"baseUrl": base, "domain": domain, "balance": balance(base, key, configured_base)}
    tried = {}
    for domain in (preferred, "ai" if preferred == "com" else "com"):
        result = balance(BASES[domain], key)
        tried[domain] = {"ok": result["ok"], "balance": result.get("balance"), "error": result.get("error")}
        if result["ok"]:
            return {"baseUrl": BASES[domain], "domain": domain, "balance": result, "tried": tried}
    return {"baseUrl": BASES[preferred], "domain": preferred, "balance": {"ok": False, "error": "Tripo balance unavailable on both sites"}, "tried": tried}


def checked_path(root, value, output=False):
    path = Path(value)
    require(path.is_absolute() and root in path.parents and ".." not in path.parts, "artifact escapes run")
    current = root
    parts = path.relative_to(root).parts
    for index, name in enumerate(parts):
        current = current / name
        final = index == len(parts)-1
        if output and not final:
            current.mkdir(exist_ok=True)
        try:
            info = current.lstat()
        except FileNotFoundError:
            if output and final:
                return path
            raise
        require(not stat.S_ISLNK(info.st_mode) and not (getattr(info, "st_file_attributes", 0) & 0x400), "unsafe artifact path")
        require(stat.S_ISREG(info.st_mode) if final else stat.S_ISDIR(info.st_mode), "invalid artifact type")
    return path


def read_bounded(path, maximum):
    with path.open("rb") as stream:
        raw = stream.read(maximum+1)
    require(0 < len(raw) <= maximum, "empty or oversized artifact")
    return raw


def run_root(value):
    root = Path(value)
    require(root.is_absolute() and root.is_dir() and root.resolve(strict=True) == root, "invalid run root")
    manifest = json.loads(read_bounded(checked_path(root, root / "manifest.json"), MAX_JSON))
    require(manifest.get("run_id") == root.name, "run identity mismatch")
    return root


def intent(root_value, variant, attempt_id, lock_token, base, state):
    root = run_root(root_value)
    identifier(variant, "variant", 64)
    require(isinstance(attempt_id, str) and re.fullmatch(r"[a-f0-9]{32}", attempt_id), "invalid attempt identity")
    require(isinstance(lock_token, str) and re.fullmatch(r"[a-f0-9]{32}", lock_token), "invalid submit lock token")
    lock = checked_path(root, root / "submissions/.submit.lock")
    require(read_bounded(lock, 128).decode("ascii") == lock_token, "submission lock not owned")
    file = checked_path(root, root / "submissions" / (variant + ".json"))
    record = json.loads(read_bounded(file, MAX_JSON))
    approval = record.get("approval", {})
    require(record.get("run_id") == root.name and record.get("variant") == variant and record.get("attempt_id") == attempt_id
            and record.get("status") == state and record.get("api_base") == base and not record.get("task_id")
            and approval.get("confirmed") is True and isinstance(approval.get("user_answer"), str) and approval["user_answer"].strip(),
            "missing current authorized submission intent")
    return root, file, record


def upload(base_url, key, run_dir, variant, attempt_id, lock_token, input_path, configured_base=None):
    base = api_base(base_url, configured_base)
    root, _, record = intent(run_dir, variant, attempt_id, lock_token, base, "uploading")
    source = checked_path(root, input_path)
    mime = IMAGE_TYPES.get(source.suffix.lower())
    require(mime is not None, "Tripo accepts JPEG/PNG/WEBP only")
    raw = read_bounded(source, MAX_UPLOAD)
    require(hashlib.sha256(raw).hexdigest() == record.get("input_sha256") and len(raw) == record.get("input_bytes"), "Tripo input digest mismatch")
    require((mime == "image/png" and raw.startswith(b"\x89PNG\r\n\x1a\n")) or
            (mime == "image/jpeg" and raw.startswith(b"\xff\xd8\xff")) or
            (mime == "image/webp" and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"), "invalid upload image format")
    boundary = "i2p-" + uuid4().hex
    filename = "input" + source.suffix.lower()
    body = ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + filename +
            "\"\r\nContent-Type: " + mime + "\r\n\r\n").encode("ascii") + raw + ("\r\n--" + boundary + "--\r\n").encode("ascii")
    status, doc = api_json(base, "/files", key, "POST", body, "multipart/form-data; boundary=" + boundary, 180)
    data = payload(status, doc)
    token = data.get("file_token") or data.get("image_token")
    require(isinstance(token, str) and 0 < len(token) <= 4096 and all(ord(c) >= 32 for c in token), "upload returned no valid token")
    return {"token": token, "bytes": len(raw)}


def atomic_json(file, record):
    fd, temp = tempfile.mkstemp(prefix=".i2p-submit-", suffix=".tmp", dir=str(file.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(record, stream, ensure_ascii=True, allow_nan=False, indent=2)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, file)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def submit(base_url, key, run_dir, variant, attempt_id, lock_token, configured_base=None):
    base = api_base(base_url, configured_base)
    credential(key)
    root, file, record = intent(run_dir, variant, attempt_id, lock_token, base, "submitting")
    model, token = record.get("model"), record.get("upload_token")
    require(isinstance(model, str) and re.fullmatch(r"[A-Za-z0-9._-]{1,128}", model) and isinstance(token, str)
            and 0 < len(token) <= 4096, "invalid paid request intent")
    # A single exclusive claim for this attempt, even if a private call is repeated.
    claim = root / "submissions" / (".dispatch-" + attempt_id)
    try:
        with claim.open("x", encoding="ascii") as stream:
            stream.write("DISPATCH_CLAIMED\n")
            stream.flush()
            os.fsync(stream.fileno())
    except FileExistsError:
        raise TripoError("Paid attempt already claimed; reconcile before any further submission") from None
    body = {"model": model, "input": token, "texture": True, "pbr": True}
    status, doc = api_json(base, "/generation/image-to-model", key, "POST", json.dumps(body).encode("utf-8"), "application/json", 120)
    data = payload(status, doc)
    task = identifier(data.get("task_id"), "Tripo task id")
    # Persist provider identity before acknowledging success over stdio.
    _, _, current = intent(run_dir, variant, attempt_id, lock_token, base, "submitting")
    require(current == record, "paid intent changed during execution; reconcile Tripo dashboard")
    record.update(task_id=task, status="queued", request_body=body,
                  submitted_at=datetime.now(timezone.utc).isoformat(), last_poll=None, model_output=None)
    atomic_json(file, record)
    return {"taskId": task, "requestBody": body}


def poll(base_url, key, task_id, configured_base=None):
    base = api_base(base_url, configured_base)
    identifier(task_id, "Tripo task id")
    status, doc = api_json(base, "/tasks/" + quote(task_id, safe=""), key, timeout=60)
    data = payload(status, doc)
    require(data.get("task_id", task_id) == task_id, "Tripo task identity mismatch")
    state = data.get("status")
    require(isinstance(state, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", state), "invalid Tripo task status")
    output = data.get("output") or {}
    url = None
    if state == "success" and isinstance(output, dict):
        for field in ("model_url", "pbr_model", "model"):
            value = output.get(field)
            value = value.get("url") if isinstance(value, dict) else value
            if isinstance(value, str) and value.startswith("https://"):
                https_url(value)
                url = value
                break
    progress = data.get("progress")
    if type(progress) not in (int, float) or not math.isfinite(progress):
        progress = None
    return {"taskId": task_id, "status": state, "terminal": state in TERMINAL, "progress": progress, "modelUrl": url}


def validate_glb(file, size):
    with file.open("rb") as stream:
        header = stream.read(20)
        require(size >= 22 and header[:4] == b"glTF" and int.from_bytes(header[4:8], "little") == 2
                and int.from_bytes(header[8:12], "little") == size and header[16:20] == b"JSON", "download is not a complete GLB v2")
        length = int.from_bytes(header[12:16], "little")
        require(2 <= length <= 16*1024*1024 and 20+length <= size and length % 4 == 0, "invalid GLB JSON chunk")
        doc = json.loads(stream.read(length).decode("utf-8"), parse_constant=reject_constant)
        require(isinstance(doc, dict) and doc.get("asset", {}).get("version") == "2.0" and bool(doc.get("meshes")), "GLB has no mesh declaration")
        for item in doc.get("buffers", []) + doc.get("images", []):
            uri = item.get("uri")
            require(uri is None or isinstance(uri, str) and uri.startswith("data:"), "external GLB resources refused")
        while stream.tell() < size:
            chunk = stream.read(8)
            require(len(chunk) == 8, "truncated GLB chunk")
            length = int.from_bytes(chunk[:4], "little")
            require(length % 4 == 0 and stream.tell()+length <= size, "invalid GLB chunk length")
            stream.seek(length, os.SEEK_CUR)
        require(stream.tell() == size, "invalid GLB length")


def download(key, run_dir, variant, task_id, lock_token, configured_base=None):
    """Resolve the download from the recorded task, never from a caller URL."""
    deadline = time.monotonic()+300
    root = run_root(run_dir)
    identifier(variant, "variant", 64)
    identifier(task_id, "Tripo task id")
    require(isinstance(lock_token, str) and re.fullmatch(r"[a-f0-9]{32}", lock_token),
            "invalid status lock token")
    lock = root / "submissions/.submit.lock"
    record_file = root / "submissions" / (variant + ".json")

    def current_record():
        require(read_bounded(checked_path(root, lock), 128).decode("ascii") == lock_token, "status lock not owned")
        return json.loads(read_bounded(checked_path(root, record_file), MAX_JSON))

    record = current_record()
    require(record.get("task_id") == task_id and record.get("run_id") == root.name and record.get("variant") == variant,
            "download does not belong to recorded task")
    base = record.get("api_base")
    if not base:
        require(record.get("domain") in BASES, "missing recorded Tripo account site")
        base = BASES[record["domain"]]
    task = poll(base, key, task_id, configured_base)
    url = task.get("modelUrl")
    require(task.get("status") == "success" and task.get("taskId") == task_id and url,
            "recorded task has no available model")
    require(current_record() == record, "task record changed before download")
    dest = checked_path(root, root / "models" / variant / ("tripo-" + task_id + ".glb"), output=True)
    for _ in range(6):
        require(time.monotonic() < deadline, "model download timed out")
        connection, response = request(url, timeout=min(30, deadline-time.monotonic()))
        try:
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader("Location")
                require(isinstance(location, str) and bool(location), "invalid model redirect")
                url = urljoin(url, location)
                https_url(url)
                continue
            require(response.status == 200, "model download HTTP " + str(response.status))
            declared = response.getheader("Content-Length")
            if declared is not None:
                require(declared.isdigit() and 0 < int(declared) <= MAX_MODEL, "model download too large or empty")
            fd, temp = tempfile.mkstemp(prefix=".i2p-model-", suffix=".part", dir=str(dest.parent))
            try:
                size, sha = 0, hashlib.sha256()
                with os.fdopen(fd, "wb") as stream:
                    while True:
                        require(time.monotonic() < deadline, "model download timed out")
                        chunk = response.read(1024*1024)
                        if not chunk:
                            break
                        size += len(chunk)
                        require(size <= MAX_MODEL, "model download too large")
                        sha.update(chunk)
                        stream.write(chunk)
                    stream.flush()
                    os.fsync(stream.fileno())
                require(declared is None or int(declared) == size, "model download length mismatch")
                validate_glb(Path(temp), size)
                require(current_record() == record, "task record changed during download")
                checked_path(root, dest, output=True)
                os.replace(temp, dest)
                return {"path": str(dest), "bytes": size, "sha256": sha.hexdigest()}
            finally:
                if os.path.exists(temp):
                    os.unlink(temp)
        except (OSError, http.client.HTTPException):
            raise TripoError("model download failed or was interrupted") from None
        finally:
            connection.close()
    raise TripoError("too many model redirects")


def execute(operation, arguments):
    require(isinstance(operation, str) and operation in OPERATIONS and isinstance(arguments, dict), "unregistered Tripo operation")
    methods = {"connect": connect, "balance": balance, "upload": upload, "submit": submit, "poll": poll, "download": download}
    try:
        result = methods[operation](**arguments)
        if operation == "poll":
            # The host only needs readiness, not a potentially signed storage URL.
            result["model_available"] = bool(result.pop("modelUrl", None))
        return {"ok": True, "result": result}
    except TripoError as error:
        return {"ok": False, "error": str(error), "code": error.code, "status": error.status, "definitive": error.definitive}
    except (ValueError, TypeError, OSError, KeyError, AttributeError, OverflowError, http.client.HTTPException):
        # A malformed/ambiguous paid outcome is not a confirmed rejection.
        return {"ok": False, "error": "Tripo operation blocked, invalid input or incomplete response", "definitive": False}
