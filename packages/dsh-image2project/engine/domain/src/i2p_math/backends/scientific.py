"""Optional library inventory only; no unreviewed scientific algorithm registration."""
from importlib.metadata import PackageNotFoundError, version


def inventory():
    records = []
    for name, role in (("numpy", "arrays and linear algebra"), ("scipy", "numerical solving and optimization"),
                       ("sympy", "symbolic mathematics")):
        try:
            installed = version(name)
        except PackageNotFoundError:
            installed = None
        records.append({"id": name, "role": role, "installed_version": installed,
                        "status": "NOT_REGISTERED", "note": "Metadata only; import and executable contracts not verified."})
    return records
