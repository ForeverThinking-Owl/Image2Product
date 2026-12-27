<h1 align="center">Image2Product</h1>

<p align="center">
  <strong>From Image to Product</strong><br>
  从一张图片、一个创意，到真正可以生产的产品。<br>
  From a photo or an idea to a product you can make.
</p>

<p align="center">
  <a href="#一句话安装">一句话安装</a> · <a href="#install-with-one-prompt">Install with one prompt</a> · <a href="#workspace">三维工作区 / Workspace</a> · <a href="#agent-setup">Agent setup</a> · <a href="LICENSE">MIT</a>
</p>

**Image2Product 是一款通用 Agent 插件，专注于工业设计。** 从一张照片或一个想法开始，在浏览器里查看可编辑的三维原型，在对话里继续改同一件产品。你确认后才会生成正式版本。

**Image2Product is an industrial design plugin for your AI agent.** Start with a photo or an idea. Inspect an editable 3D prototype in your browser, refine it in conversation, and decide when to save a revision.

## Workspace

| 查看原型 · Inspect | 测量尺寸 · Measure | 拆开查看 · Explode |
| --- | --- | --- |
| [![蓝色面板与橙色支柱 / Blue panel on orange posts](docs/assets/workspace.png)](docs/assets/workspace.png) | [![整体尺寸 / Overall dimensions](docs/assets/dimensions.png)](docs/assets/dimensions.png) | [![零件拆解视图 / Exploded view](docs/assets/structure.png)](docs/assets/structure.png) |

同一份按尺寸建模的草稿，点击图片查看大图。 · Three views of one draft built from supplied dimensions. Click to enlarge.

<details>
<summary>示例数据与验证范围 · Example details and checks</summary>

**R0** · 12 个实体，含顶帽的总尺寸为 **160 × 100 × 41 mm**。本例未使用参考照片。STEP 回读通过，尚未执行工程检查。

**R0** · 12 solids measuring **160 × 100 × 41 mm** overall, including the top caps. No reference photo was used. STEP readback passed. Engineering checks are pending.

</details>

## 中文

### 一句话安装

把这句话发给你常用的 Agent。

```text
请按 https://github.com/ForeverThinking-Owl/Image2Product#agent-setup 安装并验证 Image2Product。
```

Agent 需要能访问 GitHub、在本机执行命令，并使用 Node.js 24+。首次使用会下载建模依赖。无需全局安装或专业 CAD 软件，MCP 可选。

### 从一张照片开始

试着上传一张带圆形拉手孔的桌面收纳柜照片，告诉 Agent 你喜欢什么、有哪些限制。

> 我喜欢图里深色柜体和浅色抽屉的搭配。书桌上只有 360 毫米宽的空位。先做个放得下的三维草稿，告诉我哪些尺寸是估出来的。

你的 Agent 负责读图、提出设计方案和解释取舍。Image2Product 在本机构建实体、测量尺寸并保存项目。读图需要 Agent 支持视觉，也可以直接用文字描述想法。

### 大装配与局部修改

装配不再按零件数量截断。输入大小、网格规模、内存和运行时间仍有预算。工作区和草稿视图复用相同形状的预览网格，每件保留独立标识。局部修改后可检查重建和复用数量。正式构建会回读完整 STEP，根据实体包围盒排除分离的零件对，对剩余零件对做精确求交。预览不能替代完整验证。

### 对照原图修正

让 Agent 逐项记录照片中需要保留的特征，查看同一草稿的两个整机视角，再根据偏差修改。工作区的参考图面板可切换来源并查看宿主的逐项判断。换图或修改草稿后需要重新复核。没有看图能力时保留未复核状态。外观复核不代表工程验证或生产许可。

### 把孔移回去，绿色留着

同一份草稿可以这样反复修改。

1. **选中目标。** 在浏览器的当前设计里点选左上抽屉的拉手孔，在工作区输入“把这个孔向右移 8 毫米”并提交。提交时，插件会把选区和要求一起保存。
2. **回到对话。** 告诉 Agent “处理刚才的工作区请求”。看过结果后，接着说“把中间那块抽屉面板改成鼠尾草绿”。
3. **改变主意。** “把刚才移动的孔放回原位，绿色留着。”检查孔位和颜色，再决定是否保存这一版。

<details>
<summary>哪些修改可以单独撤销？</summary>

目前支持在同一草稿里单独撤销移孔和零件外观修改。若后来又改过同一目标，撤销可能发生冲突。

[三孔板回归测试](tests/check-continuity.mjs) 直接调用插件接口。中孔从 X = 60 mm 移到 55 mm，面板随后改成红色。重新打开草稿并撤销移孔后，中孔回到 60 mm，红色保留。上面的收纳柜对话是使用示例。

</details>

### 确认版本，随时接着改

在工作区预览草稿，选择确认或拒绝。确认后生成正式版本。保存 R2 后，仍可查看 R1，下载当时的文件。

换个对话，只要 Agent 仍能访问本机项目，就可以从这句话开始。

> 打开上次的桌面收纳柜，先告诉我上次改了什么，暂时别动设计。

| 导出 | 用途 |
| --- | --- |
| **STEP** | 在工程软件中继续处理实体几何。 |
| **GLB** | 分享三维形体。外观请以工作区为准。 |
| **PDF** | 查看这一版的图纸和零件清单，需启用可选文档组件。 |

当前 MVP 聚焦可编辑原型。STEP 回读核对导出的几何。投产前仍需验证材料、工艺、配合与实际使用条件。

## English

### Install with one prompt

Send this to your agent.

```text
Install and verify Image2Product using https://github.com/ForeverThinking-Owl/Image2Product#agent-setup
```

Your agent needs GitHub access, permission to run local commands, and Node.js 24+. Initial setup downloads the modeling dependency. No global install or CAD application is required. MCP is optional.

### Start with a photo

Try sharing a photo of a desktop organizer with finger holes in the drawers. Tell your agent what caught your eye and where the design needs to fit.

> I like the light drawer fronts against the dark cabinet. I have 360 mm of space on my desk. Show me a 3D draft that fits, and tell me which dimensions you estimated.

Your agent interprets the photo, proposes a design, and explains the tradeoffs. Image2Product builds solid geometry, measures it, and saves the project locally. Photos require an agent with vision. You can also start with a description.

### Large assemblies and local edits

There is no fixed part-count limit. Input size, mesh size, memory and runtime budgets still apply. Draft views and the workspace reuse equivalent translated geometry while preserving individual IDs. Inspect the rebuilt and reused counts after edits. Full construction reads the complete STEP back, excludes separated pairs using solid bounds and checks remaining pairs by exact intersection. Preview alone cannot verify an assembly.

### Compare against the reference

Ask your agent to record distinctive visible features, inspect two whole views of the same draft and correct observed differences. The reference panel switches sources and shows the host's findings. Changes invalidate the review. Without image access, leave the draft unreviewed. Visual review grants no engineering or production approval.

### Put the hole back. Keep the green.

Try these edits on the same draft.

1. **Pick a detail.** In the current design, select the finger hole on the top-left drawer. Type “Move this hole 8 mm to the right” in the workspace and submit it. This saves the selection with your request.
2. **Return to chat.** Ask your agent to “Apply my latest workspace request.” Review the result, then say “Make the middle drawer front sage green.”
3. **Change your mind.** “Put the hole back where it was. Keep the green.” Check both the position and the color before saving the revision.

<details>
<summary>Which edits can I undo individually?</summary>

You can undo a hole move or a part appearance change within the same draft. Later edits to the same target can cause a conflict.

The [three-hole regression test](tests/check-continuity.mjs) calls the plugin directly. It moves the center hole from X = 60 mm to 55 mm and turns the panel red. After reopening the draft and undoing the move, the hole returns to 60 mm and the panel stays red. The organizer conversation above is an example to try.

</details>

### Review, save, and come back later

Accept or reject the draft in the workspace. Only your confirmation creates a revision. Once you save R2, you can still view R1 and download its files.

In a new chat with access to the same local project, try this.

> Open the desktop organizer I worked on last time. Tell me what changed and leave the design as it is for now.

| Export | Use |
| --- | --- |
| **STEP** | Continue working with the solid geometry in engineering software. |
| **GLB** | Share the 3D shape. Check the workspace for the intended appearance. |
| **PDF** | Review drawings and a parts list for a specific revision. Requires the optional document components. |

The MVP focuses on editable prototypes. STEP readback checks the exported geometry. Manufacturing still requires validation of materials, processes, fit, and operating conditions.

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
3. Verify discovery in a fresh host session. Have the host call `inspect_product_capabilities` with `{}` and check the result. Report local modeling and persistent host access separately. If either is unavailable, name the missing permission or capability.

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
