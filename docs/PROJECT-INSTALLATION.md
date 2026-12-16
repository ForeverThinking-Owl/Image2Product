# Project installation and assembly review

A complete [panel project](PROJECTS.md) includes an `i2p-installation/1.0` plan. It uses the placed rectangular parts, the actual contact graph, [fitting positions](FITTINGS.md), movement anchors and [drawing references](PROJECT-DRAWINGS.md). Part names never choose a procedure. The same planner accepts explicit connected panels. The separate reviewed [assembly scenario](https://github.com/ForeverThinking-Owl/Image2Project/blob/cf196635d99c3f3ce43272f9a0aed4a56a636234/docs/ASSEMBLY-SEQUENCE-SEARCH.md) workflow remains available for staged routes with detailed receiving geometry.

## Open the guide

1. Query `assembly`, `install`, `explode`, `装配`, `安装`, `装配指导`, `安装顺序` or `爆炸图` on the existing project. Read the ordered steps, pending parts, mounting gaps and diagnostics. This query does not change the revision. A part query includes the selected step, alternative approaches and fitting checks.
2. Choose **Assemble** in the offline review. Step forward or back. Later panels are hidden. Use the slider or Replay to move the active panel from its starting side to the seated datum. The base is already positioned. A blocked alternative lists obstacles and disables insertion. A clear alternative is a local preview. Review marks disappear when the page reloads and confer no approval.
3. For a reviewed export, open `files.assembly` for the printable guide. Follow the links to a specific 3D step and the drawing setups. The draft scene uses panel volumes. The exported scene uses the featured GLB, including modeled pins and fasteners. A prefit appears before the panel enters. A screw appears at seating. The illustrated exploded view and the general separation slider are display aids. Neither is a motion certificate.
4. Edit constraints in the same conversation. Compare the new order and entry sides in `changes.installation_change`. Every change follows the existing revision and review rules.

## Optional scenario

The host can send this illustrative object in either project action. Supply only known constraints. Replace the complete installation object on each edit or set it to null to restore trial assumptions. Explicit scenario inputs require a source and cannot come from tentative image observations.

```json
{
  "changes": {
    "installation": {
      "source": "Example layout for an installation study",
      "anchor": "S01",
      "before": [["S01","H02"]],
      "entry": {"H02":"+x"},
      "lead_mm": 60,
      "driver_length_mm": 120,
      "driver_diameter_mm": 18,
      "workspace": {"origin_mm":[-2000,-2000,-2000],"size_mm":[6000,6000,6000]},
      "fixtures": [
        {"id":"Stop","origin_mm":[-20,800,0],"size_mm":[1500,40,1800]}
      ]
    }
  }
}
```

All coordinates are XYZ in the original product frame in millimetres. Entry +x starts beyond the positive X end and travels toward negative X. Other choices are -x, +y, -y, +z and -z. The incoming panel starts completely outside the product bounds with an additional lead. A side restriction excludes that panel from the base choices. Before pairs require the first panel to precede the second. The base is secured at its datum and its own arrival is outside the study.

Defaults use a 60 mm lead, a trial driver 120 mm long with 18 mm diameter, no fixtures and unrestricted space. These numbers are assumptions. A supplied source covers only its explicit values. The host should retain real obstructions when changing the design.

## Search and evidence

- Search up to 2,048 distinct sets of seated parts with backtracking. Try up to six axis-aligned straight translations per incoming panel. Memoize by the seated subset because each installed panel has the same final pose. Pending parts wait off scene. The anchor, precedences, hardware and movement rules restrict eligible steps.
- Normalize length round-off to seven decimal places in mm. Use the shared rational continuous swept-box test on finished panel envelopes. Positive-volume intersection blocks a route. Nominal face contact is allowed. Check stationary fixtures and both endpoints against the optional axis-aligned workspace. Straight translation in a convex box then stays inside.
- Close each joint when its second panel arrives. Dowel pairs constrain the insertion axis and side. Screen straight prefit space at the installed bore using a square envelope around the fitting. Support pins require the receiving face first. Screen projecting support envelopes against the incoming panel. A moving panel follows its anchor. Slides enter along their axis. A hinge cup alone leaves the mounting plate unmodeled.
- Screw faces follow their receivers. Screen the driver box at the head and along an axial approach and withdrawal of the stated lead. Check current panels and fixtures. Treat access overlap as a conflict with this envelope. The driver body, grip and tool changes need separate review. Thread envelopes never specify pilot drilling.
- The checks exclude arbitrary rotations, staging multiple loose panels, detailed connector engagement, bore tolerance certificates, mechanical retention, lifting, hand access and temporary stability. Service motion is a separate screen. Review `blocked_motion`, `open_interfaces`, the engineering record and applicable physical evidence even when the route is complete.

| Result | Meaning |
|---|---|
| ROUTE_FOUND | All nominal panel steps and fitting assignments are covered within the modeled constraints |
| ENDPOINT_BLOCKED | A final panel violates the workspace or a fixture, or unresolved feature geometry prevents planning |
| NO_ROUTE_FOUND | No complete order survived this route family. Inspect the partial sequence and diagnostics |
| BUDGET_REACHED | Search stopped at the state limit. Feasibility is unresolved |

A partial list is for diagnosis. Never use it as a complete installation procedure. A route does not change the engineering release or authorize machine operation.

## Delivery

The project folder includes assembly.html, assembly-order.svg, assembly-steps.csv, assembly-checks.csv and assembly.json. The numbered view shows panels in step order followed by any pending parts. The steps table links the inspection and trial fitting operation IDs. The access schedule records prefit, driver and unmodeled positions. Unsuccessful attempts remain in the JSON diagnostics. Publication recomputes the plan, checks the BOM, fitting inventory and operation links, and binds the output to the reviewed revision and input file hashes. Resume verifies the delivery manifest.
