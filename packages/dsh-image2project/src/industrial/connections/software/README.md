# 软件连接层

软件/模型提供者通过固定、受控的 adapter 调用；MCP、CLI、SDK、REST、文件交换仅是 transport。已有 Tripo、Blender、Pillow、Three.js 和纸样桥接暂位于原 src/ 与 engine/，保持兼容。这里的 catalog 是实际适配状态与候选清单的分界；后续将现有桥接移入本目录，保留原 import facade。CadQuery、FreeCAD、切片、排料和其他软件必须通过各自 probe、执行、产物校验后登记为可用。禁止任意 shell、任意脚本和未经确认的付费调用。
