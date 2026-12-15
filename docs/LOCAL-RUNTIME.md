# Desktop execution

The desktop runs panel project commands locally by default. Installation needs Node 20+ and Python 3.10+ with SQLite. In a source checkout run npm run build before testing. The build verifies the Core pin and the exact subset in desktop.lock.json. The installed client needs no Core checkout. It includes the Python project application, journal implementation, standard mathematics, selected CAD adapters and a self-contained review viewer. Keep the installer and its receipt private until distribution of this subset has been approved.

## First connection

After host approval and any required reload, call i2p_project_continue with project_id workspace. Show workspace.index. Calling environment separately verifies workspace writes, evaluates the shelf-beam algorithm and probes the CAD interpreter. This is a local test. A successful installer test cannot confirm registration in the current host session.

Use project_id recent with optional search to find a name, label or ID. Review the selection, then pass guide.resume unchanged when editing. Changes require the current expected_revision. Keep request_id stable when retrying. Project identities and design decisions come from pinned Core. The local adapter stores the Core reference with each revision. A failed local check never enables network fallback.

## Optional CAD

For STEP, PDF and DXF export use a reviewed local interpreter with CadQuery, ezdxf and ReportLab. Set I2P_CAD_PYTHON to its absolute executable path before starting the host if it differs from the desktop Python. No automatic installation. Confirm the displayed design before export. Check state EXPORTED, the manifest and the audit. If export fails, resume the reviewed revision, resolve the missing dependency and retry. Design review and simulated inspection never release production.

## Ownership and privacy

New projects have a .local-core owner record and immutable revision files in the project store. Preserve the entire workspace and Config when backing up. Avoid concurrent access by older plugin versions. Unmarked mirrors are never promoted to writable local journals. With I2P_OFFLINE=1 you can view their locally verified heads and history. Full legacy actions still need the original service, workspace key and user authorization. The default HTTPS origin is https://foreverthinking.cn. Its temporary retention defaults to 24 hours of inactivity. An expired mirror cannot establish inventory reservations or recover missing specimen evidence.

I2P_PROJECT_BACKEND=remote is an operator compatibility setting for deliberately creating or restoring v1 projects. It never moves a local project. An unrecognized project ID fails closed in normal mode. Legacy requests may send the brief, parameters, selections, observations, actions and supplied measurements. Do not include images, local paths, credentials or conversations. Keep separate authorized origins and credentials. A replacement service cannot restore an old session.

New notebooks default to local storage. Existing automatic sharing choices are preserved separately for knowledge and requests. Review the switches on Home. Enable I2P_OFFLINE=1 before launch to block plugin service traffic and submissions. Restart the host and viewer when changing these settings. Model calls, browser links and host network policies are separate.
