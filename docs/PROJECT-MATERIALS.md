# Project material planning and direct cost

A complete [panel project](PROJECTS.md) produces an `i2p-stock/1.0` plan under `product_ir.materials`. The same part identifiers connect the [drawing register](PROJECT-DRAWINGS.md), blanks, stock, fitting positions and costs. One set of rectangular cutting rules serves generated and explicit assemblies. Irregular shapes, roll goods and pattern nesting require different process models.

## Use the project conversation

Start with the design brief. No rate sheet or inventory is required. The summary gives `materials.status`, usage, new sheet count, saw length, candidate count, net and blank yields, open issues and cost coverage. The reply `materials`, `stock`, `cost`, `排料`, `物料`, `成本` or `余料` reads the inventory, candidate remnants and estimate without creating a revision. A part query also returns its blank placement.

Use `changes` in either project action for known engineering inputs. Do not infer inventory, prices or remnant inspection from an image. This example uses hypothetical figures and deliberately leaves some rates open.

```json
{
  "changes": {
    "stock": {
      "source": "Example inventory only",
      "currency": "CNY",
      "options": [
        {"id":"A","material":"EGGER_P2_18","thickness_mm":18,"u_mm":2440,"v_mm":1220,"grain_axis":"U","available":4,"unit_cost":"148"},
        {"id":"B","material":"EGGER_P2_18","thickness_mm":18,"u_mm":2800,"v_mm":2070,"grain_axis":"U","available":2,"unit_cost":"246"}
      ]
    },
    "cutting": {
      "kerf_mm":3.2,"trim_mm":5,"allowance_mm":1,
      "minimum_mm":[175,125],"objective":"COST"
    },
    "rates": {
      "source":"Example rates only","currency":"CNY",
      "sheet_setup":"8","cut_per_m":"1.90","sizing_per_m":"0.65",
      "band_per_m":"1.85","banding_per_m":"1.20",
      "feature_each":"0.65","features":{"SLOT":"4.50"},
      "hardware":{"HE_9223927":"0.20"},"fitting_each":"1.10","assembly":"42"
    }
  }
}
```

Each stock or rate edit replaces the respective table. Cutting edits merge at the field level. Set an entire input to null to clear it. Simple replies such as `kerf 4 mm`, `trim 6 mm`, `allowance per side 2 mm`, `yield first` and `cost first` also work. Review the changed layout and `changes.material_plan` after editing. Direct cost change is after minus before and requires two complete estimates in the same currency. It can include design and rate changes.

## From drawing to saw plan

1. Take each rectangular net core from the panel BOM. Edge bands have already been removed. Add twice the per-side sizing allowance to each in-plane dimension. Group by substrate identifier and exact thickness. For a pending substrate only, `cutting.materials` can assign a planning ID by part. This does not verify its engineering properties.
2. Translate wood face axes to local U or V. Conflicting faces require a decision. Set `cutting.grain` by part to U, V or NONE. List part IDs in `cutting.lock_rotation` to prevent quarter turns. A group with directional demand requires directional stock. Grain is an axis, without pattern matching across panels.
3. With no stock declaration use provisional 2440 by 1220 and 2800 by 2070 mm U-grain options per group. Trial sizes carry no price or physical inventory. A declaration replaces these sizes. Empty options allow an offcut-only search. Each of up to 12 options can override kerf and equal trim on all four edges. Defaults are 3.2 mm kerf, 5 mm trim, zero sizing allowance and 200 by 100 mm minimum remnant in sheet coordinates.
4. Compare up to 36 eligible stock combinations per group, including mixed supply, on both primary axes. Each kernel call uses up to six greedy orderings and at most 12 options. COST ranks returned layouts by whole sheets plus known opening and saw charges, then raw area. Missing eligible stock prices switch that group to YIELD, which minimizes raw area for fixed demand. Equal ranking weights never become charges. The search is bounded and may miss a feasible or cheaper arrangement.
5. Transform the alternate axis back to the original coordinates. Independently replay the selected guillotine tree, check piece identity, coverage, orientation and stock availability and reconcile area. A blocked group suppresses the combined layout, stock draw and complete price. The reason remains visible. Drawing export has its own eligibility checks.

Net yield divides rectangular net core area by all input rectangle area, including offcuts. Blank yield uses rough area instead. Raw area equals net area plus sizing, trim, kerf, unrecovered free area and candidate remnants. Hole and slot removal is a later operation. The plotted origin is lower left. The cut list describes splits inside the trimmed rectangle. Saw length adds two full end trims and two remaining side trims when trim is positive. Sizing is separate.

## Offcut intake and reservations

Query a reviewed source in the same runs directory. Inspect the material, grain and actual usable rectangle. Pass up to eight entries in `changes.remnants`, each with the source `project_id`, numeric `revision`, local `id` such as R001, measured `u_mm` and `v_mm` in the original orientation, and inspection `source`. Neither dimension may exceed the candidate. Trial stock and unresolved materials are ineligible. Allow for any further trim.

Drafts can compare the same rectangle. Review rechecks selected source revisions and reserves used entries by source project, revision digest and remnant ID under a shared local lock. A competing review must change supply or wait until the owner edits its project. An edit releases the planning reservation. Earlier exports remain historical. Physical consumption, new sheet allocation across projects, reconciliation across different source revisions, purchase orders and ERP synchronization remain external. Never reuse a physically consumed rectangle on the basis of a released planning reservation.

## Direct cost ledger

Use one uppercase three-letter currency. Prices are decimal strings with up to eight fractional places. A new sheet price must be positive when provided. An inspected offcut has zero incremental purchase cost. Handling and process charges still apply. Round each extended line half up to two decimal places, then sum. A missing required rate yields PARTIAL with missing keys, priced subtotal if any and a null total. Explicit zero rates can document work included elsewhere.

| Charge | Quantity basis |
|---|---|
| Stock unit cost and sheet_setup | Full selected rectangles, including each handled offcut |
| cut_per_m and sizing_per_m | Saw metres and, when oversized, rough perimeters |
| band_per_m and banding_per_m | Front band length in metres for material and application |
| finish_per_m2 | Both broad finished faces in square metres |
| hardware | Quantity by exact fitting SKU in the BOM |
| features or feature_each | Per physical feature by kind, falling back to one general rate. Thread envelopes are excluded |
| fitting_each and assembly | Installed positions plus one job charge |
| inspection_each | Panel count |

This estimate excludes unmodeled work, overhead, freight, taxes and profit. It gives no scrap resale credit. It does not authorize purchase, machining or production.

## Reviewed files

Open `files.materials` for the format comparison, printable layouts and ledger. The package includes stock.csv, blanks.csv, cuts.csv, remnants.csv and cost.csv. `files.material_plan` points to materials.json with the revision digest, replay evidence, candidate comparisons and hashes of drawing, BOM, operation, feature, placement and material outputs. Export regenerates the plan and checks quantities before sealing the package. Resume verifies the delivery. Older projects retain their original files until a new design revision is built.
