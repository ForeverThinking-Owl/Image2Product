# Shared engineering service

## Ownership

| Repository | Keeps | Entry point |
| --- | --- | --- |
| [Image2Project](https://github.com/ForeverThinking-Owl/Image2Project) | Host manifests, Skill, Pi and DSH adapters, local CLI, MCP framing, build tooling and integration docs | skills/image2project/scripts/image2project.mjs |
| [Image2Project-Core](https://github.com/ForeverThinking-Owl/Image2Project-Core) | Python domain, application, storage, provider adapters, knowledge, native kernel, browser assets, tool registry and runtime | src/service.js and scripts/project.mjs |
| [Image2Project-Cloud](https://github.com/ForeverThinking-Owl/Image2Project-Cloud) | Engineering HTTPS transport, workspace isolation, queues, website, intake and operator review | engineering.mjs, desktop.mjs and field/ |

Both consumers depend directly on Core. Core imports neither consumer. Project calls require Cloud. The optional desktop contribution adapter contacts the separate ForeverThinking intake under the workspace sharing controls. All paths starting with engine/, native/, src/, assets/ and requirements/ in the engineering documentation refer to Core unless describing an installed bundle. No product templates, duplicate calculation engines, database migrations or server accounts are required.

## Client distribution

See [execution boundaries](LOCAL-RUNTIME.md). The desktop consumes the pinned remote protocol. Only the static catalog and field contract come from Core during packaging.

## Local source and packages

Use Node 20+, Python 3.8+ and a Git credential helper authorized for the private Core repository. CAD dependencies belong on the compute host.

~~~sh
npm install --ignore-scripts --no-audit --no-fund
node skills/image2project/scripts/image2project.mjs project-check
npm run build:packages
~~~

In a disconnected build environment, create a tarball with npm pack from the matching, clean Core commit and install it with npm install --offline --ignore-scripts --no-save --no-package-lock followed by the absolute tarball path. Check the installed runtime digest before use. Do not replace the pinned Git dependency in source. The portable plugin, standalone Skill and DSH archives embed a verified runtime. The Doubao connector needs an installed CLI and access to its pinned installation source. Existing G37 installations keep their bundled code until upgraded. Do not overlay a new installation onto an old one.

## Contract and recovery

Desktop adapters share one HTTPS client. Core also exposes a restricted envelope for standalone clients and Cloud. The two project actions use the same schema definitions and the same project application as the plugin. Use the live tool list from GET /api/v1/tools or node scripts/project.mjs --describe in Core. Send one envelope to Core stdin or POST /api/v1/call.

~~~json
{
  "protocol": "i2p-engineering/1.0",
  "tool": "i2p_project_continue",
  "arguments": {"project_id": "environment"}
}
~~~

Desktop adapters submit an engineering envelope over HTTPS. On completion they verify result bytes and return paths within their own local workspace. See the [Cloud transport](https://github.com/ForeverThinking-Owl/Image2Project-Cloud#readme).

Desktop and service storage are independent. Only the service owns live engineering decisions. Previously mirrored files remain readable after expiry.

## Upgrade and rollback

1. Verify changes in Core independently. Run node scripts/integrity.mjs in both a clean checkout and the extracted npm package. Check protocol, version and runtime digest. Inspect dependency changes and journal compatibility.
2. Commit Core first. Set the exact 40-character Core commit in the desktop devDependency and Cloud dependency and in both lock files. Copy the reviewed protocol, version and runtime_sha256 into skills/image2project/scripts/core.lock.json here and core.lock.json in Cloud. Keep the files identical. Never follow a floating branch.
3. Verify both runtime pins. Test discovery, remote execution, stale edits, export, storage boundaries and failure behavior using an isolated HTTPS service.
4. To roll back, restore the earlier compatible plugin package and Cloud pin. Retain the project store and receipts. Reopen the applicable revision read-only first. No downgrade or fabrication of evidence is automated.
