"""Python math contracts, fallback algorithms, native policy and package boundaries."""
import ast,os,sys,unittest
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]/"packages/dsh-image2project/engine/domain"
sys.path.insert(0,str(ROOT/"src"))
from i2p_math import execution,registry,precision
from i2p_math.backends import native,standard
from i2p_interfaces import math_stdio

EXAMPLES=[
("geometry.planar_ratio",{"anchor_mm":500,"observed_px":333,"anchor_px":110},"value_mm",500*333/110),
("geometry.shape_ratio_scale",{"anchor_mm":800,"target_ratio":1,"anchor_ratio":2/3},"value_mm",1200),
("geometry.even_openings",{"span_mm":100,"thickness_mm":10,"divider_count":2},"value_mm",80/3),
("geometry.centered_row",{"span_mm":100,"pitch_mm":20,"count":3},"positions_mm",[30,50,70]),
("geometry.orthographic_box",{"origin_mm":{"x":1,"y":2,"z":3},"size_mm":{"x":10,"y":20,"z":30}},"front",{"u_mm":1,"v_mm":3,"width_mm":10,"height_mm":30}),
("manufacturing.panel_blank",{"finished_u_mm":100,"finished_v_mm":200,"bands":{"uMin":1,"uMax":2,"vMin":3,"vMax":4}},"blank_u_mm",97),
("manufacturing.panel_metrics",{"u_mm":100,"v_mm":200,"thickness_mm":18,"density_kg_m3":700},"mass_kg",.252),
("engineering.shelf_beam",{"span_mm":600,"depth_mm":300,"thickness_mm":18,"total_load_N":100,"elastic_modulus_MPa":2500},"max_deflection_mm",5*(100/600)*600**4/(384*2500*(300*18**3/12))),
]
CONTACTS={"parts":[{"id":"lower","origin_mm":{"x":0,"y":0,"z":0},"size_mm":{"x":100,"y":20,"z":18}},
{"id":"upper","origin_mm":{"x":0,"y":0,"z":18},"size_mm":{"x":100,"y":20,"z":10}}]}
STOCK={"material_id":"M18","thickness_mm":18,"u_mm":1000,"v_mm":600,"kerf_mm":3,
"trim_mm":{"uMin":5,"uMax":5,"vMin":5,"vMax":5},"max_sheets":5}
PIECES=[{"id":"B","u_mm":400,"v_mm":250,"thickness_mm":18,"material_id":"M18","allow_rotate":False},
{"id":"a","u_mm":400,"v_mm":250,"thickness_mm":18,"material_id":"M18","allow_rotate":False},
{"id":"C","u_mm":500,"v_mm":200,"thickness_mm":18,"material_id":"M18","allow_rotate":True}]
CABINET={"width_mm":800,"height_mm":1200,"depth_mm":350,"panel_mm":18,"back_mm":5,"shelf_count":3}
QUAD=[[100,100],[900,100],[900,900],[100,900]]
REFERENCE={"image_width_px":1000,"image_height_px":1000,
"observation":{"front_quad_px":QUAD,"features":{"open_front":True,"rectangular":True,"full_height_sides":True,
"inset_horizontal_panels":True,"doors":False,"drawers":False,"vertical_dividers":False,
"coplanar_front_edges":False,"back":"unknown"},"camera":{"mode":"unknown"}},
"known_parameters":{"width_mm":800}}

class MathTests(unittest.TestCase):
 def test_single_registry_and_knowledge(self):
  items=registry.catalog();ids={a["id"] for a in items}
  self.assertEqual(len(ids),17)
  self.assertEqual({a["id"] for a in items if a["input_adapter"]=="python"},ids)
  self.assertEqual({a["id"] for a in items if a["fallback_backend"]=="python_stdlib"},standard.STANDARD_IDS)
  self.assertEqual(len(standard.STANDARD_IDS),15)
  self.assertEqual(sum(a["backend_policy"]=="native_required" for a in items),2)
  self.assertEqual(sum(a["backend_policy"]=="native_preferred" for a in items),14)
  self.assertEqual(sum(a["backend_policy"]=="python_preferred" for a in items),1)
  result=execution.algorithms()
  self.assertEqual(len(result["knowledge"]["entries"]),30)
  self.assertTrue(all(a["knowledge_ids"] for a in result["algorithms"]))
  self.assertEqual({a["id"] for a in result["algorithms"]},ids)
  self.assertEqual(len(execution.algorithms(knowledge_kind="mathematical_constant")["knowledge"]["entries"]),4)
  self.assertTrue(all(a["status"]=="NOT_REGISTERED" for a in result["optional_backends"]))
  clone=registry.lookup("geometry.planar_ratio");clone["input_fields"].clear()
  self.assertEqual(len(registry.lookup("geometry.planar_ratio")["input_fields"]),3)

 def test_standard_fallback_for_all_python_algorithms(self):
  with patch.object(native,"resolve_kernel",return_value=None),patch.dict(os.environ,{"I2P_REQUIRE_NATIVE":"0"}):
   for algorithm,inputs,field,expected in EXAMPLES:
    result=execution.execute(algorithm,inputs)
    self.assertEqual(result["route"],"result")
    self.assertEqual(result["execution_backend"]["kind"],"python_stdlib")
    actual=result["result"][field]
    if isinstance(expected,float):self.assertAlmostEqual(actual,expected,places=12)
    else:self.assertEqual(actual,expected)
   self.assertTrue(execution.execute("geometry.face_contacts",CONTACTS)["result"]["contacts"])
   plan=execution.execute("manufacturing.guillotine_plan",{"stock":STOCK,"pieces":PIECES})["result"]
   self.assertEqual(plan["report"]["pieces"],3)
   report=execution.execute("manufacturing.guillotine_verify",{"stock":STOCK,"pieces":PIECES,"sheets":plan["sheets"]})["result"]
   self.assertTrue(report["ok"])
   self.assertEqual(report["part_area_mm2"],plan["report"]["part_area_mm2"])
   cabinet=execution.execute("furniture.open_cabinet",CABINET)["result"]
   self.assertEqual(cabinet["derived"]["part_count"],8)
   preflight=execution.execute("furniture.open_cabinet_preflight",{"parameters":CABINET})["result"]
   self.assertEqual(preflight["state"],"MATH_SOLVED")
   rect=execution.execute("vision.rectify_plane",{"image_width_px":1000,"image_height_px":1000,"quad_px":QUAD,"points_px":[[500,500]]})["result"]
   self.assertAlmostEqual(rect["rectified_uv"][0][0],.5)
   fitted=execution.execute("furniture.open_cabinet_reference_fit",REFERENCE)["result"]
   self.assertEqual(fitted["status"],"CANDIDATE_NEEDS_CONFIRMATION")
   self.assertIsNone(fitted["metric"]["aspect"])
   self.assertNotIn("height_mm",fitted["suggestions"])
   self.assertEqual(execution.execute("linear.solve_dense",{"matrix":[[1]],"rhs":[1]})["error"],"NATIVE_KERNEL_REQUIRED")
   self.assertEqual(execution.execute("geometry.vector3_metrics",{"a":[1,0,0],"b":[0,1,0]})["error"],"NATIVE_KERNEL_REQUIRED")

 def test_strict_inputs_and_missing_native_policy(self):
  with patch.object(native,"resolve_kernel",return_value=None),patch.dict(os.environ,{"I2P_REQUIRE_NATIVE":"1"}):
   self.assertEqual(execution.execute("geometry.even_openings",EXAMPLES[2][1])["error"],"NATIVE_KERNEL_REQUIRED")
   for inputs in ({**EXAMPLES[2][1],"divider_count":True},{**EXAMPLES[2][1],"span_mm":"100"},
                  {**EXAMPLES[2][1],"span_mm":float("nan")},{**EXAMPLES[2][1],"extra":0}):
    with self.assertRaises(ValueError):execution.execute("geometry.even_openings",inputs)
   with self.assertRaisesRegex(ValueError,"ALGORITHM_NOT_REGISTERED"):execution.execute("evaluate_arbitrary_expression",{})
  with patch.object(native,"resolve_kernel",return_value=None),patch.dict(os.environ,{"I2P_REQUIRE_NATIVE":"1"}):
   self.assertEqual(execution.execute("furniture.open_cabinet_reference_fit",REFERENCE)["route"],"result")
  with patch.object(native,"resolve_kernel",return_value=None),patch.dict(os.environ,{"I2P_REQUIRE_NATIVE":"0"}):
   with self.assertRaisesRegex(ValueError,"dividers consume"):
    execution.execute("geometry.even_openings",{"span_mm":10,"thickness_mm":10,"divider_count":1})

 def test_native_failure_never_downgrades(self):
  with patch.object(native,"resolve_kernel",return_value=Path("/operator/native")),patch.object(native,"execute",side_effect=ValueError("native version mismatch")),patch.dict(os.environ,{"I2P_REQUIRE_NATIVE":"0"}):
   with self.assertRaisesRegex(ValueError,"native version mismatch"):execution.execute("geometry.even_openings",EXAMPLES[2][1])
  with patch.object(native,"file_sha256",return_value="a"*64),patch.object(native,"_invoke",return_value=b"wrong"):
   with self.assertRaisesRegex(ValueError,"version mismatch"):native._run(Path("/operator/native"),"even-openings",values=[100,10,2])
  with patch.object(native,"file_sha256",side_effect=["a"*64,"b"*64]),patch.object(native,"_invoke",side_effect=[b"i2p-native/0.5.0",b'{"value_mm":26.666666666666668}']):
   with self.assertRaisesRegex(ValueError,"changed during execution"):native._run(Path("/operator/native"),"even-openings",values=[100,10,2])

 def test_precision_is_display_only(self):
  for value,expected in [(1/3,"0.33333333"),(277.5,"277.5"),(18,"18"),(1e-9,"1e-9"),(-1e-10,"-1e-10"),(-0.0,"0"),(1e21,"1e21"),(1.234567891,"1.23456789")]:
   self.assertEqual(precision.format_number(value),expected)
  self.assertEqual(precision.format_number(1.125,2),"1.13")
  self.assertEqual(precision.format_number(-1.125,2),"-1.13")
  self.assertEqual(precision.format_number(1/3,2),"0.33")
  with self.assertRaises(ValueError):precision.format_number(1,9)

 def test_protocol_and_module_direction(self):
  request={"protocol":math_stdio.PROTOCOL,"operation":"algorithms","arguments":{}}
  self.assertEqual(len(math_stdio.dispatch(request)["algorithms"]),17)
  with self.assertRaises(ValueError):math_stdio.dispatch({**request,"operation":"shell"})
  for file in (ROOT/"src/i2p_math").rglob("*.py"):
   for node in ast.walk(ast.parse(file.read_text(encoding="utf-8"))):
    names=([x.name for x in node.names] if isinstance(node,ast.Import) else [node.module or ""] if isinstance(node,ast.ImportFrom) else [])
    self.assertTrue(all(not n.startswith(("i2p_application","i2p_storage","i2p_interfaces","i2p_domain")) for n in names),str(file))

if __name__=="__main__":unittest.main()
