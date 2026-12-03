# Log Cut Optimizer (prototype 2)

A browser tool that plans how to cut a round log for the **highest sales value**, guides the sawyer cut by cut, and **replans the rest of the wood** when a defect shows up during cutting.

Open `index.html` in a browser. No build step and no server needed. The Excel reader loads from the internet; CSV import works offline.

## What changed after the interview feedback

| Feedback | In the prototype |
|---|---|
| Maximise the value of the trunk using a price matrix | Every size has a price in €/m³. The optimizer maximises the total € value, not the number of beams. A switch can compare against pure volume yield. |
| Best combination of sizes and quantities | Each layer is packed with the most valuable mix of sizes (e.g. 80×100 + 45×100 + 32×100 in one 100 mm row). Optional max quantity per size. |
| Centre beams first, side cuts depend on them | The plan is centre block (beams, contains the pith) + top and bottom side layers. Every centre option is evaluated together with the best side boards it leaves room for. |
| Little manual work during cutting | The approved plan runs step by step. Each step shows the turn, the blade height above the bed and what comes off. |
| Adapt only when the wood differs | “Found a defect” → click where it is → confirm → the remaining block (or board) is fully recalculated. |
| User review and approval | Draft → Refresh plan → Approve → cutting. Every change is a plan version. |

Also added on request:

- **Feedback**: refresh plan, history of plan versions (view and restore), and feedback for each cut (done as planned / with a deviation, notes).
- **Saw view**: the wood is drawn the way the sawyer sees it, lying on the face that was cut before (turned 180° after opening the top, fence side after a 90° turn, layers on edge for resawing).
- **Replanning on a defect**: options are the same orientation recalculated, the block turned 90° (new cut orientation), or fitting in **orders from other trees** imported from Excel/CSV.

## Project structure

```
index.html            page layout, loads the scripts in order
css/styles.css        styles (light and dark)
js/core/              data model
  Geometry.js         Region (log circle cut by saw faces), half-planes, polygon clipping
  Products.js         Product, PriceMatrix, ExtraOrders
  Defect.js           Defect
js/io/TableImport.js  Excel (SheetJS) / CSV / JSON import with German or English column names
js/optimizer/         planning
  IntervalPacker.js   best mix of pieces along one stretch of a layer (knapsack)
  RegionPlanner.js    centre-first layer plan of one piece of wood (dynamic programming)
  CutPlanner.js       orientation search, replanning options
js/plan/              cutting process
  CuttingSession.js   state while cutting: block on the saw, sawn-off layers, finished pieces
  SawSequence.js      ordered saw cuts, turns, blade heights
  PlanHistory.js      plan versions and feedback log
js/ui/                interface components (LogView, panels, dialogs)
js/app/App.js         controller: workflow, actions, rendering
js/main.js            start
data/                 sample Excel/CSV files
```

All classes live in the `LCO` namespace (`window.LCO`). The scripts are plain files (no modules), so the app also runs by double-clicking `index.html`.

## Import formats

**Orders from other trees** (Excel or CSV, first sheet): `Order`, `Tree`, `Thickness`, `Width` (or one column like `45x100`), `Qty`, `Price €/m³`. German headers such as `Auftrag`, `Baum`, `Dicke`, `Breite`, `Menge`, `Preis` also work.

**Price matrix**: `Thickness`, `Width`, `Price €/m³`, optional `Zone` (`center`, `side`, `any`) and `Qty` (max quantity).

## Limits of this prototype

- One cross-section (small end); taper, crook and defects along the length are not modelled.
- Cuts are parallel or square to each other (no angled cuts within one log).
- Prices in the sample matrix are placeholders.
- Data is not saved between visits; use “Copy history as JSON” and “Copy cut list”.
