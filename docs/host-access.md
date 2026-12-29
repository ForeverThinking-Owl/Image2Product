# 任意宿主接入 · Connect any host

## 先检查当前会话 · Start with the current session

在宿主中查找 **妙造 · Imagine2Product**。插件和 Skill 标识为 `imagine2product`，MCP 服务名为 `imagine2product-ai-native`。优先验证现有连接，避免重复安装。旧版用户请参阅[升级说明](../README.md#upgrade)。

Look for **Imagine2Product** in your host. The plugin and Skill use the ID `imagine2product`. The MCP server identifies itself as `imagine2product-ai-native`. Verify existing connections before installing another copy. See the [upgrade notes](../README.md#upgrade) for earlier installations.

不需要预先登记宿主名称。分发渠道决定下载位置和包格式。能否建模、看图、预览和主动处理请求取决于已授权的连接与当前会话。

No client name registration is required. A distribution channel determines where to get a bundle and how it is packaged. Each active connection determines what the session can do.

| 当前能力 / Available capability | 接入方法 / How to connect |
| --- | --- |
| 已有工具 / Existing tools | 先读真实 schema，用空对象调用 `inspect_product_capabilities`。直接使用已授权连接。 / Discover the schema and call `inspect_product_capabilities` with `{}` on the trusted connection. |
| stdio MCP | 运行 `node src/cli.mjs mcp-config` 或包内 `node scripts/i2p.mjs mcp-config`，把返回的 command 和 args 按客户端文档填入。 / Use the printed command and argument array in your client. This prints a local descriptor, leaves settings untouched and starts no process. |
| 本地命令 / Local commands | 从可信源码目录运行 `node src/cli.mjs tools` 和 `node src/cli.mjs call TOOL`，参数通过标准输入传入。 / Use a verified checkout and pass a UTF-8 JSON object on stdin. |
| 目录式 Skill / Skill folder | 解压完整通用包，保留 imagine2product 目录和全部文件，按 SKILL.md 安装。 / Keep the entire folder intact. A loose Markdown file cannot supply a missing runtime. |
| 仅有文字对话 / Text only | 可以澄清意图和尺寸。没有执行环境或授权工具时不能声称建模成功。 / Gather requirements. Report the missing execution capability before claiming any CAD result. |

## 通用包 · Portable bundle

从可信检出目录运行以下命令。输出目录放在仓库外。已取得通用包的用户可直接跳到安装。

Build from a trusted checkout into a new external directory. Skip this step if the complete portable archive is already available.

```sh
npm run build:portable -- ../portable-output
```

解压后在 imagine2product 目录操作。执行端需要 Node.js 24+ 和 npm。首次安装先获得授权并取得锁定依赖，之后可以离线复用。在正确的执行环境配置 MCP，避免把本机的绝对路径复制给另一台机器。

From the extracted imagine2product directory, use Node.js 24+ and npm on the runner. Authorize initial dependency setup before installing. Offline reuse requires an intact local cache. Generate the descriptor on the machine that will run the process.

```sh
node scripts/i2p.mjs version
node scripts/i2p.mjs diagnose
node scripts/i2p.mjs install core --allow-install
node scripts/i2p.mjs diagnose --verify
node scripts/i2p.mjs mcp-config
```

按需安装 full 才能使用可选 PDF 组件。仅在宿主允许时创建连接，避免重复注册。使用完全相同的工具和作用域校验。工作区进程需持续存活，且浏览器须能访问它的本地地址。不要公开工作区端口。

Use full for optional PDF components. Create a connection only with permission and avoid duplicate registrations. Keep the same tool and scope checks. Keep the workspace process running and check browser reachability. Never expose a loopback workspace publicly.

## 验收边界 · Verification boundary

工具发现、建模回读、工作区无刷新回显、主动接单分别验收。仅提供工具的宿主仍需要下一次调用。自动接单必须另有受信的输入通道或调度能力。扩展适配器只改变通信方式，用户保留确认设计的权利。

Verify discovery, geometry readback, live UI updates and active dispatch separately. Tools-only sessions wait for their next call. Automatic dispatch requires an authorized input channel or scheduler. Adapters change transport only. The user retains control of design confirmation.

市场包的三系统测试只验证包和运行时。通用包另有未登记客户端的独立测试，不代表每个真实宿主都已通过验收。

Market tests check archive and runtime behavior on each operating system. A separate portable test uses an unregistered MCP client. Real hosts require independent evidence.

## 自定义接单通道 · Custom session input

有主动输入能力的宿主可以在本地代码中传入已授权的会话连接。下面的接口供已有连接的适配器使用。普通 CLI 和 MCP 默认只提供工具。用户在工作区提交的新请求会先持久化，再触发回调。请在真实会话中核对接单、权限和回显。宿主未提供主动接口时，保持手动续接或由用户启用受支持的定时任务。

An authenticated host integration can attach a dedicated input channel to a local session. CLI and MCP alone remain tools-only. The callback runs after a new workspace submission has been persisted. Confirm receipt, permissions and UI updates on the actual session. Keep manual continuation or an explicitly configured scheduler when the host lacks an input channel.

```js
import {attachHost} from './integrations/host.mjs'

// Values and peer objects come from the trusted backend. Never accept a principal from a tool argument.
const bridge = await attachHost({
  env, policy: {
    projectId, bindingId, epoch, userId, deviceId, sessionId,
    mode: 'session', destination, cost, allowEdits: false,
    current: identity => registry.isCurrent(identity, connection),
    authenticate: (peer, identity) => registry.matches(peer, identity, connection)
  },
  transport: {kind: 'callback', connected: {
    submit: (ref, signal) => connection.submitReference(ref, {signal})
  }},
  register: ({sessionId, connect}) => registry.onAuthenticatedPeer(sessionId, connect)
})
const {workspace_url} = await bridge.open()
// When the connection ends, await bridge.close().
```

Each registry method in this example belongs to the host. Registration returns a disposer. Invoke the supplied factory on the trusted side for each authenticated peer after registration. Register only the resulting list and call methods for that peer and close it at disconnect. Do not provide the ordinary tool server, arbitrary file access or network credentials to this executor. The registry must check the live account, device, session, project and positive epoch synchronously. Use random lowercase hex binding IDs of 32 characters. Change the epoch and the transport key when changing a recipient or permission. Keep credentials and identifiers out of the display labels.

打开项目标题菜单，检查连接方式、接收方、范围和费用说明，点击“授权并绑定”。只想提问时可以点选零件，再在标题菜单中切换到选区咨询。无选区时默认整件咨询。未配对或暂停时，新请求可手动续接。原来未发送的消息不会自动补发。使用同一菜单暂停、恢复、解绑，或者核对未完成请求。取消只能阻止尚未写入的操作。已改变的草稿请按操作记录撤销，正式版本仍由本人确认。

Open the title menu to review the destination, scope and cost before connecting. Switch to read-only questions for selected parts, or clear selection for whole-design questions. Pause, resume, disconnect or inspect pending work here. Manual requests stay manual. Cancellation cannot undo completed writes. Use the operation history for undo. Formal revisions still require a user decision.

Only a reference goes out after persistence. On the private channel resolve it within five minutes, then use workspace_receipt to claim and renew with PROCESSING before 120 seconds. An edit needs the exact request ID, owner, generation, project, candidate, revision and draft stamps, and the frozen targets. Submit a plain answer to a consultation. An ACK never establishes completion. If delivery is uncertain, check the existing request and its write proof. An expired reservation may be blocked, and an interrupted send marked unknown. Never silently resend or infer a decision. A screen acknowledgement indicates a workspace snapshot was applied, without implying that a person read or accepted it.

The lower-level pre-paired callback without a mode is for trusted inline code only. Its access follows the callback's asynchronous context. Use the managed connection above for external recipients. See [transport setup](../integrations/README.md).

## 独立配对与撤销授权 · Pair and disconnect

源码入口为 `node src/cli.mjs`，安装包入口为技能目录内的 `node scripts/i2p.mjs`。运行 `host doctor` 查看可用协议，用 `host status PROJECT` 读取持久绑定。安装成功不能证明接收方在线。仅允许可信父进程建立私有管道。用户在工作区核对接收方、会话、范围和费用后绑定，通过标题菜单暂停、恢复或解绑。主机退出前先解绑，关闭管道释放资源。异常退出后在同设备同用户的新连接中核对旧绑定，解除后重新配对。先核对结果不明的请求，避免重复计费。

The trusted launcher starts the installed entry with `host connect PROJECT` using dedicated stdin and stdout. Keep the local OS identity, inherited handles and private project directory isolated. Never forward the stream to an unauthenticated endpoint. One line carries one JSON object. The challenge pairs this pipe and cannot authenticate an arbitrary network peer.

1. Read the challenge event. Echo challenge and project_id with protocol 1, scope (consult, propose or edit), destination and cost. Use accurate recipient and cost descriptions. A new process creates a fresh binding identity. The ready event supplies workspace_url and restricted tools. Keep the URL local. A real user opens it and authorizes the binding.
2. For a request event, acknowledge actual transport acceptance with `{"method":"ack","ref":"REF","state":"ACCEPTED"}`. Only the paired pipe can resolve that short-lived reference. Send `{"id":1,"method":"resolve_workspace_request","params":{"ref":"REF"}}`. Use a fresh id per tool call and handle result or error. Never infer a business result from an ACK. The status method returns this connection's view.
3. Call workspace_receipt with project_id, request_id, an owner UUID and status RECEIVED. Use the returned item.claim_generation for PROCESSING and subsequent calls. Send progress_text only with PROCESSING. Send nonempty answer_text with ANSWERED for a consultation. A proposal-only pipe can read cmf_context and write propose_cmf for a claimed CMF request. See the shared Skill for fields. The workspace sends only an explicitly selected reference hash. Use existing authorized vision access separately. Never infer a color from a hash.
4. The user can cancel, reconcile or inspect a request in the workspace. WAIT_IDLE means the transport explicitly reported a pre-send busy state. Only proven unsent work can resume once on an authenticated idle signal. A trusted session or callback transport can capture the reference in busy(token) and supply subscribeIdle({sessionId, onIdle}), returning an unsubscribe function. Call onIdle(token.ref) only for a verified idle transition of that session. Without this hook reconcile manually. Verify UNKNOWN and EXPIRED manually before sending a fresh request. After unbinding, close with `{"method":"close"}` and release the child. A host with only ordinary tools uses manual continuation.

对接会话或通用回调时，由可信后端同步返回忙碌状态。忙碌时不会把请求加入宿主队列。只有同一会话的可信空闲事件才可触发一次复核。没有空闲通知或发送结果不明时，先核对原请求。仅有工具连接时，从标题菜单复制续接提示，回到原会话继续。

For session and callback transports, busy(token) returns a synchronous boolean. A busy connection must not queue a message. Register subscribeIdle on the authenticated backend and dispose it on disconnect. Recheck the binding and reservation before sending. A saved request, transport acceptance and an agent claim are separate events. Without a trusted hook, reconcile the existing request manually. The installed private pipe needs an authorized launcher and supplies no idle subscription by itself.

## 验收 · Verification

Run `node --test integrations/tests/host.test.mjs` for controlled barriers, expiry, callback identity and ACP discovery cleanup. Run `node tests/check-host-ui.mjs` with Playwright and Chromium for a local scripted receiver, real WebGL pixels, the scoped CMF tools, physical process edits, per-part checks and undo. Set I2P_CMF_SHOTS to an existing external folder to capture images. Set I2P_HOST_BROWSER=1 for `node --test tests/portable.test.mjs` to check an extracted package in a separate process and browser. These fixtures do not use a paid client or attest real user decisions.
