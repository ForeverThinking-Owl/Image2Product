# Image2Product

**From Image to Product — 从一张图片、一个创意，到真正可以生产的产品。**

[简体中文](#中文) · [English](#english) · [一句话安装](#一句话安装) · [Install with one prompt](#install-with-one-prompt) · [MITNC-1.0](LICENSE) · Preview `0.73.0-rc.1`

**Image2Product 是一个 Agent 插件。** 发一张图，或描述一个想法，让 Agent 做出可编辑的三维原型。你可以在本机查看模型，用自然语言反复修改，换个对话也能接着做。

**Image2Product is a plugin for your AI agent.** Turn a photo or an idea into an editable 3D prototype. Inspect it locally, ask for changes, and pick up the same design in your next chat.

| 参考轮廓 · Reference | 组装方案 · Assembly | 拆解视图 · Exploded view |
| :---: | :---: | :---: |
| ![白熊轮廓 / White Bear outline](docs/assets/bear-outline.svg) | ![白熊书架 / White Bear bookcase](docs/assets/bear-assembled.svg) | ![25 块板件 / 25 panels](docs/assets/bear-exploded.svg) |

*白熊书架 · 25 件方案示意，仍在复核中。 / White Bear bookcase · A 25-part design study under review.*

## 中文

`0.73.0-rc.1` · 当前预览版聚焦板式家具，从创意到可持续修改的原型。

<a id="接入桌面宿主"></a>
<a id="连接你的-ai-助手"></a>

### 一句话安装

把这句话发给能在你电脑上执行命令的 Agent，例如本地 Codex。

```text
请按 https://github.com/ForeverThinking-Owl/Image2Product#agent-setup 给当前 Agent 安装 Image2Product，并验证能否建模。
```

需要本仓库的读取权限和 Node.js 24+。不同宿主可能需要你确认授权或重开对话。一句话安装仍在逐个宿主验证。[查看接入步骤](#agent-setup)

<a id="从图片到交付"></a>
<a id="试着设计这只白熊"></a>

### 从一张图开始

把[白熊轮廓图](docs/assets/bear-outline.svg)发给能看图的 Agent，试试这条请求。

> 我想把这只白熊做成书架。保留长吻、弧背和迈步的姿态，熊头里要能放绘本。请给我两种内部结构，标出哪些细节来自图片、哪些是你的设计建议。

选好方案后，让 Agent 保存可编辑的模型，打开[本地工作区](docs/WORKSPACE.md)。旋转书架，隐藏一侧的板，看看里面的立肋有没有挡住书格。

> 保留外轮廓，只调整熊头里的隔板。拿一本宽 180 毫米、高 160 毫米的绘本试一下，修改前后都能放进去吗？请标出最窄的位置。

在图示方案里，正面看起来很宽的书格，被一块立肋分成了两段。要判断一本书能否放进去，需要沿整本书的高度检查净宽。

<a id="换个对话接着改同一个设计"></a>

### 换个对话，接着改

没有参考图也能开始。下面四句话可以分几次发，每次都在同一个项目上修改。

| 你说 | 核对什么 |
| --- | --- |
| 做一个三层书柜，宽 900、高 800、深 300 毫米。板厚 18 毫米，三格等高。 | 保存项目编号，查看三维模型和各格净空。 |
| 把上层隔板上移 20 毫米，其他板不动。中间能竖放 320 毫米高的文件夹吗？ | 上下两格的净高和对应孔位。 |
| 侧板实测只有 17.6 毫米，柜子外宽别变。 | 两块通高侧板之间的净距应从 864 变为 864.8 毫米。 |
| 继续上次的书柜。把上层隔板放回原位，保留实测板厚。 | 核对项目和最新版本，只恢复隔板位置，保留 900 毫米外宽和 17.6 毫米侧板。 |

**第二步的文件夹能放下吗？** 还差约 57.3 毫米。 顶板、底板和两块隔板各厚 18 毫米，三格等分后每格约高 242.7 毫米。上移 20 毫米后，中间一格约高 262.7 毫米。接下来可以请 Agent 重新分配三格的高度。

在同一台电脑上新开对话时，可以提供项目编号，或让 Agent 查找最近的项目。先确认版本，再从历史记录中找回要恢复的尺寸。[查看局部修改与版本恢复](docs/WORKSPACE.md#keep-later-decisions-when-undoing-an-edit)

<a id="在工作区能看到什么"></a>

### 从原型到制作

Agent 负责理解图片、设计结构和解释取舍。Image2Product 在本机保存版本、执行计算和检查几何。你决定哪些要求必须保留、接受哪一版设计。

支持的设计可以在工作区审阅并下载一份 PDF。制作前仍需复核实际材料、接头、公差和未解决的工程问题。未绑定可重建参数的导入模型需要在原工具中修改。

项目文件和工程计算留在本机。宿主可能根据自身设置将图片和对话发送给模型服务商。[隐私说明](docs/INSTALL.md#troubleshooting-and-privacy) · [工程复核](docs/WORKSPACE.md#prepare-a-design-handoff) · [许可证](LICENSE)

## English

This preview focuses on panel furniture, from the first idea through repeated edits to a 3D prototype.

<a id="connect-a-desktop-agent"></a>

### Install with one prompt

Paste this into an agent such as a local Codex session with repository access and permission to run commands on your computer.

```text
Install Image2Product for this agent using https://github.com/ForeverThinking-Owl/Image2Product#agent-setup and check that 3D modeling works.
```

Requires Node.js 24+. Your host may ask for approval or a new session. One-prompt setup is still being tested across hosts. [See setup steps](#agent-setup).

### Start a design project

Share the [White Bear outline](docs/assets/bear-outline.svg) with an agent that can see images. Try this request.

> Turn this bear into a bookcase. Keep the long snout, arched back, and walking pose. I want to store picture books in the head. Suggest two ways to support the shelves and distinguish what you see from what you're proposing.

Pick a design. Ask your agent to save an editable model and open the [local workspace](docs/WORKSPACE.md). Rotate the bear and hide a side panel to see where the ribs cross the opening.

> Keep the silhouette and move only the divider inside the head. Will a picture book 180 mm wide and 160 mm tall fit before and after the change? Show me the narrowest point.

In the illustrated design, a rib split what looked like a wide opening from the front. To check the fit, measure the clear width across the full height of the book.

<a id="keep-working-on-the-same-design"></a>

### Pick up where you left off

You can also start with words alone. Try these requests in the same project, even across separate chats.

| Ask your agent | What to check |
| --- | --- |
| Design a bookcase 900 mm wide, 800 mm tall, and 300 mm deep. Use 18 mm panels and three equal openings. | Save the project ID and inspect the model and clearances. |
| Move the upper shelf up 20 mm. Leave the other boards in place. Will a 320 mm binder fit upright in the middle? | Measure both openings and check the affected holes. |
| The side panels actually measure 17.6 mm. Keep the outside width. | The clear span between the full-height sides should grow from 864 to 864.8 mm. |
| Resume my bookcase. Put the upper shelf back but keep the measured thickness. | Confirm the project and revision. Restore only the shelf position and keep the 900 mm width and 17.6 mm sides. |

**The middle opening is still 57.3 mm too short for the binder.** The top, bottom, and two shelves take up 72 mm. Each opening starts at about 242.7 mm. Moving the shelf adds 20 mm to the middle opening, bringing it to 262.7 mm. Ask your agent to redistribute the space.

In a new chat on the same computer, give your agent the project ID or ask it to find recent projects. Confirm the latest revision and use history to recover the dimension you want to change. [Learn how to keep later decisions when undoing an edit](docs/WORKSPACE.md#keep-later-decisions-when-undoing-an-edit).

<a id="review-your-design"></a>

### From prototype to fabrication

Your agent interprets the image, designs the structure, and explains trade-offs. Image2Product stores revisions, runs calculations, and checks geometry locally. You choose what to preserve and which revision to accept.

For eligible designs, review and download a single PDF in the workspace. Verify actual materials, joints, tolerances, and open engineering questions before fabrication. Imported models without a rebuild recipe require edits in the original tool.

Projects and calculations stay on your computer. Your agent may send prompts and images to its model provider under its own settings. [Privacy](docs/INSTALL.md#troubleshooting-and-privacy) · [Engineering review](docs/WORKSPACE.md#prepare-a-design-handoff) · [License](LICENSE)

## Agent setup

<details>
<summary>从源码接入当前 Agent · Connect this agent from source</summary>

只为当前 Agent 接入。使用独立的本地源码目录，保留已有配置和用户项目。若缺少权限或依赖，请说明受影响的功能。以下步骤由 Agent 执行。

1. **准备源码。** 确认能读取本仓库的 `main` 和调用本机 Node.js 24+。在稳定的独立目录获取源码，记录提交号。首次接入时，在该目录运行 `npm ci --include=dev --ignore-scripts`。复用已有的同版环境，避免覆盖用户的开发目录。
2. **加载技能。** 按宿主支持的方式引用 [skills/image2product](skills/image2product)，保留对[工作流](skills/image2product/references/workflow.md)和同一份源码中脚本的访问。可执行本地命令时，用下方 CLI 的 `call <工具名> --input -` 从标准输入读取 JSON。需要 MCP 时，运行 `mcp-config --project` 获取配置，只合并当前宿主的 `image2product` 条目。已有同名自定义配置时先核对。
3. **验证能力。** 用当前 Agent 调用下方检查。分别报告技能能否被发现、计算结果、实体回读和工作区状态。提示用户完成宿主要求的授权。如果只能读取技能说明，明确标出尚未验证的功能。
4. **准备三维查看。** 在本地源码副本中按下方说明生成查看器资源。首次打开工作区时，检查实际三维视图。会话地址仅在本机使用。

Use a dedicated local checkout of `main` and record its commit. Reuse an existing matching setup. Keep user projects and unrelated settings intact.

1. **Prepare the source.** Check repository access and Node.js 24+. For a fresh checkout run `npm ci --include=dev --ignore-scripts` at its root. Use a dedicated directory because this command replaces local dependencies.
2. **Load the skill.** Point the host at [skills/image2product](skills/image2product) using its native skill mechanism. Keep the [workflow](skills/image2product/references/workflow.md) and scripts accessible from the same checkout. For direct CLI access, use `call <tool> --input -` with JSON on standard input. For MCP, use `mcp-config --project` and merge only the `image2product` entry into this host. Stop on a conflicting custom entry.
3. **Verify through the host.** Check skill discovery and invoke the commands below. Report calculations, solid modeling, and viewer availability separately. Leave trust prompts to the user. Mark anything you could not exercise as unverified.
4. **Prepare the viewer.** Follow the viewer instructions below in the dedicated checkout. Check the live 3D view when first opened. Keep the session URL local.

**本机检查 · Local checks**

```sh
node skills/image2product/scripts/image2product.mjs doctor
node skills/image2product/scripts/image2product.mjs tools list
```

用[内置示例](skills/image2product/scripts/tool_examples.json)中的输入调用 `i2p_compute`。运行 `geometry.even_openings` 应得到 188 毫米。再运行 `cad.panel`，确认 STEP 回读得到一个实体。两项检查均无需创建设计项目。

Use the [example inputs](skills/image2product/scripts/tool_examples.json) with `i2p_compute`. Expect 188 mm from `geometry.even_openings` and one solid on STEP readback from `cad.panel`. Neither check needs a design project.

**三维工作区 · 3D workspace**

本地源码需要 `skills/image2product/scripts/viewer.json`。若缺失，在源码根目录执行下方命令，使用[仓库自带的查看器工具](scripts/viewer.mjs)生成并校验资源。不要覆盖已有文件或提交生成的资源。

The source workspace needs `skills/image2product/scripts/viewer.json`. If missing, run this from the checkout root to create it from the locked viewer assets. Keep the generated file local.

```sh
node --input-type=module -e "import { viewerResource } from './scripts/viewer.mjs'; await (await viewerResource())('skills/image2product/scripts')"
```

[Skill](skills/image2product/SKILL.md) · [CLI](skills/image2product/scripts/image2product.mjs) · [MCP](mcp.json) · [Local runtime](docs/LOCAL-RUNTIME.md)

</details>

<details>
<summary>开发与验收 · Contributing and acceptance checks</summary>

## What to commit

Keep the shared Skill, host adapters, local runtime, engineering data, checks, and maintained documentation in Git. Keep personal settings, credentials, project files, generated views, and test output local. Review asset rights before adding a narrow exception to [.gitignore](.gitignore). See [repository instructions](AGENTS.md) and the [project layout](docs/PROJECT-STRUCTURE.md).

提交共享技能、宿主适配、本地运行时、工程数据、验证逻辑和维护文档。个人配置、凭据、项目、生成的视图和测试产物留在本机。新增素材先核对分发权。详见[仓库约定](AGENTS.md)与[项目结构](docs/PROJECT-STRUCTURE.md)。

### Standalone engineering

Use `i2p_discover` to choose among [36 local methods](docs/PROJECT-STRUCTURE.md#local-calculations). Check units and assumptions, then call `i2p_compute`. Standalone calculations do not require a project.

无需创建项目即可执行独立计算。先用 `i2p_discover` 查询[本地工程方法](docs/PROJECT-STRUCTURE.md#local-calculations)，核对单位和适用条件，再用 `i2p_compute` 计算。

## Documentation guide

| Topic · 主题 | Reference · 文档 |
| --- | --- |
| Design · 设计 | [Workspace](docs/WORKSPACE.md) · [Scoped edits](docs/COLLABORATIVE-REVIEW.md#scoped-edits) |
| Engineering · 工程 | [Workflow](skills/image2product/references/workflow.md) · [Local calculations](docs/LOCAL-RUNTIME.md) |

</details>

<a id="license"></a>
<a id="许可证"></a>

## License · 许可证

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE) excludes Anthropic, PBC and the other parties defined in Section 2. Independent users can choose their own tools under Section 2(c). Redistributors must preserve the notices and exclusion. Third-party components retain their own licenses.

[MIT + NO CLAUDE（MITNC-1.0）](LICENSE) 排除 Anthropic, PBC 及第 2 条定义的其他主体。独立用户可按第 2(c) 条自行选择工具。再分发时须保留许可声明和排除条款。第三方组件沿用各自的许可证。
