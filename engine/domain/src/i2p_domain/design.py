"""Role-based design hypotheses. Nothing here estimates dimensions from labels or pixels."""
from collections import Counter
import hashlib
import json

from .discovery import DIRECT


def fingerprint(data):
    raw = json.dumps(data, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()


def compare_roles(item, base, recipe):
    """Compare only assigned roles. Component names are not semantic evidence."""
    counts = Counter(item.get("roles", []))
    for part in item.get("parts", []):
        if part["state"] in DIRECT:
            counts[part["role"]] += part.get("count", 1)
    proposed = Counter(p["role"] for p in base)
    if recipe is not None:
        return dict(status="CUSTOM_COMPONENT_ROLES_UNMAPPED", assigned_base=dict(proposed), inputs=dict(counts))
    return dict(status="REVIEW_ROLE_COUNTS" if counts != proposed else "SAME_ROLE_COUNTS",
                inputs=dict(counts), assigned=dict(proposed),
                differences=sorted(k for k in counts.keys() | proposed.keys() if counts[k] != proposed[k]))
