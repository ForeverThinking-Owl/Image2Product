# 专业 AI 模型连接层

专业模型负责识别证据候选、概念与造型生成、图生三维和设计补全。Tripo 单图 REST API 客户端位于 tripo.js；原 src/tripo.js 保持兼容导出。现有 i2p_tripo_balance、i2p_tripo_submit、i2p_tripo_status 调用和付费门禁保持不变，尚未迁入统一 Gateway，也没有添加新模型或发起网络请求。

其他已登记模型（Meshy、SAM 3、深度估计、外部视觉模型等）按目录中的 binding、execution_route 和授权状态判断是否可执行，不能仅因存在 MCP 或 API 就宣布接入。由数学内核校核可复核约束，模型输出必须注明候选属性、实际输入、版本、来源和验证范围；不得直接当作精确工程几何或生产许可。
