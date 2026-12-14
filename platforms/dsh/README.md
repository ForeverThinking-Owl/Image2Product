# Image2Project for DeepSeek Harness

The original DSH entry point for the shared Image2Project engine, version 0.55.0-alpha.1. For Pi, Claude Code, Codex, WorkBuddy, QwenWork and Doubao, use the repository-level portable package and the cross-platform guide.

This directory contains the DSH adapter source, not a standalone installation package. Build the self-contained package from the repository root, then install it:

~~~sh
npm run build:packages
dsh plugin --profile desktop add ./dist/dsh-image2project
~~~

Requires DSH >=0.2.0 <0.4.0, Node 20+, Python/Pillow and a suitable font for image operations and pattern sheets, Blender for 3D rendering and STL. The registry exposes 99 active tools (including deterministic mathematics, hardware profile checks, cabinet Product IR and local software gateway); the shared Skill describes their sequence. The retired parts/mesh-unwrapping tools are not registered. Template-based patterns are independent of mesh reconstruction.

For the guided panel workflow set projectOnly and projectGuided to true in the adapter config. The full registry remains the default. Use a common absolute runsRoot to resume a project from another harness. In the absence of an explicit setting, I2P_RUNS_ROOT and then I2P_HOME/runs take precedence over the workspace fallback. Use the environment query to check the current installation.

DSH profile cordis.patch.yml:

~~~yaml
- id: image2project
  config:
    tripoDomain: ai
    runsRoot: /absolute/path/i2p-runs
~~~

When reusing an archived project from another host, set workspaceRoot to the same absolute directory as I2P_WORKSPACE and runsRoot to the same directory as I2P_RUNS_ROOT. Without workspaceRoot the adapter discovers the enclosing Git root from the working directory. Relative image paths require the original workspace root.

Optional configuration: pythonPath, blenderPath, tripoApiKeyEnv (default TRIPO_API_KEY), tripoApiKey, tripoBaseUrl, tripoDomain (ai/com), tripoModel (default v3.1-20260211). Prefer environment variable or ~/.dsh/i2p/tripo_api_key.txt over inline config. A custom tripoBaseUrl must be an explicitly configured public HTTPS endpoint on port 443; local HTTP and private-address endpoints are refused. Tripo uses the bundled Python connector and does not automatically retry paid dispatch. Do not put credentials into prompts or Git. Run i2p_doctor first.

Human approval gates: confirmed object and mode, separate approval before transmitting a photo to Tripo for paid generation, and acceptance before locking the exact candidate. Unknown paid submissions must be reconciled before retrying. A single photo cannot establish hidden geometry, exact dimensions, print readiness or verified manufacturing. Pattern templates are editable draft data.

See the repository root README and docs/PLATFORMS.md for the portable entry points. The built package includes the shared root runtime and the DSH adapter; its npm name remains dsh-image2project. For a separately built native kernel, set I2P_NATIVE_KERNEL to its absolute path or install the binary into the generated package's native/bin directory. The local DSH Skill is generated from the same portable Skill; maintain the common source and run npm run sync:dsh-skill.

MIT.
