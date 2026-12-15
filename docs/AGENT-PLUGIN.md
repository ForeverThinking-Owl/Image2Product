# Agent plugin MVP

Image2Project runs locally as a plugin of the user's agent. The host supplies the session model, conversation, tool selection and permissions. There is no model identifier, provider-specific chat loop or model API key in the panel workflow. A text model can use structured inputs. Image interpretation requires actual host vision or user observations. The host needs local tool access through a native adapter, MCP stdio or the CLI, plus a way to deliver local files. A remote chat session without those capabilities cannot run the plugin.

## Start the plugin

Use one [host entry point](PLATFORMS.md). On first connection the desktop Agent calls `i2p_project_continue` with only `{"project_id":"workspace"}` to locate or initialize the local workspace. Return `workspace.index`. This desktop-only request works offline and never enters the engineering queue. New desktop projects run in the local workspace using the pinned Core subset. Local calculation, revision history and design review work offline. STEP and drawing export require a compatible local CAD environment. Never switch a failed local job to a remote service. Existing service-managed projects still use https://foreverthinking.cn or the configured HTTPS origin. Explain the transfer and obtain authorization before using that route. It sends a short brief, selected product IDs, design parameters, observations, actions and any supplied inspection facts. Keep source images, paths, conversations, secrets and unrelated files out of tool inputs. The host interprets images and has its own network policy.

From an extracted portable plugin use these commands. For the standalone Skill use scripts/image2project.mjs in its own directory.

~~~sh
node skills/image2project/scripts/image2project.mjs workspace
node skills/image2project/scripts/image2project.mjs mcp-config --project
node skills/image2project/scripts/image2project.mjs project --input request.json
~~~

The second command prints local configuration and leaves host settings untouched. The third sends one JSON object and selects continue when project_id is present. The same actions can be used directly by the model through native tools or MCP. Send short requests. Templates below use placeholders for actual IDs and revisions.

## First use and capability negotiation

Run i2p_project_continue with only project_id set to environment for a setup check. CAD probing is separate from project creation. The CLI project-check also prints the tool names, version and runs root. These operations may create the local data directory and a temporary write test. No design or inspection event is created by the setup check.

This runs a local arithmetic probe and checks the CAD interpreter. It does not probe the cloud.

## Session protocol

1. For panel work call i2p_project_start with a minimal brief. Use observations for provisional structure and changes only for actual requirements. A supplied image is archived locally. There is no automatic vision or data transfer.
2. Use view guided where it is not the host default. Read guide.actor, guide.instruction, next, known, assumptions and audit.priority. For COMPLETE_BRIEF use available evidence before asking one combined question for material geometric choices. Keep optional service, rate and inspection unknowns visible. Never substitute trial values for verified evidence.
3. Present files.overview for decisions and files.review for interactive edits. The overview is a local snapshot beside the project journal. Its relative links depend on that journal. Send the portable package for independent use after export.
4. Copy guide.resume into the next i2p_project_continue request. Include the displayed expected_revision with edits, approval and export. Send explicit approval only for that exact revision. A rejected edit keeps the old design. A stale response requires fresh review. Use a distinct request_id per intended change and reuse it on a transport retry.
5. After approval and a request for export, the host can submit approve and export. Check state EXPORTED and audit.delivery VERIFIED before presenting files.folder and files.report. Audit and specimen replay run automatically in guided mode. Distinguish engineering decisions from verified files. Review assumptions, appearance, real hardware, service loads and physical acceptance separately.
6. After cancellation or timeout, resume by exact ID first. RESUME indicates an active export lease. RETRY permits retrying a failed execution after the cause is corrected. Repeated successful exports retain the original package. A fresh edit creates a draft and removes the earlier package from the current result.

| Request to continue | Result |
| --- | --- |
| project_id only | Current snapshot with the latest revision |
| project_id set to recent | Up to 50 local entries, most recently revised first. Optional search matches name, label or ID |
| reply set to history | Recent design changes |
| reply set to a part ID | Dimensions and available drawing, stock and inspection references |
| reply set to drawings, materials, assembly, quality or delivery | Relevant files and selected records |
| reply set to audit | Live integrity and risk summary |
| view set to full | Detailed compatible records for a focused investigation |

Guided endpoints require revision checks for changes even when requesting full detail. A model switch does not change the revision. For a different harness on the same trusted computer, configure the same absolute I2P_RUNS_ROOT or I2P_HOME. A configured DSH runsRoot takes precedence. Keep different users in separate roots. Recent identifies the owner of each saved project. Cloud copies may be stale.

## Acceptance procedure

Use a clean local installation, request the environment, create a panel draft, revise a finish and an interface, then try approval against an older revision. Verify that it is rejected. Restart the client, recover the exact ID, inspect the current revision and obtain explicit approval. Export and verify the delivery directory, drawings, STEP readback and grouped engineering results. Test a missing dependency and repeat in a second harness against the same root. Check the model's ability to use tools, visual fidelity, moving hardware and physical evidence separately. An adapter test cannot establish the behavior of every client and model combination.
