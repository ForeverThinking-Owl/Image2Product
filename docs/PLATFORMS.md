# Platform installation — 0.72.0-alpha.1

See the [agent plugin workflow](../README.md#start-a-design-project). Choose one integration per host. Install the portable plugin to a stable local folder before registration. For [live acceptance](INSTALL.md#live-session-acceptance), start with WorkBuddy and DeepSeek. Verify other integrations separately. The session model is selected by the agent host.

Use the [desktop workspace](WORKSPACE.md) with Node 20+ and Python 3.10+. All desktop entry points share the same local journal. Use the bundled [local methods](LOCAL-RUNTIME.md) for new calculations. Client builds require Three.js for the offline viewer.

## Private channel checks

Run npm run build, then npm run build:installer and npm run build:channels. The desktop ZIP is the primary setup path. The five separate ZIPs under build/channels-VERSION are for host testing on machines with a configured runtime. Keep them out of registries until a fresh session on each actual host passes the [live checks](INSTALL.md#live-session-acceptance). Keep the channels.json archive hashes with the corresponding build receipt. Rebuild in a fresh output directory when the bytes change.

Use a new folder per host. Inspect the ZIP before extraction. Use the Codex local marketplace, the Qwen Code extension folder, the Pi local package or the DeepSeek Harness desktop package as applicable. The WorkBuddy archive is the shared engineering skill for a local connection check. It requires the desktop tools and is not a stand-alone public marketplace submission. Never register a second copy over an active desktop connection. The package keyword or manifest alone does not establish a public listing.

## Agent-assisted setup

Start with the [desktop installer](INSTALL.md). The available profile locations are:

| ID | Target |
| --- | --- |
| workbuddy | WorkBuddy desktop user file `~/.workbuddy/mcp.json` |
| pi | Local package in the Pi agent settings (respects PI_CODING_AGENT_DIR) |
| dsh | Bundled DSH Desktop command and the initialized desktop profile under DSH_HOME |
| qwen | `~/.qwen/settings.json` |
| codex | User config.toml under CODEX_HOME or ~/.codex |

For [Pi](https://docs.pi.dev/latest/packages) and [DSH Desktop](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md) avoid additional MCP registration. The setup program uses the [Codex MCP](https://developers.openai.com/codex/mcp/), [Qwen](https://qwenlm.github.io/qwen-code-docs/en/developers/tools/mcp-server/) and [WorkBuddy](https://open.workbuddy.cn/docs/connector) stdio conventions. User profile locations and actual host acceptance can vary by distribution. The manual options below are alternatives.

## Pi

Register the portable package using the Pi package loader. It declares platforms/pi/index.mjs as the extension and includes the shared Skill.

~~~sh
pi install /absolute/path/image2project-plugin
~~~

The standalone Skill with CLI access remains available as a fallback. See https://docs.pi.dev/latest/packages and https://docs.pi.dev/latest/extensions.

## Codex

The installed portable plugin includes a local marketplace. Keep the marketplace path free of a hash character because clients can parse it as a Git reference.

~~~sh
codex plugin marketplace add /absolute/path/image2project-plugin
codex plugin add image2project@image2project-local
codex mcp list
~~~

Alternatively register the MCP entry alone.
~~~sh
codex mcp add image2project -- node /absolute/path/image2project-plugin/skills/image2project/scripts/image2project.mjs project-mcp
~~~
The standalone skill can live at ~/.agents/skills/image2project. Cloud execution is not equivalent to local execution. https://developers.openai.com/plugins/build/plugins

## Qwen Code

Use the installed portable folder with the Qwen Code extension loader. The root qwen-extension.json resolves the server path from the extension directory. Inspect the registered tools before starting. See https://qwenlm.github.io/qwen-code-docs/en/users/extension/introduction/.

## WorkBuddy and QwenWork

For WorkBuddy, prefer the workbuddy installer target. For manual access, import the standalone Skill folder using the desktop skill/extension interface. Add a local command connector using image2project mcp-config --project, or a CLI-enabled workspace. Do not overwrite unrelated MCP settings. Actual client behavior/permissions need on-device validation.
https://open.workbuddy.cn/docs/connector
https://docs.qwenwork.cn/features/skills
https://docs.qwenwork.cn/features/connectors

## Doubao

Desktop technical preview. Verify the coordinated receipt, then install the built CLI from the matching release with `npm install --global --offline --ignore-scripts ./client/image2project-plugin` from the release directory. Keep that folder in place. Run `image2project local` and check that the catalog and a private draft work. The connector checks the installed script tree against the exact build version and digest. It never installs Git source or retrieves credentials. Desktop host import and store validation remain separate acceptance steps.
https://open.doubao.com/document/plugin-docs-center/getting-started/what-is-plugin

## DeepSeek Harness

~~~sh
npm run build
dsh plugin --profile desktop add ./dist/dsh-image2project
~~~
DSH >=0.2.0 <0.4.0. The generated, self-contained package retains native registration, package identity and the generated shared Skill. Do not install the source-only `platforms/dsh/` directory as a standalone package. Desktop projects use the reviewed standard backend. Ordinary DeepSeek chat does not imply local execution. See [the DSH adapter README](../platforms/dsh/README.md).

## Build outputs

Run npm run build. Output directories include image2project-plugin, image2project-skill, dsh-image2project and image2project-doubao. Install DSH from dist/dsh-image2project/. The Doubao package uses its desktop CLI connector. Keep credentials and run data out of the packages. These builds are for local testing.

## Software MCP

For the separate software server, replace `REPOSITORY_ROOT` in [software.json](../mcp/software.json) with the absolute checkout path or run `node skills/image2project/scripts/software-mcp.mjs`. Avoid duplicate registration. Confirm tool availability before use.

Use `i2p_connections_refresh` to inspect upstream metadata and local dependencies. Review license, permissions, schemas and real outputs before enabling third-party connections. The `npm run vendor:mcp -- freecad-mcp` and `blender-mcp` options check out reviewed commits without installation or activation. Keep them outside distributions.
