# 跨平台安装指南（0.13.0）

## 统一模型

Image2Project 仅有一套 Node/Python/Blender 业务逻辑。不同平台复用 skills/image2project/SKILL.md 和 31 个 i2p_* 工具（含确定性数学、硬件配置、柜体 Product IR 与软件 Gateway）。所有 CLI/MCP 操作默认保存到同一用户目录 ~/.image2project/runs；多个客户端必须指向同一 I2P_HOME / I2P_RUNS_ROOT / I2P_WORKSPACE。不要同时用 DSH 与便携宿主写同一旧 run。旧 DSH run 内可能使用相对于旧工作区的路径，迁移时需设置原 I2P_WORKSPACE 并核对哈希。

先运行 image2project doctor。安装 Node 20+，需要卡片/裁剪/纸样时安装 Python 3、Pillow、中文字体，需要 3D 渲染/打印时安装 Blender。宿主必须能看图和访问引擎同一文件系统。Tripo Key 按 README 配置；没有 Key 可以做识别、约束、模板纸样和轮廓浮雕。所有付费提交前要求人工同意，不确定状态需人工核对，不能盲目重试。

## 安装表

### Pi
从本仓库根目录执行 npm install -g .，然后使用 Pi 的 --skill 指向 skills/image2project/SKILL.md 的绝对路径；也可将生成的独立 skill 目录放进 ~/.pi/agent/skills/image2project（目录名必须匹配）。仓库 package.json 的 pi.skills 声明支持 Pi package 加载。Skill 使用 CLI，不假设 Pi 原生支持 MCP。

~~~sh
pi --skill /absolute/path/Image2Project/skills/image2project/SKILL.md
~~~

参考 https://pi.dev/packages 和 https://github.com/badlogic/pi-mono。

### Claude Code
在本机完整仓库或解压后的 image2project-plugin 目录启动：
~~~sh
claude --plugin-dir /absolute/path/Image2Project
~~~
.claude-plugin/plugin.json 注册 Skill，.mcp.json 通过 CLAUDE_PLUGIN_ROOT 启动内核。不需要另外安装 DSH。可用 /mcp 查看 image2project 服务器。若只导入 Skill，可安装 CLI 后使用 skills/image2project；不要只复制 SKILL.md。

参考 https://code.claude.com/docs/en/plugins-reference 。

### Codex
现代 Agent Plugins 格式：plugin.json + mcp.json，stdio 通过 PLUGIN_ROOT 指向脚本。先在根目录运行 npm run build:packages，仓库的 .agents/plugins/marketplace.json 已指向 dist/image2project-plugin；运行 codex plugin marketplace add .，再从本地插件列表安装 Image2Project（必要时重启桌面客户端）。旧版 Codex 兼容 Skill manifest，但 .mcp.json 是 Claude 专用，手动安装 MCP 更稳妥：

~~~sh
codex mcp add image2project -- node /absolute/path/Image2Project/skills/image2project/scripts/image2project.mjs mcp
~~~

将完整独立 Skill 目录放到 ~/.agents/skills/image2project，重新进入 Codex 会话。不要将云端执行当成本机执行。商店发布本机 MCP 需要 OpenAI 的发布资格，本项目未发布。

参考 https://developers.openai.com/plugins/build/plugins 和 https://developers.openai.com/plugins/deploy/desktop-only 。

### 腾讯 WorkBuddy
桌面端：专家/技能/连接器中导入构建好的 image2project-skill ZIP；自定义 MCP 连接器可以粘贴 image2project mcp-config 输出的 JSON，或按界面选择命令型服务器。JSON 使用本机 Node 与脚本的真实绝对路径，不包含 Tripo Key。若安装包界面不支持 stdio，改为在可运行本机命令的工作区使用 Skill + CLI。不要覆盖现有所有 mcp.json 配置，只新增 image2project 项。

参考 https://open.workbuddy.cn/docs/connector 和 https://cloud.tencent.com/document/product/1831/134432 。

### 千问办公 QwenWork
桌面客户端：扩展 → 技能 → 安装技能，导入独立 Skill ZIP 或其中 SKILL.md 与辅助文件；扩展 → 连接器 → 添加 → 手动填写命令型 MCP 或粘贴 image2project mcp-config 生成的 JSON。按客户端提示授权本机执行权限。若只能导入 Skill，仍需要宿主可调用已安装 CLI。此为自定义本机接入，不是千问市场原生 CLI 连接器上架包。

参考 https://docs.qwenwork.cn/features/skills 和 https://docs.qwenwork.cn/features/connectors 。

### 豆包
官方支持电脑版 Skill + CLI 连接器，移动端/网页端的本地 Blender、Node 与文件路径不可用。构建产物 image2project-doubao ZIP 包含 plugin.json、com.doubao/cli.json、Skill 与工作流参考，使用 versionCheck 检查 image2project --version，不把本地 stdio MCP 伪装为远程 MCP。

当前仓库私有，先在已经有 GitHub 仓库访问权限的机器运行 npm install -g .。自动安装命令默认使用当前 Git commit 的私有 Git HTTPS 地址，需要用户本机 Git 凭据；不能把凭据写进包。构建时可通过 I2P_CLI_INSTALL_SPEC 指定未来已发布的固定 npm 包版本。连接器不自动进行 Tripo 登录，Key 由用户在本机配置；无 Key 时仍有免费本地能力。

使用豆包开发者平台导入/创建个人插件并按平台流程验证（可用 dbx 工具）；公开商店需要平台账号、清单校验及审核，不在此处自动发布。CLI 连接器配置的自动安装/启动仍需在真实豆包电脑版验收。没有远程多租户服务，不开放本机文件系统到互联网。

参考 https://open.doubao.com/document/plugin-docs-center/getting-started/what-is-plugin 。CLI 连接器字段参照公开的 siyuan-note/siyuan-doubao-plugin 安装清单：https://github.com/siyuan-note/siyuan-doubao-plugin/blob/main/com.doubao/cli.json 。

### DeepSeek（DeepSeek Harness / DSH）

DeepSeek 是与其他通用 Agent 宿主并列的正式接入目标。这里接入具备插件运行能力的 DSH，普通 DeepSeek 网页或手机聊天端的本机执行能力不能据此推定。
原方式保留，在根目录运行：
~~~sh
dsh plugin --profile desktop add ./packages/dsh-image2project
~~~
版本范围 DSH >=0.2.0 <0.4.0。保留原 DSH config、运行目录和 Skill，见包内 README。

## 打包

在根目录运行 npm run build:packages（Python 3 标准库用于 ZIP）。产物：
- dist/image2project-plugin-0.13.0.zip：标准 Agent Plugins、Claude Code/Codex 兼容清单和自包含引擎；
- dist/image2project-skill-0.13.0.zip：根目录 SKILL.md、脚本、参考、runtime，适用于可执行本地脚本的技能导入；
- dist/image2project-doubao-0.13.0.zip：豆包专用 Skill+CLI connector，仅含清单与技能，不含 Key 或 run 数据。

直接打开解压后的文件夹使用即可；生成目录不写入 Git。未执行任何平台上架、付费生成或实物缝制。发布前需通过软件测试和各宿主本机安装验证。
