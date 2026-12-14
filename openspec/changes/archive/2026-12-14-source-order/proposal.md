## Why

The Sources panel on the Inputs flow graph lists sources in the order they were added, and nothing
can change that. After a channel list is rearranged (Slice 50) the panel keeps its old order, and the
cables cross.

## What Changes

- **A source can be dragged** to another place in the panel by a grip beside its name. Rows stay still
  while one is held and a line shows where it lands. A drop saves without asking, because nothing is taken.
- **The inspector gets an Order field** (*3 of 8*), on the desk and on the phone. It does what a drag does.
- **The order is stored for the event.** Every planner and viewer sees it, and the audio PDF's input
  flow page follows it. Cables and channel numbers do not change.

## Capabilities

### New Capabilities

- `source-order`: the order of an event's input sources, and how it is changed.

### Modified Capabilities

None.

## Impact

**Backend.** Migration `057_input_source_order`; `db/audio_patch.go` (order, move), `api/audio_patch.go`
(`POST /input-sources/{id}/move`), `service/audio_graph.go` (stop sorting sources by id).

**Frontend.** New `lib/sourceOrder.ts`, `hooks/useSourceDrag.ts`, and `lib/pointerDrag.ts`, which takes
the pointer handling out of `useRowDrag` for both to use. Changed: `InputGraphCanvas`,
`InputFlowInspector`.

**`design/`.** `components.md` §2 and §3, `patterns.md` §7g. Design approved by the user 2026-12-14
(`mockup.html`), with the Order field and the migration.

**Constitution Check.** No deviation from Principles I–V. The schema change is a versioned migration
(III), and dragging adds no dependency (V).
