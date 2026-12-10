# Image2Project 工具流程（34 个启用工具）

五阶段主流程：识别产品 → 数学模型先算、最少参数确认、反复求解直至名义几何通过 → 专业模型与工程软件协同执行 → 三项交付 → 可选硬件连接。板式家具：i2p_create_project → 宿主看图/i2p_save_recognition → i2p_furniture_reference（有实际图像坐标时的数学拟合）→ i2p_calculate（furniture.open_cabinet_preflight，输入部分 parameters）→ i2p_furniture_parameters（含求解快照、可选 reference_sha256 图片标注及比例建议的离线 HTML）→ 用户 JSON → i2p_furniture_save（再次求解、版本确认；如冲突保留已填参数并回到表单）→ i2p_provider_probe（cadquery.assembly）→ i2p_provider_execute（geometry.assembly）→ i2p_provider_result → i2p_hardware_check（可选设备配置检查，非实际连接）。数学反求后，优先主动查询具体型号、厂家规格、材料及标准件资料；parameter_sources 保留数值、单位、URL、出处、日期及适用性，只填空白，不覆盖已有目标；再次数学推导后，Agent 可以通过 design_proposals（每项 value、reason）主动提出剩余名义设计参数；既有输入及数学建议优先，网页一次集中确认，保存时保留原建议与最终值。使用 i2p_product_get 获取当前版本和来源摘要。三项数字交付共用 Product IR，生产资料仍为工程草案；不做自动机床控制。以下旧图生 3D 路线仍适用于其他现有能力。

新增：i2p_algorithms（数学函数目录），i2p_calculate（受控确定性计算），i2p_hardware_catalog（硬件配置类别），i2p_hardware_check（明确来源的硬件配置与尺寸能力检查）。先查函数库再计算；未注册返回 ALGORITHM_NOT_REGISTERED，不由 Agent 即兴搜索和编造方法。柜体计算 ID：furniture.open_cabinet。

工业设计任务先用 i2p_capabilities 检索能力与候选提供者。可选 capability、group、binding、provider_kind、details 参数，例如 capability=geometry.solid 或 provider_kind=ai_model。模型、软件及数据服务通过不同连接层；按 execution_route/tool_names 选择实际工具。Tripo 使用已有独立模型工具，cadquery.assembly 通过统一 Gateway；未接入候选不得调用。现有工具不具备完整 CAD/CAM/CAE 工程交付，目录中的 planned 只是待接入清单。后面的流程属于现有图像/网格/模板工作流，不能把所有工业产品强制走这条路线。

在任意宿主先确定工具通道：原生 i2p_*、MCP 或本机 CLI。CLI 每次调用使用 JSON 参数文件（UTF-8）；工具列表包含当前真实参数 schema，不需要手写猜测参数。

| 顺序 | 工具 | 要点 |
|---|---|---|
| 0a | i2p_capabilities | 工业能力、模型/软件供应商、接口与证据等级；只读，不检测安装或授权 |
| 0b | i2p_doctor | 本机依赖、可写目录、Tripo Key 来源；不显示 Key |
| 1 | i2p_create_project | title, image_path（真实绝对路径，PNG/JPEG/WebP，最大 20 MB） |
| 2 | 宿主看图 | 亲眼读取原图，不能仅凭文件名 |
| 3 | i2p_save_recognition | run_id, observation, recognition，按下方结构填写 |
| 4 | i2p_confirm | run_id, subject_ids, mode, user_answer；真实用户原话 |
| 5 | i2p_build_prompt | run_id；展示完整约束文本 |
| 6 | i2p_prompt_card | run_id；打开返回的文字 PNG |
| 7 | i2p_tripo_balance | 余额预检，不产生付费生成 |
| 8 | i2p_tripo_submit | run_id, approval:{confirmed:true,user_answer:实际原话}；默认主体裁剪，显式同意才提交 |
| 9 | i2p_tripo_status | run_id, variant, wait_seconds；轮询同一个任务 |
| 10 | i2p_fallback_model | Tripo 不可用且用户同意时，用轮廓浮雕替代第 7–9 步 |
| 11 | i2p_render_views | run_id, variant；打开拼版或逐张检查 |
| 12 | i2p_lock_model | run_id, variant, acceptance:{user_answer:实际原话} |
| 13 | i2p_set_size | run_id, target_mm, axis（x/y/z），只问一次，尺寸可由用户决定 |
| 14 | i2p_web_deliverable | run_id, variant；大 GLB 需同时交付 model.glb |
| 15 | i2p_print_deliverable | run_id；STL 和网格报告，水密不等于可制造 |
| 16 | i2p_engineering_deliverable | run_id；A3 PNG/PDF，尺寸由声明值按比例推导 |
| 17 | i2p_pattern_templates | 列举实际模板，不自动从照片推导 |
| 18 | i2p_build_pattern | template, seam_mm（默认 8）, 可选 run_id；输出纸样和工序单 |
| 任意 | i2p_status | 从记录和文件校验状态；缺失不等于通过 |

第 7–9 步与第 10 步是替代路径，不需要两条都走；第 14–18 步按用户实际需要选择。纸样可以独立运行，不要求先生成或锁定 3D 模型。当前仅内置 teddy-bear-v7（参考高度 200 mm），没有自动按照片或任意高度拟合的能力。自定义模板 JSON 由设计者提供。三项已退役工具 i2p_save_parts、i2p_build_parts、i2p_patterns 不可调用。

## recognition 字段

填写下面结构，所有值必须来自实际观察；示例仅展示契约，不可当作图像事实。

~~~json
{
  "object_category": ["toy"],
  "subject_scope": {"description": "主体描述", "bbox_normalized": [0.1,0.1,0.9,0.9], "confidence": "medium"},
  "subjects": [{"id":"S1","name":"主体名称","category":"toy","is_manmade":true,"must_keep":true,"bbox_normalized":[0.1,0.1,0.9,0.9],"components":[{"id":"C1","name":"部件","type":"part","must_keep":true}]}],
  "spatial_relations": [],
  "key_structures": [],
  "feature_evidence": [],
  "visible_colors_textures": [],
  "simplifiable": [],
  "background_to_ignore": [],
  "unknown_or_invisible": []
}
~~~

- 主体和边界框归一化到 0..1，x0<x1、y0<y1。多个候选主体各自填写 bbox；真实装配对象明确记录 single_object_assembly。选择部分目标时，结构和纹理条目绑定 subject_id，避免混入其他物体。
- feature_evidence 标明 VISIBLE、OCCLUDED、INFERRED、UNKNOWN 或 UNVERIFIED；不可见项进入未知列表。
- provenance、run_id、像素、摘要和版本由引擎填写，不伪造。真人、真实动物、植物及纯场景不准入。
- 结构/纹理模式是审阅约束；Tripo 当前使用图片输入，文字不会作为其原生生成条件。默认裁剪不是像素级主体分割；背景仍可能出现在裁剪内。

## 本机 CLI 示例

~~~sh
image2project tools
image2project doctor
image2project call i2p_pattern_templates
image2project call i2p_build_pattern --input args.json
image2project mcp-config
~~~

args.json 的纸样例子：{"template":"teddy-bear-v7","seam_mm":8}。检查 cuttable、mismatches、分页完整性及 assembly；打印必须使用 100% 比例并实测校准方框。尚未实际缝制的模板是可修改初版，不是投产证明。遇到任何 unknown/submitting 状态，不得自动清除锁或重试付费任务。
