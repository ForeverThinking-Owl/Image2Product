# Image2Project

**产品定位：通用 Agent 的工业设计与制造插件。** 上层为 DeepSeek（DeepSeek Harness / DSH）、Pi、Claude Code、Codex、WorkBuddy、千问办公、豆包等通用 Agent 宿主；下层目标为按工艺生成可审查并经适用放行的生产工程资料。Image2Project 不替代宿主 Agent、CAD、CAM、CAE、EDA 或供应链系统，而是统一工程数据、能力编排、验证与交付。详见 [工业插件总架构](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md)。

**三项固定交付：Web（数字成品预览）、3D 打印（实体样件预览）、工程资料（面向实际生产）。** 参数网页是 Web 辅助交互，不增加第四项交付。三项共享 Product IR 的版本及证据，但可使用不同几何表示；不能把展示或样件通过视为生产放行。详见 [三项交付与少参数设计](docs/DELIVERY-CONTRACT.md)。

当前可执行能力仍为一张人工实物照片 → 可审核重建约束 → 3D 候选模型 → 人工确认 → Web / STL / 示意工程视图；另有独立模板式纸样。完整工业 CAD/CAM/CAE 路线是后续实施目标。

0.13.0 开发分支将 DSH 插件的 19 个既有工具开放给标准 Agent Skills、独立 CLI 和本机 MCP，并增加只读的 i2p_capabilities 工业能力目录查询（再增加 4 个数学与硬件查询/计算工具，共 31 个工具（增加首个柜体 Product IR、参数表单及软件 Gateway））。目录声明不代表外部软件已安装或已接入。宿主模型负责视觉识别和用户交互，Node/Python/Blender 引擎负责确定性执行。DSH 原有安装方式保留。没有复制六套业务逻辑。

## 五阶段主工作流

1. 识别产品、行业和结构。
2. 先求解内置数学模型，提取独立参数；Agent 主动检索厂家规格、材料与标准件资料并保留出处，再补全合理名义设计候选，不编造测量事实；网页集中确认建议、缺失项与冲突项；重新计算直至名义几何约束通过，并保存经用户确认的 Product IR。
3. 经已注册路由协同执行专业 AI 模型（Tripo 等）、工程软件（CadQuery、Blender 等）及数据服务；逐步统一到 Provider Gateway。
4. 三项交付：Web 成品预览、3D 打印样件、工程资料。
5. 可选硬件连接与制造对接；实际设备操作另行授权。硬件配置可提前作为数学/工艺约束。

见 [五阶段工作流](docs/FIVE-STAGE-WORKFLOW.md)。当前首个柜体支持部分参数预检、确定性几何计算、离线表单循环、已确认版本的软件调用与草案交付；实机连接及正式生产放行仍未实现。

## 数学优先的分层架构

详见 [项目分层与算法治理](docs/LAYERS-AND-ALGORITHMS.md)。数学函数按几何、制造、结构及行业模块分离，专业模型、工程软件、数据服务、硬件连接独立；`i2p_capabilities` 支持按 `provider_kind` 筛选，并返回实际 `execution_route` 和 `tool_names`。Tripo 已有独立模型工具，统一 Gateway 当前支持开放柜体 CadQuery adapter。调用 `image2project call i2p_algorithms` 获取已实现函数；`i2p_calculate` 只执行封闭注册表中的函数。找不到方法时明确阻断，不允许生产会话自行搜索/编造算法。设备配置与 fit 检查不代表机器已连接。

## 首个工业方向：板式家具

先完成开放式柜体的图片 → 少量参数 → 零件拆分 → CAD → 图纸链路。数学函数已接入封闭注册表，首个开放式柜体已接入版本化 Product IR、离线参数网页及 CadQuery 软件适配器。新增 i2p_furniture_reference 对已标注的真实图片进行透视矫正、模型匹配和有依据的尺寸建议，网页支持查看原图标注与按基准补齐；尚无自动像素检测器。详见 [参考图片数学拟合](skills/image2project/references/furniture-reference.md)。可生成三项工程草案，材料、五金、工艺和生产放行仍待开发。见 [行业方案与算法路线](docs/FURNITURE-FIRST.md)，本地软件测试 `npm run test:furniture`。

## 快速开始（本机）

安装 Node.js 20+，按需要安装 Python 3 + Pillow、可用的中文字体和 Blender 4.x/5.x。下载有权限访问的仓库后，在根目录运行：

~~~sh
npm install -g .
image2project --version
image2project doctor
image2project tools
image2project call i2p_capabilities
~~~

npm 全局安装需要本机权限；无需安装也可用 node skills/image2project/scripts/image2project.mjs doctor。本仓库为私有项目，根 npm 包设为 private，尚未发布到 npm 或任何平台商店。

## 平台安装

| 宿主 | 入口 | 条件 |
|---|---|---|
| Pi | pi package / --skill | 本机 Node，CLI |
| Claude Code | .claude-plugin/plugin.json + .mcp.json | 本机 Node，stdio MCP |
| Codex | Agent Plugins plugin.json + mcp.json，或手动 MCP/Skill | 本机 Node，stdio MCP |
| 腾讯 WorkBuddy | 导入 Skill ZIP + 自定义连接器 | 桌面端本地执行 |
| 千问办公 QwenWork | 导入 Skill ZIP + 自定义连接器 | 桌面端本地执行 |
| 豆包 | 专用 plugin.json + com.doubao/cli.json | 电脑版 CLI 连接器，私有安装/平台审核 |
| DeepSeek（DeepSeek Harness / DSH） | 原 packages/dsh-image2project | DSH >=0.2.0 <0.4.0 |

详细步骤、构建包和平台限制见 [跨平台安装指南](docs/PLATFORMS.md)。客户端是否具备真实视觉、文件访问、执行权限和对应依赖，需要实际安装后检查；本机适配不等于移动端或云端可运行。

## 核心能力

- 归档原图、真实格式和像素、SHA256；结构化识别、人工实物准入、用户选择和确认。
- 确定性重建约束和文字 Prompt Card；Tripo 只接收图片，不接收该文字约束。
- Tripo 余额、明确付费同意、任务轮询、GLB 下载、来源记录；不自动重试不明付费结果。
- 本地轮廓浮雕兜底，不能冒充完整三维重建。
- Blender 正交视图、用户锁定，随后导出交互 HTML、STL 和 A3 PNG/PDF。
- 模板式纸样、缝线几何校验、1:1 A4 PDF 和工序单。唯一内置 teddy-bear-v7（参考 200 mm）；没有自动照片拟合、原厂纸样复原或真实缝制认证。

## 目录

~~~text
plugin.json / mcp.json          通用 Agent Plugins 清单和本机 MCP
.claude-plugin / .mcp.json      Claude Code 兼容入口
.codex-plugin                  Codex 兼容 Skill 清单
skills/image2project/           通用 SKILL.md、工作流参考、CLI 和 MCP 适配
platforms/doubao/               豆包专用清单模板
scripts/package.mjs             生成跨平台安装包
packages/dsh-image2project/     唯一业务内核及原 DSH 入口
test/                           通用接口软件测试
docs/                           架构与安装说明
~~~

## 本机配置

默认在 ~/.image2project/runs 保存产物，I2P_HOME、I2P_RUNS_ROOT、I2P_WORKSPACE 可覆盖。Tripo Key 使用 TRIPO_API_KEY 环境变量，或在 ~/.image2project/tripo_api_key.txt 由用户自己填写一行。不要把 Key 写进聊天、仓库、参数文件或安装包。另支持 I2P_PYTHON、I2P_BLENDER、I2P_FONT、I2P_TRIPO_DOMAIN（ai/com）和 I2P_TRIPO_MODEL。原 DSH 配置方式见包内 README。

## 开发与验证

~~~sh
npm test
npm run test:core
npm run test:model
npm run build:packages
~~~

test:model 需要 Blender；Tripo 软件测试使用本地 mock，不花费积分。历史 prompt parity 需提供 I2P_RUNS_ROOT 指向历史记录。构建命令生成本机 ZIP，不发布、不部署、不访问真实 Tripo、不做实物验证。模型验收和模板几何校验与制造验证分开。

MIT License。
