# Platform installation — 0.53.0-alpha.1

For a short portable CLI or MCP tool list set `I2P_PROJECT_ONLY=1` in the server environment. Only [project start and continue](PROJECTS.md) are callable in this mode. The full registry is the compatibility default. Native DSH retains all tools.

All seven hosts use the same 99-tool registry. CLI/MCP defaults to ~/.image2project/runs; share I2P_HOME, I2P_RUNS_ROOT and I2P_WORKSPACE deliberately. Do not concurrently write legacy runs from DSH and portable hosts. Configure the original workspace for old relative references and verify hashes.

Install Node 20+, Python/Pillow and a suitable font for cards, crop and patterns, Blender for render/export, CadQuery/trimesh for cabinet CAD and CadQuery/OCP for rotating shelf CAD as needed. Use I2P_CAD_PYTHON and probe the selected profile. Run image2project doctor. Hosts need actual image and local file/execution access. Without a Tripo key, local capabilities remain available.

## Pi

Use npm install -g . from the authorized repository or its Pi package declaration, then:
~~~sh
pi --skill /absolute/path/Image2Project/skills/image2project/SKILL.md
~~~
The standalone skill folder may also be installed in ~/.pi/agent/skills/image2project. The skill can call CLI without assuming native MCP. https://pi.dev/packages

## Claude Code

~~~sh
claude --plugin-dir /absolute/path/Image2Project
~~~
The full portable bundle contains .claude-plugin/plugin.json and .mcp.json using CLAUDE_PLUGIN_ROOT. Inspect /mcp. Do not copy only SKILL.md. https://code.claude.com/docs/en/plugins-reference

## Codex

Build packages; use the local marketplace manifest .agents/plugins/marketplace.json, or manually register:
~~~sh
codex mcp add image2project -- node /absolute/path/Image2Project/skills/image2project/scripts/image2project.mjs mcp
~~~
The standalone skill can live at ~/.agents/skills/image2project. Cloud execution is not equivalent to local execution. https://developers.openai.com/plugins/build/plugins

## WorkBuddy and QwenWork

Import the standalone Skill ZIP using the desktop skill/extension interface. Add a local command connector using image2project mcp-config, or a CLI-enabled workspace. Do not overwrite unrelated MCP settings. Actual client behavior/permissions need on-device validation.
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

Run npm run build:packages. The three local ZIPs in dist/ are image2project-plugin-0.53.0-alpha.1.zip, image2project-skill-0.53.0-alpha.1.zip and image2project-doubao-0.53.0-alpha.1.zip. The latter is a CLI connector, not a remote MCP. The same build produces the installable `dist/dsh-image2project/` folder for DSH. These are development packages, not store releases. Do not distribute credentials or run data.
