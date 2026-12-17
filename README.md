# Image2Project

Image2Project is an AI industrial design assistant delivered as a local plugin for a host agent. Its first goal is to turn one selected subject in a reference photo into an editable manufacturing proposal that a user can understand and a maker can assess, quote and refine. The host interprets a reference image, proposes a new design and reviews the result. The desktop supports panel furniture delivery and compares support structures for horizontal surfaces. A selected construction can become an editable solid model for a local 3D, drawing, BOM and CAD review. Full freeform furniture delivery remains an MVP target. Version `0.64.0-alpha.3` is the development baseline. A design review, a verified file package and a physical inspection are separate outcomes.

## What to commit

Keep only files needed to build, run, maintain or explain the product. Keep personal settings, original user inputs, private data, credentials, ad hoc investigations, generated project outputs, logs, backups and installers local. For a required product asset, review ownership and distribution rights and add a narrow exception to [.gitignore](.gitignore). Never force-add private material.

## Connect a desktop agent

Use Node 20+ and Python with SQLite (3.11+ for Codex setup, 3.10+ for WorkBuddy). Verify the supplied installer against its trusted receipt. After authorization, connect one host. Use the host’s own model selection. The first image-to-design acceptance run targets WorkBuddy with DeepSeek. The example below connects WorkBuddy.

~~~sh
node Image2Project-G44.mjs --verify
node Image2Project-G44.mjs --connect workbuddy
~~~

Respond to any trust prompt in the host. Start a new session if needed. Ask the agent to open the workspace. Its first call is `i2p_project_continue` with only `{"project_id":"workspace"}`. Use `workspace.access` for the browser launcher and `workspace.index` for the offline index. Keep the session URL private. See [host adapters](docs/PLATFORMS.md) for native, MCP and CLI options.

## Start a design project

When the brief calls for a horizontal service surface, first identify which sides need access, whether an end must be solid and whether seams are acceptable. With the envelope and candidate stock sizes, the host can [compare support systems](skills/image2project/references/workflow.md#function-led-structure-search) before committing to a panel layout. The local comparison includes isometric views, load paths, failed checks and the history of revisions to the candidates. A concept cannot authorize manufacture.

1. The host interprets the brief or image, separates observations from proposals and asks for decisions that affect the design. Use `i2p_project_start` for each selected subject. Supply tentative layout choices in `observations`. Use `source_type` to identify text, image or mixed input. Image and mixed projects require a design target at creation. The host alone interprets the image and proposes hidden construction. Keep the source with the host. A local comparison view requires authorized read-only access to the selected reference. An attachment ID alone cannot display it.
2. Image2Project binds the request to a local project, runs the selected calculation mode and the remaining pinned engineering checks and saves a draft. Track input sources, assumptions and the revision. Inspect the [interactive view](docs/WORKSPACE.md#review-a-project) and [part details](docs/COLLABORATIVE-REVIEW.md#scoped-edits).
3. Read `collaborative_review` alongside the design and engineering evidence. The agent checks intent and applicability, Image2Project checks completeness and consistency, and Core supplies the quantitative findings. Resolve missing inputs relevant to the current stage. A host assessment cannot change a calculation or approve the design.
4. Continue with `i2p_project_continue` and the current `guide.resume`. Use a new request ID for a new change. Recalculate and recheck the affected parts after edits. Reconcile a stale revision before retrying.
5. Ask for explicit approval of the displayed revision. Export only on request with a ready local CAD environment. Verify the [delivery audit](docs/WORKSPACE.md#delivery-audit) before handing over drawings, models and schedules. Record [specimen measurements](docs/WORKSPACE.md#inspection-history) separately.

The third desktop action, `i2p_experience_capture`, handles voluntary field notes and explicit product feedback. New workspaces keep both sharing categories off. Review existing preferences in [Contribute](docs/WORKSPACE.md#field-experience). Host model traffic follows the host's own policy. See [privacy](docs/WORKSPACE.md#privacy-and-recovery).

## Who does what

The **host agent and Image2Project** lead the project. The host reasons about use, missing information and alternatives. The plugin manages the product model, revision history, review tasks, engineering tool calls, Web views and digital delivery. **Image2Project-Core** provides mathematical and empirical methods, parameter calculations and reproducible checks. All layouts come from explicit inputs. During the [service migration](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md#service-boundaries-and-migration), the pinned runtime still provides specialized geometry, nesting, validation and rendering support. The desktop owns the journal, review orchestration and delivery packaging. The desktop can [build panel revisions with HTTP calculations](docs/PROJECT-STRUCTURE.md#local-core-calculations). A [verified compatibility resource set](docs/PROJECT-STRUCTURE.md#desktop-build) also supports builds without installing the Core source package. The [architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md#architecture) distinguishes the intended ownership from the current implementation.

**Image2Project-Cloud** operates separately. Desktop panel calculation, review and export stay local. Optional sharing uses a separate field intake. The [specialist references](#specialist-and-historical-references) document additional Core operators and historical records. Inspect the tools actually registered in the session.

## Project organization and packaging

Read [repository instructions](AGENTS.md), [project layout](docs/PROJECT-STRUCTURE.md) and [release metadata](RELEASE.json). Prepare the exact dependency using [Core build instructions](docs/PROJECT-STRUCTURE.md#desktop-build). Then run the following commands from the plugin checkout.

~~~sh
npm run version:check
npm run build
npm run verify
npm run build:installer
~~~

The build ships a verified subset of Core including Python modules, the catalog and the viewer. It produces four adapter packages in `dist/` and a desktop archive under `build/`. Use the generated DSH folder for native installation. Keep private project data, fixtures, logs and generated packages outside Git. Follow the [release procedure](docs/PROJECT-STRUCTURE.md#release-verification) for version changes and artifact verification.

## Documentation guide

| Task | Guide |
| --- | --- |
| Connect an agent | [Installer](docs/INSTALL.md) · [Host adapters](docs/PLATFORMS.md) · [Runtime and CAD](docs/LOCAL-RUNTIME.md) |
| Inspect a design or verify an export | [Workspace](docs/WORKSPACE.md) · [Drawings, materials and assembly](docs/WORKSPACE.md#delivery-audit) |
| Review a change | [三方工程审核](docs/COLLABORATIVE-REVIEW.md#中文审核指南) · [Review protocol](docs/COLLABORATIVE-REVIEW.md) · [Scoped edits](docs/COLLABORATIVE-REVIEW.md#scoped-edits) |
| Trace or extend the implementation | [Architecture](docs/INDUSTRIAL-PLUGIN-ARCHITECTURE.md) · [Source layout and releases](docs/PROJECT-STRUCTURE.md) |

## Specialist and historical references

The [industry contract](docs/INDUSTRIES.md) remains the named source for Core's industry models. It describes separate operator tools. Check the current host's registered actions before using a procedure.

The [versioned specialist index](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/README.md#specialist-and-historical-references) preserves the full specifications for older or separate workflows. For design work, start with [component geometry](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/COMPONENT-ASSEMBLY.md), [interfaces and processes](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/STRUCTURE-PROCESS.md) or [structural checks](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/STRUCTURAL-LOAD.md). Use the revision that produced an archived record to interpret its results.

[MIT License](LICENSE)
