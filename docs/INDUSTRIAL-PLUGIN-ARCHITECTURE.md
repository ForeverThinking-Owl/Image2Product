# Image2Project 工业设计与制造插件 — 总体架构决策

日期：2026-12-10。状态：架构基线与能力目录已建立，数学/硬件/软件分层和首个开放式柜体 Product IR、CAD adapter、三项数字草案已进入开发分支；其余工艺与生产放行待实现。

## 1. 产品边界

上层是用户选择的通用 Agent（DeepSeek（DeepSeek Harness / DSH）、Pi、Claude Code、Codex、WorkBuddy、千问办公、豆包等）。它负责用户会话、上下文、视觉/语言推理、一般性计划、权限交互和可用工具选择。我们不另造一个通用 Agent，不规定一种基础大模型，不要求用户重复购买宿主已具备的能力。DeepSeek 通过原生 DSH 入口与其他宿主并列，不等同于普通网页或手机聊天端支持本机执行。

Image2Project 是中间层的垂直工业领域插件。它掌握产品工程语义、需求与证据、统一 Product IR、工程任务图、专业能力路由、来源校验、版本管理、DFM 规则与制造交付契约。通用 Agent 通过统一 Skill、MCP 或 CLI 调用它。插件提供领域步骤和状态，宿主保持总任务与用户交互的控制权。

下层是模型服务、工程软件、专业数据源及执行适配器，再向下是按工艺产生的生产工程资料。插件不复刻 CAD 内核或求解器；生产目标不是聊天文字、效果图、GLB 或报告截图，而是有尺寸/公差/材料/工艺/版本的可审查工程数据、生产图纸、制造文件和质量资料。设计初稿与制造放行不同。默认不控制实际机器、不下单、不自动发布 PLM/ERP/MES 工单。

## 主工作流

统一采用 [五阶段工作流](FIVE-STAGE-WORKFLOW.md)：识别 → 数学建模与少参数迭代求解 → 专业模型与工程软件协同执行 → 固定三项交付 → 可选实际硬件连接。工作流顺序与架构依赖层次是两个维度；设备配置可以提前输入，实际连接和动作在下游。

## 2. 依赖层级和权威

| 层 | 责任 | 不承担 |
|---|---|---|
| 宿主 Agent / 宿主模型 | 对话、视觉理解、意图与方案、总任务调度 | 不替代 CAD 计算、工艺核验及工程放行 |
| Image2Project Skill / MCP / CLI | 统一入口、工具发现、任务状态、授权交互约定 | 不把宿主功能假定为本地可用 |
| 领域核心 | Product IR、需求/证据、工艺任务图、校验与版本、产物发布 | 不实现通用聊天或供应商工业内核 |
| 专业模型 | 分割、OCR、深度、外观生成、设计候选 | 不把合成或估计内容升级为实测或生产权威 |
| CAD/CAE/CAM/EDA/专业软件 | 受控的几何、分析、工艺与电路计算、原生文件导出 | 不能凭缺少边界条件的图片保证可生产 |
| 数据与知识 MCP | 经授权的材料、标准件、标准、厂商能力、企业历史资料 | 不信任无来源的建议；不自动采购 |
| 工程交付与质量 | 工程模型、生产图纸、BOM、工艺、检验、变更及放行证据 | 不把存在文件等同于合格生产 |

Tripo/Meshy 的网格是外观候选，真实标定的多视图/点云才可在其误差范围内成为测量参考。CadQuery/OCP/OCCT、FreeCAD、Rhino、商用 CAD 构成工程几何层，保留可编辑源文件、特征、单位、坐标系和装配关系。CAE 求解依赖定义工况；CAM、EDA、纸样、钣金、模具等根据工艺而非产品外观选择。Three.js 和 Pillow 当前仅承担展示/文档排版，不能把已有 A3 比例视图命名为正式生产图。

## 3. 能力目录与适配器边界

机器可读目录位于 packages/dsh-image2project/src/industrial/catalog.json。实际工具 i2p_capabilities 支持 capability、group、binding、provider_kind、details 查询。provider_kind 区分 ai_model、engineering_software、data_service；和能力 group（例如视觉）、传输协议、工作流阶段互相独立。execution_route 区分 gateway、legacy_tools、internal_legacy、host、not_connected，tool_names 标明真实相关工具。模型连接位于 connections/models/，工程软件在 connections/software/，数据服务在 connections/data/（预留），硬件在 connections/hardware/。当前 cadquery.assembly 已进入统一 Gateway，Tripo 仍使用现有独立工具。每条 capability 声明角色、输出类型、权威级别、优先级和 providers。三种绑定状态：existing_adapter（仓库中已有有限适配）、host_managed（宿主负责，按实际可见能力判断）、planned（候选接口，未实现）。全部目录条目 availability=not_probed。它不安装软件、不探测网络、不执行外部服务器、不读取密钥。

例如 Tripo 官方提供 API、CLI/MCP；仓库现有实现是单图 REST 路线。Meshy 有官方本地/远程 MCP，Rhino 官方有 Rhino MCP；两者尚未绑定本插件。CadQuery 是 Python 库，Blender 有命令行 Python，Fusion 有原生 API；没有必要强制在每个 SDK 前再加一层 MCP。其他候选厂商必须核实版本、接口、许可证、自动化权限及操作范围。

### 双向 MCP

- 对上：Image2Project 是 MCP server（或 CLI/DSH 注册工具）。宿主调用领域工具。
- 对下：未来 provider gateway 可以作为显式配置的 MCP client，或通过 CLI、SDK、REST、文件交换访问供应商。建议优先使用官方 MCP SDK，采用固定版本的协议和接口测试。
- 宿主已安装的其他 MCP 不会自动暴露给 Image2Project server。宿主可以调用外部工具，再交由插件通过可信文件和来源绑定接收；不能假设共享本机路径、转移授权或伪造执行回执。
- 不提供任意 shell、任意 URL、任意 MCP 转发工具。只有管理员/用户配置并许可的 provider、工具及参数可执行；区分读、写、上传、收费与发布。外部服务只收到所需输入，不收整个会话或秘密。
- 软件安装、付费任务、照片上传、远端项目修改、生产发布分别授权。未知收费结果不得盲目重试。默认本机运行，按需安装可选引擎；不同 Python/GPU 依赖隔离，商业软件由用户合法安装。
- 适配前先做发现、版本/许可确认、最小非付费任务、合约测试、输入输出一致性和失败恢复。不得仅因找到官方 MCP 就宣布集成完成。

未来 adapter 接口为 describe、probe、estimate、execute、poll/cancel、validateArtifacts。执行采用语义化 capability 与类型化请求，不能让模型发任意源码/命令直接执行。provider-result.schema.json 是拟议回执数据契约，不是已实现的执行 API。回执关联项目版本、能力、提供者/版本、输入摘要、实际输出路径/摘要、工艺范围、检查结果、未知项。插件复查文件与实际校验，不能直接信任服务自报通过。所有产物按 run 和 revision 隔离，路径约束、来源图、权限、超时与可重试性明确。
