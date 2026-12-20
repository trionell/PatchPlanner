## Why

Desk Routing's Sheet is a grid already, but it edits one column at a time behind a Save, and looks and
behaves nothing like the Matrix that Audio Inputs and Outputs gained in Slice 55. The user asked for it
to be the same Matrix. Every pattern it needs is in `design/` already (patterns.md §4d, §7i), so the
mockup was waived by the user.

## What Changes

- Desk Routing's Sheet becomes the Matrix: the bar reads Matrix │ Flow, and the mix tables are drawn by
  the audio Matrix itself, with its click, box, block, move, ask, Put back and keyboard.
- A click on a square routes or unroutes it at once. A box over empty squares routes every square in it
  that the desk can route (a mix takes many sources, so a run is a fill, not a diagonal). A box over
  routes holds them as a block that the arrows or a drag move, or Delete removes.
- Anything that changes more than was acted on asks first, as in the audio Matrix. A block landing on a
  square already routed merges with it and does not ask.
- LV1 matrices: channel rows not in use are hidden lines ("N hidden"), and a save that would give a
  matrix more than 12 sources is refused with a note before anything is sent.
- A column head opens the mix's fields (slot, name, width, tape, Delete) above the grid; Save there
  writes only the fields. The index row of tables, its pool fill, + Mix and the Recorder list stay.
- On the phone and on screens under 500 px high, the Matrix fills the screen as in §7i. The phone's mix
  list stays as the way in and out, with Sheet │ Matrix in its bar.
- New endpoint `POST /events/{id}/consoles/{consoleID}/routes/batch` with `{seen, remove, set, add}`,
  all-or-none, 409 `stale` when `seen` is not the desk's mix routes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `desk-routing-views`: the tab's bar, the tables' editing model and the phone form change.

## Impact

- Frontend: `lib/matrixModel.ts`, `lib/matrix.ts`, `lib/matrixSession.ts`, `lib/matrixSquares.ts`,
  `hooks/useMatrix.ts`, `hooks/usePatchView.ts`, `components/event/matrix/*`,
  `components/event/DeskRoutingTab.tsx`; new `lib/routingMatrix.ts`, `components/event/routing/RoutingMatrix.tsx`.
  `routing/RoutingGrid.tsx` is deleted.
- Backend: `api/desk_mixes.go` (batch handler), `db/desk_mixes.go` (batch write). No migration.
- `design/`: patterns.md §4d and §7i name Desk Routing as a third user of the Matrix; components.md
  drops RoutingGrid. No value changes.
