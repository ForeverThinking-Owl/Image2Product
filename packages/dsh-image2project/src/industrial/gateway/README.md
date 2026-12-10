# Provider Gateway

index.js 注册受控软件提供者并按能力路由：cadquery.assembly 已实现首个开放柜体。probe/execute/result 管理依赖、当前 Product IR、作业、回执、SHA256 和失败状态。现有 Tripo 等旧适配暂保留原有流程。外部 MCP client、其他 CAD、CAM、CAE 适配待实现。硬件 profile 与软件 adapter 分层；目前不发送设备动作或生产指令。
