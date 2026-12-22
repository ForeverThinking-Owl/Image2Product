# Image2Project

Image2Project helps a host agent turn a selected subject in a reference photo into an editable design with production design documents. The host chooses modeling tools, proposes the hidden construction and checks the result against the image. The first detailed workflow covers rigid panels and assemblies. Arbitrary freeform manufacturing documentation remains an MVP goal. Cost, sourcing and actual production are separate from the default design task. Version `0.72.0-alpha.1` is the development baseline. A design review, a verified file package and a physical inspection are separate outcomes.

## What to commit

Keep only files needed to build, run, maintain or explain the product. Keep personal settings, original user inputs, private data, credentials, ad hoc investigations, generated project outputs, logs, backups and installers local. For a required product asset, review ownership and distribution rights and add a narrow exception to [.gitignore](.gitignore). Never force-add private material.

## Connect a desktop agent

On Windows x64, the [preview installer](docs/INSTALL.md#windows-x64-preview) provisions a private runtime with CAD, PDF and DXF support after consent. The Windows x64 full ZIP includes the dependencies for offline setup. For manual setup use Node 20+ and Python with SQLite (3.11+ for Codex setup, 3.10+ for WorkBuddy). For image markup and candidate review, install Pillow 9.1+ in the selected Python environment. Verify the supplied installer against its trusted receipt. After authorization, connect one host. Use the host’s own model selection. The first image-to-design acceptance run targets WorkBuddy with DeepSeek. The example below connects WorkBuddy.

~~~sh
node Image2Project-G44.mjs --verify
node Image2Project-G44.mjs --connect workbuddy
~~~

Respond to any trust prompt in the host. Start a new session if needed. Ask the agent to open the workspace. Its first call is `i2p_project_continue` with only `{"project_id":"workspace"}`. Use `workspace.access` for the browser launcher and `workspace.index` for the offline index. Keep the session URL private. See [host adapters](docs/PLATFORMS.md) for native, MCP and CLI options.

## Start a design project

1. Use host vision to select the subject, preserve its source and define the features, use and constraints that matter. Propose the construction and only ask for decisive missing requirements.
2. Call i2p_project_start with {"brief":"Design a reading lamp","request_id":"lamp-01"}. All new projects use the same [workspace](docs/WORKSPACE.md#open-designs). No layout or Product IR is required. Choose a modeling tool, save editable source and capture a mesh via i2p_project_continue.
3. Use i2p_observe to inspect geometry and i2p_record to bind conditional calculations to a revision. Modify the source, regenerate, compare and recalculate. A mesh alone cannot identify a load path or machining intent.
4. Use i2p_project_continue with rebuild and panel.analyze or profile.design to regenerate [production design documents](docs/WORKSPACE.md#production-design-files). Report the actual files, remaining engineering gaps and inspection requirements separately. No approval, procurement, machine operation or physical verification follows from generating drawings.

### Standalone engineering

Use i2p_discover and i2p_compute without creating a project. The same catalog is available from a trusted installed skills/image2project/scripts directory via the CLI and Python SDK.

~~~sh
node image2project.mjs tools list
node image2project.mjs tools describe engineering.shelf_beam
node image2project.mjs compute engineering.shelf_beam --input beam.json
~~~

~~~python
from image2project import engineering

beam = engineering.compute("engineering.shelf_beam", span_mm=1000, depth_mm=300,
                           thickness_mm=18, total_load_N=100, elastic_modulus_MPa=3000)
print(beam["max_deflection_mm"])
example = engineering.example("panel.analyze")
study = engineering.analyze_panel(example)
print(study["report"]["status"])
~~~

These inputs are synthetic. The 36 catalog entries comprise 17 registered calculations, eight additional mechanics, assembly and tolerance operations, eight views of the shared panel solver, profile design and two CAD jobs. The SDK exposes optional Product IR via analyze_panel. Panel estimates require an explicit request. The host owns all decisions about the relevance of the calculation and its assumptions.

## Who does what

The **host agent and Image2Project** lead the project. The host reasons about use, missing information and alternatives. The plugin manages the product model, revision history, review tasks, engineering tool calls, Web views and digital delivery. The plugin includes [17 local engineering methods](docs/PROJECT-STRUCTURE.md#local-calculations) and their knowledge entries. All layouts come from explicit inputs. The Windows x64 kit includes CadQuery for [solid CAD operations](docs/PROJECT-STRUCTURE.md#local-solid-workers). Manual installations need a compatible Python environment. The desktop owns the journal, review orchestration and delivery packaging.

## Project organization and packaging

Read [repository instructions](AGENTS.md), [project layout](docs/PROJECT-STRUCTURE.md) and [release metadata](RELEASE.json). Prepare the offline viewer using [client build instructions](docs/PROJECT-STRUCTURE.md#desktop-build). Then run the following commands from the plugin checkout.

~~~sh
npm run version:check
npm run build
npm run verify
npm run build:installer
~~~

For an offline Windows kit, run `python scripts/windows-bundle.py` with Python 3.12 after building. On Windows x64 add `--verify` for a clean installation and CAD check.

The build includes client records and the offline viewer. The live knowledge tab reads the bundled catalog. The desktop build produces four adapter packages in `dist/` and a desktop archive under `build/`. Use the generated DSH folder for native installation. Keep private project data, fixtures, logs and generated packages outside Git. Follow the [release procedure](docs/PROJECT-STRUCTURE.md#release-verification) for version changes and artifact verification.

## Documentation guide

| Task | Guide |
| --- | --- |
| Connect an agent | [Installer](docs/INSTALL.md) · [Host adapters](docs/PLATFORMS.md) · [Runtime and CAD](docs/LOCAL-RUNTIME.md) |
| Inspect a design or verify an export | [Workspace](docs/WORKSPACE.md) · [Drawings, materials and assembly](docs/WORKSPACE.md#delivery-audit) |
| Review a change | [三方工程审核](docs/COLLABORATIVE-REVIEW.md#中文审核指南) · [Review protocol](docs/COLLABORATIVE-REVIEW.md) · [Scoped edits](docs/COLLABORATIVE-REVIEW.md#scoped-edits) |
| Trace or extend the implementation | [Architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md) · [Source layout and releases](docs/PROJECT-STRUCTURE.md) |

[MIT License](LICENSE)
