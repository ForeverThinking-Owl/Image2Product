# 本地 MCP

software.json 是仓库内第一方工程软件 MCP 的配置模板，替换 REPOSITORY_ROOT 为本机真实绝对路径。也可运行 node skills/image2project/scripts/software-mcp.mjs。复用已受控的业务工具，不同时注册同名的全量和软件子集。内部执行依旧可用原生 SDK。第三方软件 MCP 尚需适配其真实 tools/list、许可、权限与工程验证；不会自动启用。

AI 模型优先 API；工程软件优先成熟 MCP，其次 API/SDK/CLI。固定来源与版本见 packages/dsh-image2project/src/industrial/connections/lock.json。vendor-mcp.mjs 只检出指定 commit，不安装/运行第三方代码，不随插件发布。更新前查看上游变化、许可证和工具映射；不得自动切换项目固定版本。
