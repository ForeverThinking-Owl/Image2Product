# Shared engineering service

## Ownership

| Repository | Keeps | Entry point |
| --- | --- | --- |
| [Image2Project](https://github.com/ForeverThinking-Owl/Image2Project) | Host manifests, Skill, Pi and DSH adapters, local CLI, MCP framing, build tooling and integration docs | skills/image2project/scripts/image2project.mjs |
| [Image2Project-Core](https://github.com/ForeverThinking-Owl/Image2Project-Core) | Python domain, application, storage, provider adapters, knowledge, native kernel, browser assets, tool registry and runtime | src/service.js and scripts/project.mjs |
| [Image2Project-Cloud](https://github.com/ForeverThinking-Owl/Image2Project-Cloud) | Engineering HTTPS transport, workspace isolation, queues, website, intake and operator review | engineering.mjs, desktop.mjs and field/ |

Both consumers depend directly on Core. Core imports neither consumer. The desktop owns new projects. Service-managed projects continue through Cloud v1. The optional desktop contribution adapter contacts the separate ForeverThinking intake under the workspace sharing controls. All paths starting with engine/, native/, src/, assets/ and requirements/ in the engineering documentation refer to Core unless describing an installed bundle. No product templates, duplicate calculation engines, database migrations or server accounts are required.

## Client distribution

See [execution boundaries](LOCAL-RUNTIME.md). The desktop verifies the full Core pin at build time and bundles only approved files from desktop.lock.json plus the static catalog and field contract. Review each new dependency and digest before updating that allowlist.

## Local source and packages

Use Node 20+, Python 3.10+ and a Git credential helper authorized for the private Core repository. CAD dependencies belong on the compute host.

~~~sh
npm install --ignore-scripts --no-audit --no-fund --no-package-lock
node skills/image2project/scripts/image2project.mjs project-check
npm run build:packages
~~~

For an offline build, copy the exact clean Core source into node_modules/image2project-core in both checkouts. Do not use symlinks. Both builds check the pinned runtime digest. The [release workflow](RELEASING.md) keeps the client, engineering and field distributions separate.

## Contract and recovery

Desktop adapters share one HTTPS client. Core also exposes a restricted envelope for standalone clients and Cloud. The two project actions use the same schema definitions and the same project application as the plugin. Inspect the service via node scripts/project.mjs --describe in Core. The desktop transport submits envelopes to /engineering/v1/jobs.

~~~json
{
  "protocol": "i2p-engineering/1.0",
  "tool": "i2p_project_continue",
  "arguments": {"project_id": "environment"}
}
~~~

Desktop adapters submit an engineering envelope over HTTPS. On completion they verify result bytes and return paths within their own local workspace. See the [Cloud transport](https://github.com/ForeverThinking-Owl/Image2Project-Cloud#readme).

Desktop and service storage are independent. Only the recorded owner may advance a project. Previously mirrored files remain readable after expiry.

## Upgrade and rollback

1. Verify changes in Core independently. Run node scripts/integrity.mjs in both a clean checkout and the extracted npm package. Check protocol, version and runtime digest. Inspect dependency changes and journal compatibility.
2. Commit Core first. The desktop devDependency and desktop.lock.json core entry identify the local engine. Verify every packaged path and digest. The separate core.lock.json is the legacy wire pin and must still match the service. Never advance it as a side effect of a desktop upgrade. The two implementations must support the same wire protocol. BUILD.json records both core (wire) and local_core (execution).
3. Verify both runtime pins. Test discovery, remote execution, stale edits, export, storage boundaries and failure behavior using an isolated HTTPS service.
4. To roll back, restore the earlier compatible plugin package. Keep the wire pin matched to the actual service. Retain the project store and receipts. Reopen the applicable revision read-only first. No downgrade or fabrication of evidence is automated.
