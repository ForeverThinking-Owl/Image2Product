# Image2Project

**Version: 0.14.0-alpha.1 — development baseline.** An industrial design and manufacturing plugin for general-purpose agents, not a new general-purpose agent or a CAD/CAM replacement.

The central assets are the deterministic mathematical library, classified mathematical knowledge catalog, versioned Product IR and provider gateway. See [mathematical knowledge and precision](docs/MATH-KNOWLEDGE-AND-PRECISION.md) for the nine knowledge kinds and eight-decimal presentation policy. The host can interpret images, retrieve technical specifications and propose creative designs. The plugin computes, records and verifies engineering data and actual artifacts.

Exactly three delivery channels: **Web appearance preview, 3D-print prototype, and engineering documents.** The parameter-review page is an auxiliary interface, not a fourth delivery. A digital check is not manufacturing approval.

## Iterative workflow

Recognition → specialist 3D candidate and early unapproved Web review → mathematical solving and parameter confirmation ⇄ renewed recognition, model generation and engineering software ⇄ three final deliveries → optional hardware connection. User, software and hardware feedback may return to an earlier stage. Preserve unchanged inputs; use i2p_iteration_feedback and i2p_project_history. A changed design creates a reviewed Product IR revision; re-execution creates another job.

Acquire parameters proactively: existing requirements and project history, actual image evidence, registered mathematical deductions, manufacturer/standard-part/material references, then reasoned design proposals. Ask only unresolved important decisions and consolidate confirmation. Never fabricate measurement facts or engineering formulas.

## Implementation direction

Prefer Python for new domain logic, engineering workflows and software adapters; use the Python math registry and reviewed standard-library, scientific or C/C++ backends as appropriate. Keep JavaScript for necessary host/transport/browser integration and historical compatibility. Existing JS modules are migrated incrementally with parity tests rather than rewritten wholesale. See AGENTS.md and docs/ARCHITECTURE.md. The current local installation still requires Node.js for existing host interfaces. Migrated domain operations require Python 3.8+ with no additional runtime package. Use I2P_PYTHON or DSH pythonPath; the doctor probes the actual domain protocol. The domain source package has its own pyproject.toml, internal module boundaries and wheel build check. The Python application layer now manages reviewed revision persistence, HEAD and transition history through a typed file repository port. Existing host canonical bytes and hashes remain unchanged. See docs/adr/0001-python-modular-core.md.

## P0 development increment

Host-provided reference annotations can now declare original raster identity, origin and limitations. The reference route checks native-preferred projective rectification against the established compatibility calculation; it does not add a vision detector or claim measured accuracy. The offline parameter form refreshes stale generated-shape suggestions after anchor edits without overriding independently supplied values. These changes retain the existing algorithm, tool and release contract versions.

## Current scope

- First industrial profile: open rectangular panel-furniture cabinet, fixed equally spaced shelves, optional applied back. Annotated photograph fitting, six independent nominal dimensions, offline HTML review, CAD assembly/parts, GLB/HTML, scaled STL, nominal panel schedule and projection SVG. No automatic image landmark detector, complete production drawings, validated joinery/material/load, or production release.
- Shape-to-parameter bridge: verified preview receipts, reviewed semantic axes and an independent anchor provide native-preferred overall dimension suggestions; current input, image and specification evidence takes priority. The saved cabinet revision records the shape reference and the confirmed-versus-predicted dimensions.
- Shape-first mesh route: archived images, reviewed recognition and constraints, guarded Tripo API, immediate unapproved Web candidate preview with optional local static-mesh proportion inspection, then iterative review, six Blender views, accepted model and final HTML/STL/A3 overview. Meshy remains unconnected. Template-based sewing patterns are separate; the built-in teddy-bear-v7 is not automatic photo-to-pattern reconstruction.
- The capability inventory describes 64 providers, not 64 connected services. Tripo has dedicated REST tools; cadquery.assembly is the current unified gateway adapter. Hardware profiles and fit checks do not connect or control actual machinery.

## Local installation

Install Node.js 20 or newer. Python 3.8+ is required for the migrated domain, application and mathematical services. Pillow, a suitable font, Blender, CadQuery and trimesh are required only for their relevant capabilities. Build the optional C++17 kernel with CMake. Install from an authorized local checkout of this private repository.

~~~sh
npm install -g .
image2project --version
image2project doctor
image2project tools
image2project call i2p_capabilities
npm run build:native
npm run test:native
~~~

The Python math execution service owns registry-driven backend selection and native binary version/hash verification. The standard native build or I2P_NATIVE_KERNEL (absolute executable path) enables existing native-preferred routes. Python standard-library fallback is implemented for eight simple algorithms when the native binary is absent. Ten algorithms have Python-owned typed input/output adapters (including two native-required algorithms); six retain typed host/native compatibility codecs, and the composite reference fit remains host compatibility. NumPy, SciPy and SymPy appear as optional metadata only, not executable backends. See [ADR 0003](docs/adr/0003-mathematical-execution.md). Fourteen algorithm contracts prefer C++, two require it, and one remains JavaScript-only (full image-to-cabinet reference fitting). Use I2P_REQUIRE_NATIVE=1 to require the binary for migrated contracts. Cabinet preflight, layout and nominal face contacts prefer native execution; actual backend provenance is recorded for each calculation. Layout and contacts retain exact compatibility checks for stored revisions. Configure I2P_CAD_PYTHON for the dedicated CadQuery/trimesh environment. Reviewed Linux/Python 3.12 dependency versions are in requirements/. See [native kernel](packages/dsh-image2project/native/README.md).

## Host adapters

| Host | Entry |
|---|---|
| Pi | Pi package / shared Skill and CLI |
| Claude Code | .claude-plugin/plugin.json and .mcp.json |
| Codex | plugin.json and mcp.json, or local MCP/Skill |
| WorkBuddy | Standalone Skill ZIP and local connector |
| QwenWork | Standalone Skill ZIP and local connector |
| Doubao | Desktop-specific plugin and CLI connector |
| DeepSeek Harness | packages/dsh-image2project native plugin |

See [platform installation](docs/PLATFORMS.md). Actual host installation and permissions must be checked; these local adapters do not imply mobile or cloud execution support.

## Connections

AI models prefer official APIs; engineering software prefers trusted MCP, then API, SDK or CLI. Data services and hardware are independent. Discover registered providers using i2p_capabilities and refresh the chosen provider using i2p_connections_refresh. Upstream changes require review, not automatic upgrades. See [local MCP](mcp/README.md) and the connection lock in the shared core.

## Project organization and verification

Read [AGENTS.md](AGENTS.md), [project layout](docs/PROJECT-STRUCTURE.md), [CHANGELOG.md](CHANGELOG.md), [RELEASE.json](RELEASE.json), [architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md), [five-stage workflow](docs/FIVE-STAGE-WORKFLOW.md), [algorithm governance](docs/LAYERS-AND-ALGORITHMS.md), [furniture implementation](docs/FURNITURE-FIRST.md) and [delivery contract](docs/DELIVERY-CONTRACT.md).

~~~sh
npm run check:release
npm run build:native
npm run test:native
npm test
npm run test:core
npm run test:model
npm run build:packages
~~~

The model test uses mock Tripo and requires Blender for real rendering and exports. CAD tests require actual CadQuery and trimesh; set I2P_REQUIRE_CAD=1 to disallow a missing-dependency skip. See the verification workflow and exact-commit CI records. Local builds are not published.

CLI/MCP data defaults to ~/.image2project/runs; configure I2P_HOME, I2P_RUNS_ROOT and I2P_WORKSPACE for shared access. Set TRIPO_API_KEY in the environment or ~/.image2project/tripo_api_key.txt. Never commit credentials or run data. I2P_PYTHON, I2P_BLENDER, I2P_FONT, I2P_TRIPO_DOMAIN and I2P_TRIPO_MODEL configure optional engines. DSH retains its configured root and credential settings. See [privacy](docs/PRIVACY.md).

MIT License.
