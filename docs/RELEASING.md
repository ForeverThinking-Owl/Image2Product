# Release engineering

The desktop and Cloud ship as a coordinated product version. Core has a separate version, protocol, commit and runtime digest. The local runtime pin in desktop.lock.json can advance independently of the legacy service pin in core.lock.json. Keep both unchanged for a packaging-only change. See [Core upgrades](CORE-SERVICE.md) for engine changes.

## Prepare a version

Use Node 20+, Python 3.10+ and Git. Start with matching versions in the desktop and Cloud checkouts. Install the exact private Core dependency in each with `npm install --ignore-scripts --no-audit --no-fund --no-package-lock` or use a verified offline copy. Never include credentials or state in a checkout.

~~~sh
npm run version:check -- --cloud ../Image2Project-Cloud
npm run version:set -- "$NEXT_VERSION" --cloud ../Image2Project-Cloud
npm run build
npm run verify
~~~

Set NEXT_VERSION to an increasing X.Y.Z or X.Y.Z-alpha.N, beta.N or rc.N version. The tool checks every registered version before editing manifests, runtime, workspace, channel and guides. Review both diffs and commit them before assembling a release. Revert changes through source control. Never reuse a distributed version.

All build aliases assemble the same four adapter folders, single desktop installer and BUILD.json in dist. The adapter file lists are closed. Review desktop.lock.json before each Core upgrade. The release must match every approved file hash, including the generated offline viewer. The installer contains readable Core modules. Treat the package as a private distribution. The client build stages under build/building, checks every output, then moves the prior dist to build/previous. These are reserved generated directories. After an interrupted build confirm that no builder is active before moving a stale build/building aside. Restore build/previous if dist is missing. The next build also handles a missing dist. Keep durable releases elsewhere.

## Stage a private release

Use two clean Git checkouts. For verified source exports without Git metadata only, supply the full independently checked I2P_CLIENT_REVISION and I2P_CLOUD_REVISION commits. These inputs are assertions and cannot prove the origin of an export. Use an unused output directory outside both trees.

~~~sh
npm run release -- --cloud ../Image2Project-Cloud --out "$OUTPUT"
npm run release:verify -- "$RECEIPT_SHA256" --out "$OUTPUT"
~~~

Record the first command's sha256 separately and use it as RECEIPT_SHA256 when verifying a copy. It authenticates the release only when obtained through a trusted channel. The verifier hashes all three inventories without executing any transferred scripts. The release directory is exposed only after validation. Neither command publishes or deploys.

| Output | Audience |
| --- | --- |
| client/Image2Project-G44.mjs | Desktop users. Supply the installer_sha256 separately. |
| client/BUILD.json and four adapter folders | Host-specific installation and integrity checks |
| engineering/ | Private Linux compute host only |
| field/ | Independent website and intake host only |
| RELEASE.json | Operator receipt with both revisions, Core lock and service manifests |

## Acceptance and rollback

Compare independent clean builds. Check installer digest, --verify, first start and repeated installation. Verify the local viewer, private workspace, host discovery, the offline arithmetic probe, local edits across restarts and honest missing-CAD diagnostics. Use isolated HTTPS to exercise create, revise, stale rejection, approval, export and byte parity. Test quotas, pause, restart, website intake and review separately. Check the [service activation procedure](https://github.com/ForeverThinking-Owl/Image2Project-Cloud/blob/main/PUBLISH.md) before authorizing a deployment.

Retain the previous trusted release set. To revert a client, close the viewer, run its previous verified installer against the same workspace and select the original plugin in the host. Preserve all local files. Check journal compatibility first. Coordinate with service operators if the Core lock changed.
