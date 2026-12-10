# Image2Project

把**一张人工实物的照片**变成可审核的重建约束、一张纯文字 Prompt Card，以及一个 Tripo 三维模型。
整个流程在 DeepSeek Harness（DSH）的会话里完成：模型自己看图、自己判断、必要处停下来问人。

这不是网页应用，而是一个 **DSH 插件**（`dsh-image2project`）。装好之后只需要跟它说话。

## 状态：已经能做什么

| 能力 | 状态 |
|---|---|
| 环境自检（`i2p_doctor`） | ✅ |
| 建档并归档原图（sha256 / 像素 / 真实格式） | ✅ |
| 会话模型看图并写结构化识别 | ✅ |
| 对象准入（拒绝真人、真动物、植物、纯场景） | ✅ |
| 用户确认主体 + 结构/纹理重点（必须留原话） | ✅ |
| 约束提示词（确定性，同输入同 sha256） | ✅ |
| Prompt Card PNG（文字卡，确定性） | ✅ |
| Tripo 余额 / 提交 / 轮询 / 下载 | ✅ 需当场批准；默认只提交用户选中的主体 |
| 兜底建模（无 Tripo 时的轮廓浮雕） | ✅ 水密、可打印，明确标注不是等价物 |
| 部件模型（椭球拼装） | ❌ 已下线：外观输给 Tripo，展平也缝不出来 |
| 网格式纸样展平（DXF/SVG） | ❌ 已下线：网格展开 ≠ 版师认的纸样 |
| 模板式纸样（裁片 / 缝份 / 对位 / 1:1 分页 PDF） | ✅ 两条工具：列模板、出纸样+工序单 |
| 纸样的真布验证 | ❌ 一版都没缝过，按"可修改初版"交付 |
| 六视图渲染 + 带标注拼版图（Blender） | ✅ |
| 模型锁定（绑定用户验收原话） | ✅ |
| Web 交付（单文件 HTML：7 视角 / 自动旋转 / 材质列表 / 坐标轴） | ✅ 双击即开 |
| 打印交付（STL + 水密/网格报告） | ✅ 只问一个尺寸，其余按比例算 |
| 工程视图（A3 PNG + PDF，带标注） | ✅ 复用同一个尺寸 |

## 安装

从 npm（发布后）：

```sh
dsh plugin --profile <profile> add dsh-image2project
```

从本仓库的本地路径（开发时）：

```sh
dsh plugin --profile <profile> add ./packages/dsh-image2project
```

装完在一个工作区里开会话，说「用 image2project 处理 /绝对路径/照片.jpg」即可。
插件会注册一个 skill（`image2project`）和十个 `i2p_*` 工具，模型知道该按什么顺序做。

## 第一次使用

1. `i2p_doctor` —— 报告这台机器能做什么、缺什么、怎么补。
2. 给它一个 Tripo API Key（见下方「配置」）。
3. 直接对话。除此之外不需要任何准备：识别与提示词都在本地完成。

## 会话里的标准流程

```
你：   /path/photo.jpg
它：   i2p_create_project  → read_image（真的看图）
       i2p_save_recognition（结构化识别 + 证据状态 + 未知项）
       「识别到 1 个主体：…… 选结构优先还是纹理优先？」
你：   结构优先
它：   i2p_confirm（记下你的原话）→ i2p_build_prompt（约束文本）
       i2p_prompt_card（渲染审核卡片，read_image 给你看）
你：   可以，提交吧（打 15 厘米高）
它：   i2p_set_size（记下这一个数）→ i2p_tripo_submit
它：   i2p_tripo_balance → 说明输入与预估 → i2p_tripo_submit（带你的原话）
       i2p_tripo_status（轮询、下载、记花费）→ i2p_status
```

## 配置

配置写在 DSH profile 的 `cordis.patch.yml` 里。按插件 id 覆盖，**没写的字段用默认值**：

```yaml
- id: image2project
  config:
    tripoDomain: com          # 切到中国站
    runsRoot: /data/i2p-runs  # 默认是 <工作区>/i2p-runs
```

| 字段 | 默认 | 说明 |
|---|---|---|
| `runsRoot` | `<工作区>/i2p-runs` | 运行产物根目录 |
| `pythonPath` | 自动探测 | 渲染 Prompt Card 用的 Python 3 |
| `blenderPath` | 自动探测 | 六视图渲染用的 Blender 4.x/5.x |
| `tripoApiKeyEnv` | `TRIPO_API_KEY` | 从哪个环境变量读 key |
| `tripoApiKey` | 空 | 直接写 key（不如另外两种安全） |
| `tripoBaseUrl` | 空 | 覆盖 API 地址（代理/自测），设了就固定站点 |
| `tripoDomain` | `ai` | `ai` = openapi.tripo3d.ai，`com` = openapi.tripo3d.com |
| `tripoModel` | `v3.1-20260211` | 原样传给 Tripo |

环境变量：`I2P_PYTHON`（解释器）、`I2P_FONT`（卡片字体）。

### Tripo Key 放在哪

按顺序取第一个非空：

1. 配置里的 `tripoApiKey`
2. 环境变量 `tripoApiKeyEnv`（默认 `TRIPO_API_KEY`）
3. `~/.dsh/i2p/tripo_api_key.txt` ← **推荐**：不进 Git、不随工作区变化、不写进配置

文件里只放一行 key。`i2p_doctor` 会显示当前 key 来自哪一处，只报来源与长度，不显示内容。

## 三条硬规则（写在代码里）

1. **花钱必须当场批准。** `i2p_tripo_submit` 在任何网络请求之前就拒绝没有
   `approval.confirmed` + `approval.user_answer`（用户原话）的调用。
2. **认可是用户的，不是模型的。** `i2p_confirm` 同样要求原话；模型自己看图得出的结论
   不能写成「人工审核通过」。
3. **文件存在 ≠ 验收通过。** `i2p_status` 每次都从文件与 sha256 重算，不读「已完成」标记；
   下载下来的模型在锁定之前只是**候选**。

另外：同一 run 已有活动任务时再次提交会被拒绝；提交结果不明时记为 unknown，绝不自动重试。

## 目录

```
packages/dsh-image2project/
  index.js               插件入口（Config + 工具 + skill 注册，零 npm 依赖）
  cordis.patch.yml       组合层
  src/
    paths.js             runs 目录、哈希、原子写、路径越界防护
    manifest.js          run 清单与失效规则
    image.js             PNG/JPEG/WebP 头解析（不依赖图像库）
    scope.js             对象准入规则
    prompt.js            约束提示词生成（确定性）
    recognition.js       识别记录契约与字段级校验
    guard.js             全流程门禁
    card.js              Prompt Card 规格与路径
    engine.js            Python 子进程桥（stdin/stdout 各一个 JSON）
    tripo.js             Tripo v3 客户端（上传/建任务/轮询/下载）
    blender.js           Blender 桥（查找、headless 运行、读 I2P_RESULT）
    web.js               单文件交付页（把 three.js 与模型内联成 blob 模块）
    parts.js             部件计划契约与校验（工具已下线，代码暂留）
    tools.js             二十个模型可见工具
  assets/three/          three.js v0.187.0（MIT，原样收录）
  engine/
    card.py              Prompt Card 渲染（Pillow）
    render_views.py      六视图渲染（Blender Workbench）
    export_stl.py        STL 导出 + 网格体检（Blender）
    drawing.py           A3 工程图纸（Pillow，PNG + PDF）
    sheet.py             拼版图合成（Pillow）
  skill/image2project.md 给模型的作业指导
  test/                  离线测试（mock Tripo，不联网、不花钱）
```

## 依赖

插件本身 **零 npm 依赖**，只用 Node 内置模块；也不声明 peerDependencies，避免宿主版本冲突。

| 能力 | 需要什么 |
|---|---|
| 识别 / 提示词 / 状态 | 只要 DSH |
| Prompt Card | Python 3 + Pillow（缺失时仅这一项不可用） |
| 六视图 / STL | Blender 4.x/5.x（缺了会明确拒绝，不会跳过） |
| 工程图纸 | Python 3 + Pillow |
| Tripo 生成 | Tripo 账号与积分 |

## 测试

```sh
node packages/dsh-image2project/test/smoke.mjs   # 入口与工具面
node packages/dsh-image2project/test/tools.mjs   # 建档→识别→确认→提示词→卡片→状态
node packages/dsh-image2project/test/tripo.mjs   # 余额/提交/轮询/下载，跑本地 mock
node packages/dsh-image2project/test/parity.mjs  # 提示词与历史记录字节级回归（需 I2P_RUNS_ROOT）
```

## 路线图

1. ~~Prompt Card~~（完成）
2. ~~Tripo 提交 / 轮询 / 下载~~（完成，待一次真实提交验收）
3. ~~六视图渲染 + 模型锁定~~（完成）
4. ~~Web / 打印 / 工程三项交付~~（完成）
5. 能力开关与安装器（Blender、pip 一键补齐）

## 许可

MIT，见 [packages/dsh-image2project/LICENSE](packages/dsh-image2project/LICENSE)。
