# Image2Project desktop setup

Extract the complete archive. Install Node.js 20+ and Python 3.10+ with SQLite first. Automated Codex configuration uses Python 3.11+ for TOML validation. Use a trusted build and compare its SHA-256 with the delivery receipt.

New projects, calculations and reviews run locally. The installer checks the local computation and reports CAD separately. For STEP, PDF and DXF use an approved Python environment with CadQuery, ezdxf and ReportLab. If needed, configure I2P_CAD_PYTHON with its absolute interpreter path before setup. See LOCAL-RUNTIME.md for compatibility and privacy.

## One-click setup

Run Install.cmd on Windows or Install.command on macOS. On Linux run `sh Install.command`. Choose the **application** in which you want Image2Project to appear. An asterisk indicates an existing profile directory. Selecting a host authorizes one profile update. Choose 0 to install locally without editing a host.

| Application | Installer ID | First use |
| --- | --- | --- |
| WorkBuddy, including DeepSeek models | workbuddy | If prompted, trust the local connector in Custom Connectors. Refresh or open a new session. |
| Pi | pi | Use /reload to load the native package and Skill. |
| DeepSeek Harness Desktop | dsh | Launch Desktop once and fully exit before installing. Reopen it afterwards. |
| Qwen Code | qwen | Restart the session and inspect the MCP tools. |
| Claude Desktop | claude-desktop | Quit and reopen the desktop app. |
| Codex | codex | Start a fresh local session. |

Ask the agent to open the Image2Project workspace. The registered call is `i2p_project_continue` with only `{"project_id":"workspace"}`. The local viewer shows recent agent activity. A previous call or a successful installer self-test cannot establish that the current session has access.

## Agent-assisted installation

After the user authorizes local installation in one named host, the agent may run the following commands from the extracted directory. Replace workbuddy with the selected ID. Keep the downloaded installer for checks. Do not set a Downloads or temporary test folder as I2P_HOME.

~~~sh
node Image2Project-G44.mjs --verify
node Image2Project-G44.mjs --detect
node Image2Project-G44.mjs --connect workbuddy
node Image2Project-G44.mjs --check workbuddy
~~~

Use --no-open with --connect when no browser is available. A normal install opens the workspace. --detect checks for profile directories. --check requires the same installed build, refreshes the local workspace and compares the host configuration without editing it. Both --connect and --check perform an isolated offline stdio handshake, tool discovery and workspace call. The Pi and DSH host integrations themselves use native tools. Leave trust, compatibility approvals and disabled connectors to the user.

## Troubleshooting and privacy

Existing custom entries and invalid files require review. The installer saves a private .bak beside any JSON or TOML file it replaces. Keep backups private, as they can contain other connectors' settings. DSH manages its own profile through its bundled command. For a nonstandard DSH installation set I2P_DSH_CLI to the absolute path of the Desktop resources/runtime/cli/bin/dsh command (dsh.cmd on Windows). Avoid installing a native plugin and MCP connector together in the same host.

Supported temporary WorkBuddy test bindings are repointed to the permanent workspace. Old files stay in place. Back up the previous location before removing anything. Setup does not copy old projects, start engineering jobs, submit notes or approve tools. New projects use this computer. Existing service projects still send selected inputs to their origin. New notebooks keep both sharing switches off. Set I2P_OFFLINE=1 before launching the host to block service calls and submissions. Native hosts inherit their own environment.
