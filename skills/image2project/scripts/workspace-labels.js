const cn={
 "model.open_cabinet": ["开放式矩形柜", "用外形尺寸和板件参数描述开放式矩形柜体。"],
 "algorithm.cabinet_preflight": ["柜体不完整参数预检", "在参数尚未补齐时，检查已知尺寸和约束。"],
 "heuristic.reference_fit": ["柜体参考照片验收规则", "判断照片是否适合作为柜体设计的参考。"],
 "model.rotating_corner_shelf": ["错层双翼转角架", "描述两片刚性翼板绕同一支点错层转动的结构。"],
 "formula.rounded_corner_sweep": ["圆角旋转的最大投影", "计算旋转圆角在指定方向上的最大投影。"],
 "model.rotating_shelf_pivot_fit": ["错层架臂同轴套筒极限尺寸", "在最不利尺寸组合下检查套筒配合。"],
 "model.rotating_shelf_pivot_stack": ["双翼架转轴就位与抬升限值", "分析转轴在就位和抬升状态下的尺寸界限。"],
 "model.rotating_shelf_joinery": ["错层架接头成对盲孔木榫", "说明错层接头中成对木榫与盲孔的布置。"],
 "model.rotating_shelf_sleeve_catalog": ["候选套筒的轴孔公称尺寸变化", "比较不同目录套筒所需的座孔及轴径变化。"],
 "model.rotating_shelf_materials": ["层架板材规格比较", "对比层架候选板材的公称规格。"],
 "model.rotating_shelf_stock": ["封边补偿与层架毛坯方向", "根据封边和纹理方向确定毛坯尺寸。"],
 "model.rotating_shelf_hub": ["架臂内嵌钢制轮毂与四颗平头螺钉", "评估采用内嵌钢制轮毂和四颗齐平螺钉的新架臂方案。"],
 "constant.pi": [
  "圆周率",
  "圆的周长与直径之比。"
 ],
 "constant.e": [
  "自然常数",
  "自然对数的底数。"
 ],
 "constant.sqrt2": [
  "二的平方根",
  "正方形对角线长度与边长之比。"
 ],
 "constant.golden_ratio": [
  "黄金比例",
  "整体与较长部分之比等于较长部分与较短部分之比。"
 ],
 "conversion.mm3_to_m3": [
  "立方毫米转立方米",
  "体积从立方毫米换算到立方米，乘以十的负九次方。"
 ],
 "theorem.similarity": [
  "欧氏相似",
  "在相似几何中依据对应长度之比推算尺度。"
 ],
 "theorem.pythagoras": [
  "勾股定理",
  "直角三角形两直角边的平方和等于斜边的平方。"
 ],
 "theorem.area_additivity": [
  "面积可加性",
  "无重叠区域的面积可以相加。"
 ],
 "formula.planar_ratio": [
  "平面比例尺",
  "用已知参考尺寸将同一平面内的图像距离换算为长度。"
 ],
 "formula.equal_opening": [
  "等净空划分",
  "从总尺寸扣除构件占用后等分净空。"
 ],
 "formula.centered_row": [
  "居中排列",
  "按给定间距让一组位置关于中心对称。"
 ],
 "formula.projected_box": [
  "长方体正投影",
  "沿指定方向求长方体的投影范围。"
 ],
 "formula.interval_overlap": [
  "区间相交",
  "比较两个区间的起点和终点以确定重叠长度。"
 ],
 "formula.edging": [
  "封边与板件净料",
  "在封边增加外形尺寸的假设下，由成品尺寸反推基材尺寸。"
 ],
 "formula.rectangular_panel": [
  "矩形板件用量",
  "按板件几何尺寸统计面积、体积与相关用量。"
 ],
 "formula.projective_mapping": [
  "平面单应映射",
  "根据同一平面上的对应点建立透视映射。"
 ],
 "model.shelf_beam": [
  "简支层板梁",
  "以理想简支梁估算层板的弯曲响应。"
 ],
 "algorithm.normalized_homography": [
  "归一化四点单应求解",
  "归一化点坐标后求解四组点对应的平面变换。"
 ],
 "algorithm.guillotine_check": [
  "递归直切验证",
  "逐级检查排料布局能否由贯穿直切形成。"
 ],
 "heuristic.guillotine_best_fit": [
  "贪心直切排料",
  "逐步选择当前合适的直切位置，不保证全局最优。"
 ],
 "tolerance.contact_mm": [
  "箱体名义接触数值阈值",
  "用于判定几何接触时的数值边界，不代表加工公差。"
 ],
 "tolerance.guillotine": [
  "直切比较数值阈值",
  "用于排料计算中的浮点比较。"
 ],
 "tolerance.projective": [
  "投影退化阈值",
  "识别不适合求解投影变换的退化条件。"
 ],
 "formula.vector_metrics": [
  "直角坐标向量度量",
  "利用坐标分量计算向量的长度与几何关系。"
 ],
 "algorithm.scaled_dense_solve": [
  "行缩放高斯消元",
  "对稠密线性方程组进行带行缩放的消元求解。"
 ],
 "tolerance.dense_solve": [
  "稠密求解数值保护",
  "检查主元和数值误差等求解边界。"
 ],
 "formula.generated_shape_scale": [
  "生成形状等比缩放",
  "用已知尺寸统一缩放候选形状，比例仍需复核。"
 ],
 "formula.worst_case_linear_chain": [
  "线性尺寸链极限区间",
  "在各项给定上下限内求最不利的尺寸范围。"
 ],
 "formula.straight_axis_zone": [
  "直线段圆柱公差带",
  "计算直线段相对圆柱区域的边界。"
 ],
 "algorithm.sampled_plane_fit": [
  "采样点正交最小二乘平面",
  "由采样点拟合无权重的参考平面。"
 ],
 "formula.sampled_plane_width": [
  "平行平面宽度与平面度界限",
  "由离散采样约束平行平面间的最小包容宽度。"
 ],
 "algorithm.projected_circle_fit": [
  "三维点投影拟圆",
  "把空间点投影至平面并拟合圆形候选。"
 ],
 "algorithm.section_cylinder_fit": [
  "截面圆心拟合圆柱",
  "通过多个截面中心构造候选圆柱轴线。"
 ],
 "formula.radial_envelope": [
  "径向包络与防误判比较",
  "依据径向界限并考虑保护量进行精确比较。"
 ],
 "algorithm.bounded_radial_branch_and_bound": [
  "有界径向分支定界",
  "在规定范围内细分并排除不可能更优的径向解。"
 ],
 "formula.bounded_axis_distance": [
  "点到轴线的距离扰动界",
  "估计有限轴线扰动对距离判定的影响。"
 ],
 "formula.material_condition_allowance": [
  "圆柱要素实体条件补偿",
  "仅在规定实体条件成立时处理允许的尺寸偏离。"
 ],
 "model.measured_parallel_envelope_fit": [
  "圆柱配合径向间隙",
  "根据两组实测圆柱包络比较可用间隙。"
 ],
 "algorithm.guarded_datum_registration": [
  "独立基准对应配准",
  "按给定的基准对应关系建立受约束的配准。"
 ],
 "formula.rigid_dowel_pose_projection": [
  "刚性圆销姿态与端面投影",
  "投影有限圆柱的轴线和端面以检查配合空间。"
 ],
 "algorithm.common_dowel_pose_certificate": [
  "共用圆销姿态与静态分离",
  "检查多个圆销是否具有满足静态间隙的共同姿态。"
 ],
 "algorithm.coaxial_difference_constraints": [
  "同轴平移差分约束",
  "在同轴假设和位移边界内求解平移可行性。"
 ],
 "algorithm.continuous_translation_envelope": [
  "连续平移重叠区间",
  "判断沿给定平移路径可能发生的包络干涉。"
 ],
 "algorithm.bounded_assembly_sequence_search": [
  "有界装配顺序与路径搜索",
  "在限定动作和路径内寻找可行的安装次序。"
 ],
 "model.rectangular_beam_service": [
  "矩形简支梁使用性能",
  "在全跨均布荷载和给定材料参数下核算弯曲、剪切与挠度。"
 ],
 "model.declared_cabinet_load_path": [
  "柜体静力平衡与支承",
  "沿指定载荷路径检查支承反力与平衡条件。"
 ],
 "algorithm.unique_vertical_reaction_elimination": [
  "竖向支反力唯一解",
  "用精确消元判断竖向反力能否唯一确定。"
 ],
 "model.vertical_member_gross_strength": [
  "竖向构件截面强度",
  "检查毛截面内力、变形与理想稳定性条件。"
 ],
 "model.cabinet_panel_spring_shear_stiffness": [
  "柜体连接弹簧与板件剪切刚度",
  "在小位移假设下估算接头柔度与板件剪切变形。"
 ],
 "algorithm.manufacturing_process_route_graph": [
  "制造工序先后关系",
  "结合工序依赖与设备条件检查加工路线。"
 ],
 "model.cabinet_manufacturing_process_capability": [
  "板件切割、封边与钻孔能力",
  "核对板件工序和声明的设备、刀具加工范围。"
 ],
 "algorithm.multi_stock_guillotine_nesting": [
  "多规格板材直切排料",
  "从多个起始布局搜索满足约束的板材分配方案。"
 ],
 "algorithm.independent_multi_stock_cutting_verification": [
  "多板排料与余料独立复核",
  "独立检查直切过程、板件分配和剩余材料。"
 ],
 "model.cabinet_stock_utilization_and_offcut_recovery": [
  "板材利用率、成本与余料回收",
  "按原板、净料和可回收余料核算用量与成本。"
 ],
 "algorithm.fixture_and_clamp_access_exclusion": [
  "夹具与切割路径避让",
  "检查夹持区域与切割通道是否发生冲突。"
 ],
 "model.cabinet_planar_fixture_access": [
  "平面装夹与刀具可达性",
  "核对板件装夹条件与平面加工空间。"
 ],
 "model.parametric_structure": [
  "参数化构件布局与接触",
  "依据尺寸和位置检查矩形构件的布局与接触。"
 ],
 "model.member_stock": [
  "构件基材、毛料与封边",
  "汇总基材尺寸、加工余量和封边长度。"
 ],
 "model.hex8_thermoelastic": [
  "八节点实体热弹性分析",
  "在规定边界条件下计算静态响应与单向稳态热耦合。"
 ],
 "model.assembly_contact_hex8": [
  "装配接触与单向界面弹簧",
  "用体素实体和单向弹簧描述部件界面的接触。"
 ],
 "model.bonded_modal_response": [
  "粘接装配模态与疲劳",
  "在粘接假设下筛查振动响应与单轴疲劳。"
 ],
 "model.modal_correlation": [
  "模态相关性",
  "比较对应模态以及重根模态子空间的一致性。"
 ],
 "model.interface_envelope": [
  "接口配合与使用载荷",
  "结合最不利尺寸和给定载荷筛查接口条件。"
 ],
 "model.rigid_body_stability": [
  "刚体静态倾覆稳定性",
  "检查重力和集中力作用下的支承稳定性。"
 ],
 "model.layered_assembly": [
  "分层构件外形与位置",
  "检查成品包络和各材料层的相对位置。"
 ],
 "model.soft_surface": [
  "双三次泡棉曲面与压缩",
  "根据控制点描述软质曲面及给定的压缩条件。"
 ],
 "model.cover_development": [
  "面套展开",
  "依据已配准的矩形面片估算顶面面套展开。"
 ],
 "model.contact_graph": [
  "无向接触图",
  "判断部件之间是否存在由接触关系构成的连通路径。"
 ],
 "model.adaptive_surface": [
  "拼接曲面自适应细分",
  "根据曲面变化调整拼接曲面的采样密度。"
 ],
 "algorithm.discrete_frontier": [
  "约束离散选择与帕累托前沿",
  "在满足约束的离散候选中保留多目标非支配方案。"
 ]
}
const kinds={mathematical_constant:'数学常数',exact_conversion:'精确换算',theorem:'定理',mathematical_formula:'数学公式',engineering_model:'工程模型',numerical_algorithm:'数值算法',heuristic:'启发式方法',numerical_tolerance:'数值容差',empirical_formula:'经验公式'}
const fileNames={'bom.csv':'物料清单','assembly.step':'装配模型','drawings.pdf':'工程图册','index.html':'三维审查','assembly.html':'装配指导','audit.html':'工程审查','materials.html':'材料与成本','quality.html':'质量检验','drawings.html':'工程图纸','hardware.csv':'五金清单','stock.csv':'板材库存','operations.csv':'加工工序','measurements.csv':'测量记录','inspection-plan.csv':'检验计划','project.json':'项目记录','cost.csv':'成本明细','cuts.csv':'切割明细','blanks.csv':'毛料清单','model.html':'几何模型','risks.csv':'风险清单','surfaces.csv':'表面处理','features.csv':'加工特征','placements.csv':'安装位置','traceability.csv':'追溯记录','assembly-steps.csv':'装配步骤','remnants.csv':'余料清单'}
const fname=n=>zh&&fileNames[n]?fileNames[n]+' · '+n:n
