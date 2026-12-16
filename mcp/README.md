# Repository-local MCP

software.json is the first-party engineering software MCP configuration template. Replace REPOSITORY_ROOT with the actual absolute local path. Alternatively run node skills/image2project/scripts/software-mcp.mjs. It exposes a guarded subset of the shared registry; avoid duplicate registration with the full MCP.

Models prefer official APIs; engineering software prefers trusted MCP, then API/SDK/CLI. See the reviewed connection pins in the Python connector inventory (i2p_connectors/inventory.json). Run i2p_connections_refresh to inspect upstream metadata and local CadQuery dependencies and Blender executable. A public document change is not a verified new callable tool. Third-party software MCP candidates require explicit review of license, tools/list, schemas, permissions and actual outputs.

npm run vendor:mcp -- freecad-mcp or blender-mcp checks out the reviewed commit locally, without installing or enabling it. Source remains outside distribution. No automatic update or execution of downloaded code.

The guarded software MCP subset includes i2p_external_artifact_import and i2p_provider_result. It accepts only the registered local file-exchange contract; it neither calls another MCP server nor reads remote URLs. See [external intake](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/EXTERNAL-ARTIFACT-INTAKE.md).
