# G30 · Panel engineering drawings

The [project actions](PROJECTS.md) generate a drawing register from composed or explicitly placed rectangular panels. This path uses the same Product IR, local axes, finished sizes, substrate offsets, fittings and operations as the [featured CAD assembly](FITTINGS.md). Product names have no effect. Other materials and free-form surfaces need their own geometry and process support.

## From project to drawing

1. Start or resume a project. Inspect drawings.status and the planned page, setup and feature counts. A feature conflict blocks drawing publication. Working drafts do not need a drawing interpreter.
2. Review the design, assumptions and remaining evidence together. Relay an approval for the current design only. Request a local CAD export using the existing project action.
3. Open files.drawings for the sheet register or files.pdf for the A3 set. Pick a panel in the [3D report](APPEARANCE.md) to open its first sheet. Sending a part ID through i2p_project_continue returns part_drawings with the sheet, face, SVG and corresponding DXF paths.
4. Send a change to the project. Inspect changes.drawing_parts, sizes, changed contacts and fabrication differences. The list of parts compares their drawing inputs, including placement, setup, stock, finish, tolerance and process step numbers. A change invalidates the previous approval. A new export rebuilds the entire set, including unchanged parts with new title blocks. Historical packages remain bound to their original revisions.

For an older project, resume to inspect its original files. Send a revision request such as `refresh drawings` to rebuild with the current model. Review the resulting draft before exporting. A read-only resume cannot add files to a historical delivery.

## Reading the set

| Identifier | Purpose |
|---|---|
| A01 | Front, right, top and a hatched mid-X section looking toward negative X. The views show finished panel envelopes, without bores, pockets or fitting geometry. Dimensions on the section cover the material intersected by the cut. |
| A02 | Exploded panel diagram, item keys, nominal sizes, band allowance and candidate fitting quantities. Explosion offsets are for identification. Use the 3D report and placement schedule for assembly location. |
| Pnn | One inventory item per panel. Match the part ID in the register before comparing versions. Numbers are local to a set. |
| Pnn-s | A drawing setup on a particular unbanded core face. Every panel has a broad-face view. Additional faces cover edge and reverse-side machining. |
| Pnn-s-p | A continuation page with up to 12 features per sheet. Read every page of the face. One DXF contains all the geometry on that face. |
| Fnnn | A feature mark unique within the setup. The sheet and mark together locate the original feature ID, operation number and fitting in datums.csv. |
| Enn, Knn | Net edge material for the corresponding panel and fitting lines grouped by SKU. Allowances for waste, ordering increments and installation are outside these quantities. |

Print on A3 landscape at actual size. Check the 50 mm reference line. Use stated dimensions in mm. The automatic scale is per sheet. NTS indicates the exploded diagram. PDF and SVG use the same paper-space commands. The four-decimal display is for readability and does not declare measurement accuracy. Use the numeric register for complete values.

### Datum and side

The lower left of each setup is the minimum coordinate of its two **positive** local axes. On N faces these are U and V. On U faces use V and N. On V faces use U and N. Read the global axes and inward direction on the sheet. Both sides keep the same coordinate convention. There is no automatic mirror, workholding or tool offset.

Holes use their centers. A rounded slot uses the lower left of its bounding rectangle, both spans and the corner radius. Depth follows the inward normal. T flags through cuts. The V-min band shifts the core origin along positive V. Subtract the band once when deriving the blank. Coordinates in datums.csv already refer to the resulting core.

The original connection entry in features.csv can differ from the setup face. A countersink opens on the opposite end of the through bore, matching the solid subtraction. The CSK outline denotes the nominal 90 degree cone opening. ENVELOPE identifies a major-diameter study only. Never interpret it as a pilot drill or use a review drawing as machine input.

### Tolerance policy

The optional changes.drawing_tolerances record accepts a source and one or more nonnegative symmetric half-widths in mm. Use only documented values. For example, if a project explicitly supplies the following trial limits, the host can send this object.

```json
{
  "changes": {
    "drawing_tolerances": {
      "source": "User trial limits for drawing review",
      "size_pm_mm": 0.5,
      "position_pm_mm": 0.25,
      "diameter_pm_mm": 0.1,
      "depth_pm_mm": 0.2
    }
  }
}
```

A new record replaces the previous set. Null removes it. Size applies to core spans, position to individual coordinates, diameter to nominal bores and depth to blind features. A linked dowel study takes its hole tolerance from pin_fit on the corresponding joint. A thread envelope has no drill tolerance. The register preserves the source. Unspecified limits remain open. These annotations do not establish process capability, geometric tolerancing or general fit acceptance.

## Files and checks

| Output | Contract |
|---|---|
| drawings.html, drawings.pdf, individual SVG sheets | Offline register, bookmarked vector PDF and separate A3 sheets. |
| Per-setup DXF | R2010 model space, 1:1 millimetres, native dimensions, notes and separate CORE, THROUGH, BLIND, POCKET, CSK and ENVELOPE layers as applicable. The closed core outline is repeated for reference on each setup. Do not cut it repeatedly. |
| bom.csv | Panel blank and finished sizes, broad finish names, net band length, fitting quantities and drawing references. Stock grade and finish are separate. |
| operations.csv | Original operation order, IDs, predecessors, part items, fitting SKUs and drawing references. |
| datums.csv | Crosswalk from feature and connector IDs to face, local and global axes, profile, depth, through flag, bore tolerance and operation. Join to features.csv, hardware.csv and placements.csv by their original IDs. |
| drawing-index.json | Register, coordinate convention, revision and process hashes, tolerance sources, worker versions and per-file hashes. The project manifest covers this register and the original CAD package. |

The exporter checks the reviewed revision and feature inventory, matches CAD blank and band origins and sizes, and validates machining frames and process references. A fixed isolated worker reopens every DXF and audits units, layer assignment, circles, closed contours, slot arc bulges, dimensions, notes and entity count. Publication checks the SVG root, PDF envelope and expected file set. Resume verifies the manifest and individual file hashes. These checks cannot establish correctness of the supplied design, supplier choice, actual fit or production readiness.

## Runtime

Use the configured CAD interpreter with CadQuery, ezdxf and ReportLab. The project start probe exposes environment.cad.drawings for the drawing imports. A successful import only establishes availability. See [the CAD dependency lock](https://github.com/ForeverThinking-Owl/Image2Project-Core/blob/main/requirements/README.md) and the requirements directory in packaged runtimes. No dependency is installed automatically. For missing libraries configure the CAD environment and retry the reviewed export. The review remains editable without CAD. This path does not send geometry to a vendor or operate a machine.
