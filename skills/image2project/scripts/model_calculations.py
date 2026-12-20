"""Bind verified local calculations to a staged panel model before journal publication."""
from library import CALCULATION_FORMAT
from calculations import BEAM, CONTACT, FIT, MOTION, ROW, NEST, REPLAY, SWEEP, FLOOR, LAYERS, UNITS, CalculationError, implementation_id, receipt, digest


def probe():
    inputs = dict(span_mm=500, depth_mm=300, thickness_mm=18, total_load_N=20, elastic_modulus_MPa=3000)
    row = receipt(BEAM, inputs)
    result = row["result"]
    info = dict(mode="local", format=CALCULATION_FORMAT, engine_sha256=implementation_id(), backend=row["backend"]["kind"],
                available_methods=sorted(UNITS), status="READY", lifecycle="in_process")
    if result["max_deflection_mm"] <= 0:
        raise CalculationError("COMPUTE_PROBE_FAILED")
    return info


def model_values(receipt):
    result = receipt["result"]
    if receipt["algorithm"] == ROW:
        return dict(positions_mm=list(map(float, result["positions_mm"])))
    if receipt["algorithm"] in (CONTACT, FIT, MOTION, NEST, REPLAY, SWEEP, FLOOR, LAYERS):
        return result
    values = {k: float(result[k]) for k in UNITS[receipt["algorithm"]]}
    return dict(result, **values)


class PanelCalculations:
    """One set of evidence per proposal, including trial searches and replay."""

    def __init__(self):
        self.results = {}
        self.links = []

    def run(self, jobs):
        """Targets stay on the desktop. Preserve one binding per use, even for equal jobs."""
        pending = {}
        bindings = []
        for target, name, inputs in jobs:
            key = digest([name, inputs])
            if key not in self.results:
                pending[key] = (name, inputs)
            bindings.append(dict(target=target, result=key))
        if pending:
            self.results.update({key: receipt(name, args) for key, (name, args) in pending.items()})
        self.links.extend(bindings)
        # JSON may spell a native dimension as 864 while the panel model expects
        # 864.0. Keep raw receipt bytes reproducible and normalize only model values.
        return [model_values(self.results[b["result"]]) for b in bindings]

    def bind(self, doc, report):
        if not self.results:
            return
        doc["calculations"] = dict(
            format=CALCULATION_FORMAT, mode="local", revision=doc["revision"], engine_sha256=implementation_id(),
            model_sha256=report["model_sha256"], report_sha256=report["report_sha256"],
            scope="PANEL_SUBMODEL_ONLY", production_release="NONE", results=self.results,
            bindings=self.links, phase="MODEL_BUILD")


def summary(record, full):
    if full:
        return record
    return dict(format=record.get("format", record.get("api")), mode=record["mode"], revision=record["revision"], scope=record["scope"],
                engine_sha256=record["engine_sha256"], calculations=len(record["results"]),
                applications=len(record["bindings"]), phase=record["phase"])
