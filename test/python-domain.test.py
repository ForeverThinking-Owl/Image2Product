"""Direct unit and architecture tests for the Python domain package."""
import ast
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "packages/dsh-image2project/engine/domain"
sys.path.insert(0, str(ROOT / "src"))
from i2p_domain import contracts, proposals, sources, evidence, feedback, protocol

SOURCE = {"value": 350, "unit": "mm", "kind": "REFERENCE_PRODUCT_SPEC", "url": "https://example.com/spec",
          "title": "Fixture", "publisher": "Publisher", "locator": "Page 1", "accessed_on": "2026-12-10",
          "applicability": "Reference only"}


class DomainTests(unittest.TestCase):
    def test_proposals_only_fill_unknown(self):
        ideas = {"back_mm": {"value": 5, "reason": "Candidate"}, "depth_mm": {"value": 350, "reason": " Candidate "}}
        result = proposals.complete_design({"back_mm": 0, "depth_mm": None}, ideas)
        self.assertEqual(result["filled_fields"], ["depth_mm"])
        self.assertEqual(result["candidate_parameters"], {"back_mm": 0, "depth_mm": 350})
        self.assertEqual(result["proposals"]["depth_mm"]["reason"], "Candidate")
        self.assertFalse(proposals.design_record({"back_mm": 0, "depth_mm": 350}, ideas)["decisions"][0]["matches_proposed_value"])
        for value in (True, -1, float("nan"), 1.5):
            with self.assertRaises(ValueError):
                proposals.normalize_proposals({"shelf_count": {"value": value, "reason": "Invalid"}})

    def test_sources_and_date(self):
        result = sources.fill_sources({"depth_mm": 300}, {"depth_mm": SOURCE})
        self.assertEqual(result["candidate_parameters"]["depth_mm"], 300)
        self.assertEqual(result["conflicts"][0]["source_value"], 350)
        self.assertEqual(sources.fill_sources({}, {"depth_mm": SOURCE})["filled_fields"], ["depth_mm"])
        for patch in ({"unit": "cm"}, {"accessed_on": "2026-02-31"}, {"url": "javascript:alert(1)"},
                      {"url": "https://user:password@example.com"}, {"url": "http://localhost"}, {"value": True}):
            with self.assertRaises(ValueError):
                sources.normalize_sources({"depth_mm": dict(SOURCE, **patch)})

    def test_annotations_and_feedback(self):
        value = {"origin": "HOST_MODEL", "image_sha256": "a" * 64, "image_width_px": 800,
                 "image_height_px": 600, "coordinate_space": "ORIGINAL_RASTER_PIXELS", "limitations": ["Occlusion"]}
        binding, info = {"image_sha256": "a" * 64}, {"width": 800, "height": 600}
        self.assertEqual(evidence.normalize_annotations(value, binding, info), value)
        with self.assertRaises(ValueError):
            evidence.normalize_annotations(dict(value, image_width_px=799), binding, info)
        for kind, rule in contracts.CONTRACT["feedback"].items():
            result = feedback.plan_iteration("DELIVER", kind, " Feedback ", "web")
            self.assertEqual(result["return_to"], rule["target"])
            self.assertEqual(result["detail"], "Feedback")
            self.assertEqual(result["production_release"], "NONE")
        with self.assertRaises(ValueError):
            feedback.plan_iteration("DELIVER", "presentation_only", "Feedback")

    def test_utf16_and_original_text(self):
        reason = "\ufeff\u4e00\U0001f600\u00a0"
        result = proposals.normalize_proposals({"width_mm": {"value": 800, "reason": reason}})
        self.assertEqual(result["width_mm"]["reason"], "\u4e00\U0001f600")
        with self.assertRaises(ValueError):
            proposals.normalize_proposals({"width_mm": {"value": 800, "reason": "\U0001f600" * 401}})

    def test_fixed_protocol_and_errors(self):
        def call(operation, arguments, version=protocol.PROTOCOL):
            payload = json.dumps({"protocol": version, "operation": operation, "arguments": arguments})
            response = subprocess.run([sys.executable, "-I", "-B", str(ROOT / "core.py")], input=payload,
                                      encoding="utf-8", capture_output=True, timeout=15, check=True)
            return json.loads(response.stdout)
        self.assertTrue(call("probe", {})["ok"])
        self.assertFalse(call("arbitrary_command", {})["ok"])
        self.assertFalse(call("probe", {}, "unknown")["ok"])
        self.assertFalse(call("normalize_proposals", {"proposals": []})["ok"])

    def test_module_dependency_boundaries(self):
        # Closed, acyclic domain import graph. New imports require explicit review.
        allowed = {
            "__init__": set(), "contracts": {"json", "math", "pathlib"},
            "proposals": {".contracts"}, "sources": {".contracts", "calendar", "re", "urllib.parse"},
            "evidence": {".contracts"}, "feedback": {".contracts"},
            "product": {".contracts", ".proposals", ".sources"},
            "protocol": {"sys", "i2p_transport.json_stdio", ".contracts", ".proposals", ".sources", ".evidence", ".feedback", ".product"},
        }
        modules = {file.stem: file for file in (ROOT / "src/i2p_domain").glob("*.py")}
        self.assertEqual(set(modules), set(allowed))
        for name, file in modules.items():
            for node in ast.walk(ast.parse(file.read_text(encoding="utf-8"))):
                if isinstance(node, ast.Import):
                    imports = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom):
                    imports = ["." * node.level + (node.module or "")]
                else:
                    continue
                for item in imports:
                    self.assertIn(item, allowed[name], f"{name} imports forbidden {item}")


if __name__ == "__main__":
    unittest.main()
