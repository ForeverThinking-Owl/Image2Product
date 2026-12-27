# Image2Product

让宿主 Agent 把参考图或文字需求拆成可编辑的零件。Image2Product 在本机用 OCCT 构造实体，在 WebGL 2 工作区显示模型、记录修改和确认版本。设计从零件声明开始，产品名只用于展示。

![本地工作区中的孔阵列装配草稿](docs/assets/workspace.png)

## 一句话安装

> 请按 https://github.com/ForeverThinking-Owl/Image2Product#agent-setup 给当前 Agent 安装 Image2Product，并验证能否建模。

需要 Node.js 24 或更新版本、源码读取权限和本机命令执行权限。使用 `main`，无需全局安装。可直接加载 [共享 Skill](skills/image2product/SKILL.md)，也可通过 MCP 接入。

## 从输入到工作区

以下三张图来自同一次本机运行。示例尺寸由宿主明确给出。截图使用 Chromium 的 WebGL 2 软件渲染，未使用用户照片。可以把下面这段交给宿主 Agent 复现。

> 做一个用于检查分层结构的装配草稿，单位为 mm。底板和面板都是 160 × 100，厚度分别为 8 和 6，圆角半径 13。面板底面在 Z=32。四角各放一个高 24 的支柱和一个高 3 的顶帽。中间放两块叠放的内件。蓝色面板上做 7 列 5 行直径 10 的通孔，首孔中心为 (32,18)，两个方向的间距都是 16。先构造、回读 STEP 并打开工作区，等我确认。

### 1. 声明零件并构造

宿主调用 `start_product` 获取项目 ID。有参考图时，通过 `ingest_multimodal_intent` 记录图片来源、可见特征和用户明确给出的约束。单张图无法确定的尺寸应保留为假设。

宿主用 `create_candidate` 传入 `parameters.parts_spec`，给零件和孔分配稳定 ID。本例面板上的阵列声明如下，四角安装孔另行声明。

```json
{"id":"Grid","rows":5,"cols":7,"origin_2d":[32,18],"pitch_x":16,"pitch_y":16,"diameter_mm":10}
```

依次执行 `construct_geometry`、`run_geometry_check` 和 `open_living_workspace`。打开返回的 `workspace_url`，保持服务进程运行。点击左侧标尺和参数按钮查看尺寸。

![工作区实测包络 160 × 100 × 41 mm，几何 PASS，工程 NOT_RUN](docs/assets/dimensions.png)

本次回读通过。外包尺寸为 **160 × 100 × 41 mm**，其中高度包含顶帽。界面上的 `R0` 表示仍是草稿。`工程 NOT_RUN` 表示尚未执行工程检查，不能据此判断承载、配合或可制造性。

### 2. 拆解、选择和修改

点击图层按钮，勾选「拆解视图」。本例共有 **12 个独立实体**，包括底板、面板、两块内件、四个支柱和四个顶帽。拆解只改变显示位置。

![零件结构面板和 12 个实体的拆解视图](docs/assets/structure.png)

在工作区选择零件或孔，输入修改请求。回到原 Agent 对话，让宿主用 `get_product_state` 读取选区和请求。工作区只记录消息。宿主需要核对当前零件、特征、草稿序号和摘要，再执行 `update_parameter` 或 `assign_material`。旧窗口必须刷新后重新确认。

若有多个候选，可从标题菜单先预览，再选择要继续编辑的候选。描述性接口放在 `interfaces`。需要检查的连接放在 `connections`，分别查看声明数、实检数和失败原因。

### 3. 确认版本并交付

在「导出」中选择「预览并确认提交草稿」，核对后由用户确认或拒绝。确认后才有正式版本。切换到 R1 或 R2 可下载对应的 STEP 和 GLB。安装可选组件后还可导出 PDF，交付清单包含版本摘要、BOM 和文件摘要。

新版默认写入 `~/Image2Product/Projects-v2`。自定义 `I2P_RUNS_ROOT` 须为独立绝对路径。首次使用空目录，之后按标记重开。旧项目原地保留，不会导入或改写。

## English

Image2Product runs locally inside an agent workflow. The host interprets references and supplies explicit part geometry, constraints and joints. Inspect the assembled draft, check dimensions, then use the exploded view to select parts. Only a user decision in the workspace creates a revision. The screenshots show a 12-solid draft with a 160 × 100 × 41 mm envelope. STEP readback passed. Engineering checks were still pending.

> Please install Image2Product for this agent using https://github.com/ForeverThinking-Owl/Image2Product#agent-setup and verify local modeling.

## Agent setup

Use a dedicated checkout of `main` and Node.js 24+. Check existing work before updating. Read [SKILL.md](skills/image2product/SKILL.md) from its real location, including when linked. Run these commands from the root.

```sh
node src/cli.mjs version
node src/cli.mjs diagnose
npm ci --omit=optional --ignore-scripts --no-audit --no-fund
node src/cli.mjs diagnose --verify
node src/cli.mjs tools
```

The core dependency is `replicad-opencascadejs`. For PDF and PNG projection, use `npm ci --include=optional --ignore-scripts --no-audit --no-fund` in the dedicated checkout. CLI JSON, optional MCP, Pi and DSH share the same registry. Pass one UTF-8 JSON object on stdin to `node src/cli.mjs call TOOL`. MCP clients run `node src/cli.mjs mcp`. Use `node src/cli.mjs link-skill <authorized-skills-directory>` where supported. `unlink-skill` only removes a link to this checkout. Preserve unrelated host configuration. Verify discovery in a fresh host session before reporting integration.

## Execution checklist

| 运行环境 | 执行命令 | 验证内容 |
| --- | --- | --- |
| 源码 | `node src/cli.mjs version`、`node src/cli.mjs diagnose` | 版本、入口、依赖状态 |
| 仅核心 | `node tests/check-agent.mjs --minimal` | CLI、MCP、编辑和确认、STEP 回读、可选依赖缺失提示 |
| 核心或完整 | `npm test` | 通用声明、孔阵列、撤销、尺寸上限、连接正反例 |
| 完整 | `npm run check:solids`、`npm run check:manufacturing` | 实体、接触、运动、工艺和证据失效 |
| 完整 | `npm run test:release` | 草稿冲突、历史版本、换材、BOM、下载摘要 |
| 完整 | `npm run check:pdf` | 正式导出路径、独立 PDF 解析和逐页渲染、篡改拒绝 |

自动化回归仅在隔离项目中模拟确认。实物照片的用户选择、真实宿主重开和制造验证需单独记录。更多输入示例见 [Skill](skills/image2product/SKILL.md#structured-inputs)。

## What to commit

Commit source, tests, required resources and reviewed documentation together. Only the three anonymous workspace screenshots above are included. Keep project stores, customer references, local settings, exports and verification logs outside Git. Follow [AGENTS.md](AGENTS.md) for review and delivery.
