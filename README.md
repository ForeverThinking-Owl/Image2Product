# Image2Project

[English](#english) · [中文](#中文)

## English

Image2Project helps a host agent turn a selected subject in a reference photo into an editable design with production design documents. The host chooses modeling tools, proposes the hidden construction and checks the result against the image. The first detailed workflow covers rigid panels and assemblies. Arbitrary freeform manufacturing documentation remains an MVP goal. Cost, sourcing and actual production are separate from the default design task. Version `0.72.0-alpha.1` is the development baseline. A design review, a verified file package and a physical inspection are separate outcomes.

## What to commit

Keep only files needed to build, run, maintain or explain the product. Keep personal settings, original user inputs, private data, credentials, ad hoc investigations, generated project outputs, logs, backups and installers local. For a required product asset, review ownership and distribution rights and add a narrow exception to [.gitignore](.gitignore). Never force-add private material.

## Connect a desktop agent

On Windows x64, the [preview installer](docs/INSTALL.md#windows-x64-preview) provisions a private runtime with CAD, PDF and DXF support after consent. The Windows x64 full ZIP includes the dependencies for offline setup. For manual setup use Node 20+ and Python with SQLite (3.11+ for Codex setup, 3.10+ for WorkBuddy). For image markup and candidate review, install Pillow 9.1+ in the selected Python environment. Verify the supplied installer against its trusted receipt. After authorization, connect one host. Use the host’s own model selection. The first image-to-design acceptance run targets WorkBuddy with DeepSeek. The example below connects WorkBuddy.

~~~sh
node Image2Project-G44.mjs --verify
node Image2Project-G44.mjs --connect workbuddy
~~~

Respond to any trust prompt in the host. Start a new session if needed. Ask the agent to open the workspace. Its first call is `i2p_project_continue` with only `{"project_id":"workspace"}`. Use `workspace.access` for the browser launcher and `workspace.index` for the offline index. Keep the session URL private. See [host adapters](docs/PLATFORMS.md) for native, MCP and CLI options.

## Start a design project

1. Use host vision to select the subject, preserve its source and define the features, use and constraints that matter. Propose the construction and only ask for decisive missing requirements.
2. Call i2p_project_start with {"brief":"Design a reading lamp","request_id":"lamp-01"}. All new projects use the same [workspace](docs/WORKSPACE.md#open-designs). No layout or Product IR is required. Choose a modeling tool, save editable source and capture a mesh via i2p_project_continue.
3. Use i2p_observe to inspect geometry and i2p_record to bind conditional calculations to a revision. Modify the source, regenerate, compare and recalculate. A mesh alone cannot identify a load path or machining intent.
4. Use i2p_project_continue with rebuild and panel.analyze or profile.design to regenerate [production design documents](docs/WORKSPACE.md#production-design-files). Report the actual files, remaining engineering gaps and inspection requirements separately. No approval, procurement, machine operation or physical verification follows from generating drawings.

### Standalone engineering

Use i2p_discover and i2p_compute without creating a project. The same catalog is available from a trusted installed skills/image2project/scripts directory via the CLI and Python SDK.

~~~sh
node image2project.mjs tools list
node image2project.mjs tools describe engineering.shelf_beam
node image2project.mjs compute engineering.shelf_beam --input beam.json
~~~

~~~python
from image2project import engineering

beam = engineering.compute("engineering.shelf_beam", span_mm=1000, depth_mm=300,
                           thickness_mm=18, total_load_N=100, elastic_modulus_MPa=3000)
print(beam["max_deflection_mm"])
example = engineering.example("panel.analyze")
study = engineering.analyze_panel(example)
print(study["report"]["status"])
~~~

These inputs are synthetic. The 36 catalog entries comprise 17 registered calculations, eight additional mechanics, assembly and tolerance operations, eight views of the shared panel solver, profile design and two CAD jobs. The SDK exposes optional Product IR via analyze_panel. Panel estimates require an explicit request. The host owns all decisions about the relevance of the calculation and its assumptions.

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

| Task | Guide |
| --- | --- |
| Connect an agent | [Installer](docs/INSTALL.md) · [Host adapters](docs/PLATFORMS.md) · [Runtime and CAD](docs/LOCAL-RUNTIME.md) |
| Inspect a design or verify an export | [Workspace](docs/WORKSPACE.md) · [Drawings, materials and assembly](docs/WORKSPACE.md#delivery-audit) |
| Review a change | [Width change example](docs/COLLABORATIVE-REVIEW.md#reviewing-a-width-change) · [Review protocol](docs/COLLABORATIVE-REVIEW.md) · [Scoped edits](docs/COLLABORATIVE-REVIEW.md#scoped-edits) |
| Trace or extend the implementation | [Architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md) · [Source layout and releases](docs/PROJECT-STRUCTURE.md) |

[MIT License](LICENSE)

## 中文

Image2Project 帮助宿主 Agent 将参考照片中的指定主体转化为可编辑的设计，并生成生产设计资料。宿主负责选择建模工具、提出内部构造方案和对照原图复核。第一版优先深化刚性板件及组合结构，任意异形产品的完整制造资料仍是 MVP 目标。成本、采购和实际生产需要单独提出。当前开发基线为 `0.72.0-alpha.1`。设计评审、文件包核验和实物检验分别记录。

### 接入桌面宿主

Windows x64 [预览安装程序](docs/INSTALL.md#windows-x64-preview)经授权后配置专用运行环境，支持 CAD、PDF 和 DXF。完整版 ZIP 包含离线安装依赖。手动安装需要 Node 20 及以上和支持 SQLite 的 Python。Codex 要求 Python 3.11 及以上，WorkBuddy 要求 3.10 及以上。图片标注与候选复核还需要 Pillow 9.1 及以上。

请先用可信校验记录核对安装程序，获得授权后接入一个宿主。首轮图片设计验收使用 WorkBuddy 和 DeepSeek。在宿主中选择模型，按提示确认信任，必要时新建会话。

~~~sh
node Image2Project-G44.mjs --verify
node Image2Project-G44.mjs --connect workbuddy
~~~

请 Agent 打开工作区。首次调用 `i2p_project_continue` 时只传入 `{"project_id":"workspace"}`。通过 `workspace.access` 启动浏览器，或通过 `workspace.index` 打开离线索引。请勿公开会话链接。其他接入方式见[宿主适配](docs/PLATFORMS.md)。

### 从图片到交付

1. 用宿主视觉能力选择主体，保存原图来源、关键特征、用途和约束。由宿主提出构造方案，只询问直接影响方案的缺失要求。
2. 调用 `i2p_project_start` 新建设计，例如传入 `{"brief":"Design a reading lamp","request_id":"lamp-01"}`。所有项目使用[同一个工作区](docs/WORKSPACE.md#open-designs)，无需预先提供布局或 Product IR。自主选择工具建模，保存可编辑源文件，用 `i2p_project_continue` 记录网格。
3. 用 `i2p_observe` 检查几何，用 `i2p_record` 将有适用条件的计算记录关联到指定修订。修改源文件后重新生成、对比并复算。仅凭网格无法确认载荷路径或加工意图。
4. 使用 `i2p_project_continue` 的 `rebuild`，配合 `panel.analyze` 或 `profile.design` 重建[生产设计资料](docs/WORKSPACE.md#production-design-files)。分别列出实际文件、工程缺口和检验要求。生成图纸不会自动批准生产、发起采购、操作设备或完成实物验证。

### 工程计算与职责

无需创建项目即可使用 `i2p_discover` 和 `i2p_compute`。在可信安装目录中也可使用 [CLI 和 Python SDK 示例](#standalone-engineering)。36 个目录条目包括 17 项注册计算、8 项力学、装配及公差操作、8 个板件求解视图、轮廓设计和 2 项 CAD 作业。SDK 通过 `analyze_panel` 支持可选的 Product IR。板件估算须明确提出。宿主负责判断计算方法及其假设是否适用。

### 开发与提交

首版 MVP 发布前，本地和 GitHub 都只在 `main` 开发、验证并提交。同步前检查本地改动，优先快进并保留未推送的提交，禁止为对齐远端而重置本地工作。首版发布后重新评估分支策略。

请先阅读[仓库约定](AGENTS.md)、[项目结构](docs/PROJECT-STRUCTURE.md)及[版本元数据](RELEASE.json)，区分插件版本、使用方锁定版本和实际安装版本。按[构建说明](#project-organization-and-packaging)准备离线查看器，执行版本、构建、校验与安装程序检查。Windows 离线包使用 Python 3.12 运行 `python scripts/windows-bundle.py`，在 Windows x64 上加 `--verify` 验证全新安装和 CAD。四套适配包位于 `dist/`，桌面归档位于 `build/`。原生 DSH 安装使用生成的目录。发布前按[发布检查](docs/PROJECT-STRUCTURE.md#release-verification)逐项验证。
