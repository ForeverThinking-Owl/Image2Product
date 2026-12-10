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
