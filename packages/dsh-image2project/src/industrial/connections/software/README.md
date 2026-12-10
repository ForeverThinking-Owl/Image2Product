# 专业工程软件连接层

cadquery.js：显式本机 Python 依赖探测、固定 CadQuery 脚本执行、B-Rep/网格/文件检查、复用 Three.js 查看器。仅开放式柜体，使用 I2P_CAD_PYTHON 指向装有 CadQuery（开发测试 2.8.0）与 trimesh（开发测试 4.11.1）的解释器。无自动安装。capabilities.js：旧工业目录 facade。Tripo 客户端已归入 ../models/，Blender 等原软件桥接后续逐步迁入本层；外部 MCP、CLI、SDK 与 REST 各使用白名单适配，不允许任意命令。
