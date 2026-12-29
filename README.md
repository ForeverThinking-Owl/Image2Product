<p align="center">
  <img src="src/workspace/assets/imagine2product.png" width="96" height="96" alt="妙造 · Imagine2Product">
</p>

<h1 align="center">妙造 · Imagine2Product</h1>

<p align="center">
  <strong>从一句话、一张图开始，创造你的产品。</strong><br>
  <em>From words or images to your own product.</em>
</p>

<p align="center">
  <a href="#一句话安装">一句话安装</a> · <a href="#install-with-one-prompt">Quick start in English</a> · <a href="#workspace">三维工作区 / Workspace</a> · <a href="#agent-setup">Agent setup</a> · <a href="#execution-checklist">验证 / Verify</a> · <a href="https://github.com/ForeverThinking-Owl/Imagine2Product/issues">反馈 / Issues</a> · <a href="LICENSE">MIT + Commons Clause 1.0</a> · <a href="#使用与商业授权-licensing">商用说明 / Licensing</a>
</p>

**妙造** 是一款连接创意与实物制作的 AI Agent 插件。把想法或参考图交给你常用的 Agent，让它读图、梳理需求、提出方案。妙造在本地生成可编辑的三维原型。你可以在浏览器里点选零件，在对话里改尺寸或颜色，确认后导出模型、零件清单和评审图纸。

**Imagine2Product** helps you design a physical product with the AI agent you already use. Share a brief or photo. Your agent interprets it and proposes a design. Imagine2Product builds an editable 3D model locally. Select a part in the browser, ask for changes in chat, then approve a revision to export models, a parts list and review drawings.

**公开源码仓库** · 在这里获取公开源码、安装指南、示例和可复现的测试。要复现某次构建，请记录 `main` 上的具体提交。是否已有正式版本，请查看 [Releases](https://github.com/ForeverThinking-Owl/Imagine2Product/releases)。各市场的上架状态以对应平台为准。

**Public repository** · Find published source, setup instructions, examples and reproducible tests here. Record the exact commit on `main` when reproducing a build. Check [Releases](https://github.com/ForeverThinking-Owl/Imagine2Product/releases) for versioned releases and each marketplace for listing status.

<table>
  <thead>
    <tr>
      <th width="33%">参考照片 · Photo</th>
      <th width="33%">三维初稿 · 3D prototype</th>
      <th width="34%">修改后 · After edits</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="docs/assets/t7-reference.png"><img src="docs/assets/t7-reference.png" alt="桌上的木质五抽柜，深色柜体、圆形拉手孔 / A wooden desktop organizer with five drawers and round finger holes"></a></td>
      <td><a href="docs/assets/t7-r1.png"><img src="docs/assets/t7-r1.png" alt="高 270 毫米的三维初稿，顶部两个浅木色抽面 / Initial 270 mm tall model with two light wood drawer fronts at the top"></a></td>
      <td><a href="docs/assets/t7-r4.png"><img src="docs/assets/t7-r4.png" alt="总高降至 240 毫米，左上抽面改成雾蓝色 / Revised 240 mm tall model with a shorter bottom row and a mist-blue upper-left drawer front"></a></td>
    </tr>
  </tbody>
</table>

> 把左上角的抽屉换成雾蓝色。柜子从 27 厘米降到 24 厘米，上面两层的尺寸别动。
>
> Make the top-left drawer mist blue. Reduce the cabinet height from 27 to 24 cm by shortening only the bottom row.

<details>
<summary>查看这次设计的修改过程 · See how the design changed</summary>

用户想做一个和照片里相似的五抽柜，桌上只剩 36 厘米宽的空位。Agent 把柜宽定为 35 厘米，其他尺寸有一部分来自估算。下表记录同一项目里先后确认的四个版本。

The organizer had to fit a 36 cm space. The agent chose a width of 35 cm and estimated some dimensions. Each row is a version the user approved in the same project.

| 版本 / Revision | 用户确认的设计 | What changed |
| --- | --- | --- |
| R1 | 按照片做出初稿，宽 350、深 220、高 270 毫米。 | The first prototype measured 350 × 220 × 270 mm. |
| R2 | 右下拉手孔左移 7 毫米，左上抽面改成雾蓝色。 | The lower-right finger hole moved 7 mm left. The top-left drawer front turned mist blue. |
| R3 | 换个对话，只撤销移孔，保留新颜色。 | In a new chat, the user undid the hole move and kept the color. |
| R4 | 底层抽面从 124 降至 94 毫米，上两层抽面尺寸不变。 | The bottom drawer fronts went from 124 to 94 mm tall. The upper two rows kept their dimensions. |

两张图均截取自原工作区的模型区域。原截图分别自动取景，请以标注尺寸为准。演示使用本地开发版，初稿后用针对该布局的临时脚本计算尺寸。测试者协助重开工作区，并重交了一次选区请求。文字也指定了右下孔。仅靠选区定位、实际滑动、承重和制作均未验证。

The two views show the models cropped from separately framed workspace screenshots. Use the stated dimensions for scale. This demo used a local development build and a script specific to this layout to calculate dimensions after the first draft. The tester helped reopen the workspace and resubmitted a selection once. The prompt also identified the hole. Selection alone, drawer travel, load capacity and fabrication remain unverified.

[参考照片来源 / Original photo](https://image.wowma.jp/42762113/cabinet/img/mgkyms/m5-mgkyms00021.jpg) · 图中使用的是交给 Agent 的照片区域。原照片不在本项目的许可范围内。The first image is the crop supplied to the agent. The original photograph is excluded from this project’s license.

</details>

## 宿主兼容性 · Host compatibility

无论使用哪个 Agent，都可以先检查当前会话是否能调用妙造。已有授权工具的宿主可直接使用。能启动本地进程的宿主可用 MCP 或 CLI，支持 Skill 的宿主也可使用完整通用包。是否能看图、打开本机工作区、主动接单和生成 PDF 要分别验证。

Check the capabilities of the current session with any agent. Use an authorized tool connection, a local MCP or CLI runner, or the portable bundle in a compatible Skill host. Verify vision, browser access, automatic dispatch and PDF generation independently.

WorkBuddy、腾讯 SkillHub 和 Qoder 是当前的分发渠道。其他宿主无需在这些市场上架或登记名称。详见[通用接入指南](docs/host-access.md)。

WorkBuddy, Tencent SkillHub and Qoder are current distribution channels. Other hosts can integrate without a listing or name registration. See [host access](docs/host-access.md).

<a id="upgrade"></a>
<details>
<summary>从 Image2Product 升级 · Upgrading from Image2Product</summary>

新版插件和 Skill 的标识为 `imagine2product`，命令仍为 `i2p`。若宿主仍指向 `skills/image2product/`，请改为 `skills/imagine2product/`，再开新会话验证连接。通用包和市场包默认使用新缓存 `~/.imagine2product/runtime-cache`，首次使用时可能需要重新授权安装依赖。

新项目默认保存在 `~/Imagine2Product/Projects-v2`。要继续使用旧版 V2 项目，请在启动工具前，将执行环境的 `I2P_RUNS_ROOT` 设为原项目目录（默认 `~/Image2Product/Projects-v2`）展开后的绝对路径。保留原目录和标记文件，无需搬迁。

The plugin and Skill now use the ID `imagine2product`. The CLI remains `i2p`. Update any host links from `skills/image2product/` to `skills/imagine2product/` and verify the connection in a fresh session. Portable and marketplace bundles now default to `~/.imagine2product/runtime-cache` and may need permission to install dependencies again.

New projects default to `~/Imagine2Product/Projects-v2`. To reopen an existing V2 store, set `I2P_RUNS_ROOT` in the runner environment before startup. Use the absolute path of the old store (previously `~/Image2Product/Projects-v2` by default), expanding `~` first. Leave the directory and its marker in place.

</details>

## 一句话安装

把这句话发给你常用的 Agent。

```text
请按 https://github.com/ForeverThinking-Owl/Imagine2Product#agent-setup 安装并验证妙造 · Imagine2Product。
```

上面的源码安装方式需要访问 GitHub。已连接项目工具可直接验证。执行建模的环境需要本地执行权限和 Node.js 24+。首次安装需取得锁定依赖。无需全局 npm 安装或专业 CAD 软件。MCP 可选。

### 试试你的第一件产品

上传一张照片，告诉 Agent 你想保留什么、有哪些限制。也可以直接描述想法。

> 我想做一个图里这样的桌面收纳柜，保留深色柜体和圆形拉手孔。桌上只有 36 厘米宽的空位。先让我看看三维草稿，告诉我哪些尺寸是估出来的。

Agent 负责读图和设计。妙造在本机构建三维实体、核对尺寸并打开浏览器工作区。读图需要 Agent 支持视觉。

### 大装配与局部修改

装配不再按零件数量截断。输入大小、网格规模、内存和运行时间仍有预算。工作区和草稿视图复用相同形状的预览网格，每件保留独立标识。局部修改后可检查重建和复用数量。正式构建会回读完整 STEP，根据实体包围盒排除分离的零件对，对剩余零件对做精确求交。预览不能替代完整验证。

### 对照原图修正

让 Agent 逐项记录照片中需要保留的特征，查看同一草稿的两个整机视角，再根据偏差修改。工作区的参考图面板可切换来源并查看宿主的逐项判断。换图或修改草稿后需要重新复核。没有看图能力时保留未复核状态。外观复核不代表工程验证或生产许可。

### 选中一处，接着改

1. **改位置。** 在工作区点选右下抽屉的拉手孔，核对高亮后提交“把这个孔往左移 7 毫米，其他孔不动”。回到对话，让 Agent 处理这次请求。
2. **改颜色。** 接着说“把左上抽面改成雾蓝色，保留表面质感”。检查草稿，在工作区一起确认两项修改。
3. **只撤销其中一项。** 即使换个对话，只要 Agent 还能访问原项目和编辑记录，就可以说“打开上次的收纳柜，把孔移回去，雾蓝色留着”。

你确认后才会保存新版本。旧版仍可查看和下载。如果同一位置后来又改过，单独撤销可能发生冲突。

## Install with one prompt

Send this to your agent.

```text
Install and verify Imagine2Product using https://github.com/ForeverThinking-Owl/Imagine2Product#agent-setup
```

The source setup above uses GitHub. An existing tool connection can be verified directly. The modeling runner needs authorized local execution, Node.js 24+ and the pinned dependency. No global npm installation or desktop CAD software is required. MCP is optional.

### Design your first product

Attach a photo and describe what matters to you, or start with a description alone.

> Make a desktop organizer like this one. Keep the dark frame and round finger holes. I have 36 cm of space. Show me a 3D draft and tell me which dimensions you estimated.

Your agent interprets the image and proposes a design. Imagine2Product builds the solids locally, checks dimensions, and opens the browser workspace. Photo input requires an agent with vision.

### Large assemblies and local edits

There is no fixed part-count limit. Input size, mesh size, memory and runtime budgets still apply. Draft views and the workspace reuse equivalent translated geometry while preserving individual IDs. Inspect the rebuilt and reused counts after edits. Full construction reads the complete STEP back, excludes separated pairs using solid bounds and checks remaining pairs by exact intersection. Preview alone cannot verify an assembly.

### Compare against the reference

Ask your agent to record distinctive visible features, inspect two whole views of the same draft and correct observed differences. The reference panel switches sources and shows the host's findings. Changes invalidate the review. Without image access, leave the draft unreviewed. Visual review grants no engineering or production approval.

### Select a detail and keep editing

1. **Move a feature.** Select the bottom-right finger hole in the browser. Check the highlight and submit “Move this hole 7 mm left. Leave the others alone.” Ask your agent to apply the workspace request.
2. **Change the color.** Say “Make the top-left drawer front mist blue and keep its finish.” Review both changes and approve them together in the workspace.
3. **Undo just one change.** In a new chat with access to the original project and edit history, say “Open my organizer. Put the hole back and keep the blue.”

Only your approval saves a new revision. Older versions remain available to view and download. Later edits to the same feature can prevent a selective undo.

## Workspace

在浏览器中旋转模型、查看尺寸，或从零件列表中选中旋钮，告诉助手你想改什么。点选图片可以放大。<br>
Rotate the model, check dimensions or select the dial in the parts list and describe the change you want. Click any image to enlarge it.

| 查看原型 · Inspect | 测量尺寸 · Measure | 选中零件 · Select a part |
| --- | --- | --- |
| [![桌面控制器原型 / Desktop controller prototype](docs/assets/workspace.png)](docs/assets/workspace.png) | [![整体尺寸 / Overall dimensions](docs/assets/dimensions.png)](docs/assets/dimensions.png) | [![选中旋钮并输入改色要求 / Selecting the dial and drafting a color change](docs/assets/structure.png)](docs/assets/structure.png) |

这台桌面控制器由 32 个实体组成，外形尺寸为 150 × 78 × 35.1 毫米。第三张图展示了如何只改旋钮外圈的颜色，保留顶面与刻度。图中的修改请求尚未发送。<br>
This desktop controller has 32 solids and measures 150 × 78 × 35.1 mm. The third screenshot shows a draft request to recolor just the dial ring while keeping the top and marker unchanged.

## 导出 · Export

| 格式 / Format | 用途 | Use |
| --- | --- | --- |
| **STEP** | 在工程软件中继续处理实体几何。 | Continue working with the solids in engineering software. |
| **二进制 STL** | 每个零件单独输出，按毫米导入。 | Import each binary mesh in millimetres. |
| **3MF** | 评审装配位置及基础材料与颜色。 | Review assembly placement, base materials and colours. |
| **GLB** | 分享三维形体。外观以工作区为准。 | Share the 3D shape. Check the workspace for the intended appearance. |
| **PDF** | 查看图纸和零件清单，需可选文档组件。 | Review drawings and a parts list. Requires the optional document components. |

使用 `export_pdf_package` 指定已确认的 `export_revision_sha256` 和 `formats:["all"]`。核对清单中的逐件读回和缺项。缺少 PDF 组件时，可分别取得已验证的其余文件。<br>
Use a confirmed revision digest for all formats. Check each file in the manifest. Missing PDF dependencies leave verified machine files available.

当前版本聚焦可编辑原型。投产前仍需验证材料、工艺、配合和实际使用条件。<br>
The current release focuses on editable prototypes. Before manufacturing, verify materials, processes, fit, and operating conditions.

## Agent setup

<details>
<summary>给宿主 Agent 的接入步骤 · Setup instructions for the host agent</summary>

First check for an authorized Imagine2Product tool connection. Inspect its schemas and call `inspect_product_capabilities` with `{}`. When it succeeds, use that connection. If you have a complete installed bundle, follow its local SKILL.md instead. Verify the workspace URL is reachable from the user's browser before offering an interactive session.

For public source installation, use a dedicated checkout of [Imagine2Product/main](https://github.com/ForeverThinking-Owl/Imagine2Product/tree/main). Check for local changes before updating. Read the [shared Skill](skills/imagine2product/SKILL.md) from its real location. Confirm repository access, local execution permission, and Node.js 24+ before proceeding. Run from the repository root.

```sh
node src/cli.mjs version
node src/cli.mjs diagnose
npm ci --omit=optional --ignore-scripts --no-audit --no-fund
node src/cli.mjs diagnose --verify
node src/cli.mjs tools
```

1. Check that the isolated 10 mm cube builds and STEP readback reports **1,000 mm³**. Report any failure. PDF may be unavailable with the core dependency alone.
2. After upgrading an existing checkout, relink the Skill using its new ID `imagine2product` and update any host entries that reference the old path. Use the Skill in place or run `node src/cli.mjs link-skill <authorized-skills-directory>` where supported. Preserve other host settings. `unlink-skill` removes only a link to this checkout.
3. Verify discovery in a fresh host session. Have the host call `inspect_product_capabilities` with `{}` and check the result. Report local modeling and persistent host access separately. If either is unavailable, name the missing permission or capability.

The only required third-party package is `replicad-opencascadejs`. PNG projection uses built-in Node.js modules. For PDF, run `npm ci --include=optional --ignore-scripts --no-audit --no-fund` in the dedicated checkout and repeat verification.

CLI, MCP, Pi, and DSH share one tool registry. Pass a UTF-8 JSON object on stdin to `node src/cli.mjs call TOOL`, or use `node src/cli.mjs mcp` for MCP. See [structured inputs](skills/imagine2product/SKILL.md#structured-inputs). Keep the workspace process running while the user reviews the model. Only the user can confirm a revision.

A custom `I2P_RUNS_ROOT` must be an absolute path to an empty directory or an initialized V2 store. See [upgrading from Image2Product](#upgrade) to reopen existing projects. Leave older formats untouched.

</details>

## Portable Skill / 通用技能包

在工作区选择零件，打开“外观与材料”，点“请求 CMF 方案”并发送。输入框上方会显示连接方式。宿主需已授权接收新任务并具有提案权限。只有工具的会话可通过标题菜单复制续接提示。可比较方案、调节 HEX、RGB 和表面参数，按 Esc 取消试色。先核对每件差异，再应用到草稿。换料和修改单件工艺后检查几何、连接与逐件 DFM，缺少依据时保留待核。编辑面板按操作撤销，保存版本仍须本人确认。详见[配对步骤](docs/host-access.md)。

Select parts and open Appearance & materials to request a CMF comparison. Check the mode above the input. An authorized receiver needs proposal scope. For manual continuation, copy the prompt from the title menu. Compare trials, press Escape to discard or review each change before applying to the draft. Review geometry, assembly and per-part manufacturing checks after physical edits. Undo by operation in the edit panel. Saving a revision requires a separate human decision. GLB includes standard clearcoat where applicable. Procedural surfaces and grain remain descriptive extras without baked maps. See [pairing and verification](docs/host-access.md).

运行 `npm run build:portable -- <new-external-directory>` 生成含完整运行时源码的通用 ZIP。将整个 imagine2product 文件夹交给支持目录型 Skill 的宿主，按包内说明完成首次依赖安装。可选的 `mcp-config` 命令仅输出进程配置，绝不修改宿主设置。

Use `npm run build:portable -- <new-external-directory>` to build a standalone ZIP outside the checkout. Keep the complete imagine2product folder together, follow its setup instructions and use `mcp-config` for a local stdio launch descriptor. The command changes no client settings.

## Standalone skill candidates / 独立技能候选包

### 三平台提交里程碑 · Three-market milestone

**2026-12-28** · 技能包以原名 **Image2Product** 分别提交至 WorkBuddy、腾讯 SkillHub 和 Qoder。各平台独立审核和发布。自 **1.1.2** 起，同一轮构建的三个技能包与仓库使用相同版本号。

**2026-12-28** · We submitted the skill to WorkBuddy, Tencent SkillHub and Qoder under its former name, **Image2Product**. Each platform reviews and publishes updates independently. Starting with **1.1.2**, all three skill packages share the repository version.

升级版本时，运行 `npm run version:set -- X.Y.Z`，再用 `npm run version:check` 核对，最后从同一提交重新构建三个包。

To update all three packages, run `npm run version:set -- X.Y.Z` with the next version, verify with `npm run version:check`, then rebuild all three from the same commit.

### 市场名称与头像 · Listing name and icon

新候选包使用 **妙造 · Imagine2Product** 作为展示名，独立英文名称字段使用 **Imagine2Product**。技能标识为 `imagine2product`。简介沿用本页开头的中英文口号。三个市场都使用[黑底白色图标（512 × 512 PNG）](src/workspace/assets/imagine2product.png)。打包时会在 ZIP 旁生成 `Imagine2Product-512.png` 和同款 `qoder-icon.svg`，按上传表单支持的格式选用。

For new submissions, use **妙造 · Imagine2Product** as the display name, **Imagine2Product** in a separate English name field, and `imagine2product` as the skill ID. Keep the taglines at the top of this page. The build exports the same 512 × 512 PNG and an SVG alongside the archives.

[SVG 母版 / SVG master](docs/assets/imagine2product.svg) · `#FFFFFF` on `#000000`. Keep the square canvas and padding. The workspace, favicon, PDF header and compatible MCP clients use the [same PNG](src/workspace/assets/imagine2product.png).

### 打包与验证 · Build and verify

Build with `npm run build:markets -- <new-external-directory>`. Verify with `npm run check:markets -- <same-directory>`. The second command uses a fresh runtime and npm cache per archive, then verifies offline reuse, message synchronization, CMF edits and revision downloads. The archives share a core. WorkBuddy and Qoder have a single `imagine2product/` folder. SkillHub has a root `SKILL.md` and an identical unpacked `skillhub/imagine2product/` directory. WorkBuddy and SkillHub store runtime sources directly under `scripts/`. Installation restores the original paths and binary lighting assets in a private cache after permission. Qoder preserves the runtime tree. Use a fresh directory if stale files are detected. Check `SHA256SUMS`, `release-manifest.json`, `installation-tests.json` and the per-market self-test reports. Local checks cannot attest to natural-language activation in a real client. These are local candidates. Verify the original listing and ownership before submission.

导入完整技能包，在真实技能目录下先运行 `node scripts/i2p.mjs diagnose`。首次安装需要 Node.js 24+、npm、本地执行和写入私有缓存的权限，依赖未缓存时需联网。经授权运行 `node scripts/i2p.mjs install core --allow-install`，含 PDF 时将 core 改为 full。工作区使用本机回环端口，保留进程。后续启动使用缓存。用户项目与缓存分开保存。不要把单个 SKILL.md 当作完整包。

From the installed skill directory run `node scripts/i2p.mjs diagnose`. With permission run `node scripts/i2p.mjs install core --allow-install` (full for PDF). Requires Node 24+, npm, a private writable cache and network for uncached dependencies. Reuse the cache offline. Keep the loopback process alive. Never import only SKILL.md.

发布前用 `node scripts/i2p.mjs version` 核对版本、目标和核心摘要。WorkBuddy 和 SkillHub 的脚本目录采用平铺布局，授权安装后还原源码路径及光照数据。SkillHub 使用新 slug `imagine2product`。如遇解析错误，请记录首条完整路径和原因，保留上个通过验收的包与摘要，在新目录重建。勿手工修改 ZIP 或覆盖用户项目。

Before submission, use `node scripts/i2p.mjs version` to check the version, target and core. For browser checks, set `I2P_MARKET_BROWSER=1` with host-provided Playwright and Chromium. If import fails, record the first rejected path and reason. Keep the last verified package and checksum for rollback. Rebuild in a fresh directory without editing the ZIP or replacing projects.

The local workspace follows external saves. Saved messages may require asking the host to continue. Use the title menu to copy a continuation prompt. A whole-design question grants no write access. Select the exact targets before requesting edits. If delivery is uncertain, retry to check the saved request first. For conflicting parameter edits, check the remote value before applying. For ambiguous legacy holes, review history and ask your host for a new candidate specifying through holes or explicit blind depths. Preview appearance locally, then review and apply to the draft. Physical stock changes require renewed verification. Only the user saves a formal revision.

工作区会自动读取宿主保存的更改。整件咨询不授权修改。修改前明确选择零件或孔位。发送结果不明时，重试会先查原单。参数有冲突时先核对远端值。旧孔深不明确时可从标题查看历史，请宿主按明确的通孔或盲孔深度新建候选。已保存的留言可能仍需从标题菜单复制续接提示，回到原宿主会话继续处理。试色只在本地显示，核对后才应用到草稿。换材需重新校核。正式版本仍须本人确认。

### 如何判断候选包可以交付

在仓库外新目录设置 `I2P_MARKET_OUTPUT`，依次执行 `npm run build:markets` 和 `npm run check:markets`。有 Playwright 和 Chromium 时，同步设置 `I2P_MARKET_BROWSER=1` 与 `CHROMIUM` 可执行文件路径。未开启浏览器时 UI 记为未实测。测试会断开工作区的所有事件订阅，离线修改一次外观，再核对重连后的草稿序号、选区、消息去重、网格与同页更新。

Actions requires the browser job and all nine platform checks in the same attempt to pass with identical package hashes. A failed browser check blocks downloadable candidates.

Actions 只在同一次运行、同一重跑批次的浏览器任务和九项包级验证都通过，且提交、版本、核心和各渠道摘要一致时，提供三个独立 ZIP。下载后用 `Get-FileHash -Algorithm SHA256` 和 `tar -tf` 对照作业摘要与首层路径。请勿上传 internal 诊断归档。报告缺项时重跑整组。若 ZIP 摘要改变，即使版本相同也需重新取证。

本地汇总示例（`node --test tests/market-summary.test.mjs` 的合成数据，省略文件名和摘要）。

| 渠道 | Windows | Ubuntu | macOS | 宿主及版本 | 真实触发与建模 | 市场解析或审核 | 候选 ZIP |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WorkBuddy | PASS | PASS | PASS | 未实测 | 未实测 | 未实测 | 独立包 |
| 腾讯 SkillHub | PASS | PASS | PASS | 未实测 | 未实测 | 未实测 | 独立包 |
| Qoder | PASS | PASS | PASS | 未实测 | 未实测 | 未实测 | 独立包 |

送审前分别在空项目导入 WorkBuddy、Qoder 技能，并在另一隔离环境经 SkillHub 安装到实际宿主。记录版本、加载目录、核心和 ZIP 摘要。在新会话按包外 `*-self-test.md` 依次测试自然语言创建草稿、点选后只改色、清空选区后拒绝盲改。核对脚本调用、尺寸、免刷新和无意外写入，保留脱敏截图。由发布者核对平台解析、版本历史与实测记录后手工决定是否提交。

### 本机诊断与续接 · Local diagnosis and continuation

源码目录运行 `node src/cli.mjs diagnose --verify`。市场包运行 `node scripts/i2p.mjs diagnose`，已安装时加 `--verify`。仅有 SKILL.md 时停止并重新导入完整包。检查来源、Node、权限、缓存及格式。core 提供 STEP、STL、GLB、3MF。full 增加评审 PDF。full 损坏时先停止，经授权修复或仅为本次命令设置环境变量 `I2P_RUNTIME_MODE=core`，独立 core 仍须通过校验。检测到依赖不代表导出已经通过读回。

Run `node src/cli.mjs diagnose --verify` in source or `node scripts/i2p.mjs diagnose` in a market bundle (add `--verify` once installed). Reimport the full archive if only SKILL.md is present. Check source, Node, permissions, cache and formats. Core provides STEP, STL, GLB and 3MF. Full adds review PDF. A damaged full cache blocks startup. Repair with permission or set `I2P_RUNTIME_MODE=core` for one invocation to verify a separate core. Dependency discovery alone cannot verify an export.

工作区在本机保存请求。仅支持工具调用的宿主需在会话开始和每轮结束前分页读取 inbox，内置工具连接会等待宿主下一轮调用。独立的主动唤醒入口需另行验证。点击项目标题查看逐条状态并复制续接提示，粘贴回原宿主会话。整件咨询只读，答复后用 ANSWERED 结束。修改需要明确选区，过期请重选。写入草稿、用户拒绝、预览失效和确认保存的版本分别显示。试色须应用到草稿或放弃。仅由用户确认保存，校核记录与生产授权分开。单孔和阵列给深度默认盲孔，未给深度默认通孔。旧声明有歧义时先核对原通孔与新盲孔差异，获用户决定后另建明确候选。

Requests are saved locally. Tools-only hosts read all inbox pages on session start and before ending each turn. The built-in tools-only connection waits for the next host turn. An independent, authorized trigger requires separate end-to-end verification. Use ANSWERED for read-only consultations. Draft writes, rejections, superseded previews and confirmed revisions have distinct receipts. Open the title menu for status and copy the continuation prompt to the original host session. Reselect stale targets. Apply or discard trials before review. Only users confirm revisions. Verification and production authorization remain separate. Holes and arrays with depth default to blind, otherwise through. For ambiguous old declarations, explain the prior through cut and obtain a decision before creating an explicit candidate.

## Execution checklist

<details>
<summary>开发与验证 · Development and verification</summary>

| Environment | Command | Coverage |
| --- | --- | --- |
| Source | `node --test tests/brand.test.mjs` | Names, taglines, plugin metadata and shared icon |
| Source | `node src/cli.mjs version` and `node src/cli.mjs diagnose` | Entry point, version, dependencies |
| Core | `node tests/check-agent.mjs --minimal` | CLI, MCP, editing, confirmation, STEP readback, missing optional dependencies |
| Browser | `node tests/check-live.mjs <external-folder>` and repeat with `--quick --cross`, `--quick --ui`, `--quick --faults` and `--quick --clock` | Live sync, protected trials, selection, hit targets |
| Core or full | `npm test` | Parts, patterns, undo, size limits, valid and invalid connections |
| Full | `npm run check:solids` and `npm run check:manufacturing` | Solids, contact, motion, processes, stale evidence |
| Full | `npm run test:release` | Draft conflicts, revision history, material changes, BOM, download hashes |
| Full | `npm run check:pdf` | SVG and PNG comparison, export, page headers, rendering, tamper detection |

Automated tests simulate confirmation in isolated projects. Record real host discovery, user decisions on photo-based designs, and physical manufacturing checks separately.

</details>

## What to commit

<details>
<summary>贡献说明 · Contribution notes</summary>

公开更新仅包含经审核的源码、必要资源、测试、许可和用户文档。保留公开仓库独立的提交历史，将用户项目、本机配置和诊断日志留在仓库外。维护规则见 [AGENTS.md](AGENTS.md#public-repository)。

Keep public updates limited to reviewed source, required assets, tests, licenses and user documentation. Preserve this repository’s own history. Keep user projects, local settings and diagnostic logs out of Git. See [AGENTS.md](AGENTS.md#public-repository) for maintenance rules.

</details>

## 使用与商业授权 Licensing

本项目采用 [MIT 附加 Commons Clause 1.0](LICENSE)，公开源码。两部分共同适用。判断收费项目时，重点看客户付费购买的产品或服务的价值来自哪里。

| 场景 | 适用方式 |
| --- | --- |
| 个人或企业使用、内部部署和修改，包括在付费宿主中自行使用 | 可以，无需另购妙造授权 |
| 接设计订单、销售自己的模型、图纸或实物 | 可以。请确保有权使用相关素材和设计 |
| 把妙造集成到收费产品或服务中 | 如果价值并非全部或主要来自妙造的功能，允许收费。例如工厂管理系统以排产、库存和质检为主，妙造仅辅助设计 |
| 转售插件、换名打包出售、提供收费 API 或托管服务 | 如果客户购买的全部或主要价值来自妙造的功能，须另获授权。只改界面或增加支付入口通常仍属此类 |

再分发时请一并保留版权声明、MIT 正文和 Commons Clause 通知。已按 MIT 许可取得的旧副本继续适用原许可。第三方材料按各自条款使用。以上为示例，具体以 [LICENSE](LICENSE) 为准。授权咨询请联系 [lzxprog@gmail.com](mailto:lzxprog@gmail.com)。

The source is available under the [MIT License with Commons Clause 1.0](LICENSE). Both parts apply together. For a paid offering, consider what the customer pays for.

- Individuals and businesses may use, modify and deploy the software internally, including with paid host tools. They may charge for design work and sell their own models, drawings and physical products, subject to any third-party rights.
- Paid integrations are permitted when the offering derives its main value independently of Imagine2Product's functionality. For example, a factory platform may use it as a design aid alongside its core scheduling, inventory and quality management tools.
- Separate permission is required to sell the plugin or offer a product or service whose value comes entirely or substantially from its functionality. Rebranding, adding a payment screen or exposing the same functions via a paid API or hosted interface will typically fall in this category.

Include the copyright notice, MIT terms and Commons Clause notice together when redistributing. Earlier copies obtained under MIT retain their original terms. Third-party materials retain their own licenses. These examples are illustrative. The [license text](LICENSE) governs. Contact [lzxprog@gmail.com](mailto:lzxprog@gmail.com) for separate authorization.

## 联系方式 · Contact

请在 [Issues](https://github.com/ForeverThinking-Owl/Imagine2Product/issues) 反馈问题或建议。报告故障时，请附版本号或提交、宿主和操作系统、最小复现步骤、预期与实际结果。请先移除密钥、个人信息和未公开的设计资料。

Use [Issues](https://github.com/ForeverThinking-Owl/Imagine2Product/issues) for feedback. For bugs, include the version or commit, host, operating system, minimal steps, expected behavior and actual result. Remove secrets, personal data and confidential design materials.

[lzxprog@gmail.com](mailto:lzxprog@gmail.com)
