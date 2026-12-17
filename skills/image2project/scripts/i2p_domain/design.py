import hashlib
import json

def fingerprint(data):
    raw = json.dumps(data, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()
