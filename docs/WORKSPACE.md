# Local desktop workspace

Use the installed desktop plugin or run the distributed installer with Node 20 or later.

~~~sh
node Image2Project-G44.mjs
~~~

The installer checks every packaged file, installs the portable plugin and the native DSH adapter under the user's Image2Project configuration directory and opens the workspace. Run it again to reopen the same installation. Use --no-open to print the local paths instead. No account, public port, model API key, cloud upload, telemetry, automatic dependency installation or host configuration edit is required. The host model has its own data handling and pricing. For strictly local work choose a local host model, set I2P_OFFLINE=1 before launch and turn off Agent submissions on Home. The installer contains the pinned private runtime. Distribute it only where authorized. Maintainers with access to Core can build it using npm run build:desktop.

## Connect once

Use the native plugin directory printed by the launcher with a compatible desktop agent, or import image2project.mcp.json from the workspace for local stdio. Do not enable two copies in the same agent. The desktop start command also creates the config. A native host can initialize the workspace without that file. The standalone CLI uses the same local store.

~~~sh
node skills/image2project/scripts/image2project.mjs local --open
node skills/image2project/scripts/image2project.mjs project-check
~~~

Python 3 is required. Use Python 3.10+ for full workflows. Local CAD and drawings require the reviewed CadQuery/OCP, ezdxf and ReportLab installation. A missing dependency must leave the affected operation unavailable. No cloud fallback. WorkBuddy and other hosts need a local runtime and permission for stdio or CLI. An isolated remote shell will create files on the remote host.

## One product per project

The host recognizes the selected objects. For each target call i2p_project_start with its own brief and selection containing source_id, target_id and an optional label. Assign stable IDs once per scene and object. Use separate targets even for identical labels. Reselecting the pair returns its current project. One design change belongs to the same target and creates a revision. Use the returned guide.resume including its binding for each edit, approval or inspection. A different image needs a different source ID. A label or workspace rename never changes identity. Unbound single-project calls still work.

## Finding work

- New installations use ~/Image2Project/index.html, Projects and Documents. Existing journals under ~/.image2project/runs stay in place. Fresh installs with I2P_HOME use Workspace/Projects under that home. Existing runs stay in place. Other I2P_RUNS_ROOT stores have separate indexes under Stores. Back up the journal and the workspace together. Old compressed snapshots are left untouched and cannot be imported. Each product has a stable directory. Use the workspace to browse its named revisions and deliveries.
- The home gallery searches names, IDs, briefs, version messages and engineering filenames. Select a version to inspect its original design and checked files. New exports use files.folder. Use the live project audit before relying on deliverables. Preserve the exact directory and manifest. Never add reference material to a sealed folder.
- In the live workspace, rename, star, archive or restore a project. These actions affect catalog.json only. They never authorize, delete or change a design. Archiving filters the gallery. It does not remove the journal from the agent's recent list.
- Use Deliveries to find checked exports across projects and revisions. Copy the directory path to open the original in your file manager.
- In the live References view choose files to copy into Documents. Existing files are never replaced. Alternatively, drop supporting PDF, TXT, Markdown, CSV, PNG, JPEG, WebP, GLB, DXF and STEP files in Documents, including subfolders. Refresh to see files up to 64 MiB each. Links and hidden files are excluded. The viewer never treats reference material as verified project evidence.
- The interface uses system language preferences, with a browser fallback when unavailable. Chinese locales select Simplified Chinese. Other locales select English. Use the language button to switch views. Project evidence, standard identifiers and exported originals are preserved. Chinese knowledge summaries accompany the original engineering text.

## Privacy and recovery

The viewer uses a random loopback port and a private session address. It stops after 30 idle minutes. Open index.html for the offline snapshot or run the plugin again. Set I2P_LOCAL_WEB=0 before launch for offline indexing only. Do not share the index, local URL or settings. All workspace users and host tools must be trusted. The server accepts reference imports, catalog and contribution actions from the same origin and serves listed assets after hash checks. It has no general filesystem, deletion, machine or execution endpoint. A blocked local network can leave the offline page available. Corrupt projects can be skipped. Review reported gaps in the agent, preserve a backup and never fix a hash by hand.

## Field experience

Visit the official [ForeverThinking site](https://foreverthinking.cn/manufacturing/) or use Contribute on the live desktop. Check connection explicitly probes the fixed HTTPS endpoint without a project identifier. Set I2P_OFFLINE=1 before starting the viewer to disable probes and submissions. The home page and knowledge catalog link to the editor. Use one of the following paths.

- The website requires an explicit internal-review confirmation. A local copy of the website is preview-only.
- In the workspace, save a short draft, check its contents and confirm submission. Copy to edit. Incomplete formulas need the applicable conditions and unit definitions before sending.
- In a capable host, i2p_experience_capture accepts a structured summary from the agent without access to the conversation log. The host identifies first-hand knowledge. It may not call the tool on every turn. Capture cannot grant consent. Manual submissions and retries require confirmation. Two optional workspace switches govern future agent notes. The knowledge switch covers only observations and formulas with conditions and evidence. Requests have a separate setting and require an explicit improvement statement. Both default on for new notebooks. Existing notebooks retain the prior knowledge choice and start requests off. Home shows current automatic sharing and a one-click off action. Contribute controls each scope independently. An automatic channel marker describes the transmission mode, not proof of individual authorization. The switches share a limit of six automatic attempts per rolling day. Enabling either never sends old drafts. Disable each independently. Restart the viewer and host after upgrading or changing offline mode.

Choose Request to describe a missing capability, usage scenario and desired outcome. A request cannot contain a formula. The request envelope uses foreverthinking.request/1 on the same intake. Existing observations and formulas retain foreverthinking.experience/1. An older intake may decline a request. Keep the local note until a receipt is confirmed.

The notebook is a private SQLite file in the workspace with a 200-record limit. Never sync or share a whole workspace. A receipt means private intake, never public release or engineering validation. A lost response leaves an attempted note. Retry manually with its original ID. Do not create a duplicate. No automatic retry or redirection occurs. Do not submit proprietary material. Basic filtering cannot identify all private information.
