# Image2Project desktop setup

Verify the archive SHA-256 against the delivery receipt and extract the complete ZIP. Windows x64 users can start with Install.cmd below. For manual installation on any platform, use Node.js 20+ and Python 3.10+ with SQLite. Automated Codex configuration uses Python 3.11+ for TOML validation.

Install the desktop independently. The numerical methods and knowledge catalog work offline. For STEP, GLB and solid checks set `I2P_CAD_PYTHON` to the absolute interpreter path of a trusted local environment with CadQuery. For PDF and DXF include ReportLab and ezdxf in the same environment. Set it before connecting the host. See [local solid workers](PROJECT-STRUCTURE.md#local-solid-workers).

The connector verifies MCP, storage and numerical readiness. Check `mcp.cad.available` and `mcp.cad.drawings` separately. Missing CAD dependencies leave numerical calculations available. A successful environment check cannot establish that a design has been evaluated.

## Windows x64 preview

Extract the entire verified desktop ZIP to a new folder. Start Install.cmd as a regular user. Review the network notice, then choose Y to prepare the dependencies. Choose 0 to open the workspace without changing any AI client. To connect an application, run setup again and select only that application. After approval in the host, start a new chat and ask it to open Image2Project. A successful setup check does not establish that the host has loaded the tools.

The preview uses Windows PowerShell, curl and tar on x64 Windows. It downloads and checks a standalone CPython 3.12.16 distribution from astral-sh/python-build-standalone, the Node 24.24.0 Windows ZIP from nodejs.org and the Pillow 13.0.0 wheel from PyPI. No global PATH edits, developer tools or administrator rights are required by the installer. The download cache and side-by-side runtime live under %LOCALAPPDATA%/Image2Project/Engines. Pi and DeepSeek Harness can discover this interpreter on restart. An explicit Python override in the native host still takes precedence. CAD and PDF/DXF workers remain separate optional dependencies. This preview does not automatically install them.

For offline setup, place these exact files in an offline directory alongside Install.cmd on the destination computer. The installer verifies each digest before use. Keep the software licenses with any redistributed components.

| File | SHA-256 |
| --- | --- |
| [CPython](https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz) | 51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da |
| [Node](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) | 97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc |
| [Pillow](https://files.pythonhosted.org/packages/ff/cd/73a79ecdc822076002eb24b5e1e4a530b0bb5310fcb6d239abbec877110b/pillow-13.0.0-cp312-cp312-win_amd64.whl) | ff3fe9eb621fbb9db4c4be33ab946f6bac5f98ab50ca8d3260503653656c961b |

On a digest error, stop and verify the original ZIP. Move only the affected cache file aside, then retry with a trusted download. If an installed runtime differs, close the clients and preserve that version folder before a fresh install. Do not delete the project workspace. To disconnect, remove only Image2Project from the host's connector or package settings. Review the WorkBuddy skill separately. Keep the runtime until all linked clients have been disconnected. Retain old ZIPs and version directories for recovery.

## One-click setup

Use the Windows x64 preview above or run Install.command on macOS with Node 20+ and Python 3.11+ installed. On Linux run `sh Install.command`. Choose the **application** in which you want Image2Project to appear. An asterisk indicates an existing profile directory. Selecting a host authorizes one profile update. Choose 0 to install locally without editing a host.

| Application | Installer ID | First use |
| --- | --- | --- |
| Codex | codex | Start a fresh local session. |
| WorkBuddy, including DeepSeek models | workbuddy | If prompted, trust the local connector in Custom Connectors. Refresh or open a new session. |
| Pi | pi | Use /reload to load the native package and Skill. |
| DeepSeek Harness Desktop | dsh | Launch Desktop once and fully exit before installing. Reopen it afterwards. |
| Qwen Code | qwen | Restart the session and inspect the MCP tools. |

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

1. Test a single candidate. Match the installer SHA-256 to a trusted receipt and run `--verify`. Record the plugin version, build, calculation digest and offline results. Release staging runs `python -IBS scripts/check-local.py` against the staged plugin. Repeat with `--plugin <installed-plugin> --cad` and a configured CAD interpreter. Record the drawing branch separately. Missing ezdxf or ReportLab skips the PDF/DXF checks.
2. After permission to connect, use `--connect workbuddy` and start a fresh task. Record the actual host version and DeepSeek label. Compare the session inventory with the candidate. Require i2p_project_start, i2p_project_continue, i2p_discover, i2p_compute, i2p_observe, i2p_record and i2p_artifact. The optional i2p_experience_capture is excluded from software-only profiles and from scoring. First call i2p_project_continue with only `{"project_id":"workspace"}`. Check project_id environment and `--check workbuddy` after the call. Stop scoring on a build mismatch or missing required tools.
4. Compare the reference and current model in the browser. Rotate, isolate, measure, share and read back a selection. Make the local edit, remeasure, check protected features, stale picks and superseded drawings, then restore a revision. Restart the host and resume by project ID. Match the revision number and digest. For new projects use an omitted reply, resume or history for reads. The production guide applies only to historical panel journals.
5. Copy the complete guide.resume into each [handoff request](WORKSPACE.md#prepare-a-design-handoff). Run handoff.action verify, then prepare with a fresh request_id and scope. Compare the same revision across model, drawings, BOM, layout, operations, assembly, inspection, calculations and printed PDF. Review gaps and risks with the user. A draft must have no confirmed download. Only with explicit approval for that digest use confirm, then check the ZIP against its manifest. Leave unapproved actions untested.
6. Keep private evidence outside Git. Record task IDs, revisions, digests, before/after measurements, tool results, manual interventions, failures and maker feedback on clarity, datums, sequence and omissions. Separate missing evidence, missing approval and unsupported checks. Record time, extra turns and usage when available. Diagnostics alone cannot pass a live trial.

## WorkBuddy version checks

The WorkBuddy connector checks the shared SKILL.md and references/workflow.md alongside the MCP profile. Connect records the hashes of the two managed instructions under Config. Upgrades compare the current files with this receipt without scanning prior installations. If a file differs and no receipt proves ownership, setup stops before changing the profile. Preserve any custom instructions and reconcile them with the new package. Check reports a mismatch without updating the host. Only the MCP connector loads the runtime. Do not execute scripts left under the host skill directory.

Use `--check workbuddy` after the first tool call. Compare `expected_build` with the observed session. A `last_other_build` identifies an older observation, which can remain even after a successful profile update. Finish any active tasks, quit using the About menu, reopen the app and check Custom Connectors. If the app requests renewed trust, review the connector locally before continuing. Open a fresh task, call the workspace action and check the observation again. A local self-test alone does not establish a live host connection.

## Troubleshooting and privacy

Existing custom entries and invalid files require review. The installer keeps one private .i2p-previous.bak beside each replaced JSON or TOML profile. It will not replace an unrecognized or edited backup. Keep backups private, as they can contain other connectors' settings. DSH manages its own profile through its bundled command. For a nonstandard DSH installation set I2P_DSH_CLI to the absolute path of the Desktop resources/runtime/cli/bin/dsh command (dsh.cmd on Windows). Avoid installing a native plugin and MCP connector together in the same host.

Setup checks the selected host and preserves unrelated settings. It leaves unrecognized bindings untouched. Projects, reviews and measurements stay on this computer. Optional field sharing starts disabled. Set I2P_OFFLINE=1 to pause field submissions. Native hosts inherit their own environment.
