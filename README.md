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

### 同一个柜子，四次确认 · One cabinet, four revisions

| R1 · 首次确认 / First revision | R4 · 降低 30 mm / 30 mm shorter |
| :--- | :--- |
| [![R1 五抽柜，左上浅木色，底层较高 / R1 with a natural wood upper-left drawer and tall bottom row](docs/assets/t7-r1.png)](docs/assets/t7-r1.png) | [![R4 左上改雾蓝，底层压低 / R4 with a mist-blue drawer and a shorter bottom row](docs/assets/t7-r4.png)](docs/assets/t7-r4.png) |
| 350 × 220 × **270** mm | 350 × 220 × **240** mm |

从一张照片做出五抽柜，移孔、改色。换个对话，只把右下拉手孔移回原位，保留左上抽面的雾蓝色。最后把柜子降低 30 mm，上面两层抽面尺寸不变。

Starting from a photo, we moved a finger hole and changed one drawer’s color. In a new chat, we asked the agent to undo just the hole move and keep the mist-blue finish. Finally, we shortened the cabinet by 30 mm without resizing the top two rows of drawer fronts.

<details>
<summary>四个版本与验证范围 · Revision history and limits</summary>

| 版本 | 工作区记录 | Workspace history |
| --- | --- | --- |
| R1 | 360 mm 空位，柜宽取 350 mm。部分尺寸由 Agent 估算。 | The cabinet is 350 mm wide for a 360 mm space. Some dimensions were estimated. |
| R2 | 右下孔左移 7 mm，左上抽面改雾蓝，一起确认。 | The lower-right hole moved 7 mm left. The upper-left front turned mist blue. Both edits were saved together. |
| R3 | 新会话只撤销移孔，保留后来改的颜色。 | A new session undid just the hole move and kept the later color change. |
| R4 | 底层抽面从 124 降至 94 mm，柜宽、板厚和五个孔径不变。 | The bottom fronts went from 124 to 94 mm. Width, board thickness and all five hole diameters stayed the same. |

两张工作区截图分别自动取景，请以标注尺寸为准。测试使用本地开发版，初稿后用脚本复核尺寸。测试者协助重开工作区，重新提交过一次选区请求，文字也指定了右下孔。仅靠选区定位、抽屉实际滑动、承重和制作均未验证。

Each screenshot was framed separately. Use the dimensions for scale. This test used a local development build and a script to check dimensions after the first draft. The tester helped reopen the workspace and resubmitted a selection once. The prompt also identified the lower-right hole. Selection alone, drawer travel, load capacity and fabrication remain unverified.

</details>

<details>
<summary>查看、测量与拆解 · Inspect, measure and explode</summary>

| 查看原型 · Inspect | 测量尺寸 · Measure | 拆开查看 · Explode |
| --- | --- | --- |
| [![蓝色面板与橙色支柱 / Blue panel on orange posts](docs/assets/workspace.png)](docs/assets/workspace.png) | [![整体尺寸 / Overall dimensions](docs/assets/dimensions.png)](docs/assets/dimensions.png) | [![零件拆解视图 / Exploded view](docs/assets/structure.png)](docs/assets/structure.png) |

同一份按尺寸建模的草稿，点击图片查看大图。 · Three views of one draft built from supplied dimensions. Click to enlarge.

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

### 把孔移回去，雾蓝色留着

等第一版确认后，可以这样接着改。

1. **选中细节。** 在工作区点选右下抽屉的拉手孔。核对高亮位置，输入“把这个孔向左移 7 毫米，其他孔不要动”，提交请求。
2. **合并两次修改。** 回到对话，让 Agent 处理工作区请求。看过草稿后说“把左上抽屉面板改成雾蓝色，保留原来的表面质感”。一起确认两项修改。
3. **换个对话。** “打开上次的收纳柜。把挪过的孔放回原位，后来改的颜色保留。”预览后确认。
4. **适应新的空间。** “把总高降低 30 毫米，从最底层让出空间。上面两层抽面尺寸、柜宽、板厚、孔径和配色保持不变。”

<details>
<summary>哪些修改可以单独撤销？</summary>

可按操作撤销移孔或外观修改。需要能访问原项目和编辑记录。若后来又修改过同一目标，撤销可能发生冲突。

[三孔板回归测试](tests/check-continuity.mjs) 直接调用插件接口。中孔从 X = 60 mm 移到 55 mm，面板随后改成红色。重新打开草稿并撤销移孔后，中孔回到 60 mm，红色保留。上方对话为五抽柜实测过程的简写。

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

### Put the hole back and keep the blue

After saving the first revision, try this sequence.

1. **Pick a detail.** Select the lower-right finger hole in the workspace. Check the highlight and submit “Move this hole 7 mm to the left. Leave the other holes alone.”
2. **Save two edits together.** Ask your agent to apply the workspace request. Review the draft, then say “Make the upper-left drawer front mist blue and keep its finish.” Confirm both edits together.
3. **Start a new chat.** “Open my organizer. Restore the hole I moved and keep the color change I made afterward.” Review and confirm.
4. **Reduce the height.** “Take 30 mm off the bottom row. Keep the top two rows of drawer fronts, cabinet width, board thickness, hole diameters and colors unchanged.”

<details>
<summary>Which edits can I undo individually?</summary>

You can undo an individual hole move or appearance edit when the original project and edit history are available. Later edits to the same target can cause a conflict.

The [three-hole regression test](tests/check-continuity.mjs) calls the plugin directly. It moves the center hole from X = 60 mm to 55 mm and turns the panel red. After reopening the draft and undoing the move, the hole returns to 60 mm and the panel stays red. The prompts above condense the cabinet test into a sequence to try.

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

The only required third-party package is `replicad-opencascadejs`. For PDF and PNG projection, run `npm ci --include=optional --ignore-scripts --no-audit --no-fund` in the dedicated checkout and repeat verification.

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
