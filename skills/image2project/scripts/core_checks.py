"""Bind independent Core calculations to a staged panel model before journal publication."""
from core_client import API, BEAM, CONTACT, FIT, MOTION, ROW, NEST, REPLAY, SWEEP, FLOOR, UNITS, CalculationError, compare, configured, digest


def probe(reference=None):
    client = configured()
    inputs = dict(span_mm=500, depth_mm=300, thickness_mm=18, total_load_N=20, elastic_modulus_MPa=3000)
    if client:
        client.require_methods(UNITS)
        row, = client.calculate([(BEAM, inputs)], reference)
        result = row["result"]
        info = dict(mode=client.mode, api=API, engine_sha256=client.engine, backend=row["backend"]["kind"],
                    available_methods=sorted(UNITS))
    else:
        if reference is None:
            raise CalculationError("CORE_REFERENCE_REQUIRED")
        result = reference(BEAM, inputs)
        info = dict(mode="embedded")
    if result["max_deflection_mm"] <= 0:
        raise CalculationError("COMPUTE_PROBE_FAILED")
    return info


def model_values(receipt):
    result = receipt["result"]
    if receipt["algorithm"] == ROW:
        return dict(positions_mm=list(map(float, result["positions_mm"])))
    if receipt["algorithm"] in (CONTACT, FIT, MOTION, NEST, REPLAY, SWEEP, FLOOR):
        return result
    values = {k: float(result[k]) for k in UNITS[receipt["algorithm"]]}
    return dict(result, **values)


def offline():
    """Lazy pinned replay for offline reviews and trial searches."""
    from legacy_checks import reference
    return PanelCalculations(None, reference)


class PanelCalculations:
    """One calculation session per proposal. Resolve a phase before its dependants run."""

    def __init__(self, client, reference):
        self.client = client
        self.reference = reference
        self.results = {}
        self.links = []
        self.expected = {}

    def local_result(self, name, inputs):
        if name == MOTION:
            # The pinned reference predates the standalone box-motion API.
            from legacy_motion import evaluate
            return evaluate(inputs)
        if name in (SWEEP, FLOOR):
            from legacy_checks import sweep, floor
            return (sweep if name == SWEEP else floor)(inputs)
        return self.reference(name, inputs)

    def baseline(self, name, inputs):
        result = self.local_result(name, inputs)
        self.expected[digest([name, inputs])] = result
        return result

    def run(self, jobs):
        """Targets stay on the desktop. Preserve one binding per use, even for equal jobs."""
        if not self.client:
            return [self.local_result(name, inputs) for _, name, inputs in jobs]
        pending = {}
        keys = []
        for target, name, inputs in jobs:
            key = digest([name, inputs])
            if key not in self.results:
                pending[key] = (name, inputs)
            keys.append(key)
            self.links.append(dict(target=target, result=key))
        if pending:
            rows = self.client.calculate(pending.values(), self.baseline)
            self.results.update(zip(pending, rows))
        # JSON may spell a native dimension as 864 while the panel model expects
        # 864.0. Keep raw receipt bytes reproducible and normalize only model values.
        return [model_values(self.results[key]) for key in keys]

    def validate_limits(self, inputs, result, limit):
        if limit and self.client and self.client.mode == "compare":
            expected = self.expected[digest([BEAM, inputs])]
            compare(result["max_deflection_mm"] > limit, expected["max_deflection_mm"] > limit,
                    BEAM, "exceeds_limit")

    def bind(self, doc, report):
        if not self.results:
            return
        doc["core_calculations"] = dict(
            api=API, mode=self.client.mode, revision=doc["revision"], engine_sha256=self.client.engine,
            model_sha256=report["model_sha256"], report_sha256=report["report_sha256"],
            scope="PANEL_SUBMODEL_ONLY", production_release="NONE", results=self.results,
            bindings=self.links, phase="MODEL_BUILD")


def summary(doc, full):
    record = doc["core_calculations"]
    if full:
        return record
    return dict(api=record["api"], mode=record["mode"], revision=record["revision"], scope=record["scope"],
                engine_sha256=record["engine_sha256"], calculations=len(record["results"]),
                applications=len(record["bindings"]), phase=record.get("phase", "PRE_COMMIT"),
                comparison="MATCH" if record["mode"] == "compare" else
                "NOT_RUN" if "phase" in record else "MODEL_FIELDS")
