## Context

See proposal.md for why. `ListInputSources` orders by id. `position_x/position_y` on `input_sources`
are left from before the panel was one node: the real data holds zeros and repeated values, so they
cannot serve as an order. The PDF sorts sources by id in two places of its own.

## Goals / Non-Goals

**Goals:** one stored order that every reader gets from the list query.

**Non-Goals:** sorting by channel, renumbering channels, moving several at once, undo.

## Decisions

**D1. A new `sort_order` column**, filled from `id` by the migration. The query sorts by
`sort_order, id`. The list's order is the contract, so the column is not in the JSON, and a PATCH of a
source cannot overwrite it.

**D2. A move names its neighbour:** `POST /input-sources/{id}/move` with `{"before_id": 7}`, or `null`
for last. The server places it in the order it has now and renumbers 1..n in one transaction. *Alternative:*
send the whole order. A list from a stale screen would undo another planner's move or miss a new source.
A `before_id` that is gone is 409 and the client reads the list again.

**D3. The preview after a drop is the pending moves applied to the saved list**, in turn. It is derived
from the mutations, so a failure puts the old order back by itself, and applying a move to a refetched
list changes nothing. Moves are sent one at a time, because each names a neighbour.

**D4. Shared pointer handling.** The threshold, Esc, edge scroll and swallowed click in `useRowDrag` move
to `lib/pointerDrag.ts`. The two hooks keep only what they aim at: a number there, a place between rows here.

## Risks / Trade-offs

- [The refactor touches Slice 50's drag, which has no automated test] → drive both sheets again in a browser.

## Changed after review

- **A drag reads the order from the rows on screen**, not from the list at the moment of the press. A
  refetch while a source was held made the drop land away from its line.
- **Every pending move is previewed.** With only the latest, a quick second move undid the first on screen.
