// Share the display language across workspace views without changing project data.
(() => {
  'use strict'
  const key = 'image2project.language'
  const page = document.currentScript
  function readLanguage() {
    try {
      const shared = document.cookie.match(/(?:^|;\s*)i2p_language=(zh|en)(?:;|$)/)
      if (shared) return shared[1]
      const saved = localStorage.getItem(key)
      if (saved === 'zh' || saved === 'en') return saved
    } catch { /* Storage may be unavailable in a private browser. */ }
    return (page.dataset.locale || navigator.language).toLowerCase().startsWith('zh') ? 'zh' : 'en'
  }
  function saveLanguage(language) {
    try { localStorage.setItem(key, language) } catch {}
    // The loopback port changes on restart. Store only the locale across ports.
    if (location.hostname === '127.0.0.1') {
      try { document.cookie = 'i2p_language=' + language + '; Path=/; Max-Age=31536000; SameSite=Strict' } catch {}
    }
  }
  let chinese = readLanguage() === 'zh'
  document.documentElement.lang = chinese ? 'zh-CN' : 'en'
  function onChange(callback) {
    window.addEventListener('storage', event => {
      if (event.key === key && ['zh','en'].includes(event.newValue)) callback(event.newValue === 'zh')
    })
    window.addEventListener('pageshow', event => {
      if (event.persisted) callback(readLanguage() === 'zh')
    })
  }
  if (page.hasAttribute('data-home')) {
    window.i2pLanguage = {chinese, saveLanguage, onChange}
    return
  }

  // Match whole UI phrases before individual labels.
  const terms = new Map()
  for (const row of `Surface & motion|外观与运动
Engineering|工程详情
Review inputs|复核输入
Draft volumes|草图模型
Verified mesh|已验证网格
Preparing local scene…|正在加载本地场景…
Front|正视
Side|侧视
Top|俯视
Reset|重置
Drag to orbit · Scroll to zoom · Pick a surface|拖动旋转 · 滚轮缩放 · 点击选择表面
Explode|爆炸视图
Play|播放
Pause|暂停
Inspect|查看
Assemble|装配
Finishes|饰面
Changes|修改
Previous|上一步
Next|下一步
Entry side|装入方向
Replay|重播
Reviewed this step|已复核此步骤
Nominal panel sweeps only. Check real hardware, handling and stability separately. Checks and review marks stay local to this view.|仅模拟板件按标称尺寸移动的空间。请另行核实五金、搬运和稳定性。检查和复核标记仅在当前视图有效。
Isolate|单独显示
X-ray|透视
Hide fittings|隐藏五金
Show fittings|显示五金
Show all|全部显示
Apply to|应用范围
Tint|颜色
Grain|纹理方向
U · first axis|U · 第一轴
V · second axis|V · 第二轴
Long side|长边
Short side|短边
Roughness|粗糙度
Metallic|金属度
View original|查看原始效果
Show trial|显示试配效果
Reset target|重置当前对象
Face overrides take precedence. These are visual estimates. Confirm color, texture and gloss on real samples.|单面设置优先。效果仅供参考，请以实物样品核实颜色、纹理和光泽。
Review changes|查看修改
Finish trials are local. Dimensions update after the agent recalculates the project. Send the copied edit to continue this revision.|这里只预览颜色和纹理。把修改要求贴回 Codex、DeepSeek Harness 或 WorkBuddy 的原对话，重新计算后才能看到新尺寸。
Copy edit|复制修改
Discard edits|放弃修改
Orbit the design or select a part|旋转模型或选择零件
Reset camera, motion and separation|重置视角、运动和爆炸间距
Moving panel|活动板件
Travel|行程
Insertion progress|装入进度
Selected component|选中部件
Finish target|饰面对象
Metallic factor|金属度系数
Edit to send to the host|要贴回原对话的修改要求
Exterior faces|外表面
Interior faces|内表面
Edge bands|封边
Metal hardware|金属五金
Finished|成品尺寸
Core|基材尺寸
Front band|前封边
Stock|原料
Drawing sheets|图纸页
Finish by face|各面饰面
No records for this part.|此零件暂无记录。
Connections|连接
Fittings|五金件
Features|加工特征
Checks|检查项
Process|工序
Initial proposal|初始方案
surface changes in this revision|处表面变更（当前版本）
Request new dimensions|申请修改尺寸
Width|宽度
Depth|深度
Height|高度
Unsaved proposal|未保存的方案
Select a finish or enter a dimension to propose an edit.|请选择饰面或输入新尺寸。
Use dimensions from 1 to 10000 mm.|请输入 1 至 10000 毫米之间的尺寸。
Apply fewer edits at a time, then review the updated design.|请分批修改，并复核更新后的设计。
Copied. Send the edit in the current project.|已复制，请在当前项目对话中发送修改。
Copy the selected edit and send it to your agent.|复制选中的文字，粘贴到原来的对话里。
3D unavailable. Open the engineering view below to inspect the design.|三维视图不可用，请在下方工程详情中查看设计。
Blocked|受阻
Obstructed by|阻挡部件
One panel at a time|逐块装配
Ideal pivot|理想转轴
Linear travel|直线行程
Closed neighbours|相邻板件关闭
Seated|已就位
Reference panel · secure at datum|基准板 · 固定在基准位置
Clear panel path|板件路径通畅
alternative only|仅备选
Plan|方案
Positions and drawings|位置与图纸
steps reviewed|步已复核
Amber · fixture envelope|琥珀色 · 夹具占用空间
Orbit to inspect · Later panels hidden|旋转查看 · 后续板件已隐藏
access conflicts|处操作空间冲突
Mounting unresolved|安装方式待确认
Motion blocked|运动受阻
Partial only. See engineering details below.|仅显示部分结果，请查看下方工程详情。
upper span|顶板
lower span|底板
upper_span|顶板
lower_span|底板
divider|隔板
support|支撑板
shelf|层板
side panel|侧板
back panel|背板
back|背板
door|门板
drawer|抽屉
front panel|前板
rear panel|后板
dowel bore|木榫孔
Warm white|暖白色
White|白色
Graphite|石墨灰
Stone grey|石灰色
Sage|鼠尾草绿
Forest|森林绿
Clay|陶土色
Ink blue|墨蓝色
Light oak|浅橡木
Beech|榉木
Walnut|胡桃木
White ash|白蜡木
Raw core|裸露基材
Nickel|镍色
Brass|黄铜色
Unmatched|未匹配
outside|外表面
inside|内表面
edge|边缘
Raw MDF Light E1 ELS|轻质中密度纤维板 E1 ELS
Project data|项目数据
Design review|设计审阅
Design risks|设计风险
Direct observations|直接观测项
Missing tolerance groups|缺失的公差组
Plan only. Specimen results are separate records.|此处仅为检验计划，样件结果单独记录。
Dimensional inspection|尺寸检验
Installation|安装
Nominal panels, one straight insertion at a time. Hold the base and support every loose panel. Verify stability, actual connectors, tool handling, fits and retention separately. No production release.|按板件标称尺寸逐块直线装入。请固定基准板并支撑所有未固定的板件。稳定性、实际连接件、工具操作、配合及紧固效果需另行验证。未放行生产。
Sheet plan and costs|排料与成本
Sheet plan and direct cost|排料与直接成本
Trial formats only. Confirm the sheet size, substrate, grain and stock before purchasing.|仅供试排。采购前请确认板材规格、基材、纹理和库存。
New sheets|新板数量
Net core yield|净板利用率
Blank yield|毛坯利用率
Saw length|锯切长度
Known subtotal|已计价小计
Unpriced|未计价
Area balance in square metres. Recoverable rectangles need inspection before reuse.|面积单位为平方米。可回收的矩形余料须经检验后再利用。
Gross|总面积
Net cores|净板
Sizing|定尺余量
Trim|修边
Kerf|锯缝
Scrap|废料
Candidate remnants|候选余料
Stock and availability|板材及库存
Material|材料
Available|可用
Used|已用
Balance|剩余
Unit price|单价
Per-side sizing allowance|单边定尺余量
U and V refer to the sheet. See the drawing register for the separate machining datums.|U 和 V 为板材坐标。各工序的加工基准见图纸目录。
Cut layouts|开料排版
Green panels / Blue candidate remnants / Orange cuts. Origin at lower left. U right, V up. Dimensions in mm.|绿色为板件，蓝色为候选余料，橙色为切线。原点在左下，U 向右，V 向上。尺寸单位为毫米。
Panel|板件
U start|U 起点
V start|V 起点
Span U|U 向长度
Span V|V 向长度
Rotation|旋转角度
Format comparison|规格比较
Variable cost covers sheets and known setup and sawing rates. Unpriced groups use yield. These bounded trials do not prove optimality.|变动成本包含板材及已知的装夹和锯切费用。未计价组按利用率比较。有限次试排无法证明方案最优。
Formats allowed|允许规格
First axis|第一轴
Strategy|策略
Sheets|板材张数
Gross m2|总面积 m²
Variable cost|变动成本
Selection|选择
Selected|已选
Cost details|成本明细
Partial estimate. Open items|部分估价，待补项目
Category|类别
Item|项目
Quantity|数量
Unit|单位
Rate|费率
Amount|金额
sheet|张
sheet_setup|板材装夹
cut_per_m|每米锯切
finish_per_m2|每平方米饰面
Hardware|五金
pc|件
machining|机加工
feature|特征
fitting_each|单件五金
position|位置
job|项
inspection_each|单项检验
finish|饰面
Direct planned quantities only. Excludes tax, freight, overhead, profit and unmodeled work.|仅含计划直接用量。不含税费、运费、间接成本、利润及未建模工作。
Clear opening|净开口
Parts|零件
Net core|基材净尺寸
Density|密度
Pending|待确认
process steps|道工序
Loads|载荷
Tolerances|公差
Operations|加工工序
Criteria|判定标准
Engineering records|工程记录
Trial fittings|试配五金
Design basis|设计依据
Stock suitability, fastener capacity, retention, tolerance and physical installation remain open.|材料适用性、紧固件承载力、固定效果、公差和实际安装仍待核实。
Assembly guide|装配指南
3D viewer|三维查看器
CAD checks|CAD 检查
Appearance GLB|外观 GLB
Surfaces|表面
Visual data|可视化数据
Materials and costs|材料与成本
Installation guide|安装指南
Numbered view|编号视图
Measurement form|测量表
Project audit|项目审核
CAD delivery|CAD 交付
Materials and cutting|材料与开料
materials|材料
Blanks|毛坯
Cuts|切割
Remnants|余料
Costs|成本
Panel installation|板件安装
Assembly sequence|装配顺序
Interactive replay|交互回放
Drawings|图纸
BOM|物料清单
Placements|安装位置
Step list|步骤清单
Access checks|操作空间检查
Evidence|依据
Numbers follow the step list. Any remaining numbers are unplaced panels. The illustration is separate from the tested paths.|编号对应步骤清单，其余编号表示尚未放置的板件。示意图与已测试的路径分别展示。
Before fitting|装配前
Match each finished part to the drawings. Check markings, entry faces, edge bands, bore alignment and stock thickness. Use independent fixtures where needed. Entry denotes the starting side in the drawing frame. Move toward the seated position. Lengths in mm.|请逐件核对成品和图纸。检查标记、装入面、封边、孔位对齐和板厚。必要时使用独立夹具。装入方向指图纸坐标系中的起始侧。向就位位置移动，长度单位为毫米。
Driver envelope|驱动工具包络
Lead|引入距离
Fixtures|夹具
Workspace unrestricted.|工作空间未设限制。
Trial assumptions.|试算假设。
Values omitted by the source use trial defaults.|缺少的参数采用试算默认值。
Replay this step|回放本步骤
Secure the reference panel at its final datum.|将基准板固定在最终基准位置。
Verify seating and alignment|检查就位和对齐情况
Check retention and clearance|检查紧固情况和间隙
Align the bore pairs and prefit dowels on the seated side.|对齐成对孔位，在已就位一侧预装木榫。
Enter from|从此方向装入
and translate|并平移
to the datum.|至基准位置。
Joint centre XYZ|连接中心 XYZ
Access|操作空间
PREFIT|预装
CLEAR|无异常
Numbered exploded view|编号爆炸图
Design snapshot|设计快照
Design consistency|设计一致性
MATCH|一致
Package|交付包
Design|设计
Review|复核
Cutting|开料
Cost|成本
Block|阻断
Assembly|装配
Verify|待验证
Inspection|检验
Delivery|交付
Sealed|已封存
Risk register|风险清单
Part trace|零件追溯
Full record|完整记录
Project|项目
Inspection plan|检验计划
Block applies only to the named stage. Review missing inputs and verify outstanding evidence. Clear means no flagged issue within this scope. No production authorization.|阻断仅适用于指定阶段。请补充缺失输入并核实待验证的依据。“无异常”仅表示当前范围内未标记问题。未授权生产。
step solids|STEP 实体
drawing pages|图纸页数
setups|装夹次数
files|文件
Changes since|变更起始版本
layout|布局
quality|质量
Proposed inputs|建议参数
inspection_limits|检验限值
Supply cited limits for the missing inspection rules.|为缺失的检验规则提供有据可查的限值。
missing_prices|缺失单价
Obtain the missing rates before quoting a total.|汇总报价前请先补齐费率。
Establish the service deflection criterion for this use.|确定该用途下的使用挠度标准。
Establish distributed total load including self weight.|确定含自重的分布总载荷。
Confirm stock dimensions, grain and quantities.|核实板材尺寸、纹理和数量。
Provide density by stock variant before totaling mass.|汇总质量前请提供各规格板材的密度。
Provide mating dimensions, deviations and permitted fit.|提供配合尺寸、偏差及允许配合范围。
Verify engagement, capacity, substrate compatibility and retention.|核实啮合、承载力、基材兼容性和紧固效果。
Verify grade, lot, orientation and physical finish samples.|核实等级、批次、方向及饰面实物样品。
Record measured properties and acceptance evidence.|记录实测属性及验收依据。
Verify stock allowances, tooling and achievable tolerances.|核实板材余量、工装和可达公差。
Check support and anchorage under relevant loading.|核实相关载荷下的支撑和锚固情况。
Inspection evidence|检验依据
This export includes the plan only. Run audit in the project for subsequent specimen records.|此次导出仅含计划。后续样件记录请在项目中运行审核查看。
Estimator|估价员
Engineer|工程师
Inspector|检验员
Workshop|车间
Supplier|供应商
Designer|设计师
User|用户
trial_stock|试用板材
density_for_mass|质量计算所需密度
fit_limits|配合限值
fitting_qualification|五金适用性
material_confirmation|材料确认
physical_inspection|实物检验
process_capability|工艺能力
stability|稳定性
Drawing register|图纸目录
3D review|三维审阅
PDF set|全套 PDF
Datums|基准
Process order|工序顺序
Register|目录
Paper dimensions in mm. One DXF per setup includes all pages of that face. Use the positive local axes and check the setup side.|图纸尺寸单位为毫米。每次装夹对应一份 DXF，包含该面的全部图页。请使用局部坐标轴正方向，并核对装夹面。
Projections|投影视图
Dimensional inspection plan|尺寸检验计划
Plan CSV|计划 CSV
Blank measurement form|空白测量表
characteristics|个特性
Millimetres in positive local core axes. Hole centre or slot lower corner. True means breakthrough. Use the stated measurement error bound. An interval touching a limit from outside is indeterminate. Includes no certification, equipment control or production release.|按基材局部坐标轴正向测量，单位为毫米。取孔中心或槽下角。True 表示贯穿。请使用指定的测量误差界限。若区间从外侧接触限值，结果为无法判定。不含认证、设备控制或生产放行。
Limit sources|限值来源
Unspecified|未指定
In the CSV form enter only value and, if different from the acquisition bound, error_mm. Leave unmeasured rows empty. Use true or false for breakthrough. Clearance is calculated.|在 CSV 中只填写 value 列。若误差与采集限值不同，再填写 error_mm。未测行留空。是否贯穿填写 true 或 false。间隙由系统计算。
Missing limits|缺失限值
Characteristic|特性
Sheet / mark|图页 / 标记
Setup|装夹
Nominal|标称值
Limits|限值
Value|数值
Error ±|误差 ±
Deviation|偏差
Basis|依据
Changed inputs|变更参数
Turn|轮次
purpose|用途
storage|收纳
construction|结构
spans|横板
Proposal|建议
Trial horizontal spans for the requested storage use.|针对收纳需求试用水平横板。
Initial stock candidate. Match against the local material catalog.|初选板材，请与本地材料目录核对。
Paired lateral supports proposed for review.|建议使用成对侧板支撑，待复核。
Proposed upper span.|建议设置顶板。
Proposed lower span.|建议设置底板。
No rear sheet in the current estimate.|本次估算未包含背板。
No edge compensation until selected.|选择封边前暂不补偿边缘尺寸。
Trial subdivision near|试用分隔间距约
mm pitch. No service or ergonomic rating.|毫米。未评定适用性或人体工学表现。
Nominal feature study.|标称特征分析。
Fitting envelopes omit threads, driving details and moving mechanisms.|五金包络未包含螺纹、驱动细节和活动机构。
Appearance colors are illustrative. Match physical samples separately.|外观颜色仅作示意，请另行比对实物样品。
No load rating, joint qualification, stability proof or machine authorization.|未评定额定载荷、连接适用性或稳定性，未授权操作设备。
width_mm|宽度（毫米）
height_mm|高度（毫米）
depth_mm|深度（毫米）
thickness_mm|厚度（毫米）
band_mm|封边厚度（毫米）
back_mm|背板厚度（毫米）
dividers|隔板数量
sides|侧板数量
bottom|底板
True|是
False|否
None|无
Revision|版本
draft|草稿
checked|已检查
approved|已批准
exported|已导出
route_found|已找到路径
limits_missing|缺少限值
not_modelled|未建模
incomplete|不完整
planned|已规划
partial|部分完成
trial|试算
yield|利用率
area_desc|按面积降序
candidate|候选
conditional|有条件
missing|缺失
BASE|基准板
steps|步
positions|个位置
deg|度
target|目标
Status|状态
metric|指标
limit|限值
boundary|边界条件
Trial simple supports, uniform loading|试算采用简支和均布载荷
supports|支撑
algorithm|算法
max_deflection|最大挠度
interface_variation|界面偏差
load_basis|载荷依据
load_N|载荷（N）
modulus_MPa|弹性模量（MPa）
span_mm|跨距（毫米）
total_load_N|总载荷（N）
deflection_limit_mm|挠度限值（毫米）
selected_method_and_limits|选定方法及限值
axis|轴
face_bounds|面边界
min_mm|最小值（毫米）
max_mm|最大值（毫米）
area_mm2|面积（平方毫米）
options|选项
DOWEL|木榫
SCREW|螺钉
TENON|榫头
joint_type|连接类型
source|来源
relation|关系
considered|已考虑
rejections|排除项
inset_mm|内缩量（毫米）
kind|种类
panel_cut|板件切割
part_ids|零件编号
material_ids|材料编号
size_mm|尺寸（毫米）
predecessors|前置工序
DOWEL_BORE|木榫孔
entry_face|进刀面
part|零件
core_mm|基材尺寸（毫米）
finished_mm|成品尺寸（毫米）
joints|接头
depth_pm_mm|深度公差（±毫米）
diameter_pm_mm|直径公差（±毫米）
position_pm_mm|位置公差（±毫米）
size_pm_mm|尺寸公差（±毫米）
design_state|设计状态
PASS|通过
Fail|未通过
hold|暂停
unverified|未验证
verified|已验证
unresolved|待解决
Incomplete inputs|输入不完整
exterior|外侧
interior|内侧
Parameters|参数
Outputs|输出
Priority|优先级
Finding and targets|问题与涉及对象
Stage|阶段
Owner and next action|负责人及下一步措施
Buyer|采购员
Assembly planner|装配规划人员
assembly_path|装配路径
Verify real tooling, staging, support and fit beyond the nominal panel path.|除了标称板件路径，还需核实实际工装、摆放空间、支撑和配合情况。
Specification|规格说明
Trial spacing, engagement, webs, screw recess and shelf pin projection require validation.|试算间距、啮合深度、剩余壁厚、螺钉沉孔和层板托伸出量均需验证。
Fitting envelopes omit threads, point, knurling, flanges, driving details and hinge mechanisms.|五金包络未包含螺纹、尖端、滚花、法兰、驱动细节和铰链机构。
Who can resolve the open items?|待解决事项由谁负责？
TRIAL_FITTING|试配五金
ROUTE FOUND|已找到装配路径
reviewed|已审阅
final|最终检查
No evidence. See the open items above.|暂无依据，请查看上方待解决事项。
Added parts|新增零件
Removed parts|移除零件
Inspection record|检验记录
History|历史记录
Results|检验结果
Findings|检验发现
Case|检验单
Specimen|样件
Cycle|轮次
Decision|判定
Design fit outside limits|设计配合超出限值
Installation steps|安装步骤
completed|已完成
INDETERMINATE|无法判定
NOT_APPLICABLE|不适用
WITHIN_ASSUMPTIONS|在假设条件内满足
NOT_MEASURED|未测量
NOT_TESTED|未测试
NOT_EVALUATED|未评估
UNCHECKED|未检查
CONFLICT|冲突
NO_ROUTE|未找到路径
NO ROUTE|未找到路径
UNRESOLVED ACCESS|操作空间未确认
UNASSESSED|未评估
release|放行
rework|返工
reject|拒收
ACCEPTED|已接受
OPEN|待处理
CLOSED|已关闭
NO_DATA|暂无数据
NO LIMIT|未指定限值
UNPRICED ITEMS|未计价项目
No changes|无变更
Left|左侧
Right|右侧
Front edge|前边缘
Face|表面
Edge band|封边
Rear|后侧
Vertical|竖向
Horizontal|横向
Hinge|铰链
Hinge cup|铰杯
Screw bore|螺钉孔
pilot bore|导向孔
slot|槽
shelf pin|层板托
Handle|拉手
hinged door|平开门
sliding door|移门
panel edge|板件边缘
Bottom panel|底板
Top panel|顶板
side support|侧支撑
Back sheet|背板
fixed shelf|固定层板
opening|开口
New|新增
Original|原始值
Current|当前值
Unknown|未知
measured|已测量
Diameter|直径
Hole|孔
Length|长度
Thickness|厚度
Mass|质量
volume|体积
area|面积
orientation|朝向
count|数量
placement|位置
Reason|原因
action|措施
A practical route is not established.|尚未确定可行的装配路径。
reference|基准
warning|警告
required|必填
axis_aligned|轴对齐
input|输入
Notes|备注
Confidence|可信度
fit|配合
Limitations|适用限制
Method|方法
Margins|余量
Clearance|间隙
position_n|N 向位置
position_u|U 向位置
position_v|V 向位置
core_u|基材 U 向尺寸
core_v|基材 V 向尺寸
core_n|基材 N 向尺寸
fastener|紧固件
assembly steps|装配步骤
Fixed|固定
machining datums|加工基准
No production release.|未放行生产。
Deflection|挠度
Stiffness|刚度
Distributed load|分布载荷
part_id|零件编号
shelf_beam|层板梁
Assembly step|装配步骤
Entry direction|装入方向
Installation step|安装步骤
Installation sequence|安装顺序
Review this step|复核此步骤
Fit checks|配合检查
Confirmation|确认
Operation order|工序顺序
Cross section|截面
Appearance|外观
total|总计
Action required|需要处理
Warnings|警告
Record|记录
References|参考资料
Remaining|剩余
Data|数据
Result|结果
No applicable record or insufficient evidence. See the open items above.|无适用记录或依据不足，请查看上方待解决事项。
First article|首件
In process|过程检验
FIRST_ARTICLE|首件
IN_PROCESS|过程检验
REPORTED|现场实测
SIMULATED|模拟
acquire|采集
measurement|测量
execution|执行
ACCEPT|接受
containment|临时措施
corrective_action|纠正措施
under_review|复核中
unmeasured|未测量
reinspect|复检
conforming|合格
nonconforming|不合格
not_assessed|未评定
partial route|部分路径
NO ACCESS|无法接近
Interference|干涉
unavailable|不可用
plan only|仅限计划
Sheet layout|板材排版
Fasteners|紧固件
Side view|侧视图
Front view|正视图
Top view|俯视图
Section|剖面
Cabinet|柜体
Cup bore|铰杯孔
door panel|门板
pivot|枢轴
linear|直线
Reference panel|基准板
Drilling|钻孔
size|尺寸
estimate|估算
Parts list|零件清单
Change|修改
Inputs|输入项
direction|方向
Direction of travel|运动方向
Drawing|图纸
Approval|批准
Approved inputs|已批准的输入
Color|颜色
Safety|安全
operating force|操作力`.split('\n')) {
    const [source, translation] = row.split('|')
    terms.set(source.toLowerCase(), translation)
  }
  const phrases = [...terms.keys()].sort((a,b) => b.length-a.length)
    .map(s => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'))
  const pattern = new RegExp('(?<![a-z0-9_])(?:' + phrases.join('|') + ')(?![a-z0-9_])', 'gi')
  function translate(text) {
    if (!/[a-z]/i.test(text)) return text
    const trimmed = text.trim().replace(/\s+/g,' ')
    if (!trimmed || /^[0-9a-f]{16,}$/i.test(trimmed)) return text
    // Keep operation IDs and feature paths usable for lookups in the original files.
    if (/^(?:(?:cut|place|inspect|prepare):\S+|[A-Z]\d+\/\S+)(?:, (?:cut|place|inspect|prepare):\S+|, [A-Z]\d+\/\S+)*$/.test(trimmed)) return text
    if (trimmed === 'top') return '顶板'
    if (trimmed === 'Cad') return 'CAD'
    if (trimmed === 'final') return '最终检查'
    if (trimmed === 'FINAL') return '终检'
    const localized = trimmed
      .replace(/^STEP (\d+) \//, '步骤 $1 /')
      .replace(/^(\d+) of (\d+)/,'$1 / $2')
      .replace(/^(\d+) surface changes in this revision$/, '本版有 $1 处表面变更')
      .replace(/\b([xyzuvn])_(min|max)\b/gi, (_,axis,side) => axis.toUpperCase() + (side==='min'?' 负向面':' 正向面'))
      .replace(pattern, (key,index,value) => {
        if (value[index+key.length]===':' || (index && /[a-z0-9_]\.$/i.test(value.slice(0,index)))) return key
        return terms.get(key.toLowerCase())
      })
    return localized === trimmed ? text : text.slice(0,text.length-text.trimStart().length) + localized + text.slice(text.trimEnd().length)
  }
  const toggle = document.createElement('button')
  toggle.id = 'i2p-language'
  toggle.type = 'button'
  const css = document.createElement('style')
  css.textContent = [
    '#i2p-language{display:inline-flex;align-items:center;cursor:pointer;background:#fff;color:#106553;border:1px solid #9dbdb5;padding:7px 13px;border-radius:9px;font:600 14px/1.45 system-ui,sans-serif;white-space:nowrap;flex:none;letter-spacing:0}',
    '#i2p-language:hover{background:#eaf5ef}#i2p-language:focus-visible{outline:3px solid #4f9f8b;outline-offset:2px}',
    '#studio .mast,#studio .actions{flex-wrap:wrap}#studio .actions{row-gap:6px}',
    '.i2p-switch-row{text-align:right;padding-block:10px}',
    'html:lang(zh) #studio :is(.eyebrow,.tabbar button){letter-spacing:normal}',
    'html:lang(zh) #studio .pair>button{padding-inline:6px}',
    'html:lang(zh) :is(p,td,summary){overflow-wrap:anywhere}',
    '@media print{#i2p-language,.i2p-switch-row{display:none!important}}'
  ].join('\n')
  document.head.append(css)
  const actions = document.querySelector('#studio .mast .actions')
  if (actions) actions.prepend(toggle)
  else {
    const row = document.createElement('div')
    row.className = 'i2p-switch-row'
    row.append(toggle)
    document.body.prepend(row)
  }
  const attributes = ['aria-label','aria-description','title','alt','placeholder']
  const skip = 'script,style,noscript,textarea,code,[contenteditable],#i2p-language,#record>h1+p,[translate="no"]'
  const originals = new WeakMap()
  function update(node,field) {
    const current = field ? node.getAttribute(field) : node.data
    if (!current) return
    let values = originals.get(node)
    const previous = values?.get(field)
    const source = previous && previous.rendered === current ? previous.source : current
    const rendered = chinese ? translate(source) : source
    if (current === rendered) return
    if (!field && node.parentElement.tagName === 'OPTION' && !node.parentElement.hasAttribute('value')) {
      node.parentElement.value = node.parentElement.value
    }
    if (!values) originals.set(node, values = new Map())
    values.set(field, {source, rendered})
    if (field) node.setAttribute(field, rendered)
    else node.data = rendered
  }
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement && !node.parentElement.closest(skip)) update(node,'')
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(skip)) return
    for (const attr of attributes) if (node.hasAttribute(attr)) update(node,attr)
    for (const child of node.childNodes) visit(child)
  }
  // Studio rebuilds panels after selection, animation and finish changes.
  // Retain the live scene, input values and handlers while translating them.
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) if (node.isConnected) visit(node)
      } else if (record.type === 'attributes') {
        if (!record.target.closest(skip)) update(record.target,record.attributeName)
      } else visit(record.target)
    }
  })
  function display(zh) {
    observer.disconnect()
    chinese = zh
    document.documentElement.lang = zh ? 'zh-CN' : 'en'
    toggle.textContent = zh ? 'English' : '中文'
    toggle.lang = zh ? 'en' : 'zh-CN'
    toggle.title = zh ? '切换到英文' : 'Switch to Chinese'
    visit(document.documentElement)
    if (zh) observer.observe(document.documentElement, {
      childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:attributes
    })
  }
  toggle.addEventListener('click', () => {
    display(!chinese)
    saveLanguage(chinese ? 'zh' : 'en')
  })
  onChange(display)
  display(chinese)
})()
