# Image2Project

**Design furniture with your AI assistant. Start with a photo, measure the model and revise it in the same conversation.**<br>
**从一张家具照片开始，和 AI 助手一起看模型、量尺寸、改设计。**

[English](#english) · [中文](#中文) · [Installation / 安装](docs/INSTALL.md) · [MIT + NO CLAUDE · MITNC-1.0](LICENSE)

`0.73.0-rc.1` · Desktop preview for panel furniture / 板式家具桌面预览版

| Outline / 轮廓示意 | Model / 模型示意 | Exploded view / 拆解示意 |
| :---: | :---: | :---: |
| ![White Bear outline / 白熊轮廓](docs/assets/bear-outline.svg) | ![Assembled bookcase / 白熊书架](docs/assets/bear-assembled.svg) | ![25 parts / 25 件板材](docs/assets/bear-exploded.svg) |

## English

Image2Project works with the AI assistant you already use. The assistant reads your photo, proposes a structure, chooses how to model it and makes changes. Image2Project gives you a local workspace to measure the model, run calculations, compare revisions and verify the files you hand to a maker.

### How does this bear come apart into 25 pieces?

The original photo showed the arched back and long snout but hid the joints. In a WorkBuddy + DeepSeek test, the assistant proposed **2 side panels, 3 shelf pieces, 18 ribs and 2 reinforcing plates**. The illustrations above show that design in simplified form.

**Why make a shelf 380 mm deep when the gap is only 364 mm?** In project revision 4, the shelf extends 8 mm into each side panel. That change in depth affected 21 parts. You can barely see it from the front.

A later independent review found that a rib split the opening in the bear’s snout. The next step is to check how much usable space remains for books. **This example is a design under review. Do not cut parts from it.**

### How big a book will fit in the bear’s head?

In a **separate White Bear test**, WorkBuddy and DeepSeek produced a different design. Revision 6 used **30 panels and 28 dowels**. The opening measured 187.33 mm across at a height of 470 mm, but only 86.12 mm near the top at 599 mm. The reported height of 165 mm came from another line. Those measurements cannot establish that a 187 × 165 mm book will fit.

All 24 declared local checks passed and the delivered ZIP matched the verified copy byte for byte. A dowel at its longest allowed projection could still exceed the shallowest permitted hole depth by 0.3 mm. The joint allows only 0.1 mm of clearance for closure. **Discuss the fit with a maker before cutting parts.**

### Connect a desktop agent

For a first try, use **WorkBuddy with DeepSeek on Windows x64**. For Codex and other clients, see [host setup](docs/PLATFORMS.md).

1. Follow the [Windows setup guide](docs/INSTALL.md#windows-x64-preview). If you have the full ZIP, verify its checksum, extract the entire archive and run `Install.cmd`.
2. Select WorkBuddy and review the connection request. Reopen WorkBuddy. With the full kit, run `Check-CAD.cmd` to check the local CAD installation.
3. In a new conversation, select the **Image2Project** skill. Ask your assistant to open the workspace and check solid modeling and drawing support.

### Start a design project

Open the [White Bear outline](docs/assets/bear-outline.svg). Attach a screenshot in your assistant’s chat and try this example. Your assistant may propose a different construction.

> Design a bookcase based on this bear. Keep the long snout, arched back and walking pose. Show me an editable 3D model first. Then check what size books will fit in the bear's head.

In **Design review**, compare the silhouette with the reference. Inspect the opening at the snout and the shelf below it. If a rib gets in the way, continue in the same chat.

> Keep the outline. Adjust the divider inside the head and check the support. Compare the usable opening and shelf width before and after the change. Show me which parts and drawings need updating.

In supported 3D views, use **Appearance** to try a finish. A saved preview stays separate from the material list. Share your choice explicitly if you want the assistant to apply it.

### Review your design

| Milestone | What it establishes |
| --- | --- |
| Model created | You can view and edit the design. |
| Engineering documents generated | Drawings, parts lists and engineering records are available for the revision. |
| Engineering review complete | The applicable questions have supporting evidence and a reviewer has checked it. |

Generating documents does not complete the engineering review.

| Workspace view | What to look for |
| --- | --- |
| Design review | Reference photo, 3D model, measurements and revision comparisons |
| Engineering files | Available drawings, parts list, cutting layouts, machining and assembly notes |
| Delivery status | Which files were checked, which engineering questions remain and which revision the package contains |

Available files depend on the design and installed tools. **A verified file package can still contain a design that needs work.** Check the engineering findings before using the drawings. This preview does not authorize manufacturing or operate machinery.

The assistant chooses the calculation method, states its assumptions and recalculates after edits. Projects and engineering calculations stay local. Your AI assistant may send prompts and images to its model provider under its own settings. [Privacy and troubleshooting](docs/INSTALL.md#troubleshooting-and-privacy)

### License

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE) excludes Anthropic, PBC and the other parties defined in Section 2. Independent users can choose their own tools under Section 2(c). Redistributors must preserve the notices and exclusion. Third-party components retain their own licenses.

## 中文

当前预览版为 `0.73.0-rc.1`。

Image2Project 配合你已有的 AI 助手使用。助手负责看图、构思结构、选择建模方法和修改模型。你可以在 Image2Project 的本机工程工作区里量尺寸、做计算、比较修订记录，核对交给制作者的文件。

### 这只白熊书架，怎么拆成 25 块板？

原始照片里看得清白熊的弧背和长吻，看不清里面怎么连接。在一次 WorkBuddy + DeepSeek 实测中，助手提出了由 **2 块侧板、3 块层板、18 块立肋和 2 块加固垫板** 组成的方案。上方三张图是这版设计的简化示意。

**两块侧板之间只有 364 毫米，为什么层板要做 380 毫米？** 因为第 4 版设计让层板两端各伸进槽里 8 毫米。这次共有 21 件板材调整了深度，从正面看却几乎没有变化。

后续独立复核还发现，一块立肋把熊头的书格分成了两段。下一步，要量清楚这格到底能放多大的书。**这份方案仍在审阅，不能直接下料。**

### 熊头这格，到底能放多大的书？

在**另一次独立的白熊实测**中，WorkBuddy 和 DeepSeek 给出了另一套方案。第 6 版用了 **30 块板件和 28 根圆榫**。在 470 毫米高处，开口宽 187.33 毫米。到了靠近上沿的 599 毫米高处，就只剩 86.12 毫米。助手给出的 165 毫米净高来自另一条测线，因此不能据此认定一本 187 × 165 毫米的书能放进去。

这版设计通过了全部 24 项已声明的局部检查，交付 ZIP 也与核验副本逐字节一致。但按检验允许的极限尺寸组合，圆榫外露长度可能比孔深多 0.3 毫米，超过允许的 0.1 毫米闭合间隙。**方案可交给制作者讨论，尚不能直接下料。**

<a id="接入桌面宿主"></a>

### 连接你的 AI 助手

首次体验建议使用 **Windows x64 上的 WorkBuddy + DeepSeek**。Codex 等其他客户端的接入方式见[宿主配置指南](docs/PLATFORMS.md)。

1. 按[安装指南](docs/INSTALL.md#windows-x64-preview)操作。拿到 Windows 完整安装包后，核对文件摘要，完整解压，再运行 `Install.cmd`。
2. 选择 WorkBuddy，核对连接授权提示，重新打开客户端。使用完整包时，可以运行 `Check-CAD.cmd` 检查本机 CAD 环境。
3. 新建对话，手动选择 **Image2Project** 技能，告诉助手「打开工作区，检查能否进行实体建模和出图」。

<a id="从图片到交付"></a>

### 试着设计这只白熊

打开[白熊轮廓示意图](docs/assets/bear-outline.svg)，截图发给助手，试试下面这条指令。助手可能会提出不同的结构方案。

> 请参考这张白熊书架示意图，保留长吻、弧背和迈步的姿态。先给我看能修改的三维模型，再检查熊头里的书格能放多大的书。

在「设计审阅」里对照示意图看轮廓，再看熊头的开口和下方的层板。如果发现隔板挡住书格，可以接着说。

> 保留熊头轮廓，调整里面的隔板，检查支撑是否可靠。把修改前后能放书的净宽和底部承托宽度列出来，告诉我哪些板件和图纸需要更新。

如果三维视图中提供「外观」工具，还可以试试不同的颜色和饰面。保存外观草稿不会改变用料清单。选好后，主动分享给助手，再说明是否要改动实际用料或工艺。

### 在工作区能看到什么

| 完成状态 | 可以确认什么 |
| --- | --- |
| 模型生成 | 已经有可查看、可修改的设计。 |
| 工程资料生成 | 本版已有相应的图纸、零件清单及工程记录。 |
| 工程评审完成 | 适用的工程问题已有充分依据，并经过相应复核。 |

生成资料后，仍需单独完成工程评审。

| 页面 | 你可以核对的内容 |
| --- | --- |
| 设计审阅 | 对照原图看三维模型、测量尺寸、比较修改前后的方案 |
| 工程资料 | 查看本版已生成的图纸、零件清单、排料图、加工和装配说明 |
| 交付状态 | 确认文件对应哪一版、哪些文件已核验、还有哪些工程问题没解决 |

具体文件取决于设计方案和已安装的工具。**文件完整，设计仍可能存在问题。** 使用图纸前，请查看工程检查结论和未解决事项。预览版不自动批准生产，也不操作加工设备。

助手负责选择合适的计算方法、说明假设，并在设计变更后复算。项目文件和工程计算保存在本机。你使用的 AI 助手可能会按自身设置把对话和图片发送给模型服务商。详见[隐私与故障排查](docs/INSTALL.md#troubleshooting-and-privacy)。

### 许可证

[MIT + NO CLAUDE（MITNC-1.0）](LICENSE) 排除 Anthropic, PBC 及第 2 条定义的其他主体。独立用户可按第 2(c) 条自行选择工具。再分发时须保留许可声明和排除条款。第三方组件沿用各自的许可证。

<details>
<summary>Developer guide and acceptance checks / 开发指南与验收清单</summary>

## What to commit

Keep only files needed to build, run, maintain or explain the product. Keep personal settings, original user inputs, private data, credentials, ad hoc investigations, generated project outputs, logs, backups and installers local. For a required product asset, review ownership and distribution rights and add a narrow exception to [.gitignore](.gitignore). Never force-add private material.

### Standalone engineering

Use `i2p_discover` and `i2p_compute` without creating a project. The SDK supports optional Product IR through `analyze_panel`. The 36 catalog entries include 17 registered calculations, eight mechanics, assembly and tolerance operations, eight panel solver views, profile design and two CAD jobs. Request panel estimates explicitly. The host chooses an applicable method and checks its assumptions. See [local execution](docs/LOCAL-RUNTIME.md) and [calculation methods](docs/PROJECT-STRUCTURE.md#local-calculations).

## Who does what

The **host agent and Image2Project** lead the project. The host reasons about use, missing information and alternatives. The plugin manages the product model, revision history, review tasks, engineering tool calls, Web views and digital delivery. The plugin includes [17 local engineering methods](docs/PROJECT-STRUCTURE.md#local-calculations) and their knowledge entries. All layouts come from explicit inputs. The Windows x64 kit includes CadQuery for [solid CAD operations](docs/PROJECT-STRUCTURE.md#local-solid-workers). Manual installations need a compatible Python environment. The desktop owns the journal, review orchestration and delivery packaging.

## Project organization and packaging

Read [repository instructions](AGENTS.md), [project layout](docs/PROJECT-STRUCTURE.md) and [release metadata](RELEASE.json). Prepare the offline viewer using [client build instructions](docs/PROJECT-STRUCTURE.md#desktop-build). Then run the following commands from the plugin checkout.

~~~sh
npm run version:check
npm run build
npm run verify
npm run build:installer
~~~

For an offline Windows kit, run `python scripts/windows-bundle.py` with Python 3.12 after building. On Windows x64 add `--verify` for a clean installation and CAD check.

The build includes client records and the offline viewer. The live knowledge tab reads the bundled catalog. The desktop build produces four adapter packages in `dist/` and a desktop archive under `build/`. Use the generated DSH folder for native installation. Keep private project data, fixtures, logs and generated packages outside Git. Follow the [release procedure](docs/PROJECT-STRUCTURE.md#release-verification) for version changes and artifact verification.

## Documentation guide

| Task / 任务 | Guide / 指南 |
| --- | --- |
| Connect an agent / 连接助手 | [Installer](docs/INSTALL.md) · [Host adapters](docs/PLATFORMS.md) · [Runtime and CAD](docs/LOCAL-RUNTIME.md) |
| Inspect a design or verify an export / 审阅与交付 | [Workspace](docs/WORKSPACE.md) · [Drawings, materials and assembly](docs/WORKSPACE.md#delivery-audit) |
| Review a change / 核对变更 | [Review protocol](docs/COLLABORATIVE-REVIEW.md) · [Scoped edits](docs/COLLABORATIVE-REVIEW.md#scoped-edits) |
| Trace or extend the implementation / 架构与扩展 | [Architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md) · [Source layout and releases](docs/PROJECT-STRUCTURE.md) |

[MIT + NO CLAUDE License](LICENSE)

### 工程计算与职责

无需创建项目即可使用 `i2p_discover` 和 `i2p_compute`。在可信安装目录中也可使用 [独立工程计算](#standalone-engineering)。36 个目录条目包括 17 项注册计算、8 项力学、装配及公差操作、8 个板件求解视图、轮廓设计和 2 项 CAD 作业。SDK 通过 `analyze_panel` 支持可选的 Product IR。板件估算须明确提出。宿主负责判断计算方法及其假设是否适用。

### 开发与提交

`main` 冻结在已批准的基线。开发、验证和发布准备都在 `codex/develop` 进行。通过验收并获得发布授权后，才将已测试的提交合入 `main`。同步时保留本地工作和未推送的提交。

请先阅读[仓库约定](AGENTS.md)、[项目结构](docs/PROJECT-STRUCTURE.md)及[版本元数据](RELEASE.json)，区分插件版本、使用方锁定版本和实际安装版本。按[构建说明](#project-organization-and-packaging)准备离线查看器，执行版本、构建、校验与安装程序检查。Windows 离线包使用 Python 3.12 运行 `python scripts/windows-bundle.py`，在 Windows x64 上加 `--verify` 验证全新安装和 CAD。四套适配包位于 `dist/`，桌面归档位于 `build/`。原生 DSH 安装使用生成的目录。发布前按[发布检查](docs/PROJECT-STRUCTURE.md#release-verification)逐项验证。
