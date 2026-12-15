# What runs on this computer

The desktop installer contains the portable agent plugin and native DSH adapter. Both use the same pinned Core. The engineering routines, local CAD adapters, viewer assets and reference catalog remain available on this computer. Full CAD requires local dependencies. See [Workspace](WORKSPACE.md) and [Privacy](PRIVACY.md).

| Operation | Execution and data |
| --- | --- |
| Create, change, review, export and recover | Local files. The plugin never sends these actions to a remote engineering queue. Host-provided vision and chat follow the host's own policies. |
| Browse projects | The viewer serves the local workspace on loopback. Its private URL is not a public website. |
| Export a design | New deliveries use folders and a checked manifest. For earlier jobs, the reader checks the original loose files against their manifest. There is no automatic conversion. |
| Send a note | A short, structured observation, formula or request may go to the ForeverThinking intake. Automatic submission defaults on in new workspaces. Use Home to disable both categories, or manage them separately. Manual submissions require confirmation. |
| Check connectivity | A user-initiated check contacts the intake. Clicking a website link opens an external page in the browser. |
| Optional extended tools | The full tool registry includes client adapters for approved external models and public provider metadata. The guided project workflow does not invoke them. |

Set I2P_OFFLINE=1 before starting the host and viewer to suppress intake, Tripo and online capability refresh requests. This does not change the host agent's own network behavior or prevent the browser from following external links.

The service gateway, queue, authentication, website, intake server, review console and deployment configuration are distributed separately. No service credential or public listener is required for local design.
