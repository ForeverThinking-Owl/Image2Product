# Image2Product

把参考图和需求变成可持续修改的实体模型。宿主 Agent 理解图片、提出结构和选择材料。Image2Product 执行几何构造、测量、复核与版本交付。

## 一句话安装

> 请按 https://github.com/ForeverThinking-Owl/Image2Product#agent-setup 给当前 Agent 安装 Image2Product，并验证能否建模。

使用默认的 `main` 分支。私有仓库需要现有访问权限。Agent 应先检查本地改动，读取 [共享 Skill](skills/image2product/SKILL.md)，再按宿主允许的范围加载。宿主需要能读取源码并运行本地命令，或已有获准的 MCP 连接。无需独立安装器、全局 npm 命令或外部 CAD 软件。

## 使用方式

1. 给 Agent 一张参考图或一段说明，标明必须满足的尺寸。没有视觉能力时，Agent 应说明限制并索取描述。
2. Agent 自主拆解零件，提交结构化定义。在 WebGL 2 工作区旋转、选择零件或孔，查看真实几何。
3. 工作区可记录选区和修改请求。回到原 Agent 对话让它读取记录，解释修改并执行。该记录不会唤起后台模型。
4. 检查尺寸和风险，在工作区确认或拒绝预览。正式版本可下载 STEP、GLB，装有文档依赖时可交付 PDF。几何检查通过只说明已覆盖的项目通过。

## 本地验证

在独立副本中按下方 [Agent setup](#agent-setup) 安装。核心建模只依赖 `replicad-opencascadejs`。最小安装用 `node scripts/check-agent.mjs --minimal` 检查原型流程。完整安装后按[验证清单](#execution-checklist)检查建模、制造评估、实体与交付。实际宿主接入和实物性能需要单独验证。

## English

Turn a reference image or an idea into an editable 3D prototype. Review it locally and continue with the same project ID in another session.

### Install with one prompt

> Please install Image2Product for this agent using https://github.com/ForeverThinking-Owl/Image2Product#agent-setup and verify that modeling works.

The host needs repository access and permission to run local commands. Host-specific installation has only been tested in isolated fixtures.

## Agent setup

Use the default `main` branch. Read [SKILL.md](skills/image2product/SKILL.md) in the authorized checkout. With Node 24 or newer, use `node packages/ai-native/cli.mjs diagnose`. Install missing packages locally with `npm ci --omit=optional --ignore-scripts --no-audit --no-fund` in a fresh, dedicated checkout. Preserve existing local changes and unrelated packages. Use `npm ci --include=optional --ignore-scripts --no-audit --no-fund` for the full rendering and PDF workflow. Use the lockfile. An existing environment with the required capability can be reused.

CLI JSON, optional MCP, Pi and DSH share one dispatcher. MCP clients may launch `node packages/ai-native/cli.mjs mcp`. A host that supports directory links may use `node packages/ai-native/cli.mjs link-skill <authorized-skills-directory>`. Existing unrelated entries are protected. `unlink-skill` removes only a link to this checkout. Other hosts can read the Skill directly. Keep prior project stores and any host-managed configuration intact. Existing desktop integrations targeting removed files need the new command or a direct Skill load.

## Execution checklist

Use a disposable checkout and synthetic project data. See [AGENTS.md](AGENTS.md) for the runtime structure and engineering boundaries. See the [shared Skill](skills/image2product/SKILL.md#structured-inputs) for request examples.

| Environment | Command | Coverage |
| --- | --- | --- |
| Source | `node packages/ai-native/cli.mjs version` | Source version |
| Core only | `node scripts/check-agent.mjs --minimal` | CLI, MCP, prototype, STEP and unavailable optional features |
| Full | `npm test` | Version consistency, agent workflow and parametric studies |
| Full | `npm run check:manufacturing` | OCCT, manufacturing evidence, invalidation and compatibility fixtures |
| Full | `npm run check:solids` and `npm run check:pdf` | Solids, contacts, motion and drawings |
| Full | `npm run test:release` | Revision history, PDF readback and artifact consistency |

Before claiming integration, verify that the actual host can discover the Skill, execute a tool and display the workspace. Report untested constraints separately.

## What to commit

Commit source, tests, required resources and current documentation together. Exclude project data, local settings, credentials, dependencies and generated artifacts. Keep research history separate from operational guidance. Publication requires separate authorization.
