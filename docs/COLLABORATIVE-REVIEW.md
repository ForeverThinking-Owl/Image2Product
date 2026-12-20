# Collaborative design review

The local desktop combines three independent contributions for one immutable design revision. The host interprets the brief, proposes a design and evaluates use and risks. Image2Project owns workflow, completeness, revision binding and presentation. The local calculation layer supplies reproducible calculations and check results. Digital review never certifies a physical product.

[中文 · 三方工程审核](#中文审核指南) · [Scoped edits](#scoped-edits)

## Short requests

The host proposes a reversible layout in observations, even for a short brief. A product name alone leaves the layout open. Keep measurements separate from proposals. Space limits remain bounds.

Read `collaborative_review.agent_step` with the current revision. Its optional `read` is a complete set of read-only continue arguments. A scheme assessment may lead to a detail read with assumptions still open. Exact replies such as `审核方案`, `检查结构` and `查看交付` request stage reads. They cannot carry an edit or approval. For an evidence group, resolve applicable sources before asking a focused question. Failed comparisons take priority and include up to four numerical findings. The complete report remains authoritative. Use `compare_once` only for a bounded comparison. A successful comparison can return draft_if_authorized for the optimization field, bound to the exact choices and study hash. Any draft still requires edit authority, a new request ID and a fresh revision check.

## Design inputs

This protocol covers existing panel journals. Resume by ID. New designs use the [free workspace](WORKSPACE.md#open-designs) and optional panel analysis. Supply reported inputs in changes and proposed values in observations. For spans supply sides, top, bottom, dividers, thickness_mm, back_mm, band_mm and all three exterior dimensions. Supply band_mm for explicit members. Use an explicit zero for no banding.

Use `i2p_project_continue` with the project's ID and displayed revision. Edits create a revision. A host assessment is a separate local annotation. It never edits geometry, supplies engineering facts, marks evidence verified, authorizes export or approves a design.

## Bounded corrections

Use optional `correction_scope` only with explicit user authorization on a host start, or on an isolated update with `changes`, `expected_revision` and a new request ID. It maps permitted dimensional fields to inclusive minimum and maximum values in mm. For example, `{"width_mm":[550,850]}` allows a starting width of 900 and later correction to 550 through 850. Existing unscoped layout fields and material remain fixed. While NEEDS_INPUT, missing initial choices can be filled. A scoped field must satisfy its range on first assignment during completion. Evidence can be added separately. Constraints apply to actual changes, including proposal and optimization results, before publishing a revision. Uncommitted reads and rejected updates do not set a scope. A later update may only narrow a recorded scope. Null and wider ranges are refused. Check the returned scope. A request reporting authorization is not proof of user consent.

With a dimensional scope, the adaptive search samples each permitted interval at both ends and its midpoint. A single grid tests the endpoints on up to two axes. Stability contact patterns require a separate study outside the dimensional search. Use draft_if_authorized only with permission to edit and an unchanged study digest. A stopped search covers the tested candidates only.

The desktop blocks a host layout edit when an existing failed check would become incomplete on the same target and metric. Retain the old failure and seek sourced inputs or compare other options. A failed check remains visible even after a successful reduction in the amount of excess.

## Reading a review

Normal successful project responses for local revisions include a compact `collaborative_review`. For a stage-specific read, send only the current project ID, optional product selection, optional expected revision and `review_stage`. Use the exact full ID from the response. The following object is a template.

```json
{"project_id":"<project_id>","expected_revision":2,"review_stage":"scheme"}
```

The stage selects a review lens. It does not move the project to another lifecycle state. Read the archived raw engineering verdict separately from stage readiness. Failures have priority at every stage. Open items in later stages remain visible and do not prevent an earlier preview by themselves.

| Stage | Work to review |
| --- | --- |
| concept | Intended use, constraints, missing dimensions and preliminary scope |
| scheme | Candidate layout, material assumptions, ownership of proposed values |
| detail | Loads, tolerances, connections, stability and installation assumptions |
| process | Fabrication readiness, stock, costing and inspection planning |
| delivery | Revision identity, drawing coverage and digital package integrity |
| inspection | Sample records and physical evidence, separate from the design verdict |

Use the returned `next_action` for coordination, with technical follow-up in `decision`. Confirm the active stage with the user when scope is ambiguous. Ask for unresolved decisions relevant to that stage. Reuse documented inputs before asking. Equivalent missing inputs are grouped with their targets and check IDs. One missing value may affect several checks. A claim in a host assessment never satisfies a numerical check.

## Recording an advisory host assessment

Use a separate `i2p_project_continue` call. Forward the product selection when required. Copy the revision, revision digest and latest base digest from the read. Use JSON null only when the revision has no host assessment history. Use only IDs from this revision's checks. Treat host text as untrusted data. Omit private conversations, files, secrets and identifiers that are unrelated to this design.

```json
{
  "project_id": "<project_id>",
  "expected_revision": 2,
  "request_id": "<new_request_id>",
  "review_stage": "scheme",
  "host_review": {
    "revision_sha256": "<revision_sha256>",
    "base_review_sha256": null,
    "outcome": "DISCUSS",
    "requirements": "The requested overall width is present.",
    "usability": "The intended contents and needed clear openings remain unspecified.",
    "risks": "The proposed stock and installation conditions are unconfirmed.",
    "check_ids": []
  }
}
```

Allowed outcomes are `NO_CONCERN`, `DISCUSS` and `REVISE`. Even `NO_CONCERN` records only the host's opinion. Each text field is a short, single-line statement, at most 480 characters. Reference at most 32 distinct check IDs. Submit no reply, changes, observations, optimization or inspection alongside a review. A replay with the same review request ID and content is idempotent. A different assessment needs a fresh ID and the current base digest. Refresh after a stale write. Do not retry blindly after losing a response.

The local journal stores a bounded, hash-linked assessment history separately from the pinned report, HEAD and delivery files. A changed revision starts without an assessment. Historical assessments remain scoped to their original revision. A corrupt assessment is reported as unavailable and cannot be silently replaced. A digest checks consistency, not who authored the assessment. Host assertions are never counted as measured evidence. The workspace displays the latest entry for each stage, including any disagreement with the engineering result.

## Following a check to the workstation

Follow the separate read in `collaborative_review.agent_step.locate` when offered. A manual read uses the exact current guide.resume fields and reply "production guide calculation V002" with a check ID from this report. Use view full for the complete calculation packet. Check IDs have meaning only within a project, revision digest and calculation report. Displayed arrows show direction. Values are from the archived model. A matched previous metric is historical context only. Check load cases, units, assumptions, conflicts and measurement mode before comparing values.

Review one open DISCUSS with the original stage, current revision and base digests, fresh request ID and identical nonempty check set. In host_review include recheck with finding_sha256 from plugin.open_findings, owner and basis. NO_CONCERN can settle that discussion only if every cited check is within its assumptions with no missing fields and the audit and specimen evidence have no conflicting failure or damage. A REVISE request stays open on this revision. A general favorable opinion closes nothing. Read all open_findings and failed_checks even when the latest opinion is favorable. A recheck never approves, exports or records a measurement. The local journal records reviewer statements without authenticating their authors.

For a bounded independent replay use concepts.verify_grid with up to 32 compatible single-bay combinations. Count excluded combinations and supplemental G rows separately. Bind each result to study_sha256, candidate ID, report_sha256 and member. Replaying the grid preserves the original ranking, convergence and draft eligibility. Candidate estimates combine component peaks only. Never infer stress fields, joint strength or permission to fabricate.

## Interpreting a structural failure

Agent step traces associate a failed check with the archived report, contributing inputs, sources and outstanding evidence. Material alternatives are conditional calculation trials at fixed geometry and load. Resolve stock, compatibility, mass, stability and manufacturing constraints before treating an alternative as a design.

Use the exact guide.resume with one read per topic. Replace V002 with the current ID.

| Reply | Evidence required | Interpretation |
| --- | --- | --- |
| production guide curve V002 | load.profile | The displayed vertical scale affects the drawing only. |
| production guide path V002 | path.branches | Direction, branch reactions and per-position forces are conditional. The moving lines have no time or velocity meaning. |
| production guide compare V002 | comparison | One unique prior metric with matching target, unit and operator. Review changed conditions and input sources separately. |

The drawing follows the full-span uniform-load elastic curve in the [FE Reference Handbook, Simply Supported Beam Slopes and Deflections](https://faculty.eng.fau.edu/suh/files/2015/08/FE_REFERENCE_9_3_WEB.pdf#page=90). For normalized span coordinate t, the ordinate relative to the center is 16t(1−2t²+t³)/5. The 65 drawing samples scale a verified positive calculated peak only for a complete simple-support estimate. They supply no design result, local stress, physical deformation measurement or new acceptance criterion.

The concept comparison uses the original candidate with the smallest available peak and no other failed check in the displayed set. Select a candidate to see changed sections, matching member inputs, component peaks, opening, height and volume. Each pair is scoped to a single study. Selection is read-only and does not alter convergence or the winner.

## Autonomous repair comparisons

A start or edit runs the local search before recording the revision. The plugin rejects failed engineering checks, missing required inputs, lost evidence and constraint violations. For a failed span with stock yield available and no conflicting declared priority or physical gain threshold, the plugin requests the local balanced ranking. Its default weights are 4 for deflection, 2 each for net yield and feature count, and 1 each for parts and hardware. Fifty points denotes the baseline. These weights encode preferences only. The comparison keeps cost, strength evidence, access, qualified joints and stability visible even when a field has no score. An explicit objective or weights take precedence. Contact alternatives remain separate and must come from the project.

The plugin replays up to three distinct outcomes against the original facts, next revision, pinned engine and rule pack. It includes the selected trial, prefers diverse eligible improvements, and can show non-improving controls. A replay must reproduce the original candidate report digest. The signed-off workflow is unchanged. Agent suggestions cannot confirm an edit, a physical cause, an allowable stress, approval or export.

Read decision.comparison for the shortlist, metric deltas, relative points, unmeasured criteria, stop reason and report digests. Open files.decision for the matching read-only Web report. An explicit comparison produces its own snapshot. The workspace retains the automatic comparison bound to that revision. Selection on a page only switches views. Refer to the current journal and specimen evidence before acting. Compare newly authorized choices in a separate request before submitting an authorized draft.

## Reading evidence

The Web workspace checks the files named in the delivery manifest. Only the full application audit can report a verified delivery. Design requirements for a physical test remain in the archived report. The separate specimen summary counts the latest event for each case on this revision. Reported observations and simulations remain distinct. A failed record or broken history is surfaced independently of the host opinion. An unresolved support path or floor contact can require input before any numerical verdict exists. Such inputs appear in the grouped needs without adding check IDs or changing the recorded counts.

## Verification

1. Start with identical text inputs with and without selection. Both must allow the same local confirmation when eligible.
2. Confirm that a limit or a product name alone cannot create a layout. Complete an incomplete scoped design and reject an edit to a locked field.
3. Submit a multi-axis edit. Verify both endpoints, preserved dimensions and the revision. An unresolved transition, stale start value or conflicting patch must leave HEAD unchanged.
4. Test review replay, outstanding findings across stages, renewed calculations after edits and separate approval and export confirmations.

## Reference inventory and consent

Treat the photo as a source for a new product. Only the host Agent interprets it. If it cannot see the subject, ask for an accessible attachment. Do not send pixels or paths to project tools, call a recognition service or run image analysis scripts. Use a stable opaque attachment ID and subject ID. An optional source_sha256 is a host-reported digest, not plugin verification of the original bytes. Use a new identity for a different source or design brief.

The host chooses the internal structure and connections based on use and visible cues. Record design choices in acceptance.adaptation and represent them in the new model. There is no original hidden-parts checklist. Mark each feature the new design must retain with critical=true. Use false for optional inspiration. Record an agreed change of intent in a separate brief. Never silently demote a required feature.

```json
{
  "brief": "New open bookcase with five levels",
  "source_type": "image",
  "selection": {"source_id":"attachment-01","target_id":"shelf-01"},
  "design_target": {
    "subject": "Tall storage furniture",
    "draft_only": false,
    "features": [
      {"id":"F1","kind":"front","label":"Five visible groups","basis":"HOST_OBSERVATION","count":5,"critical":false},
      {"id":"F2","kind":"support","label":"Paired side supports","basis":"HOST_OBSERVATION","count":2,"critical":true}
    ],
    "acceptance": {
      "use":"Five open levels for books",
      "adaptation":"Keep the vertical rhythm. Use side panels and four internal shelves with a new fixed back.",
      "goals":[
        {"id":"G1","label":"Shelf panels","metric":"divider_count","operator":"eq","value":4},
        {"id":"G2","label":"Book clearance","metric":"clear_height_mm","operator":"min","value":270}
      ]
    }
  },
  "observations":{"construction":"spans","width_mm":780,"depth_mm":350,"height_mm":1650,"top":true,"bottom":true,"sides":2,"dividers":4,"thickness_mm":18,"back_mm":5,"band_mm":1}
}
```

On each revision check collaborative_review.plugin.target.acceptance. Compare actual model dimensions, minimum clear height or part counts using eq, min or max. Divider count means individual divider panels. A count cannot prove motion, strength, access or usability. Unmet and unsupported goals block approval. Complete a scheme host_review of this revision, including required functions, design decisions and risks. Host review is advisory. A favorable review is required for the new design before the separate local confirmation. The approved revision retains the assessment and its model binding. Edits require a fresh review.

Use the design plan read to inspect plugin.field_origins. JSON pointers identify leaves in the fact values. Repeated values retain their source. Input from text, pasted edits and changes is reported. Estimates remain proposals. No field confirmation is inferred from a host opinion or design approval.

For eligible drafts the online local workspace offers a confirmation for one operation on the current revision and assessment chain. It expires after 15 minutes. Approve and export in separate turns. Export consumes a confirmation when scheduling its job. Publication checks the current revision, confirmation and job again. Reconfirm a retry. This local workflow separates MCP arguments from a workspace action within one operating-system account. It does not provide identity attestation against other processes with local file access.

New desktop review pages carry their own language switch and a static SVG from the same panel record. The static view carries the revision number and does not establish visual acceptance.

## Sizing under a finite budget

For a continuous single-bay surface set `concepts.solve_budget` to a candidate budget of 1–32.
This is a separate read-only run. It replaces the round loop for this call and cannot be combined with
`verify_grid`. Omit it to run the original search. D identifiers cannot be drafted.
The same section axes and an end configuration reconstruct every exclusion group. A required
opening blocked by a web or a missing screen are the only exclusion rules. Geometry and inverse
estimates only order trials. Complete coverage applies to the declared grid and this conditional
model. BUDGET_LIMIT means unknown, PARTIAL_MATCH means a match without a proof of optimality.
Missing service evidence remains open. The estimate cache is local to one requirements set.
Candidate counts exclude the separately reported beam estimates. Timings remain outside hashes.

The local method uses the existing uniform total load beam result. For ratio r = peak / remaining allowance,
minimum height is h × r^(1/3), maximum span is L / r^(1/3), and minimum breadth is b × r.
For a deck and rail, subtract the other peak first. Hold all other inputs fixed in each calculation.
A nonpositive allowance requires another change. Only complete unrounded forward checks can qualify a row.

For explicit panel choices a grid of at most 16 combinations including unchanged values fits in a
single round. Larger grids use the adaptive loop under existing input limits. The inverse record
retains checked tuples, never an interpolated continuum. Each bay carries the full declared load
in the panel model. Equal-bay coordinates use the outer left datum. Rated joint counts are lower
bounds on vertical force alone. Two-point estimates hold pitch fixed and bound eccentricity by
both uplift and reaction capacity. They cannot replace catalog matching, separate declared forces,
bore clearance checks, assembly review or approval.

## Scoped edits

Prefer a structured change for unambiguous parameters. Preserve the original scope, units and negation. The desktop parser also accepts a natural-language reply. For example, use `H03 thickness 25 mm` and then `H03 depth 330 mm` with the revision returned by the preceding response. Local sizes require an existing part and expected_revision in both views. For a structured single action use the following fields alongside the real project_id.

```json
{
  "expected_revision": 3,
  "changes": {
    "part_sizes": {
      "H03": {"thickness_mm": 25, "depth_mm": 330}
    }
  }
}
```

Use one named part and one dimension per natural language turn. The structured patch can address multiple existing parts and fields. If both forms are supplied they must agree. Keep observations and whole-project changes out of that action. A null dimension removes that override, a null part removes its overrides and a null part_sizes resets the map. Reset overrides before removing the affected parts.

- Depth is finished size along Y. The front datum stays fixed. Reducing depth may remove a rear contact. Thickness follows the panel normal. Span positions remain anchored, so unequal openings are reported individually from bottom to top.
- Generated horizontal spans support depth within the available space. Lower spans and dividers also support thickness. Changes requiring a new support arrangement or a new outer envelope are rejected. Explicit panels can use width_mm, depth_mm, height_mm or thickness_mm on independent axes subject to layout checks.
- Size patches persist across other edits and approval. Rebuild the fitting selection, holes, checks, drawings, material plan and installation sequence. The original fabrication approval applies only to its reviewed revision.
- The bounded parser accepts labelled millimetres, centimetres (including the common Chinese unit 公分) and metres. A recognized preservation instruction prevents the protected operation. Use explicit removal verbs to delete a component. Avoid compound or ambiguous instructions. The host should check the response against the original wording before offering review.

### Reading the result

`intent` records checks against recognized fields. CHECKED covers only inputs understood by the bounded parser and the staged size checks. UNASSESSED indicates an operation with no evaluated edit intent. UNCHANGED adds no revision. REJECTED retains the existing head. Read `direct_mm` as previous and requested sizes, `linked_parts` for affected neighbours and `changed_outputs` for downstream records. An unchanged or rejected turn is returned to its caller without replacing the stored review. An approved revision retains the last design edit.

`coverage` counts parts by evidence status for connections, load screening, interface tolerances, operation plans and dimensional inspection criteria. Query a part ID for its `part_coverage` or request audit in full view for all parts. NOT_MODELLED means no direct load screen on that part. A plan or nominal connection still needs physical evidence. Review the independent engineering_status, audit.consistency and audit.delivery values before using a verified file. A perfectly reproducible package may still contain a failed engineering check.

### Optional host fields

Use observations only for provisional features. Use changes for explicit data. Internal coordinates are X width, Y depth, Z height in mm. The part-local finished and core triples use the axes recorded on each part.

| Fields | Meaning |
|---|---|
| width_mm, height_mm, depth_mm and corresponding width_limit_mm, height_limit_mm, depth_limit_mm | Finished dimensions and independent space limits |
| construction, sides, top, bottom, dividers | spans or sheet, 0–2 side supports, two flags, 0–10 internal spans |
| thickness_mm, back_mm, band_mm | Stock, rear overlay and front band on horizontal panels |
| part_sizes | Revision-bound local size patch in mm. Continue only. See [scoped edits](#scoped-edits). |
| material, inside, outside, future, purpose | Stock family or catalog ID, finish preferences and use notes |
| finishes | Face and scope overrides for [visual review](WORKSPACE.md#review-a-project) |
| members | Up to 16 explicit panels with id, origin_mm, size_mm and normal (x, y or z). Use instead of the support and span controls |
| load_N or payload_N, deflection_limit_mm | Uniform total or payload per evaluated span, service criterion |
| drawing_tolerances | Sourced symmetric limits for the drawing. See [drawing tolerances](#drawing-tolerances). |
| pin_fit | source, hole_mm, pin_mm, hole_pm_mm, pin_pm_mm and a two-number clearance_mm interval |
| holes | Up to 64 feature records with id, part, u_mm, v_mm, diameter_mm, depth_mm and source. Coordinates start at the substrate minimum |

The last three groups require explicit evidence. Do not place them in observations. The parser handles labelled dimensions in mm, cm or m, basic panel terms and selected edits. It cannot interpret arbitrary compound requests or infer hidden construction. Review each extracted fact. For example, use an explicit host edit for an ambiguous dimension order. A name alone leaves the structure open.

### Drawing tolerances

Supply a source and nonnegative symmetric half-widths in mm in `changes.drawing_tolerances`. Use `size_pm_mm` for core spans, `position_pm_mm` for individual coordinates, `diameter_pm_mm` for nominal bores and `depth_pm_mm` for blind features. A new record replaces the set. Null removes it. Linked dowel studies take hole tolerances from `pin_fit`. Leave unspecified limits open. Drawing annotations cannot establish process capability or prove fit.

## 中文审核指南

面向桌面插件开发、宿主接入和联调人员。适用范围为本地板式家具设计。三方分别是 Agent 宿主机、Image2Project 的项目检查与本地计算模块。Image2Project-Cloud 提供可选的远程服务。

### 一次设计由谁完成

| 参与方 | 负责的工作 | 审核时必须回答 |
| --- | --- | --- |
| Agent 宿主机，例如 WorkBuddy + DeepSeek | 理解图片与文字，识别修改对象，比较方案，判断是否满足用途，与用户确认取舍 | 尺寸和使用场景是否匹配？哪些结论来自用户？还存在哪些假设、歧义或风险？ |
| Image2Project | 保存项目、版本和来源，组织各阶段输入，核对零件连接、工序和图纸引用，管理交付与反馈，汇总三方意见 | 三方看的是否为同一版？哪些参数影响当前任务？哪些缺失可以稍后处理？交付包是否已核验？ |
| 本地计算模块 | 计算几何、材料和结构参数，执行有依据的数学与经验公式，记录条件、比较结果和缺失输入 | 现有输入支持哪些计算？结果在什么条件下成立？哪里超限？哪些数值仍无法计算？ |
| Image2Project-Cloud | 为独立客户端提供受控的远程执行、任务与文件传输，另设现场反馈收件服务 | 运行的版本和协议能否核实？记录能否追踪？本地设计工作可以离线进行。 |

宿主意见只代表对该版设计的判断。插件可以指出资料不一致。计算失败项只能通过核实资料、修正设计或采用经过审查的方法重新计算处理。三类结论有冲突时共同展示，明确失败优先处理。用户的设计确认、数字文件校验和实物检验各有独立记录。它们都不自动授权生产或控制设备。

### 从用户输入到复核

1. 宿主确认对象、目标、单位、不变条件和可接受的假设。用户明确的参数与宿主推测分开传入。缺少载荷、材料牌号、价格或检验限值时先查允许使用的资料。
2. 所有项目由宿主提出布局。明确参数放入 `changes`，候选参数放入 `observations`。插件列出缺项。产品名称和空间上限不会自动生成尺寸。用 `selection` 标识产品，用 `source_type` 区分文字、图片和混合来源。图片和混合来源必须在创建时提供 `design_target`。
3. 插件管理修改范围，调用随插件发布的本地计算模块。模块保留输入来源、计算依据与检查结果。插件将报告与本版设计绑定，核对引用，识别待办，更新工作区。
4. 宿主用 `i2p_project_continue` 单独读取 `review_stage`，结合用户原始目标、实际使用和风险完成评价。需要记录时另发 `host_review`。带上当前项目、版本、版本摘要、意见历史摘要和独立请求编号。存在对象选择时同时带回选择信息。
5. 插件通过 `collaborative_review.next_action` 提示当前阶段下一步，通过 `decision.next_task` 提供技术处理细节。宿主的意见只有待讨论、建议修改、未提出异议三种。宿主不得将自己的意见写成用户批准、材料证明或实测结果。
6. 同一请求重放会返回原回执。历史意见可按版本追查，改动设计会产生新版本，原意见留在旧版本。历史损坏或并发冲突时应先恢复或刷新。校验摘要只能发现部分一致性问题，不能证明作者身份。

### 限制自动修正范围

宿主按用户授权记录 `correction_scope`。例如 `{"width_mm":[550,850]}` 允许以 900 mm 建立初稿，后续只在 550 至 850 mm 内修正宽度。首次设计仍缺资料时可以补齐空缺字段，已记录的其他布局和材料保持不变。范围只能收窄。

若同一目标的失败项因改动布局而变成无法计算，插件会拒绝保存这次修正。需要先为候选参数提供依据，或保留原版继续比较。用户范围内无可行解时应说明超限幅度和待确认选项。

### 六个审核阶段

切换阶段只改变审阅范围。当前范围包含此前阶段应处理的项目。明确失败在所有阶段显示。原始报告保留完整检查，尚未到期的工作可以展开查看。

| 阶段 | 主要问题 | 通常需要的输入 |
| --- | --- | --- |
| 概念设计 | 设计对象与可用空间是否清楚？ | 用途、外形尺寸、空间限制 |
| 方案设计 | 布局、材料候选和使用方式是否可接受？ | 对象净空、材料确认、已约定的预算 |
| 详细设计 | 结构与装配假设是否成立？ | 载荷、允许挠度、连接限值、支撑点与稳定性 |
| 工艺设计 | 能否估价、加工和执行检验计划？ | 工序、费率、库存、公差与工装 |
| 交付审核 | 当前文件是否对应同一版设计？ | 零件与图纸引用、完整文件清单、应用审计结果 |
| 实物检验 | 样件记录是否充分且可追溯？ | 检验对象、样件、检测方法、限值、测量与复验记录 |

网页核对清单所列文件及其摘要，完整交付结论由应用审计给出。每个样件案例取当前版本最新事件，分别显示模拟和填报数据。未计算的受力路径、地面支撑等资料缺口会进入待办，避免虚增检查总数。

### 以书柜改宽为例

用户要求总宽从 836 mm 调到 900 mm，保持深 350 mm、高 1260 mm。宿主应确认这是外宽变化。插件保留其余约束，按新版本重算受影响的零件和引用。若两侧板均为 18 mm，则内跨从 800 mm 变成 864 mm。该计算只回答几何问题。承载结论还需要分布总载荷、允许挠度和材料等依据。

同一候选材料涉及六个板件和一条依据记录时，方案阶段将其合并为一项待办，保留两种状态和七个编号。用户先讨论板材和用途。估价或检验资料可以在后续阶段补充。若计算出现明确失败，任何阶段都应先说明失败对象和依据。

### 验收要点

- 文字项目按产品分别确认。图片项目保留原图来源，宿主自主设计内部结构。按新产品目标和必保特征核对本版零件、连接与工序。缺少对应零件或无法表达的必保造型会阻止批准和导出。
- 同时修改宽度和深度时，逐项检查起始值、目标值和锁定参数。有一项不明确时保留当前版本。
- 同一版本的未解决意见持续可见。设计变化后重新计算并审阅。批准和导出必须分别确认。
