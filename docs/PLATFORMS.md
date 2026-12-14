# Platform installation — 0.64.0-alpha.1

See the [agent plugin workflow](AGENT-PLUGIN.md). Choose one integration per host. Extract the portable plugin to a stable local folder before registration. WorkBuddy with DeepSeek is the baseline for manual acceptance. The session model is selected by the agent host.

Use the [free workspace](WORKSPACE.md). The portable project manifests, Pi, native DSH and normal MCP expose two guided project tools plus i2p_experience_capture by default. For the full registry use mcp --full, DSH projectOnly=false or Pi I2P_PROJECT_ONLY=0. Plain CLI tools and call retain full access. I2P_PROJECT_GUIDED=1 enables guided project responses. Use a shared I2P_RUNS_ROOT only for trusted local sessions belonging to the same user.

Install Node 20+, Python/Pillow and a suitable font for cards, crop and patterns, Blender for render/export, CadQuery/trimesh for cabinet CAD and CadQuery/OCP for rotating shelf CAD as needed. Use I2P_CAD_PYTHON and probe the selected profile. Run image2project doctor. Hosts need actual image and local file/execution access. Without a Tripo key, local capabilities remain available.

For a source checkout install the pinned private Core dependency before using an adapter. The three self-contained local bundles already include their runtime. Doubao requires the installed CLI. See [Core setup](CORE-SERVICE.md).

## Pi

Install the extracted portable package using the Pi package loader. It declares platforms/pi/index.mjs as the extension and includes the shared Skill.

~~~sh
pi install /absolute/path/image2project-plugin
~~~

The standalone Skill with CLI access remains available as a fallback. See https://docs.pi.dev/latest/packages and https://docs.pi.dev/latest/extensions.

## Claude Code

~~~sh
claude --plugin-dir /absolute/path/Image2Project
~~~
The full portable bundle contains .claude-plugin/plugin.json and .mcp.json using CLAUDE_PLUGIN_ROOT. Inspect /mcp. Do not copy only SKILL.md. https://code.claude.com/docs/en/plugins-reference

## Codex

The extracted portable plugin includes a local marketplace. Keep the marketplace path free of a hash character because clients can parse it as a Git reference.

~~~sh
codex plugin marketplace add /absolute/path/image2project-plugin
codex plugin add image2project@image2project-local
codex mcp list
~~~

Alternatively register the MCP entry alone:
~~~sh
codex mcp add image2project -- node /absolute/path/Image2Project/skills/image2project/scripts/image2project.mjs project-mcp
~~~
The standalone skill can live at ~/.agents/skills/image2project. Cloud execution is not equivalent to local execution. https://developers.openai.com/plugins/build/plugins

## Qwen Code

Use the extracted portable folder with the Qwen Code extension loader. The root qwen-extension.json resolves the server path from the extension directory. Inspect the registered tools before starting. See https://qwenlm.github.io/qwen-code-docs/en/users/extension/introduction/.

## WorkBuddy and QwenWork

Import the standalone Skill ZIP using the desktop skill/extension interface. Add a local command connector using image2project mcp-config --project, or a CLI-enabled workspace. Do not overwrite unrelated MCP settings. Actual client behavior/permissions need on-device validation.
https://open.workbuddy.cn/docs/connector
https://docs.qwenwork.cn/features/skills
https://docs.qwenwork.cn/features/connectors

## Doubao

Desktop Skill + CLI connector package: plugin.json, com.doubao/cli.json and shared skill. Mobile/web cannot run local Node/Blender paths. Private Git checkout installation needs user-owned credentials; never package them. Build pins the CLI install spec to a Git commit or explicit version. Actual client import and public store validation have not been performed.
https://open.doubao.com/document/plugin-docs-center/getting-started/what-is-plugin

## DeepSeek Harness

~~~sh
npm run build:packages
dsh plugin --profile desktop add ./dist/dsh-image2project
~~~
DSH >=0.2.0 <0.4.0. The generated, self-contained package retains native registration, package identity and the generated shared Skill. Do not install the source-only `platforms/dsh/` directory as a standalone package. For a separately built native kernel, configure I2P_NATIVE_KERNEL with its absolute path or install it into the package's native/bin directory. Ordinary DeepSeek chat does not imply local execution. See [the DSH adapter README](../platforms/dsh/README.md).

## Build outputs

Run npm run build:packages. Output ZIPs include image2project-plugin, image2project-skill, dsh-image2project and image2project-doubao with the current version suffix. The DSH archive contains the same standalone files as dist/dsh-image2project/. The Doubao package uses its desktop CLI connector. Keep credentials and run data out of the packages. These builds are for local testing.
