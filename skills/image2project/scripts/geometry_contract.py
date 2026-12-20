"""One immutable link between a desktop revision, its numerical review and its solid scope."""
from calculations import LAYERS, digest
from design_target import panel_inputs
from i2p_domain.design import fingerprint
from library import calculation_record, require

SCHEMA = "i2p-geometry-contract/1"


def binding(doc):
    ir = doc["product_ir"]
    panel = panel_inputs(ir)
    geometry = ir.get("geometry")
    if geometry:
        require(geometry.get("schema_version")=="i2p-geometry/2", "Unsupported geometry format")
        require(geometry["sha256"] == digest({k:v for k,v in geometry.items() if k!="sha256"}),
                "Geometry identity mismatch")
        scope, key = "PRODUCT_IR_GEOMETRY", geometry["sha256"]
    else:
        scope = "PANEL_ASSEMBLY" if panel["parts"] else "INCOMPLETE"
        key = digest({k:panel[k] for k in ("origin_mm","envelope_mm","parts","connections","recipe",
                                           "operations","fabrication","drawings","appearance") if k in panel})
    # The historical engineering report uses ASCII-escaped JSON. Retain its original encoding.
    return dict(schema_version=SCHEMA, project_id=doc["project_id"], revision=doc["revision"],
                unit="mm", scope=scope, geometry_sha256=key, product_ir_sha256=digest(ir),
                panel_model_sha256=fingerprint(panel), panel_review_sha256=doc["review_sha256"],
                panel_review_scope="PANEL_SUBMODEL_ONLY" if geometry else scope,
                calculations_sha256=digest(calculation_record(doc)))


def validate(doc, report=None):
    contract = doc.get("geometry_contract")
    require(isinstance(contract,dict), "Missing geometry contract")
    require(contract == binding(doc), "Stale geometry contract")
    if report is not None:
        require(report["model_sha256"] == contract["panel_model_sha256"]
                and report["report_sha256"] == contract["panel_review_sha256"]
                and report["report_sha256"] == fingerprint({k:v for k,v in report.items() if k!="report_sha256"}),
                "Engineering review does not match the panel model")
    receipt = calculation_record(doc)
    if receipt:
        require(receipt["revision"] == contract["revision"]
                and receipt["model_sha256"] == contract["panel_model_sha256"]
                and receipt["report_sha256"] == contract["panel_review_sha256"],
                "Calculation receipt does not match the engineering review")


def seal(doc, report):
    if "geometry" in doc["product_ir"]:
        from construction import expand
        from product_geometry import compile_geometry
        study = expand(doc)
        spec = study["spec"]
        route = next(r for r in spec["routes"] if r["id"] == spec["selected"])
        rebuilt = compile_geometry(route,study["models"][route["id"]],doc["design_target"],doc["selection"],spec)
        require(rebuilt == doc["product_ir"]["geometry"], "Selected route and Product IR geometry disagree")
    doc["geometry_contract"] = binding(doc)
    validate(doc,report)


class Placement:
    """Reuse the exact placement in the revision. Never solve a new layout for CAD."""
    def __init__(self, doc):
        validate(doc)
        require("geometry" not in doc["product_ir"], "Use the promoted geometry review")
        self.record = calculation_record(doc)
        require(self.record, "Missing placement evidence")

    def run(self, jobs):
        (target, name, inputs), = jobs
        key = digest([name,inputs])
        row = self.record["results"].get(key)
        require(target=="assembly" and name==LAYERS and row and row["algorithm"]==name
                and {"target":target,"result":key} in self.record["bindings"]
                and row["input_sha256"]==digest(inputs) and row["result_sha256"]==digest(row["result"]),
                "Missing or inconsistent placement receipt")
        return [row["result"]]
