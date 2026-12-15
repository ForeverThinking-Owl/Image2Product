# Desktop and Core boundaries

## Ownership

| Repository | Keeps | Entry point |
| --- | --- | --- |
| [Image2Project](https://github.com/ForeverThinking-Owl/Image2Project) | Host adapters and Skill, desktop project sessions, revision publication, collaborative review, workspace, delivery coordination and packaging | skills/image2project/scripts/image2project.mjs |
| [Image2Project-Core](https://github.com/ForeverThinking-Owl/Image2Project-Core) | Mathematics, empirical models, deterministic checks, operator registry and selected adapters for evidence, storage and rendering | src/service.js and scripts/project.mjs |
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

When using a local-only Core commit, the remote Git dependency may be unavailable. Export that exact committed tree into `node_modules/image2project-core` without symlinks before building. Retain the source commit so the pin can be reproduced. The build checks the dependency commit and runtime digest in desktop.lock.json, the domain file hashes and the engineering schemas. The distribution contains the selected runtime files. Installation requires no Core checkout or engineering account.

## Engineering ownership

The standalone Core service is a separate interface for operators. Its protocol and commands are documented in [Core](https://github.com/ForeverThinking-Owl/Image2Project-Core). See [execution boundaries](LOCAL-RUNTIME.md) for desktop behavior and [release verification](RELEASING.md) for packaging.
