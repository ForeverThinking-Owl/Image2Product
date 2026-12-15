# Desktop releases

Build and verify the plugin from the desktop repository and its pinned Core dependency. No other source checkout or deployment credentials are needed. Keep generated packages outside source control.

## Prepare the build

Use Node 20+, Python 3.10+ and Git. Check out the exact Core dependency as described in [Core boundaries](CORE-SERVICE.md). Update product versions together only when cutting a new release.

~~~sh
npm run version:check
npm run version:set -- "$NEXT_VERSION"
npm run sync:dsh-skill
npm run build
npm run verify
npm run build:installer
~~~

The build verifies the dependency and selected module hashes against desktop.lock.json, checks tool shapes and annotations, then constructs the four adapter packages and installer. Only the field note action declares external access. The desktop build manifest includes the Core identity and the exact file inventory. Compare digests from independent clean builds.

## Stage a private release

Use a clean checkout. For a verified export without Git metadata, supply I2P_CLIENT_REVISION with the full source commit. Choose a new absolute output directory outside the checkout.

~~~sh
npm run release -- --out "$OUTPUT"
npm run release:verify -- --out "$OUTPUT" --verify "$RECEIPT_SHA256"
~~~

The output contains client/ and RELEASE.json. Retain the printed receipt SHA-256 independently. Verification checks that digest, the manifest, the Core identity, the installer and every package file without running transferred code. Check first launch, host registration, offline calculations, project isolation, measurements, review, export and tamper rejection before distributing. Release staging never publishes or deploys.
