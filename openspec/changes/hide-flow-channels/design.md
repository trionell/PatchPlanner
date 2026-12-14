## Context

See proposal.md for why, `mockup.html` for the look. A stagebox, stage multi, LOCAL and LOCAL AUX panel draws
one row per jack, with an in and an out side. A device draws ins and outs as two separate columns, and on
Outputs its links under the outs. Both canvases measure port positions from the DOM; the PDF computes them
from a port's index in its box.

## Goals / Non-Goals

**Goals:** one stored set of hidden jacks that both canvases and the PDF read.

**Non-Goals:** hiding patched jacks, hiding on Sources or desks, a personal view, moving other panels,
hiding new jacks automatically.

## Decisions

**D1. A table of hidden jacks,** one row each: `event_id, graph, kind, ref_id, side, port`. `side` is
`both` for a pass-through and `in`, `out` or `link` for a device. *Alternative:* a JSON column on each of
five tables. Those rows are saved whole when a box is dragged, so a stale screen would undo a hide.

**D2. A change is a delta:** `POST /hidden-ports` with the box, the jacks and `hidden: true|false`. Two
planners hiding different jacks both keep their change. The server skips patched jacks when hiding
instead of refusing, because another planner may have patched one a second ago.

**D3. Patched wins when drawing.** Canvas and PDF draw a jack when it is patched, whatever is stored. A
new cable also clears the marks at both ends, in the same transaction, so the jack stays when the cable goes.

**D4. The PDF drops jacks after the graph is built.** One pass removes them from each box and renumbers the
cables' ends. Layout, routing and drawing keep working on a box of N ports.

**D5. Changes show at once,** as pending changes laid over the stored set, like Slice 51's moves. A refused
one takes itself back. They are sent one at a time.

**D6. Marks past a box's jack count are kept** and ignored, so lowering a count in the Rig drawer and raising
it again changes nothing. Deleting a box deletes its marks, as it does its cables.

## Risks / Trade-offs

- [The footer is 22 px and a row 18, so hiding one jack makes a panel 4 px taller] → accepted in the mockup.
- [Showing jacks again can cover a panel placed close below] → accepted by the user; it is dragged clear.

## Changed after review

- **A half-made cable is dropped when its jack is hidden.** There was nothing left to click to cancel it.
- **A drag across the keys follows the whole path**, not only where each pointer event lands. A quick one skipped keys.
