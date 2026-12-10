# Provider Gateway

目标：统一调度专业 AI 模型、工程软件及专业数据服务。提供者种类、能力 group、传输协议和实际调用路由是不同维度，查询 i2p_capabilities 的 provider_kind、execution_route 与 tool_names。index.js 当前只注册 cadquery.assembly（开放柜体工程软件）。Tripo 已有独立模型 REST 适配和 i2p_tripo_* 工具，但尚未迁入此 Gateway。其余 planned 不能调用；宿主模型须由真实宿主工具执行。外部 MCP client 和其他 CAD/CAM/CAE、模型、数据适配待实现。

probe/execute/result 管理已注册 provider 的依赖、当前 Product IR、作业、回执、SHA256 和失败状态。AI 模型产物属于候选；软件输出按具体数学/几何/工艺检查确定验证等级。第三阶段可以只选软件、只生成适用的外观候选，或协同执行两者；缺少正式工程能力时工程资料仍需阻断或标记草案。硬件 profile 独立；不发送设备动作或生产指令。
