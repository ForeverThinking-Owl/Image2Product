# Documentation guide

## Desktop guide

| Task | Start here | Details |
| --- | --- | --- |
| Connect the host and reopen a project | [Install](INSTALL.md) | [Host adapters](PLATFORMS.md) · [Local runtime and CAD](LOCAL-RUNTIME.md) |
| Review the design in the browser | [Workspace](WORKSPACE.md) | [Privacy and sharing](PRIVACY.md) |
| Start, resume or edit a design | [Agent workflow](AGENT-PLUGIN.md) | [Projects and scoped edits](PROJECTS.md) |
| Review a revision | [中文 · 三方工程审核](COLLABORATIVE-REVIEW.zh-CN.md) | [Review protocol and evidence](COLLABORATIVE-REVIEW.md) |
| Inspect the model | [Surface and motion](APPEARANCE.md) | [Fittings](FITTINGS.md) |
| Prepare drawings and procurement | [Drawings](PROJECT-DRAWINGS.md) | [Materials and cost](PROJECT-MATERIALS.md) |
| Check delivery and inspection | [Audit](PROJECT-AUDIT.md) | [Assembly](PROJECT-INSTALLATION.md) · [Inspection](PROJECT-QUALITY.md) |

## Development guide

| Question | Authoritative reference |
| --- | --- |
| Who designs, calculates and reviews? | [Architecture and decision boundaries](INDUSTRIAL-PLUGIN-ARCHITECTURE.md) |
| Where does a request run and what is stored? | [Request path, revision records and modules](PROJECT-STRUCTURE.md) |
| How do I verify dependencies, package and recover? | [Core pin and release procedure](CORE-SERVICE.md) |
| What governs numerical methods and accuracy? | [Math and precision](MATH-KNOWLEDGE-AND-PRECISION.md) |

Keep one owner for each topic. Update the relevant guide when behavior changes. Put one-off investigations, test transcripts and local deployment notes outside the source tree.

## Specialist and historical references

The [industry contract](INDUSTRIES.md) remains the named source for Core's industry models. It describes separate operator tools. Check the current host's registered actions before using a procedure.

The [versioned specialist index](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/README.md#specialist-and-historical-references) preserves the full specifications for older or separate workflows. For design work, start with [component geometry](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/COMPONENT-ASSEMBLY.md), [interfaces and processes](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/STRUCTURE-PROCESS.md) or [structural checks](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/STRUCTURAL-LOAD.md). Use the revision that produced an archived record to interpret its results.
