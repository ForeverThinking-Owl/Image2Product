# Image2Project (DSH)

本文件由根目录标准 Skill 与 workflow.md 生成。DSH 使用原生 i2p_*、read_image 和 ask_user_question，不需要 CLI/MCP。维护时修改根目录 Skill，再运行 npm run sync:dsh-skill。

# Image2Project

This skill is independent of the host model. The agent looks at the image; the bundled deterministic tools handle files, hashes, rendering, API calls and pattern geometry. Never invent a visual observation or a user approval.

## Choose the tool transport

- If native i2p_* tools exist (DSH or the Image2Project MCP server), use those.
- Otherwise use the installed command: image2project tools; image2project call TOOL --input /absolute/path/arguments.json.
- If the command is not on PATH, find this SKILL.md's directory and invoke its own scripts/image2project.mjs with Node 20+ using the absolute script path. The generated skill bundle includes its runtime. Do not guess file paths or execute commands in a different environment.
- Use the host's image-reading, user-question and file-delivery tools. If the environment cannot read an image, run local commands or access the same file system as the engine, explain the missing capability and stop at the supported boundary. Do not pretend the engine ran.
- Run i2p_doctor before a new workflow. Discover exact input schemas using tools/list or image2project tools. Read references/workflow.md for the tool order.

## Human decisions and external transfer

1. Archive the photo and record structured observations, then obtain the user's actual selection and STRUCTURE or TEXTURE preference.
2. Present the deterministic constraint text and the text-only card (when available). This is a review record, not a Tripo prompt.
3. Before paid generation, explain that the chosen image will be sent to Tripo, state the model and available balance, and obtain explicit current approval in the user's own words. Never fabricate approval fields or perform an automatic paid retry. If submission is uncertain, stop and reconcile with the provider.
4. Inspect rendered views and obtain explicit acceptance of the exact candidate before locking it.
5. Ask for a real or desired size when needed. Label all inferred or derived measurements as such. Do not claim print readiness, dimensional accuracy, or verified manufacturability.

## Deliverables

Web, STL and engineering views derive from the same locked model. A silhouette relief is a fallback, not an equivalent 3D reconstruction. For a pattern request, use i2p_pattern_templates and i2p_build_pattern; a template is designed seam data, not a recovered original factory pattern or a mesh unwrap. Report geometry and page validation separately from physical sewing, which is not required for this software workflow. Do not call an invalid or incomplete set ready to cut.

When a tool fails, show the precise blocker and do not fabricate an artifact. Return the actual output paths and call i2p_status for a run. Missing unrequested deliverables are not a reason to claim a requested deliverable failed.

---

# Image2Project 工具流程（19 个启用工具）

在任意宿主先确定工具通道：原生 i2p_*、MCP 或本机 CLI。CLI 每次调用使用 JSON 参数文件（UTF-8）；工具列表包含当前真实参数 schema，不需要手写猜测参数。

| 顺序 | 工具 | 要点 |
|---|---|---|
| 0 | i2p_doctor | 本机依赖、可写目录、Tripo Key 来源；不显示 Key |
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
