# G17 engineering references and supplier quotes

The read-only `supply.local` provider supports concept review in three steps. The host finds and reviews evidence. Python validates records, screens alternatives and aggregates the nominal inventory. All tools retain manufacturing HOLD, disabled purchasing and machine execution, and no production release. They never fetch URLs, update a run, run CAD or contact suppliers.

## Start with a catalog

Call `i2p_supply_catalog` with an empty object to see the [packaged references](../engine/domain/src/i2p_domain/supply_catalog.json). The starter set covers eight panel records, three plain sleeves and two overlay hinges. Each card preserves a publisher, variant, source location, access date and scope. Look up a family, model, SKU or supplier with a case-insensitive `query`. Optional `kind` is one of `material`, `standard_part` and `hardware`.

| References | Evidence boundary |
| --- | --- |
| Metsä Wood Birch base plywood | Nominal gauges and average density at 65% relative humidity. Verify veneer grade, orientation, dimensions and conditioned mass. |
| EGGER TD-185 and TD-522 | The 18 mm study point lies in the cited band. EN 310 and EN 319 values are means. Plant-specific density remains unknown. |
| igus G300 | Historical metric sleeve envelopes for a steel housing. Check the current model, installed fit, retention and environment. |
| Blum CLIP top BLUMOTION | The two overlay variants have different boss mounting methods. Confirm plate, pattern and door suitability. |

A published mean cannot establish allowable stress. A catalog record gives no evidence of current stock. The rotating shelf keeps its dedicated material, compensated stock, sleeve, hub and installed fit checks.

### Add local references

Pass up to 96 extra `records` and 256 `offers` per call. Extensions live only in the request. Keep your authorized source snapshots with the project. Never send credentials. Supply the same extensions and returned `catalog_sha256` to the other tools. Filters change the visible subset only. The digest covers the complete set of records and offers, units and schema. An edit requires a fresh digest. A digest detects change and cannot authenticate a third party.

Each record needs an inventory `id`, `kind`, `family`, `interface`, `manufacturer`, `model`, `specification`, nonempty `properties` and `source`. IDs, family and interface use 1–60 ASCII letters, digits, hyphens or underscores, starting with a letter or digit. Choose a precise common family and interface for a comparison. Built-in IDs cannot be replaced.

- Supply `publisher`, `locator`, `accessed_on` and `applicability` in every source. A public HTTP(S) `url` is optional for local evidence. Use YYYY-MM-DD dates. Keep the original wording and units in the source.
- Use positive numbers in the returned `units` vocabulary. Omit unreported fields. A material also requires `grade` and `material_kind` from RIGID, FOAM, FABRIC or FINISH. Use density in kg/m³ for materials and unit mass in kg for parts. A panel needs thickness. A sleeve needs bore, outer diameter and length.
- Parts and hardware can declare `compatible_material_ids` from the same snapshot. Supply this restricted list only when the cited evidence supports it. A listing does not verify actual installation.
- Use the returned `component_materials` entries to build a G8 or G16 material map. Add a reviewed display color. The template preserves the source locator, specification, material kind and density. Missing densities yield no template.

## Compare designs and quotes

Call `i2p_supply_select` with the digest, any extensions, `kind` and `family`. The following shell example searches the built-in sleeves using the portable CLI.

```sh
cli=skills/image2project/scripts/image2project.mjs
pin=$(node "$cli" call i2p_supply_catalog | python3 -c 'import sys,json; print(json.load(sys.stdin)["catalog_sha256"])')
node "$cli" call i2p_supply_select --input - <<JSON
{
  "catalog_sha256": "$pin",
  "kind": "standard_part",
  "family": "sleeve",
  "criteria": {
    "bore_mm": {"equal": 10},
    "outer_diameter_mm": {"equal": 12},
    "length_mm": {"min": 8, "max": 11}
  }
}
JSON
```

The matching reference is IGUS_GSM-1012-10. Bounds include their endpoints. Equality is exact in the declared unit. Add `interface`, `grade` or `material_kind` as needed. Use `mating_material_id` to require a listed material. Missing compatibility data then yield UNKNOWN. BLOCKED takes precedence over UNKNOWN. REVIEW identifies options meeting only the declared checks. With no market, matched IDs sort lexically and there is no cost recommendation.

For alternatives add `baseline_id`. The baseline must be in the requested family and kind and is excluded from results. Preserve interface, grade, material kind, nominal dimensions and opening angle. Reject decreases in listed bending strength, internal bond, modulus or rated load, and increases in swelling. Missing baseline properties on an alternative remain unresolved. Inspect all reported property changes, especially mass and density. Add explicit criteria for any other restrictions. Compare test methods and environments manually. Never silently swap items in a reviewed design.

### Commercial snapshot

Each offer must contain the following fields. For a price screen, also give `market` and `demand` together. The BOM derives demand itself.

| Fields | Meaning |
| --- | --- |
| id, record_id, supplier, sku, region, source | One offer for a known record. A supplier SKU in a region maps to one record. |
| valid_from, valid_until, currency | Inclusive dates and an exact uppercase three-letter currency code. |
| unit, pack_quantity, pack_price, min_packs | Positive decimal strings for quantity and price per pack, with at most eight fractional places. Minimum packs is a positive integer. Use kg, m2 or m3 for materials and whole count for parts. |
| stock_packs, lead_days | Optional nonnegative integers. Missing stock prevents eligibility. Missing lead time does so when a maximum is required. |
| market | as_of, region, currency and optional max_lead_days. Use the date being evaluated and refresh stale evidence. |
| demand | unit and positive decimal-string quantity. Selection requires the quoted unit. BOM can compare units for which it has derived quantities. |

Only eligible offers compete. Future evidence, inactive quotes, mismatched markets, insufficient stock or excessive lead times cannot win. Demand rounds up to whole packs and respects minimum orders. The lowest eligible subtotal wins with offer ID as tie breaker. Each record is sourced independently with no split orders, cross-record discounts, exchange rates or extra tax and freight assumptions. A supplier snapshot cannot reserve stock.

## Build a nominal BOM

Use `i2p_supply_bom` with the digest, any extensions, optional market and exactly one of the two routes below. Supply optional `items` for explicit accessories. Each item has a unique id, record_id, positive integer quantity and distinct associated part_ids. A quantity is the total for that line across all its associations. The same record aggregates once before pack rounding. Check `unverified_accessories` when there is no declared compatibility. An assignment outside a supplied compatibility list is rejected.

### Open cabinet

Pass `parameters` for the registered furniture.open_cabinet operation. Map every generated panel ID in `panels` to a rigid panel record or null. Thickness must agree. For example, after the catalog command above, run

```sh
node "$cli" call i2p_supply_bom --input - <<JSON
{
  "catalog_sha256": "$pin",
  "parameters": {"width_mm": 880, "depth_mm": 400, "height_mm": 1800,
                 "panel_mm": 18, "back_mm": 0, "shelf_count": 1},
  "panels": {"side-L": "METSA_BIRCH_18", "side-R": "METSA_BIRCH_18",
             "top": "METSA_BIRCH_18", "bottom": "METSA_BIRCH_18",
             "shelf-1": "METSA_BIRCH_18"}
}
JSON
```

The returned `material_plan` passes the cabinet inventory normalizer. Separately review panel assignments, hardware, edge band, finish, consumables and other items before declaring them in the normal cabinet workflow. This study leaves category completeness unresolved.

### G16 selection

Put the original [structure selection](DESIGN-STRUCTURES.md) inputs including candidate_id and search_sha256 in `selection`. Keep run_id and source_binding_sha256 at the outer level for an archived source. Map every used material code to a record ID or null in `bindings`. A changed source locator, material kind, specification, density or conflicting gauge requires a fresh design. A nominal core gauge must match an axis. Verify orientation and stock format separately.

The connector replays the selected plan. Boxes use nominal dimensions and subtract the inner volume of a wrap. Curved members need a matching G11 `checkpoint` with component_id and component_sha256. The host checks the existing receipt, files and source scope. Python matches the original inputs against the compiled plan and checks member identities before using reported net volumes. Missing checkpoints leave curved volumes unresolved. A conflicting or damaged checkpoint stops the call. The tool does not regenerate geometry.

### Review the result

Check per-part lines, record groups, quote exclusions, unresolved bindings, role warnings and `bom_sha256`. Mass uses nominal net volume and density, or part count and unit mass. Unknown mass or cost leaves the affected total null. Known partial sums remain separately labeled. A complete subtotal covers only the listed quantities. Pack usage is demand divided by purchased quantity. Cutting yield, kerf, trim, nesting, measured lot properties and physical performance need separate evidence.
