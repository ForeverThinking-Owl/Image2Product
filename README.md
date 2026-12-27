<h1 align="center">Image2Product</h1>

<p align="center">
  <strong>From Image to Product</strong><br>
  从一张图片、一个创意，到真正可以生产的产品。<br>
  From a photo or an idea to a product you can make.
</p>

<p align="center">
  <a href="#中文">中文 · 一句话安装</a> &nbsp; · &nbsp; <a href="#english">English · Install with one prompt</a> &nbsp; · &nbsp; <a href="#workspace">Workspace</a> &nbsp; · &nbsp; <a href="#agent-setup">Agent setup</a> &nbsp; · &nbsp; <a href="LICENSE">MIT</a>
</p>

**Image2Product 是一款 Agent 插件。** 发一张图，或说说你想做什么。你可以在浏览器里查看三维原型，选中零件，再回到对话里接着改。

**Image2Product is a plugin for your AI agent.** Start with a photo or a description, inspect a 3D prototype in your browser, and keep refining the same design in conversation.

![本地三维工作区中的蓝色多孔面板和橙色支柱 / A blue perforated panel on orange posts in the local 3D workspace](docs/assets/workspace.png)

## 中文

### 一句话安装

把这句话发给你的 Agent。

```text
请按 https://github.com/ForeverThinking-Owl/Image2Product#agent-setup 为当前 Agent 安装 Image2Product，建一个测试模型并回读 STEP，告诉我验证结果。
```

你的 Agent 需要能读取 GitHub 仓库、在本机执行命令，并使用 Node.js 24 或更高版本。请按需授权。无需独立安装包、全局安装或专业 CAD 软件，MCP 可选。

### 从一张图开始

上传参考图，告诉 Agent 哪些地方对你最重要。也可以只用文字开始。

> 我想做一块像图里那样的圆角面板，横向排三个孔。安装位置只有 120 毫米宽。先给我看个三维草稿，图里看不出来的尺寸请标出来。

Agent 负责读图、提出结构方案、区分已知尺寸和设计假设。Image2Product 在本机构建实体、测量尺寸，并打开三维工作区。读图需要宿主具备视觉能力。

### 大装配与局部修改

装配不再按零件数量截断。输入大小、网格规模、内存和运行时间仍有预算。工作区和草稿视图复用相同形状的预览网格，每件保留独立标识。局部修改后可检查重建和复用数量。正式构建会回读完整 STEP，根据实体包围盒排除分离的零件对，对剩余零件对做精确求交。预览不能替代完整验证。

### 对照原图修正

让 Agent 逐项记录照片中需要保留的特征，查看同一草稿的两个整机视角，再根据偏差修改。工作区的参考图面板可切换来源并查看宿主的逐项判断。换图或修改草稿后需要重新复核。没有看图能力时保留未复核状态。外观复核不代表工程验证或生产许可。

### 想改哪里，接着说

在浏览器里选中零件或孔，回到原对话继续。也可以在工作区记下要求，再请 Agent 读取并处理。

| 你说 | 这轮改什么 |
| --- | --- |
| “中间那个孔往左移 5 毫米。” | 只移动选中的孔，左右两孔留在原位。 |
| “把面板换成红色。” | 改颜色，保留新的孔位。 |
| “孔还是放回原处吧，红色留着。” | 只撤销移孔，保留后来的改色。 |

[三孔板回归测试](tests/check-continuity.mjs) 验证了这组操作。重新打开项目后，中孔的 X 坐标从 55 mm 恢复到最初的 60 mm，面板仍是红色。测试直接调用插件，表中是你可以对 Agent 说的话。

下次打开新对话时，试试这句话。

> 打开我上次做的三孔面板，告诉我上次改了什么。先别动模型。

### 确认版本，再导出

你可以在工作区预览修改，选择确认或拒绝。确认后才会生成正式版本。继续修改得到 R2 后，仍可回到 R1 下载当时的文件。

- **STEP** 用于在工程软件中继续处理实体。
- **GLB** 用于查看和分享三维模型。
- **PDF** 用于查看指定版本的图纸和零件清单，需启用可选文档组件。

当前 MVP 聚焦可编辑原型。STEP 回读能核对导出的几何。实际生产前，仍需针对材料、工艺、配合和使用条件进行验证。

## English

### Install with one prompt

Send this to your agent.

```text
Install Image2Product for this agent using https://github.com/ForeverThinking-Owl/Image2Product#agent-setup, build a test model, read the STEP file back, and report the result.
```

Your agent needs access to the repository, permission to run local commands, and Node.js 24 or later. Review the permissions your host requests. There’s no desktop installer, global install, or CAD application to set up. MCP is optional.

### Start with a photo or a brief

Share a reference and tell your agent what matters. A text description works on its own, too.

> I want a panel with rounded corners and three holes in a row, like the one in this photo. I only have 120 mm of space across. Show me a 3D draft and flag any dimensions you had to assume.

Your agent interprets the reference, proposes a design, and separates known dimensions from assumptions. Image2Product builds solid parts locally, measures them, and opens a 3D workspace in your browser. Images require a host with vision support.

### Keep editing in conversation

Select a part or hole in the browser, then return to your chat. You can also leave a request in the workspace and ask your agent to pick it up.

| What you say | What changes |
| --- | --- |
| “Move the middle hole 5 mm to the left.” | The two outer holes stay in place. |
| “Make the panel red.” | The panel changes color and the hole stays put. |
| “Put the hole back, but keep the red.” | Only the move is undone. The later color change stays. |

The [three-hole regression test](tests/check-continuity.mjs) exercises these edits through the plugin API. After reopening the project and undoing the move, the center hole returns from X = 55 mm to X = 60 mm. The panel stays red. The prompts above illustrate how to ask for those edits.

To pick up where you left off in a new chat, try this.

> Open the three-hole panel I worked on last time. Tell me what changed and leave the model as it is for now.

### Large assemblies and local edits

There is no fixed part-count limit. Input size, mesh size, memory and runtime budgets still apply. Draft views and the workspace reuse equivalent translated geometry while preserving individual IDs. Inspect the rebuilt and reused counts after edits. Full construction reads the complete STEP back, excludes separated pairs using solid bounds and checks remaining pairs by exact intersection. Preview alone cannot verify an assembly.

### Compare against the reference

Ask your agent to record distinctive visible features, inspect two whole views of the same draft and correct observed differences. The reference panel switches sources and shows the host's findings. Changes invalidate the review. Without image access, leave the draft unreviewed. Visual review grants no engineering or production approval.

### Review and export

Accept or reject the preview in the workspace. Only your confirmation creates a revision. After you save R2, you can still return to R1 and download its files.

- **STEP** for working with solid geometry in engineering tools.
- **GLB** for viewing and sharing the 3D model.
- **PDF** for revision-specific drawings and a bill of materials, with the optional document components installed.

The current MVP focuses on editable prototypes. Reading a STEP file back checks the exported geometry. Production still requires validation of materials, processes, fit, and operating conditions.

## Workspace

以下两张图和页首截图来自同一次本地建模。这个示例用明确给出的尺寸构建了一个有 12 个实体的装配件，未使用参考照片。

All three screenshots show one local build of a 12-solid assembly from supplied dimensions. No reference photo was used.

| 测量整体尺寸 · Measure the assembly | 拆开查看零件 · Inspect the parts |
| --- | --- |
| [![测量视图 / Dimensions](docs/assets/dimensions.png)](docs/assets/dimensions.png) | [![拆解视图 / Exploded view](docs/assets/structure.png)](docs/assets/structure.png) |
| 包含顶帽的总尺寸为 **160 × 100 × 41 mm**。 | 拆解视图显示面板、底板、内件、支柱和顶帽。 |
| The overall size includes the top caps. | The exploded view reveals the panels, inserts, posts, and caps. |

**R0 草稿 / Draft** · STEP 回读通过 / STEP readback passed · 工程检查尚未执行 / Engineering checks pending

## Agent setup

<details>
<summary>给宿主 Agent 的接入步骤 · Setup instructions for the host agent</summary>

Use a dedicated checkout of [main](https://github.com/ForeverThinking-Owl/Image2Product/tree/main). Check for local changes before updating. Read the [shared Skill](skills/image2product/SKILL.md) from its real location. Confirm repository access, local execution permission, and Node.js 24+ before proceeding. Run from the repository root.

```sh
node src/cli.mjs version
node src/cli.mjs diagnose
npm ci --omit=optional --ignore-scripts --no-audit --no-fund
node src/cli.mjs diagnose --verify
node src/cli.mjs tools
```

1. Check that the isolated 10 mm cube builds and STEP readback reports **1,000 mm³**. Report any failure. PDF may be unavailable with the core dependency alone.
2. Use the Skill in place or run `node src/cli.mjs link-skill <authorized-skills-directory>` where supported. Preserve other host settings. `unlink-skill` removes only a link to this checkout.
3. Verify discovery in a fresh host session. Report local modeling and persistent host access separately. If either is unavailable, name the missing permission or capability.

The only required third-party package is `replicad-opencascadejs`. PNG projection uses built-in Node.js modules. For PDF, run `npm ci --include=optional --ignore-scripts --no-audit --no-fund` in the dedicated checkout and repeat verification.

CLI, MCP, Pi, and DSH share one tool registry. Pass a UTF-8 JSON object on stdin to `node src/cli.mjs call TOOL`, or use `node src/cli.mjs mcp` for MCP. See [structured inputs](skills/image2product/SKILL.md#structured-inputs). Keep the workspace process running while the user reviews the model. Only the user can confirm a revision.

Projects default to `~/Image2Product/Projects-v2`. A custom `I2P_RUNS_ROOT` must be an absolute path to an empty directory or an initialized V2 store. Leave older stores untouched.

</details>

## Execution checklist

<details>
<summary>开发与验证 · Development and verification</summary>

| Environment | Command | Coverage |
| --- | --- | --- |
| Source | `node src/cli.mjs version` and `node src/cli.mjs diagnose` | Entry point, version, dependencies |
| Core | `node tests/check-agent.mjs --minimal` | CLI, MCP, editing, confirmation, STEP readback, missing optional dependencies |
| Core or full | `npm test` | Parts, patterns, undo, size limits, valid and invalid connections |
| Full | `npm run check:solids` and `npm run check:manufacturing` | Solids, contact, motion, processes, stale evidence |
| Full | `npm run test:release` | Draft conflicts, revision history, material changes, BOM, download hashes |
| Full | `npm run check:pdf` | Export, independent parsing, page rendering, tamper detection |

Automated tests simulate confirmation in isolated projects. Record real host discovery, user decisions on photo-based designs, and physical manufacturing checks separately.

</details>

## What to commit

<details>
<summary>贡献说明 · Contribution notes</summary>

Commit source, tests, required resources, and reviewed documentation together. Keep project stores, private references, local settings, exports, and verification logs out of Git. See [AGENTS.md](AGENTS.md) for review and delivery.

</details>

## 联系方式 · Contact

[lzxprog@gmail.com](mailto:lzxprog@gmail.com)
