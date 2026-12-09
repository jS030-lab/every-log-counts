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

Latest changes:

- **Square pieces:** wane is off by default (0 %), so every beam and board is a full rectangle inside the wood. The wane settings can still allow bark edges if a customer accepts them.
- **Lengths:** every order line has a length (column L; empty = whole log). Each piece in the cross-section first runs the full length of the log. `LengthPlanner` then decides which ordered lengths it becomes (for example 1 m + 3 m from a 4.1 m log, or 4 × 1 m) with an exact knapsack per beam, within the ordered quantities. The cross-cuts come at the very end, when each beam is on its own.
- **Side and top view:** a third tab shows the cross-section (click a piece), the side view (beams above and below it) and the top view (its layer) along the log, with every cross-cut. The lengths of the selected size can be edited right there.
- **Language:** EN/DE switch in the header; the choice is remembered in the browser.

Added after the production head's review:

- **All cuts on the first drawing:** every cut is a coloured, numbered line in sawing order. Orange = opening cuts and the 90° corner, blue = layer cuts, pink = resaw/edging, violet = splitting stacked pieces. Cuts already made turn grey.
- **Stepping through the cuts:** ◀ ▶ buttons, the arrow keys, clicking a number in the drawing or a row in the step list. The saw view shows any cut, also future ones.
- **90° corner first:** cut 1 opens the top face, cut 2 (turned 90°, first face against the fence) opens the side face. Then the log lies on the first face and the layers are cut off one by one. The position of the side face is part of the optimisation.
- **Order list instead of a fixed plan:** the app starts with no defects and an order list (size, quantity, price) that asks for more than one log can give. The optimizer picks the most valuable combination and never cuts more than ordered.
- **Defect found → whole remaining process recalculated:** the block on the saw and every sawn-off layer not yet resawn are planned again, with the quantities still open. Beams are placed as close to the defect as the safety margin allows (default 2 mm).

Also added earlier:

- **Feedback**: refresh plan, history of plan versions (view and restore), and feedback for each cut (done as planned / with a deviation, notes).
- **Saw view**: the wood is drawn the way the sawyer sees it, lying on the face that was cut before (turned 180° after opening the top, fence side after a 90° turn, layers on edge for resawing).
- **Replanning on a defect**: options are the same orientation recalculated, the block turned 90° (new cut orientation), or fitting in **orders from other trees** imported from Excel/CSV.

## How the optimal pattern is calculated (no AI needed)

`js/optimizer/PatternOptimizer.js` calculates the cutting pattern with an exact mathematical model, not with AI or a guess. An AI language model can't reliably calculate geometry like this. A mathematical optimizer finds the provable best result for its model, gives the same answer every time and can show why.

**Model: three-stage guillotine cutting**, i.e. the cuts a sawmill can actually make:

1. Horizontal cuts split the wood into **layers** (side boards and centre rows).
2. Cuts across a layer split it into **segments** (resawing / edging).
3. Cuts along a segment split it into **stacked pieces**, so the corner wood next to big beams still gives small planks.

Constraints: every piece lies inside the wood (allowed wane in %), keeps the safety margin to every defect, and pieces are one kerf apart.

**Solver: dynamic programming** on a 2 mm grid (1 mm with “Precision: exact”):

- `S(y)`: best stack of pieces inside one segment
- `G(i)`: best row of segments across one layer
- `F(j, state)`: best sequence of layers from top to bottom (top side boards → centre rows → bottom side boards, centre block contains the pith)

Every combination is evaluated, so the result is the **maximum total value** (or volume) over all three-stage patterns on the grid. Each piece is then checked once more with exact geometry. The same inputs always give the same plan.

- **Turning the log:** with known defects, loading angles from −75° to +90° are tried on a coarse grid. The best ones (always including 0°) are then solved exactly. The plan is drawn as the log lies on the saw, with a “turn the log X°” instruction.
- **90° corner:** for the first plan of a log, the side face position is searched inside the optimisation (every position from 10 mm into the wood up to about a quarter of the log), so the corner costs as little as possible.
- **Ordered quantities:** if the best plan already stays within the quantities, it is the exact optimum. Otherwise each over-used size gets a Lagrange multiplier, found by bisection, and layers that lose surplus pieces are re-solved exactly with the quantities still open. Orders from other trees work the same way.

Run the checks with `node tests/run-tests.js`. They check: no overlaps, every piece inside the wood, defects avoided, the same result on refresh, at least as good as the previous model, extra orders within limits, and a full cutting run with a defect and a replan.

## Project structure

```
index.html            page layout, loads the scripts in order
css/styles.css        styles (light and dark)
js/i18n/I18n.js       English/German texts
js/core/              data model
  Geometry.js         Region (log circle cut by saw faces), half-planes, polygon clipping
  Products.js         Product, PriceMatrix, ExtraOrders
  Defect.js           Defect
js/io/TableImport.js  Excel (SheetJS) / CSV / JSON import with German or English column names
js/optimizer/         planning
  PatternOptimizer.js exact optimal cutting pattern of one piece of wood (3-stage DP)
  LengthPlanner.js    ordered lengths: value of a full-length beam, length assignment
  CutPlanner.js       settings, allowed orientations, replanning options
js/plan/              cutting process
  CuttingSession.js   state while cutting: block on the saw, sawn-off layers, finished pieces
  SawSequence.js      ordered saw cuts, turns, blade heights
  PlanHistory.js      plan versions and feedback log
js/ui/                interface components (LogView, panels, dialogs)
js/app/App.js         controller: workflow, actions, rendering
js/main.js            start
data/                 sample Excel/CSV files
tests/run-tests.js    checks for optimizer and cutting session (node)
```

All classes live in the `LCO` namespace (`window.LCO`). The scripts are plain files (no modules), so the app also runs by double-clicking `index.html`.

## Import formats

**Orders from other trees** (Excel or CSV, first sheet): `Order`, `Tree`, `Thickness`, `Width` (or one column like `45x100`), `Length`, `Qty`, `Price €/m³`. German headers such as `Auftrag`, `Baum`, `Dicke`, `Breite`, `Menge`, `Preis` also work.

**Orders and prices**: `Thickness`, `Width`, `Price €/m³`, optional `Length` (mm), `Zone` (`center`, `side`, `any`) and `Qty` (ordered quantity; empty = as many as possible).

## Limits of this prototype

- One cross-section (small end) for the whole length; taper, crook and defects that only affect part of the length are not modelled yet.
- Cuts are parallel or square to each other (no angled cuts within one log).
- “Optimal” means optimal within the three-stage model on the chosen grid. Patterns that need four or more nested cut directions are not considered.
- Prices in the sample matrix are placeholders.
- Data is not saved between visits; use “Copy history as JSON” and “Copy cut list”.
