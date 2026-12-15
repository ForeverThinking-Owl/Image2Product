# Desktop and Core boundaries

## Ownership

| Repository | Keeps | Entry point |
| --- | --- | --- |
| [Image2Project](https://github.com/ForeverThinking-Owl/Image2Project) | Host manifests, Skill, Pi and DSH adapters, local CLI, MCP framing, build tooling and integration docs | skills/image2project/scripts/image2project.mjs |
| [Image2Project-Core](https://github.com/ForeverThinking-Owl/Image2Project-Core) | Python domain, application, storage, provider adapters, knowledge, native kernel, browser assets, tool registry and runtime | src/service.js and scripts/project.mjs |
| [Image2Project-Cloud](https://github.com/ForeverThinking-Owl/Image2Project-Cloud) | Engineering HTTPS transport, workspace isolation, queues, website, intake and operator review | engineering.mjs, desktop.mjs and field/ |

The desktop runs the verified Core subset directly on the user's device. The plugin owns project commands, the local journal, evidence, review pages and deliveries. The optional contribution adapter uses the separate field intake only under the workspace sharing controls. Core imports neither consumer. Paths starting with engine/, native/, src/, assets/ and requirements/ in the engineering documentation refer to Core.

## Desktop build

Use Node 20+, Python 3.10+ and access to the pinned Core checkout. Install local CAD dependencies separately if required.

~~~sh
npm install --ignore-scripts --no-audit --no-fund --no-package-lock
npm run build
npm run verify
node skills/image2project/scripts/image2project.mjs project-check
~~~

For an offline build, place the exact clean Core source in node_modules/image2project-core without symlinks. The build checks the dependency commit and runtime digest in desktop.lock.json, the domain file hashes and the engineering schemas. The distribution contains the selected runtime files. Installation requires no Core checkout or engineering account.

## Engineering ownership

Host adapters share one local project entry point. The Python session checks the project identity, revision and request ID under the journal lock. Core computes the design proposal and engineering review. The desktop stores the verified report before publishing the revision. A delivery must pass the complete inventory, quality and audit checks. A failed operation stays on this device.

The standalone Core service is a separate interface for operators. Its protocol and commands are documented in [Core](https://github.com/ForeverThinking-Owl/Image2Project-Core). See [execution boundaries](LOCAL-RUNTIME.md) for desktop behavior and [release verification](RELEASING.md) for packaging.
