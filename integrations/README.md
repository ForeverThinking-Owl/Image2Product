# Optional host transports

The primary extension point is the authenticated, project-scoped callback described in [host access](../docs/host-access.md). A host can use it without any changes to the modules in this directory. Host names in these modules select concrete wire formats and never control access to Imagine2Product tools. These modules re-export the optional transports from src/host. The portable and marketplace archives include the same verified implementation. A trusted receiver must provide an authenticated channel and user-approved scope.

## Integration boundary

- For an unknown ACP v1 implementation, supply an already trusted, dedicated child process to connectAcpV1. Presets are convenience launch arguments for known CLIs. Never let browser input select an executable, a URL, a credential or a tool configuration.
- For a paired SDK, create a sender with a verified connection and an authorization callback. Persist a single delivery reservation per request. For a project callback invoked after reservation, authorize must validate that very reservation and exact connection. Do not make a separate copy of the request. The current callback must recheck the actual principal and session, including the epoch.
- The session, HTTP and CLI transports only submit a reference. Install a restricted resolve_workspace_request tool on the authenticated recipient. It must verify its caller against the bound session on the trusted side. Surface the reply with workspace_receipt and verify a matching project outcome. A receiving gateway, token service and authenticated user interaction are host-specific integration work.
- Embedded App senders require a live click chain. Use a UI-only submission path and omit the background sender for these requests. Treat the SDK envelope, client version and installed scopes as unverified until live tests pass.
- An ACP stop reason and an HTTP receipt describe the provider's result. Neither proves a project mutation. Deny unsupported approval flows and keep human confirmation. No real credentials or host contacts are necessary for unit tests.
- Do not log session IDs, endpoint tokens, workspace URLs, customer prompts or project contents. Discard stale bindings. Audit transport errors and project results before attempting recovery. Timeouts never grant permission to replay a command.

Run npm run check:portable for the detached Skill, unknown client, workspace callback and isolated sender tests. The sender tests use protocol doubles and one local fixture process. Record real host versions and outcomes separately.

## Binding lifecycle

Use [attachHost](host.mjs) on the trusted backend. The registration callback receives the negotiated session ID and a private peer factory. Publish only that factory's tools on a separately authenticated connection. Use an exclusive route and a fresh epoch for every different destination. The host supplies public destination and cost labels and a stable transportKey when a route has additional recipient settings. The core stores identity digests and rechecks scope under the project lock. Never attach by client name alone.

| Transport kind | Required integration |
| --- | --- |
| callback | An authenticated connected.submit(ref, signal) method. No profile or registry of brands is needed. |
| acp | A dedicated connected child process, options.cwd and options.mcp pointing to a restricted stdio bridge. Set options.restricted only after checking the bridge. Initialization negotiates v1 and opens a session. Match that returned ID in the peer registry. |
| session | A binding containing a wire route, verified flags and a live connected SDK. Supply busy() for busy sessions. For click-only senders use embedded mode exclusively. |
| http | A validated route binding and options.getCredential in the server security boundary. The coordinator rechecks the reservation immediately before sending. |
| wake | The verified binary, working directory, minimal environment and waker in binding. Supply sessionId in policy, options.verify and options.cursorFrom for the installed version. |

Policy mode is session, task, embedded or schedule. For embedded actions the trusted integration must validate a live, single-use SDK event with verifyClick, including provenance and the recipient. A browser JSON claim is insufficient. After the workspace commits a new request, invoke bridge.click(requestId, event) from the trusted action flow. If an SDK cannot preserve the gesture, leave this path disabled. Ordinary browser submissions never call click.

For schedule use an absolute cwd and intervalMs of at least 1000. The host must already be online in the stated directory. Its timer scans only that project's newly reserved requests and does not wake a model when idle. Charges for submitted work depend on the connected account. Pausing stops delivery and blocks claims and writes. Closing disconnects the timer, transport and tools. Disconnect in the workspace to revoke a pairing before removing the integration. Rebind with a higher epoch. An already transmitted message cannot be recalled.

Run npm run check:portable for local contract tests and node tests/check-host-ui.mjs with Playwright and Chromium for the isolated browser scenario. For a live run record the version, negotiated capabilities, user action, target, dispatch, claim, write proof, decision and visible outcome independently.
