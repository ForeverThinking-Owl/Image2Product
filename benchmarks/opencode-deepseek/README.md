# Image2Product External Agent Benchmark — OpenCode + DeepSeek

[English](#english) | [简体中文](#简体中文)

---

<a id="english"></a>
## English

First low-cost multi-agent external benchmark environment for **Image2Product**, using **OpenCode** as the external Agent Host, **DeepSeek Flash (`deepseek/deepseek-flash`)** as the default model, **DeepSeek Pro (`deepseek/deepseek-v4-pro`)** as an optional hard-task upgrade model, and **Image2Product MCP Server (`packages/ai-native/mcp-server.mjs`)** as the product capability interface.

> **Scope & Safety Boundaries**
> - Zero modifications to existing Image2Product core product code (`skills/`, `packages/ai-native/`, `platforms/`).
> - Uses dedicated isolated test databases (`I2P_HOME` / `I2P_RUNS_ROOT` under gitignored `test-results/` or a custom `--state-dir`). Hard path guards refuse any overlap with formal `~/Image2Product` or `D:\Image2Product` storage.
> - **Agent count is never treated as success.** Controlled A/B/C comparison evaluates verified geometry quality, DFM correctness, delivery verification, failure rate, latency, human interventions, and token cost per verified success.

### 1. Directory Layout

```text
benchmarks/opencode-deepseek/
├── README.md                      # This reproducible setup & benchmark guide
├── .env.example                   # Environment variable template (never commit real keys)
├── config/
│   ├── experiments.json           # Arm A / B / C definitions & anti-gaming guardrails
│   ├── pricing.json               # DeepSeek Flash & Pro token rates (off-peak / peak, cache-aware)
│   └── tasks.json                 # 5-task suite covering all 10 required capabilities
├── agents/
│   ├── single-agent.md            # Arm A baseline (single DeepSeek Flash agent)
│   ├── coordinator.md             # Arm B/C primary agent (dynamic routing & human gates)
│   ├── product.md                 # Product understanding, 6-state intent, candidates, CMF
│   ├── geometry.md                # OCCT WASM solid construction & parametric updates
│   ├── manufacturing.md           # DFM specs, defect diagnosis & mitigation
│   └── verification.md            # Independent verification, revision audit & PDF/STEP check
└── scripts/
    ├── setup-env.mjs              # Creates isolated test DB & Arm A/B/C OpenCode configs
    ├── verify-acceptance.mjs      # Offline 10-point external MCP acceptance suite ($0 API cost)
    ├── run-benchmark.mjs          # Live OpenCode + DeepSeek A/B/C runner & independent DB auditor
    ├── compare-results.mjs        # Aggregates A/B/C runs into Markdown + JSON comparison tables
    └── lib/                       # External stdio MCP client, config builder, metrics/auditor
```

### 2. Prerequisites & Installation

1. **Node.js `>= 24`** (verified with Node `v26.15.1`) and existing repository `node_modules` installed (`npm ci` if needed).
2. **OpenCode CLI** (required only for live LLM benchmark runs; NOT required for `verify-acceptance.mjs` or `--dry-run`):
   - Install OpenCode following official instructions at `https://opencode.ai/docs` (e.g., `npm install -g opencode-ai` or official platform installer).
   - Verify: `opencode --version`
3. **DeepSeek API Key** (required only for live runs):
   - Either export `DEEPSEEK_API_KEY` in your shell, OR pass a local key file via `--api-key-file` (e.g. `C:\Users\<you>\Desktop\deepseek-apikey.txt`) so secrets never enter Git or shell history.
   - Verified official model IDs on DeepSeek API: `deepseek-flash` (default) and `deepseek-v4-pro` (optional hard-task upgrade).

### 3. Step-by-Step Verification & Benchmark Commands

#### Step 1 — Run the Offline 10-Point External Acceptance Suite (`$0` API cost)

Verifies all 10 requirements against real external stdio MCP server processes and an isolated temp test database (and proves formal `I2P_HOME` is untouched):

```powershell
node benchmarks/opencode-deepseek/scripts/verify-acceptance.mjs
```

Verified checks:
1. Isolated test DB safety guard + formal `I2P_HOME` untouched proof.
2. Independent stdio JSON-RPC 2.0 MCP connection (`initialize`, `ping`).
3. Tool auto-discovery (17 MCP tools, 36 local engineering methods, 7 product families, 7 manufacturing processes, 8/8 OCCT manufacturing APIs).
4. Dynamic agent invocation (simple task uses only `coordinator` + `geometry`, skipping unused specialists).
5. Shared Product State across 5 distinct external MCP process PIDs (matching `state_digest`).
6. Multi-agent task handoff (`coordinator -> product -> geometry -> manufacturing -> verification`).
7. Real OCCT WASM geometry execution (`construct_geometry`, `step_solids`, `step_sha256`, `glb_sha256`).
8. Manufacturing DFM positive + negative defect detection, before/after mitigation verification, and selective evidence invalidation (`only_stale: true`).
9. Revision governance (two-phase `propose_revision`, rejection of AI self-approval `HUMAN_APPROVAL_REQUIRED`, human-approved R1 -> R2 evolution).
10. PDF (4-page audited) + STEP (`ISO-10303-21`) delivery + Parallel task isolation (2 concurrent products) + Cold-start recovery after terminating all MCP processes.

#### Step 2 — Generate Isolated OpenCode Configs & Probe Readiness

```powershell
# Offline setup + MCP handshake probe
node benchmarks/opencode-deepseek/scripts/setup-env.mjs

# Optional: also verify DeepSeek API /v1/models (free metadata check, never logs key)
node benchmarks/opencode-deepseek/scripts/setup-env.mjs --probe-deepseek --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"
```

- Generates isolated runtime directories under `test-results/opencode-deepseek/env/` (`arm-A/`, `arm-B/`, `arm-C/`) with `opencode.json`, `.opencode/agents/*.md`, and separate `db-arm-A`, `db-arm-B`, `db-arm-C` test databases.
- Use `--schema v1` if running legacy OpenCode 1.x (`provider` / `mcp.<name>` / `agent`); default is `--schema v2` (`providers` / `mcp.servers` / `agents`).

#### Step 3 — Dry-Run the A / B / C Controlled Experiment Matrix

```powershell
node benchmarks/opencode-deepseek/scripts/run-benchmark.mjs --dry-run --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"
```

#### Step 4 — Execute Live Controlled Experiments (Arm A vs Arm B vs Arm C)

Once `opencode` is installed and `DEEPSEEK_API_KEY` (or `--api-key-file`) is provided:

```powershell
# Run a single fast validation task across all 3 arms
node benchmarks/opencode-deepseek/scripts/run-benchmark.mjs --arm all --task T1_quick_capability_and_geometry --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"

# Run the full 5-task suite across Arms A, B, and C
node benchmarks/opencode-deepseek/scripts/run-benchmark.mjs --arm all --task all --pricing-tier off_peak --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"
```

Interactive OpenCode TUI test against any generated arm (e.g., Arm B):

```powershell
$env:DEEPSEEK_API_KEY = (Get-Content "$env:USERPROFILE\Desktop\deepseek-apikey.txt" -Raw).Trim()
$env:OPENCODE_CONFIG = "$PWD\test-results\opencode-deepseek\env\arm-B\opencode.json"
$env:OPENCODE_CONFIG_DIR = "$PWD\test-results\opencode-deepseek\env\arm-B\.opencode"
opencode
```

#### Step 5 — Compare Results Across Runs

```powershell
node benchmarks/opencode-deepseek/scripts/compare-results.mjs test-results/opencode-deepseek/run-*/runs.json --out test-results/opencode-deepseek/comparison.md --out-json test-results/opencode-deepseek/comparison.json
```

### 4. Controlled Experiment Matrix

| Arm | Model Policy | Topology | Escalation |
|---|---|---|---|
| **A** | `deepseek/deepseek-flash` | Single primary agent (`i2p-single`) | None |
| **B** | `deepseek/deepseek-flash` for all 5 agents | `coordinator` + dynamic `product`, `geometry`, `manufacturing`, `verification` | None |
| **C** | `deepseek/deepseek-flash` default | Same dynamic 5-agent topology | Optional `deepseek/deepseek-v4-pro` strictly for hard tasks (`geometry-pro`, `manufacturing-pro`, `verification-pro`) or after >=2 failures |

Every run records: **Token cost (USD, cache-aware Flash/Pro split)**, **completion time**, **tool call count (total/MCP/subagent)**, **tool failure rate**, **independently audited geometry quality (0–100)**, **independently audited DFM correctness (0–100)**, and **human intervention count**.

---

<a id="简体中文"></a>
## 简体中文

本目录是 **Image2Product** 的第一套低成本多 Agent 外部测试环境：以 **OpenCode** 作为外部 Agent Host，**DeepSeek Flash（`deepseek/deepseek-flash`）** 作为默认模型，**DeepSeek Pro（`deepseek/deepseek-v4-pro`）** 作为困难任务可选升级模型，通过 **Image2Product MCP Server（`packages/ai-native/mcp-server.mjs`）** 独立连接产品能力。

> **范围与安全边界**
> - 不修改现有 Image2Product 核心产品代码（`skills/`、`packages/ai-native/`、`platforms/` 均保持原样）。
> - 使用完全独立的测试数据库（`I2P_HOME` / `I2P_RUNS_ROOT` 默认生成在已 gitignore 的 `test-results/` 目录下，或通过 `--state-dir` 指定），代码级强校验禁止触碰正式 `~/Image2Product` 或 `D:\Image2Product` 数据。
> - **不得将多个 Agent 的数量本身视为成功**：对照评估仅以独立审计后的几何质量、DFM 正确性、交付校验、失败率、耗时、人工介入次数与单位成功 Token 成本为准；若多 Agent 增加成本但未带来可验证质量提升，脚本会自动输出反刷指标告警。

### 1. 环境准备与安装

1. **Node.js `>= 24`**（本机已验证 `v26.15.1`）且仓库依赖已就绪。
2. **安装 OpenCode CLI**（仅运行真实 LLM 对照实验时需要；离线 10 项验收与 `--dry-run` 不依赖它）：
   - 按官方文档 `https://opencode.ai/docs` 安装（如 `npm install -g opencode-ai` 或官方安装包）。
   - 验证：`opencode --version`
3. **准备 DeepSeek API Key**（仅真实运行需要）：
   - 可设置环境变量 `DEEPSEEK_API_KEY`，或直接通过 `--api-key-file` 指定本地密钥文件（例如 `"$env:USERPROFILE\Desktop\deepseek-apikey.txt"`），脚本仅在内存中读取，绝不写入仓库或打印到日志。
   - 已通过真实 DeepSeek API `/v1/models` 核验可用模型 ID：`deepseek-flash`（默认）与 `deepseek-v4-pro`（可选升级）。

### 2. 可复现验收与测试步骤

#### 步骤 1：运行 10 项离线外部验收脚本（零 API 费用）

启动多个独立 stdio MCP 子进程与独立临时测试数据库，端到端验收 MCP 独立连接、17 工具自动发现、动态按需调用、Product State 共享、5 角色任务交接、并行任务隔离、OCCT 几何执行、DFM 正反例与选择性失效、Revision 权限门禁（含拒绝 AI 自批）、PDF+STEP 交付、冷启动恢复及正式数据零触碰：

```powershell
node benchmarks/opencode-deepseek/scripts/verify-acceptance.mjs
```

#### 步骤 2：初始化独立测试库并生成 A / B / C 三组 OpenCode 配置

```powershell
# 生成隔离配置并执行真实 MCP 握手探活
node benchmarks/opencode-deepseek/scripts/setup-env.mjs

# 可选：同时执行免费的 DeepSeek /v1/models 连通性与模型核验（不输出密钥）
node benchmarks/opencode-deepseek/scripts/setup-env.mjs --probe-deepseek --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"
```

- 默认生成 OpenCode V2 Schema（`providers` / `mcp.servers` / `agents` / `permissions` + `.opencode/agents/*.md`）；如使用旧版 OpenCode 1.x，可加 `--schema v1`。
- A、B、C 三组配置各自绑定独立子库 `db-arm-A` / `db-arm-B` / `db-arm-C`，互不污染。

#### 步骤 3：Dry-Run 校验对照实验矩阵

```powershell
node benchmarks/opencode-deepseek/scripts/run-benchmark.mjs --dry-run --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"
```

#### 步骤 4：运行 A / B / C 真实对照实验

安装好 `opencode` 后即可一键运行：

```powershell
# 先跑单个快速任务（验证动态调用与基础几何）
node benchmarks/opencode-deepseek/scripts/run-benchmark.mjs --arm all --task T1_quick_capability_and_geometry --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"

# 运行完整 5 任务对照实验（A: Flash 单 Agent / B: Flash 多 Agent / C: Flash 多 Agent + 困难任务升级 Pro）
node benchmarks/opencode-deepseek/scripts/run-benchmark.mjs --arm all --task all --pricing-tier off_peak --api-key-file "$env:USERPROFILE\Desktop\deepseek-apikey.txt"
```

#### 步骤 5：生成对照实验汇总报告

```powershell
node benchmarks/opencode-deepseek/scripts/compare-results.mjs test-results/opencode-deepseek/run-*/runs.json --out test-results/opencode-deepseek/comparison.md --out-json test-results/opencode-deepseek/comparison.json
```

报告统一记录 7 项核心指标：**Token 成本（按缓存命中/未命中与 Flash/Pro 分账）**、**完成时间**、**工具调用次数**、**失败率**、**独立审计几何质量分**、**独立审计 DFM 正确性分**、**人工介入次数**。
