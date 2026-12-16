# Desktop and Core boundaries

## Ownership

| Repository | Keeps | Entry point |
| --- | --- | --- |
| [Image2Project](https://github.com/ForeverThinking-Owl/Image2Project) | Host adapters and Skill, desktop project sessions, revision publication, collaborative review, workspace, delivery coordination and packaging | skills/image2project/scripts/image2project.mjs |
| [Image2Project-Core](https://github.com/ForeverThinking-Owl/Image2Project-Core) | Mathematics, empirical models, deterministic checks, operator registry and selected adapters for evidence, storage and rendering | src/service.js and scripts/project.mjs |
| [Image2Project-Cloud](https://github.com/ForeverThinking-Owl/Image2Project-Cloud) | Engineering HTTPS transport, workspace isolation, queues, website, intake and operator review | engineering.mjs, desktop.mjs and field/ |

The desktop runs the verified Core subset directly on the user's device. The plugin owns project commands, the local journal, evidence, review pages and deliveries. The optional contribution adapter uses the separate field intake only under the workspace sharing controls. Core imports neither consumer. Paths starting with engine/, native/, src/, assets/ and requirements/ in the engineering documentation refer to Core.

## Development baseline

Before the first MVP release, all three repositories use `main` only. Git branches identify the development line. Each consumer pins an exact Core revision independently. A matching product version cannot establish binary identity.

| Checkout | Source of truth | Read-only check from the checkout root |
| --- | --- | --- |
| Image2Project | VERSION, RELEASE.json, host manifests and skills/image2project/scripts/desktop.lock.json | `npm run version:check` and `node scripts/sync-dsh-skill.mjs --check` |
| Image2Project-Core | VERSION, package.json, src/manifest.js and the runtime inventory | `npm run version:check` and `node scripts/project.mjs --describe` |
| Image2Project-Cloud | package.json, core.lock.json and the service descriptor | `npm run version:check` with the pinned package installed |

For the pre-MVP alignment, desktop uses Core `5df9812` and Cloud uses `6f0d590` with its original journal layout. Read the locks for full identities. Recheck the installed dependency at build time. Test a Cloud pin change with a separate storage root and the complete remote contract before switching it. A clean branch list does not require changing either consumer's dependency.

Use the build manifest and installer digest to identify a desktop build. A source checkout, a verified candidate and a host's active installation can differ. Changing the checkout never authorizes changing a running host, project or service.

## Desktop build

Use Node 20+, Python 3.10+ and access to the pinned Core checkout. Install local CAD dependencies separately if required.

~~~sh
npm install --ignore-scripts --no-audit --no-fund --no-package-lock
npm run version:check
npm run sync:dsh-skill
npm run build
npm run verify
node skills/image2project/scripts/image2project.mjs project-check
~~~

When using a local-only Core commit, the remote Git dependency may be unavailable. Export that exact committed tree into `node_modules/image2project-core` without symlinks before building. Retain the source commit so the pin can be reproduced. The build checks the dependency commit and runtime digest in desktop.lock.json, the domain file hashes and the engineering schemas. The distribution contains the selected runtime files. Installation requires no Core checkout or engineering account.

## Engineering ownership

Host adapters share one local project entry point. The Python session checks project identity, revision and request IDs under the journal lock. The plugin resolves project commands and proposed layouts. Core validates structured parameters and computes the bound engineering report. The desktop stores the verified report before publishing the revision. The [three-party review](COLLABORATIVE-REVIEW.md) combines a host assessment, plugin consistency checks and Core findings without rewriting the original design. A delivery must pass the complete inventory, quality and audit checks. A failed operation stays on this device.

The standalone Core service is a separate interface for operators. Its protocol and commands are documented in [Core](https://github.com/ForeverThinking-Owl/Image2Project-Core). See [execution boundaries](LOCAL-RUNTIME.md) for desktop behavior and [release verification](#release-verification) for packaging.

## Release verification

Run the desktop build above from a clean checkout. Use Git, Node 20+ and Python 3.10+. Change the product version only for a release using `npm run version:set -- "$NEXT_VERSION"` before building. Run `npm run build:installer` for the installer ZIP. The build verifies the dependency, tool schemas and module hashes. Compare the manifest and installer digests across clean builds.

### Stage a private release

Use a clean checkout. For a verified export without Git metadata, supply I2P_CLIENT_REVISION with the full source commit. Choose a new absolute output directory outside the checkout.

~~~sh
npm run release -- --out "$OUTPUT"
npm run release:verify -- --out "$OUTPUT" --verify "$RECEIPT_SHA256"
~~~

The output contains client/ and RELEASE.json. Retain the printed receipt SHA-256 independently. Verification checks that digest, the manifest, the Core identity, the installer and every package file without running transferred code. Check first launch, host registration, offline calculations, project isolation, measurements, review, export and tamper rejection before distributing. Release staging never publishes or deploys.

### Rollout and recovery

Run isolated protocol checks in a temporary workspace. Exercise the [installed host](INSTALL.md#live-session-acceptance) separately. Confirm project isolation, stale revision rejection, unchanged evidence after read-only reviews and local operation with sharing disabled.

Before switching an installed host, retain its previous package, connector settings, complete Workspace and Config together. Verify a copy outside the live project store. Stop rollout on hash mismatch, changed historical checks, missing failure evidence, unrequested writes or unauthorized external traffic. Keep the failed copy for diagnosis. Reconnect the last verified compatible package using the host's normal approval process. Test older readers on a copy first. Preserve new advisory records even when an older viewer cannot display them. Never rewind a live project by rewriting its HEAD or re-signing historical artifacts.
