# 项目分层与算法治理

产品：Image2Project 垂直工业设计插件。上层通用 Agent 为 DeepSeek/DSH、Pi、Claude Code、Codex、WorkBuddy、千问办公、豆包。三项交付固定：Web 外观、3D 打印样件、工程生产资料。

## 分层和依赖方向
- 宿主 adapter：Skill/MCP/CLI/DSH；识别、理解、主动提出设计补全和候选方案、选择、最少交互与展示。不能发明工程计算方法或伪造证据。
- 数学内核：math/contracts.js、units.js、geometry/、manufacturing/、structures/、registry.js；纯函数，不读取文件、不联网、不执行生成代码、不依赖任何宿主或设备。
- 行业规则：industries/furniture/cabinet.js 等，只调用数学库，产生名义工程结构。
- 产品版本：product/（首个柜体 IR、来源、版本和表单已实现；其他行业待扩展）；数学结果通过统一证据和版本进入产品数据。
- Provider Gateway：gateway/，统一模型、工程软件与数据提供者的目标调度层；验证参数、版本、输出、回执。当前仅 cadquery.assembly 注册到统一 Gateway，Tripo 等仍保留独立工具。
- 模型连接：connections/models/，专业 AI 模型；Tripo REST 客户端已迁入，保留旧导出兼容。模型产生观察/设计候选，不代替数学内核。
- 工程软件连接：connections/software/，CAD/CAE/CAM/EDA、几何/图像计算、排料、文档和展示软件；按实际适配选择 MCP/API/CLI/SDK。
- 数据连接：connections/data/，材料/标准件/供应链/企业与协作数据接口（预留）；真实来源与权限。
- 硬件连接：connections/hardware/，设备类别、明确来源的 capability profile、只读探测（待开发）和已实现的局部 fit 检查。硬件不嵌进公式；算法接收材料、设备范围、kerf 等显式数据。
- 交付：分别验证 Web、3D 打印、工程资料。旧交付暂留原实现；首个柜体交付已绑定 Product IR 修订。

当前 math/registry.js 是封闭可执行注册表。14 项算法（含柜体部分参数求解、冲突诊断、平面透视矫正和图片参数反求）均显式登记名称、版本、输入、公式、假设、来源、职责；新增数学函数需先有测试和适用边界才能进入注册表。当前包括几何/比例、接触面、柜体拆分、板材面积质量、孔列、封边坯料、层板力学估算、guillotine 切割树及独立验证。没有适用算法时返回 ALGORITHM_NOT_REGISTERED，不得让 Agent 随机生成代码或现场找一个公式交付生产。

## 五阶段工作流

见 [FIVE-STAGE-WORKFLOW.md](FIVE-STAGE-WORKFLOW.md)。分层架构描述责任与依赖，五阶段描述一次真实用户任务的先后顺序；数学求解循环在专业模型与工程软件执行之前，实际硬件连接在交付之后。设备 profile 可作为前期计算输入，不等于实机连接。

## 硬件边界
目前 9 类设备 profile：相机、扫描仪、测量设备、计算资源、3D 打印机、板锯、CNC 路由器、封边机、排钻。必须有制造商/型号、来源引用和修订；可声明制造商数据、用户声明或校准依据，均不自动核实。只实现 printer 和 panel_saw 局部范围检查；没有实际设备连接、机器动作、自动发送 G-code、下单或放行。实际连接后再增只读 probe、校准状态、能力与权限绑定。机器程序必须独立验证并由操作员授权。

## 第一行业

测试：npm run test:math；纯函数边界、确定性、解析值、几何不变量及篡改检测。完整客户端与 CAD/机器测试另行记录。
