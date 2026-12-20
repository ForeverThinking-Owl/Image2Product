# Image2Project desktop setup

Extract the complete archive. Install Node.js 20+ and Python 3.10+ with SQLite first. Automated Codex configuration uses Python 3.11+ for TOML validation. Use a trusted build and compare its SHA-256 with the delivery receipt.

Install the desktop independently. The numerical methods and knowledge catalog work offline. For STEP, GLB and solid checks set `I2P_CAD_PYTHON` to the absolute interpreter path of a trusted local environment with CadQuery. For PDF and DXF include ReportLab and ezdxf in the same environment. Set it before connecting the host. No Core service or source checkout is needed. See [local solid workers](PROJECT-STRUCTURE.md#local-solid-workers).

The connector verifies MCP, storage and numerical readiness. Check `mcp.cad.available` and `mcp.cad.drawings` separately. Missing CAD dependencies leave numerical calculations available. A successful environment check cannot establish that a design has been evaluated.

## One-click setup

Run Install.cmd on Windows or Install.command on macOS. On Linux run `sh Install.command`. Choose the **application** in which you want Image2Project to appear. An asterisk indicates an existing profile directory. Selecting a host authorizes one profile update. Choose 0 to install locally without editing a host.

| Application | Installer ID | First use |
| --- | --- | --- |
| Codex | codex | Start a fresh local session. |
| WorkBuddy, including DeepSeek models | workbuddy | If prompted, trust the local connector in Custom Connectors. Refresh or open a new session. |
| Pi | pi | Use /reload to load the native package and Skill. |
| DeepSeek Harness Desktop | dsh | Launch Desktop once and fully exit before installing. Reopen it afterwards. |
| Qwen Code | qwen | Restart the session and inspect the MCP tools. |
| Claude Desktop | claude-desktop | Quit and reopen the desktop app. |

The installer normally opens the local workspace in the default browser. Follow the printed `access` instruction to reopen it or ask the agent for the workspace. The registered call is `i2p_project_continue` with only `{"project_id":"workspace"}`. The local viewer shows recent agent activity. A previous call or a successful installer self-test cannot establish that the current session has access.

## Agent-assisted installation

After the user authorizes local installation in one named host, the agent may run the following commands from the extracted directory. Replace workbuddy with the selected ID. Keep the downloaded installer for checks. Do not set a Downloads or temporary test folder as I2P_HOME.

~~~sh
node Image2Project-G44.mjs --verify
node Image2Project-G44.mjs --detect
node Image2Project-G44.mjs --connect workbuddy
node Image2Project-G44.mjs --check workbuddy
~~~

Use --no-open with --connect when no browser is available. A normal install opens the workspace. --detect checks for profile directories. --check requires the same installed build, refreshes the local workspace and compares the host configuration without editing it. Both --connect and --check perform an isolated offline stdio handshake, tool discovery and workspace call. The Pi and DSH host integrations themselves use native tools. Leave trust, compatibility approvals and disabled connectors to the user.

## Independent upgrade

Keep the verified installer and its digest outside the source checkout. Verify the new installer and run the same connect command against the same installation home. The WorkBuddy command uses Runtime/workbuddy.mjs with a visible release directory name and the complete client digest as arguments. The launcher checks the installed scripts before starting MCP. A different release can require new host approval. The installer never grants trust or re-enables a disabled connector.

Run the check command again. A repeated connection with unchanged settings reuses the same build and profile. Upgrading a managed connector preserves the configured CAD interpreter unless replaced and drops obsolete calculation endpoint settings. Keep workspace data separate. For recovery reconnect a verified compatible installer with the same launcher contract. For installations predating that contract restore the reviewed original profile and matching instructions before restarting the host.

## Live session acceptance

Use WorkBuddy with DeepSeek for the first image-to-design acceptance run. Confirm that the host can see the attachment and record the actual model label. Test additional hosts separately with the same inputs. The installer configures the connector and its guidance. It never selects a model or authorizes a task.

1. Use the same plugin build, local calculation digest, inputs and prompt in independent workspaces. Record host version, model label and build. Keep other hosts out of this comparison.
2. In a fresh conversation, require the three registered Image2Project tools. Ask the agent to open the workspace and check the environment through i2p_project_continue. A missing tool stops the test. Never use a shell or another project as a substitute.
3. Start each sample separately. Request the production guide with the same guide.resume and reply "production guide". Verify part IDs, machining faces, datum, actual operation order, prerequisite records, missing limits and failed checks. The guide must remain on hold.
4. Revise only the intended part. Reopen after restart, confirm the current revision, isolate any old drawing and repeat the read without modifying project records. Check the printed view separately. Record the tool results and any human interventions. Installer and protocol diagnostics alone cannot pass this test.
5. Compare task completion and errors first. Record elapsed time, extra turns and reported usage or cost when available. Mark missing data unknown. Never trade away a required check to improve cost.

## WorkBuddy version checks

The WorkBuddy connector checks the shared SKILL.md and references/workflow.md alongside the MCP profile. Connect records the hashes of the two managed instructions under Config. Upgrades compare the current files with this receipt without scanning prior installations. If a file differs and no receipt proves ownership, setup stops before changing the profile. Preserve any custom instructions and reconcile them with the new package. Check reports a mismatch without updating the host. Only the MCP connector loads the runtime. Do not execute scripts left under the host skill directory.

Use `--check workbuddy` after the first tool call. Compare `expected_build` with the observed session. A `last_other_build` identifies an older observation, which can remain even after a successful profile update. Finish any active tasks, quit using the About menu, reopen the app and check Custom Connectors. If the app requests renewed trust, review the connector locally before continuing. Open a fresh task, call the workspace action and check the observation again. A local self-test alone does not establish a live host connection.

## Troubleshooting and privacy

Existing custom entries and invalid files require review. The installer keeps one private .i2p-previous.bak beside each replaced JSON or TOML profile. It will not replace an unrecognized or edited backup. Keep backups private, as they can contain other connectors' settings. DSH manages its own profile through its bundled command. For a nonstandard DSH installation set I2P_DSH_CLI to the absolute path of the Desktop resources/runtime/cli/bin/dsh command (dsh.cmd on Windows). Avoid installing a native plugin and MCP connector together in the same host.

Setup checks the selected host and preserves unrelated settings. It leaves unrecognized bindings untouched. Projects, reviews and measurements stay on this computer. Optional field sharing starts disabled. Set I2P_OFFLINE=1 to pause field submissions. Native hosts inherit their own environment.
