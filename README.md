# Image2Project

把**一张人工实物的照片**变成可审核的重建约束、一个三维模型，以及 Web / 打印 / 工程资料。
整个流程在 DeepSeek Harness（DSH）的会话里完成：模型自己看图、自己判断、必要时停下来问人。

这不是一个网页应用，而是一个 **DSH 插件**（`dsh-image2project`）。装好之后，你只需要跟它说话。

## 现在能做什么

| 能力 | 状态 |
|---|---|
| 环境自检（`i2p_doctor`） | ✅ 已实现 |
| 建档并归档原图（sha256 / 像素 / 格式） | ✅ 已实现 |
| 由会话模型看图并写结构化识别 | ✅ 已实现 |
| 对象准入（拒绝真人/真动物/植物/纯场景） | ✅ 已实现 |
| 用户确认主体与结构/纹理重点 | ✅ 已实现，必须留用户原话 |
| 生成可审核的约束提示词 | ✅ 已实现，字节级确定性 |
| 真实状态查询（从文件与哈希重算） | ✅ 已实现 |
| Prompt Card PNG（文字卡，确定性） | ✅ 已实现 |
| Tripo 图生 3D（余额 / 提交 / 轮询 / 下载） | ✅ 已实现，需当场批准且防重复付费 |
| 六视图渲染 / 模型锁定 / Web / 打印 / 工程 | ⏳ 依赖上两项 |

## 安装

`@powershell
dsh plugin --profile desktop add <本仓库>/packages/dsh-image2project
`@

装完在 DSH 里说「用 image2project 看看这张图」即可；或者直接给一张照片的绝对路径。

卸载：

`@powershell
dsh plugin --profile desktop remove dsh-image2project
`@

## 配置

配置写在 DSH profile 的 `cordis.patch.yml` 里（本机：`C:\Users\<你>\.dsh\profiles\desktop\cordis.patch.yml`）。
按插件 id 覆盖任意字段，**没写的字段用默认值**：

~~~~yaml
- id: image2project
  config:
    tripoDomain: com              # 中国站
    tripoModel: v3.1-20260211
~~~~

| 字段 | 默认 | 说明 |
|---|---|---|
| `runsRoot` | `<工作区>/runs`（若工作区里有 `experiments/prompt-card/runs` 则用它） | 运行产物根目录 |
| `pythonPath` | 自动探测 | 渲染卡片用的 Python；默认用 DSH 自带运行时 |
| `blenderPath` | 自动探测 | 渲染/STL 用；对应工具尚未实现，目前只用于 `i2p_doctor` 报告 |
| `threeDir` | `<工作区>/projects/lakeside-pavilion/web/node_modules/three` | Web 交付用；工具尚未实现，目前只用于自检 |
| `tripoApiKeyEnv` | `TRIPO_API_KEY` | 从哪个环境变量读 key |
| `tripoApiKey` | 空 | 直接写 key（不建议；优先环境变量或 key 文件） |
| `tripoBaseUrl` | 空 | 覆盖 API 地址（代理/自测用；设了就固定站点，不再自动探测） |
| `tripoDomain` | `ai` | `ai` = 国际站，`com` = 中国站 |
| `tripoModel` | `v3.1-20260211` | Tripo 模型版本，提交时原样传给 Tripo |

环境变量（可选）：`I2P_PYTHON` 指定 Python，`I2P_FONT` 指定卡片字体。

### Tripo Key 放在哪

按顺序取第一个非空：

1. 配置里的 `tripoApiKey`
2. 环境变量 `tripoApiKeyEnv`（默认 `TRIPO_API_KEY`）
3. `~/.dsh/i2p/tripo_api_key.txt` ← **推荐**
4. `<工作区>/experiments/prompt-card/secrets/tripo_api_key.txt`（旧实验目录，兼容用）

推荐第 3 种：不进 Git、不随工作区变化、不写进配置。文件里只放一行 key（`tsk_...`）。
`i2p_doctor` 会显示当前 key 来自哪一处（只报来源和长度，不显示 key）。

## 会话里的标准流程

`@
你：   <照片路径>
它：   i2p_create_project  → read_image（真的看图）
       i2p_save_recognition（结构化识别 + 证据状态）
       「识别到 1 个主体：…… 选结构优先还是纹理优先？」
你：   结构优先
它：   i2p_confirm（记下你的原话）→ i2p_build_prompt（950 字约束）
       i2p_prompt_card（渲染审核卡片，read_image 给你看）
       i2p_status（哪些已完成、哪些过期、下一步做什么）
`@

## 三条硬规则（写在代码里，不是写在文档里）

1. **花钱必须当场批准。** 付费生成工具在没有用户本轮明确同意时会直接拒绝。
2. **认可是用户的，不是模型的。** `i2p_confirm` 强制要求 `user_answer`（用户原话）；模型自己看图得出的结论不能写成「人工审核通过」。
3. **文件存在 ≠ 验收通过。** `i2p_status` 每次从文件内容与 sha256 重算，不读任何「已完成」标记；改了识别，下游提示词与模型自动失效。

## 目录

`@
packages/dsh-image2project/
  index.js              DSH 插件入口（Config + 工具 + skill 注册，零 npm 依赖）
  cordis.patch.yml      组合层
  src/
    paths.js            runs 目录、哈希、原子写、路径越界防护
    manifest.js         run 清单与失效规则
    image.js            PNG/JPEG/WebP 头解析（不依赖图像库）
    scope.js            对象准入规则
    prompt.js           约束提示词生成（与旧实现字节一致）
    recognition.js      识别记录契约与校验
    guard.js            全流程门禁
    tools.js            七个模型可见工具
  engine/
    card.py             Prompt Card 渲染（Pillow，标准输入输出 UTF-8 JSON）
  skill/image2project.md 给模型的作业指导
  test/                 离线测试（无网络、无付费）
`@

## 依赖

插件本身 **零 npm 依赖**，只用 Node 内置模块。运行时按能力分层：

| 能力 | 需要什么 | 本机 |
|---|---|---|
| 识别 / 提示词 / 状态 / Web 交付 | 只要 DSH | 就绪 |
| Prompt Card | DSH 自带 Python + Pillow | 就绪 |
| 六视图渲染 / STL / 工程页 | Blender 4.x–5.x | 就绪（5.2.4） |
| 工程 PDF/DXF | `pip install trimesh matplotlib`（可选） | 待装 |

`i2p_doctor` 会如实报告缺什么，缺了就降级而不是假装成功。

## 测试

`@powershell
node packages/dsh-image2project/test/tools.mjs
$env:I2P_RUNS_ROOT = "<历史 runs 目录>"; node packages/dsh-image2project/test/parity.mjs
`@

`tools.mjs` 用自带的 1×1 PNG 跑完「建档 → 识别 → 确认 → 提示词 → 状态」并验证篡改会被拦住；
`parity.mjs` 用真实历史运行做字节级回归（提示词必须与旧实现一致，除产品名外）。

## 路线图

1. ~~Prompt Card 渲染~~（已完成）
2. ~~Tripo 提交 / 轮询 / 下载~~（已完成，待一次真实提交验收）
3. 六视图渲染 + 模型锁定
4. Web / 打印 / 工程三项交付
5. 能力开关与安装器（Blender、pip 一键补齐）