## Context

Slice 55 built the Matrix for cables: `lib/matrixModel.ts` (lines and boxes from Flow's ports),
`lib/matrix.ts` (a patch of squares, its side effects, moves and the batch that saves it),
`lib/matrixSession.ts` (what each act does), `hooks/useMatrix.ts` (state and the one save) and the desk
and hand components. Desk Routing's grid (`routing/RoutingGrid.tsx`) is a separate table that edits a
column's sources behind a Save (`PATCH /mixes/{id}` with `sources`).

## Goals / Non-Goals

**Goals:** one Matrix, so routing gets every gesture, question and phone form the audio Matrix has,
with the code paths shared rather than copied.

**Non-Goals:** the Recorder table (stays a list); Flow; a mix's stereo source sides (`src_port` 1 rows
are kept as they are and not drawn, as the old grid did not draw them); desk-to-desk routing.

## Decisions

**D1. A route is a cable row.** A desk route `{src_kind, src_id, src_port, dst 'mix', dst_id, 0}` reads
as a `PatchCable` with no item, pair or shape. `readPatch`, `writePatch`, `cableChanges` and `samePatch`
then work unchanged; only the call that sends the batch and the cache it writes differ. `useMatrix` takes
a small saver (`apply`, `stored`, `refresh`) instead of naming the cable endpoint. Alternative: a generic
row type through the library: more churn for no behaviour.

**D2. A third graph, `routing`.** `MatrixModel.graph` gains `routing`. The model carries `refuse(from, to)`
(the desk's rules: hatched squares and their words) and `check(next)` (the LV1 12-source limit, run on
the patch a save would leave). `refusal` uses `refuse` when present; `useMatrix` runs `check` before
sending and turns a refusal into the note. Routing is never billable, so Pick cable never shows.

**D3. A mix gathers.** `Line.gathers` marks an in-line that takes many sources. `inTheWay` then only
counts a square already on the same from and to, which `sideEffects` already reads as the same route and
does not report. `readSquare` says nothing is taken. Channel and mix out-lines are `many`.

**D4. A box over empty squares fills.** When every column in a box gathers and every row may feed many,
the run is every routable, unrouted square inside it, not the one-to-one diagonal a cable run is.
Hatched squares inside the box are skipped. A cable box is unchanged.

**D5. One table per mix kind.** `buildRoutingMatrix` makes a `MatrixTable` for each routing table that has
mixes: rows are a Channels box (when the kind takes channels) and one box per mix kind that may feed it;
columns are one box of the kind's mixes. Squares are colour by the source's tape. `TableId` widens to a
string. The tab's own index row (with pool fill and Recorder) picks the table; `useMatrix` takes the table
as a controlled value, and the desk grid hides its own tabs when it is controlled. The hand's table select
lists the matrix tables and drives the same value.

**D6. Batch endpoint.** `POST /events/{id}/consoles/{consoleID}/routes/batch` mirrors the cable batch:
`seen` must equal the desk's routes into mixes (same ids and ends) or 409 `stale`; `remove`, `set`, `add`
are checked as the routes they leave: both ends on this desk, the port rules, `RouteAllowed` for every
set or added route, and the matrix source limit on every matrix the batch touches. One transaction. It
answers with the desk's routes into mixes.

**D7. Views.** Desk Routing's stored `sheet` reads as Matrix at the desk. At the desk `flow` is Flow and
anything else is Matrix. In a hand, `matrix` is the full-screen Matrix and anything else is the list.

**D8. Words.** The Matrix's words stay as they are ("Patch", "Unpatch", "Patched …"), the same verbs
Slice 55 uses for the desk's inputs, which are routes too. The legend for routing shows Patched and
Cannot route only.

## Risks / Trade-offs

- [The shared library grows a third graph] → every branch is a model field (`refuse`, `check`,
  `gathers`), not an `if graph === 'routing'`, except colour and billing.
- [A mix field Save no longer sends sources] → the PATCH still accepts `sources`; the phone tick sheet
  keeps using it.
