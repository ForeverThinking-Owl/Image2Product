"""Pure math package, registry, backend policy and precision tests."""
import ast
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1] / "packages/dsh-image2project/engine/domain"
sys.path.insert(0, str(ROOT / "src"))
from i2p_math import execution, registry, precision
from i2p_math.backends import native, standard
from i2p_interfaces import math_stdio


EXAMPLES = [
    ("geometry.planar_ratio", {"anchor_mm": 500, "observed_px": 333, "anchor_px": 110}, "value_mm", 500*333/110),
    ("geometry.shape_ratio_scale", {"anchor_mm": 800, "target_ratio": 1, "anchor_ratio": 2/3}, "value_mm", 1200),
    ("geometry.even_openings", {"span_mm": 100, "thickness_mm": 10, "divider_count": 2}, "value_mm", 80/3),
    ("geometry.centered_row", {"span_mm": 100, "pitch_mm": 20, "count": 3}, "positions_mm", [30,50,70]),
    ("geometry.orthographic_box", {"origin_mm": {"x":1,"y":2,"z":3}, "size_mm":{"x":10,"y":20,"z":30}},
     "front", {"u_mm":1,"v_mm":3,"width_mm":10,"height_mm":30}),
    ("manufacturing.panel_blank", {"finished_u_mm":100,"finished_v_mm":200,
     "bands":{"uMin":1,"uMax":2,"vMin":3,"vMax":4}}, "blank_u_mm", 97),
    ("manufacturing.panel_metrics", {"u_mm":100,"v_mm":200,"thickness_mm":18,"density_kg_m3":700}, "mass_kg", .252),
    ("engineering.shelf_beam", {"span_mm":600,"depth_mm":300,"thickness_mm":18,"total_load_N":100,"elastic_modulus_MPa":2500},
     "max_deflection_mm", 5*(100/600)*600**4/(384*2500*(300*18**3/12))),
]


class MathTests(unittest.TestCase):
    def test_single_registry_and_knowledge(self):
        items = registry.catalog()
        ids = {item["id"] for item in items}
        self.assertEqual(len(ids), 17)
        self.assertEqual({a["id"] for a in items if a["input_adapter"] == "python"}, standard.TYPED_IDS)
        self.assertEqual({a["id"] for a in items if a["fallback_backend"] == "python_stdlib"}, standard.STANDARD_IDS)
        self.assertEqual(sum(a["backend_policy"] == "native_required" for a in items), 2)
        self.assertEqual(sum(a["backend_policy"] == "native_preferred" for a in items), 14)
        result = execution.algorithms()
        self.assertEqual(len(result["knowledge"]["entries"]), 30)
        self.assertTrue(all(a["knowledge_ids"] for a in result["algorithms"]))
        self.assertEqual({a["id"] for a in result["algorithms"]}, ids)
        self.assertEqual(len(execution.algorithms(knowledge_kind="mathematical_constant")["knowledge"]["entries"]), 4)
        self.assertTrue(all(a["status"] == "NOT_REGISTERED" for a in result["optional_backends"]))
        clone = registry.lookup("geometry.planar_ratio")
        clone["input_fields"].clear()
        self.assertEqual(len(registry.lookup("geometry.planar_ratio")["input_fields"]), 3)

    def test_standard_fallback_is_explicit_and_preserves_values(self):
        with patch.object(native, "resolve_kernel", return_value=None), patch.dict(os.environ, {"I2P_REQUIRE_NATIVE": "0"}):
            for algorithm, inputs, field, expected in EXAMPLES:
                result = execution.execute(algorithm, inputs)
                self.assertEqual(result["route"], "result")
                self.assertEqual(result["execution_backend"]["kind"], "python_stdlib")
                actual = result["result"][field]
                if isinstance(expected, float):
                    self.assertAlmostEqual(actual, expected, places=12)
                else:
                    self.assertEqual(actual, expected)
            self.assertEqual(execution.execute("linear.solve_dense", {"matrix":[[1]],"rhs":[1]})["error"],
                             "NATIVE_KERNEL_REQUIRED")
            compatibility = execution.execute("vision.rectify_plane", host_fields=["image_width_px","image_height_px","quad_px","points_px"],
                                              native_values=[1000,1000])
            self.assertEqual(compatibility["route"], "compatibility")

    def test_strict_inputs_and_missing_native_policy(self):
        with patch.object(native, "resolve_kernel", return_value=None), patch.dict(os.environ, {"I2P_REQUIRE_NATIVE": "1"}):
            self.assertEqual(execution.execute("geometry.even_openings", EXAMPLES[2][1])["error"], "NATIVE_KERNEL_REQUIRED")
            for inputs in ({**EXAMPLES[2][1], "divider_count": True}, {**EXAMPLES[2][1], "span_mm":"100"},
                           {**EXAMPLES[2][1], "span_mm":float("nan")}, {**EXAMPLES[2][1], "extra":0}):
                with self.assertRaises(ValueError):
                    execution.execute("geometry.even_openings", inputs)
            with self.assertRaisesRegex(ValueError, "ALGORITHM_NOT_REGISTERED"):
                execution.execute("evaluate_arbitrary_expression", {})
            with self.assertRaisesRegex(ValueError, "host input fields"):
                execution.execute("vision.rectify_plane", host_fields=["quad_px"], native_values=[])
        with patch.object(native, "resolve_kernel", return_value=None), patch.dict(os.environ, {"I2P_REQUIRE_NATIVE":"0"}):
            with self.assertRaisesRegex(ValueError, "dividers consume"):
                execution.execute("geometry.even_openings", {"span_mm":10,"thickness_mm":10,"divider_count":1})

    def test_native_failure_never_downgrades(self):
        with patch.object(native, "resolve_kernel", return_value=Path("/operator/native")), \
             patch.object(native, "execute", side_effect=ValueError("native version mismatch")), \
             patch.dict(os.environ, {"I2P_REQUIRE_NATIVE": "0"}):
            with self.assertRaisesRegex(ValueError, "native version mismatch"):
                execution.execute("geometry.even_openings", EXAMPLES[2][1])
        with patch.object(native, "file_sha256", return_value="a"*64), patch.object(native, "invoke", return_value=b"wrong"):
            with self.assertRaisesRegex(ValueError, "version mismatch"):
                native.execute("geometry.even_openings", [100,10,2], Path("/operator/native"))
        with patch.object(native, "file_sha256", side_effect=["a"*64,"b"*64]), \
             patch.object(native, "invoke", side_effect=[b"i2p-native/0.5.0",b'{"value_mm": 26.666666666666668}']):
            with self.assertRaisesRegex(ValueError, "changed during execution"):
                native.execute("geometry.even_openings", [100,10,2], Path("/operator/native"))

    def test_precision_is_display_only(self):
        for value, expected in [(1/3,"0.33333333"),(277.5,"277.5"),(18,"18"),(1e-9,"1e-9"),
                                (-1e-10,"-1e-10"),(-0.0,"0"),(1e21,"1e21"),(1.234567891,"1.23456789")]:
            self.assertEqual(precision.format_number(value), expected)
        self.assertEqual(precision.format_number(1.125,2),"1.13")
        self.assertEqual(precision.format_number(-1.125,2),"-1.13")
        self.assertEqual(precision.format_number(1/3,2),"0.33")
        with self.assertRaises(ValueError):
            precision.format_number(1,9)

    def test_protocol_and_module_direction(self):
        request = {"protocol":math_stdio.PROTOCOL, "operation":"algorithms", "arguments":{}}
        self.assertEqual(len(math_stdio.dispatch(request)["algorithms"]),17)
        with self.assertRaises(ValueError):
            math_stdio.dispatch({**request,"operation":"shell"})
        package = ROOT / "src/i2p_math"
        # Math does not depend on application, storage, host interfaces or domain I/O.
        for file in package.rglob("*.py"):
            for node in ast.walk(ast.parse(file.read_text(encoding="utf-8"))):
                names = ([alias.name for alias in node.names] if isinstance(node,ast.Import)
                         else [node.module or ""] if isinstance(node,ast.ImportFrom) else [])
                self.assertTrue(all(not name.startswith(("i2p_application","i2p_storage","i2p_interfaces","i2p_domain"))
                                    for name in names), str(file))


if __name__ == "__main__":
    unittest.main()
