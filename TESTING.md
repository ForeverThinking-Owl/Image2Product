# Source verification

The initial source baseline was `abae828`. Commit `f13fb1b` on `main` has the same tree as `eac8957`. The results below use synthetic projects on Windows with Node 24.15.0. The checks preserve the user's host settings and project store.

## Reproduce

Use a disposable checkout. Run the commands from the repository root. The source workflow also defines these checks for CI on Windows and Linux.

| Command | Verified scope |
| --- | --- |
| `node packages/ai-native/cli.mjs version` | Source version with no installed packages |
| `npm ci --omit=optional --ignore-scripts` then `node scripts/check-agent.mjs --minimal` | Only OCCT installed. Full prototype, optional feature errors, CLI and MCP, preview and STEP |
| `npm test` | Manifest versions, host workflow, geometry, parametric arrays, fillet and shell studies |
| `npm ci --include=optional --ignore-scripts` then `npm run test:release` | Real PDF readback, original STEP and GLB bytes, two revisions, 19 and 18 BOM rows, historical downloads |
| `npm run check:manufacturing` | OCCT bindings, DFM, material and geometry invalidation, independent studies, explicit legacy fixtures |
| `npm run check:solids` and `npm run check:pdf` | Solid inspection, motion, contacts, invalid geometry and drawing checks |

## Local observations

- A clean minimal directory installed exactly one direct package, `replicad-opencascadejs@1.2.1`. The optional canvas, font and PDF modules were absent. The full run used all five optional dependencies.
- All 19 public tool names appear in the shared Skill. CLI and MCP returned identical schemas and read the same project. Skill directory linking, repeat linking, unlinking and existing directory protection were exercised in a temporary directory. Legacy store marker recognition and ambiguous marker refusal were checked.
- An uncatalogued rounded part had six array holes and a seventh named `VENT_042`. The host selected that ID, moved it 5 mm on a scaled local face, attempted an invalid move and undid the accepted move. Re-read STEP volume was 23804.292 cubic millimeters, within 0.01 of the analytic volume. Both dependency profiles produced the same STEP SHA-256, `578efc5e821c9a14d00eb16ed1eb071e09d504f2c8051cad1f47e80c32b7070e`.
- A 33-part declaration was patched to remove and add one part, then constructed as 33 solids. Separate OCCT tests cover 32, 33 and 64 holes. A nested glTF transform test checked parent matrix, quaternion, scale and unit conversion.
- Tests reject spoofed authorization, stale edits, false intent confirmation, missing geometry, out-of-bounds moves and replay of a rejected approval. A valid preview remains committable after independent STEP inspection. Only test fixtures exercise synthetic workspace decisions.
- A separate local Playwright run used headless Chromium with SwiftShader. The WebGL 2 workspace displayed a rounded fixture with 488 triangles, one part and loaded environment assets. A request submitted through the browser was read back via CLI. This check requires external browser test tooling and is separate from the core dependency set.

## Single branch regression

The explicit legacy panel recipe now goes through the shared preview, independent STEP check and workspace commit path. The manufacturing suite verifies a committed revision using that path. The host suite rejects unsupported shell previews both with and without cached geometry. The original source and branch history are archived outside the repository.

## Limits

No live installation into another agent, private repository onboarding with a new account, GPU performance benchmark, remote CI run, production certification or physical fabrication was performed. Fixture-driven historical numerical suites such as `check-native.mjs` and `check-panel-bindings.mjs` require external reference files and are outside these results. The baseline archive retains retired harnesses. Pre-existing revisions without a delivery snapshot cannot be retroactively certified by PDF export.
