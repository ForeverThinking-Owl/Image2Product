# Image2Product

**From Image to Product — 从一张图片、一个创意，到可修改、可交给制作方复核的三维原型。**

[English](#english) · [中文](#中文) · [Installation / 安装](docs/INSTALL.md) · [Agent setup / Agent 安装](https://github.com/ForeverThinking-Owl/Image2Product-Releases#agent-setup) · [MIT](LICENSE)

`0.73.0-rc.1` · Agent plugin preview for panel furniture / 板式家具设计 Agent 插件预览版

## Editable prototype preview / 可编辑原型预览

From a clean checkout with Node.js 24+, run the following commands. Use a stable location for the installation. A host with image understanding supplies visual observations. Without them, the plugin asks for the product type.

在安装 Node.js 24 或更新版本的机器上，从本分支源码根目录运行以下命令。宿主提供图像观察；没有可靠观察时请指定产品类型。

```sh
npm ci --ignore-scripts
npm install --global --ignore-scripts "./$(npm pack --ignore-scripts --silent)"
i2p version
```

Use command `i2p` with argument `mcp` for the editable prototype MCP server. Start with `start_product` and `ingest_multimodal_intent`. Use `open_living_workspace` to inspect a draft locally, or run `i2p workspace --project PROJECT_ID`. Confirm a preview from the export menu before downloading the committed design. A saved prototype does not authorize production. Offline desktop packages below use the separate legacy panel workflow.

在 Agent 的本地 MCP 配置中填写命令 `i2p`、参数 `["mcp"]`。创建项目后用 `open_living_workspace` 打开本地工作区。修改保存在草稿中，从导出菜单预览并确认后才能下载正式设计。原型仅供工程复核，不能据此授权生产。下方传统桌面安装包仍使用板式家具流程。

| Outline / 轮廓示意 | Model / 模型示意 | Exploded view / 拆解示意 |
| :---: | :---: | :---: |
| ![White Bear outline / 白熊轮廓](docs/assets/bear-outline.svg) | ![Assembled bookcase / 白熊书架](docs/assets/bear-assembled.svg) | ![25 parts / 25 件板材](docs/assets/bear-exploded.svg) |

## English

Image2Product is a plugin for agents such as Codex and WorkBuddy. Share a picture or describe an idea. Your agent proposes a design, chooses modeling tools and revises the result in chat. The plugin saves editable versions locally, runs engineering checks and keeps drawings and parts lists tied to the design you review.

Try “Move the shelf up 20 mm, keep the outside shape and check whether my books still fit.” Ask the agent to recheck affected holes and supports, update the model, drawings and parts list and report anything it could not verify. Revisions stay on your computer. Before cutting, review actual stock thickness, achievable tolerances and any outstanding checks with the maker.

### How does this bear come apart into 25 pieces?

The original photo showed the arched back and long snout but hid the joints. In a WorkBuddy + DeepSeek test, the assistant proposed **2 side panels, 3 shelf pieces, 18 ribs and 2 reinforcing plates**. The illustrations above show that design in simplified form.

**Why make a shelf 380 mm deep when the gap is only 364 mm?** In project revision 4, the shelf extends 8 mm into each side panel. That change in depth affected 21 parts. You can barely see it from the front.

A later independent review found that a rib split the opening in the bear’s snout. The next step is to check how much usable space remains for books. **This example is a design under review. Do not cut parts from it.**

### How big a book will fit in the bear’s head?

In a **separate White Bear test**, WorkBuddy and DeepSeek produced a different design. Revision 6 used **30 panels and 28 dowels**. The opening measured 187.33 mm across at a height of 470 mm, but only 86.12 mm near the top at 599 mm. The reported height of 165 mm came from another line. Those measurements cannot establish that a 187 × 165 mm book will fit.

All 24 declared local checks passed and the delivered ZIP matched the verified copy byte for byte. A dowel at its longest allowed projection could still exceed the shallowest permitted hole depth by 0.3 mm. The joint allows only 0.1 mm of clearance for closure. **Discuss the fit with a maker before cutting parts.**

### Connect a desktop agent

For a first try, use **WorkBuddy with DeepSeek on Windows x64**. For Codex and other clients, see [host setup](docs/PLATFORMS.md).

1. Follow the [Windows setup guide](docs/INSTALL.md#windows-x64-preview). Use Node 24+ and verify the candidate digest before running `node Image2Product-G44.mjs --setup`.
2. Select WorkBuddy, review the connection request and reopen the host.
3. In a new conversation, select the **Image2Product** skill. Ask your assistant to open the workspace and check solid modeling and drawing support.

### Start a design project

An idea alone is enough to start. For example, “I have 90 cm beside my desk and want a low bookcase for 32 cm binders. Propose a layout, show what fits and tell me which measurements I need to confirm.” The agent can propose materials and joints, check clearances and show alternatives before you settle on one.

Open the [White Bear outline](docs/assets/bear-outline.svg). Attach a screenshot in your assistant’s chat and try this example. Your assistant may propose a different construction.

> Design a bookcase inspired by this bear. Keep the long snout, arched back and walking pose. Recommend dimensions, panel material and thickness, joints and key machining tolerances. Explain your choices and distinguish them from visible features. Save an editable 3D model, check the fit at the tolerance limits and show what size books fit in the head.

In **Design review**, compare the silhouette with the reference. Inspect the opening at the snout and the shelf below it. If a rib gets in the way, continue in the same chat.

> Keep the outline and adjust the divider inside the head. Recheck the supports and joints. Compare usable opening and bearing widths before and after the edit. Update the affected drawings and parts list for the new revision, and flag any checks you could not complete.

In supported 3D views, use **Appearance** to try a finish. A saved preview stays separate from the material list. Share your choice explicitly if you want the assistant to apply it.

The tutorial and independent digital bear fixtures have different parts and project histories. A test drawing cannot establish fit. Confirm the project ID and revision before editing. The host supplies vision. Node 24+ and a matching platform build provide the offline tools. Generate a PDF only when needed.

### Keep working on the same design

For the three-tier bookcase below, start with a 1,200 × 800 × 300 mm case and 18 mm panels. In a new chat on the same computer, give the agent the project ID and check the latest revision together. Try these requests in sequence.

1. “Make it 900 mm wide. Keep the height, depth and side thickness. Show what changed.”
2. “Move just the upper shelf up 20 mm. Keep the 900 mm width. Will a 320 mm binder stand upright in the middle opening?” Ask the agent to measure both openings and check the affected holes and joints.
3. “The maker measured 17.6 mm side panels instead of 18 mm. Keep the outer width. Show what needs to change before we cut.” Compare the new model, drawings and parts list. Flag any unverified fit.
4. “Keep the thinner stock but undo the shelf move.” This is a selective edit. Restoring an entire earlier revision could also undo the stock change.

The 800 mm case has four horizontal boards, each 18 mm thick. Three equal openings have (800 − 4 × 18) ÷ 3 ≈ 242.7 mm of clear height each. The move leaves about 262.7 mm in the middle. A 320 mm binder still will not fit upright. Ask the agent to compare changing the shelf spacing with making the cabinet taller before choosing a layout.

Each request builds on the last saved design. Ask for a comparison and a fresh review of affected files before sending them to the maker. See [revision checks](docs/WORKSPACE.md#check-the-revision-and-the-design).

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

[MIT License](LICENSE) for original project code. Third-party software, fonts and assets retain their respective licenses.

## 中文

当前预览版为 `0.73.0-rc.1`。

Image2Product 是 Codex、WorkBuddy 等 Agent 的插件。发一张图，或说出一个创意。Agent 会根据用途提出方案，选择工具建模，和你在对话里改设计。插件在本机保存每一版，执行工程校核，让图纸和板件清单与正在复核的模型对应。

你可以直接说「把隔板上移 20 毫米，外形不变，看看我的书还能不能放进去」。让 Agent 复查受影响的孔位和支撑，更新模型、图纸和板件清单，并标明没能验证的地方。各版保存在本机。下料前，再和制作者核对实际板厚，确认设备能否达到建议公差，并复核尚未验证的项目。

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

1. 按[安装指南](docs/INSTALL.md#windows-x64-preview)核对候选包摘要。使用 Node 24 或更高版本运行 `node Image2Product-G44.mjs --setup`。
2. 选择 WorkBuddy，核对连接授权提示，重新打开客户端。
3. 新建对话，手动选择 **Image2Product** 技能，告诉助手「打开工作区，检查能否进行实体建模和出图」。

<a id="从图片到交付"></a>

### 试着设计这只白熊

没有照片也能开始。比如「书桌旁有 90 厘米宽的空位，想放一个矮书柜，能装下 32 厘米高的文件夹。请先给个方案，算算净空，告诉我哪些尺寸要实测。」Agent 可以先推荐板材和连接方式，再根据你的取舍调整结构。

打开[白熊轮廓示意图](docs/assets/bear-outline.svg)，截图发给助手，试试下面这条指令。助手可能会提出不同的结构方案。

> 请参考这张白熊示意图设计书架，保留长吻、弧背和迈步的姿态。请你推荐尺寸、板材和厚度、连接方式及关键加工公差，把看得见的特征和设计选择分开说明。保存可修改的三维模型，检查极限尺寸下能否装配，再看看熊头里能放多大的书。

在「设计审阅」里对照示意图看轮廓，再看熊头的开口和下方的层板。如果发现隔板挡住书格，可以接着说。

> 保留熊头轮廓，调整里面的隔板，复查支撑和连接。对比修改前后的书格净宽和底部承托宽度，按新版设计更新受影响的图纸和板件清单，标明未完成的检查。

如果三维视图中提供「外观」工具，还可以试试不同的颜色和饰面。保存外观草稿不会改变用料清单。选好后，主动分享给助手，再说明是否要改动实际用料或工艺。

教程中的白熊与独立数字测试样件有各自的零件和版本。测试图页不能证明实际配合。修改前核对项目编号和版本，按需生成图册。读图由宿主提供，本地工具需要 Node 24 以上及匹配平台的安装包。

### 换个对话，接着改同一个设计

以三层书柜为例，初始宽 1200 毫米、高 800 毫米、深 300 毫米，柜体板厚 18 毫米。在同一台电脑上新建对话，告诉 Agent 项目编号，先核对最新版本，再接着改。

1. 「柜宽改成 900 毫米，高度、深度和侧板厚度不动。列出改了哪些板。」
2. 「只把上层隔板上移 20 毫米，柜宽还是 900。中间这格能竖放 320 毫米高的文件夹吗？」让 Agent 复量上下两格的净空，检查受影响的孔位和连接。
3. 「师傅实测侧板厚度是 17.6 毫米，原来按 18 毫米画的。外宽不变，下料前哪些尺寸要改？」对照新模型、图纸和清单，列明还没核实的配合。
4. 「保留实测板厚，只撤销刚才的层板移动。」让 Agent 从最新版改回层板位置。整版恢复可能把板厚也退回去。

以三格书柜为例。柜高 800 毫米，四块横板各厚 18 毫米，三格等分时，每格净高为（800 − 4 × 18）÷ 3 ≈ 242.7 毫米。上层隔板上移 20 毫米后，中间一格约高 262.7 毫米，仍放不下竖放的 320 毫米文件夹。可以请 Agent 比较重新分配层高和加高柜体两种方案，再决定怎么改。

交给制作者前，让 Agent 说明哪些要求保留了、哪些零件受影响、哪些文件已经更新。旧版留作对照，新版重新核验。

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

[MIT 许可证](LICENSE) 适用于本项目原创代码。第三方库、字体与素材保留各自许可。

<details>
<summary>Developer guide and acceptance checks / 开发指南与验收清单</summary>

## What to commit

Keep only files needed to build, run, maintain or explain the product. Keep personal settings, original user inputs, private data, credentials, ad hoc investigations, generated project outputs, logs, backups and installers local. For a required product asset, review ownership and distribution rights and add a narrow exception to [.gitignore](.gitignore). Never force-add private material.

### Standalone engineering

Use `i2p_discover` and `i2p_compute` without creating a project. The 36 catalog entries include 17 registered calculations, eight mechanics, assembly and tolerance operations, eight panel solver views, profile design and two CAD jobs. Request panel estimates explicitly. The host chooses an applicable method and checks its assumptions. See [local execution](docs/LOCAL-RUNTIME.md) and [calculation methods](docs/PROJECT-STRUCTURE.md#local-calculations).

## Who does what

The **host agent** interprets the brief, proposes a design, chooses tools and revises the model with the user. The user chooses which version to accept. The plugin manages the product model, revision history, review tasks, engineering tool calls, Web views and digital delivery. The plugin includes [36 local engineering methods](docs/PROJECT-STRUCTURE.md#local-calculations) and their knowledge entries. All layouts come from explicit inputs. The private build uses Node 24+ and local WebAssembly. Eligible standalone drilling plates, fixed nonstructural two-panel dowel assemblies, [fixed open shelving](skills/image2product/references/workflow.md#open-casework) and [orthogonal profiled panels](skills/image2product/references/workflow.md#profiled-panel-assemblies) support one PDF. Other assemblies remain review-only. Live acceptance remains open. The desktop owns the journal, review orchestration and delivery packaging.

## Project organization and packaging

Read [repository instructions](AGENTS.md), [project layout](docs/PROJECT-STRUCTURE.md) and [release metadata](RELEASE.json). Prepare the offline viewer using [client build instructions](docs/PROJECT-STRUCTURE.md#desktop-build). Then run the following commands from the plugin checkout.

~~~sh
npm run version:check
npm run build
npm run verify
npm run build:installer
~~~

Release gate: build and verify every channel without a Python interpreter. The previous kit is a migration reference only.

The build includes client records and the offline viewer. The desktop build produces four adapter packages in `dist/` and a desktop archive under `build/`. Use the generated DSH folder for native installation. Keep private project data, fixtures, logs and generated packages outside Git. Follow the [release procedure](docs/PROJECT-STRUCTURE.md#release-verification) for version changes and artifact verification.

## Documentation guide

| Task / 任务 | Guide / 指南 |
| --- | --- |
| Connect an agent / 连接助手 | [Installer](docs/INSTALL.md) · [Host adapters](docs/PLATFORMS.md) · [Runtime and CAD](docs/LOCAL-RUNTIME.md) |
| Inspect a design or verify an export / 审阅与交付 | [Workspace](docs/WORKSPACE.md) · [Drawings, materials and assembly](docs/WORKSPACE.md#delivery-audit) |
| Review a change / 核对变更 | [Review protocol](docs/COLLABORATIVE-REVIEW.md) · [Scoped edits](docs/COLLABORATIVE-REVIEW.md#scoped-edits) |
| Trace or extend the implementation / 架构与扩展 | [Architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md) · [Source layout and releases](docs/PROJECT-STRUCTURE.md) |

[MIT License](LICENSE)

### 工程计算与职责

无需创建项目即可使用 `i2p_discover` 和 `i2p_compute`。在可信安装目录中也可使用 [独立工程计算](#standalone-engineering)。36 个目录条目包括 17 项注册计算、8 项力学、装配及公差操作、8 个板件求解视图、轮廓设计和 2 项 CAD 作业。SDK 通过 `analyze_panel` 支持可选的 Product IR。板件估算须明确提出。宿主负责判断计算方法及其假设是否适用。

### 开发与提交

首个 MVP 的 36 项工程方法、Node 运行时、工作区直接修改和单份 PDF 交付都在 `main` 维护。新增的 19 项行业方法和后续试验留在 `codex/develop`。本地 Codex 负责改代码和跑测试。云端负责研究、审核和复审，只修改文档和官网内容，区分已有证据与待本地验证的事项。同步时保留本地工作和未推送的提交。发版和部署需另行授权。

请先阅读[仓库约定](AGENTS.md)、[项目结构](docs/PROJECT-STRUCTURE.md)及[版本元数据](RELEASE.json)，区分插件版本、使用方锁定版本和实际安装版本。按[构建说明](#project-organization-and-packaging)准备离线查看器，执行版本、构建、校验与安装程序检查。发行前必须在无 Python 的环境验证构建、安装和实体回读。四套适配包位于 `dist/`，桌面归档位于 `build/`。原生 DSH 安装使用生成的目录。发布前按[发布检查](docs/PROJECT-STRUCTURE.md#release-verification)逐项验证。
