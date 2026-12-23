# Image2Product desktop setup

## Windows x64 preview

The host supplies reasoning and vision. Model projection and final PDF preview require the matching bundled native canvas. Ordinary saves do not render pages. No external CAD installation is required.

Use the private candidate built for this OS and architecture. Verify the SHA-256 against the independent build receipt, extract the installer and use Node 24 or later. Run these commands only for an authorized local installation.

~~~sh
node Image2Product-G44.mjs --verify
node Image2Product-G44.mjs --detect
node Image2Product-G44.mjs --setup
~~~

## Agent-assisted installation

Select a host with the user. Close the desktop host before changing its registration. Leave trust prompts and security settings to the user. For local-only setup use --no-open. To register one authorized host use --connect with workbuddy, pi, codex, qwen or dsh. Verify the same registration with --check and its name. See [platforms](PLATFORMS.md). The desktop installer does not install a model or sign into an account.

## Independent upgrade

Keep a verified earlier installer. Preserve the workspace and profile. Review managed settings, then reconnect with the desired compatible package. Conflicting custom settings require manual reconciliation. Use --disconnect and the host name to remove matching installer-managed entries only. For DeepSeek Harness use its own plugin manager. Keep project history and shared builds. Old runtime kits have no automatic migration guarantee.

## Reconnecting after the rename

New installations use Image2Product. The installer recognizes existing workspace markers and leaves historical snapshots unchanged. Reconnect only the chosen profile. Managed, unmodified WorkBuddy, Codex, Pi and Qwen entries can be replaced after validation. If both registrations exist, or a skill or entry has local changes, reconcile the conflict first. For DeepSeek Harness, remove the previous registration through its own plugin manager before adding the new package. To roll back across the rename, disconnect the current managed entry first and reconnect the verified prior build. Keep your original workspace path.

## Live session acceptance

In a fresh host session record its version, model, connector identity and installed build. Check discovery, calculation, workspace, project creation, revision, restore and delivery. Verify the chosen user image in the real host. A local fixture cannot replace these checks.

## WorkBuddy version checks

Use --check workbuddy after reconnecting. Restart the host and confirm its observed build and registered skill. If the host still reports a previous build, finish active work and exit normally before reopening. Preserve custom settings.

## Troubleshooting and privacy

Never replace a customized profile or launcher. Record an error and the affected build, excluding private paths and session links. Keep the original project on failed imports. Distribute only after independent review.
