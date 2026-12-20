## Context

See proposal.md for why, and `mockup.html` (revision 4, approved) for how it looks and behaves. The
mockup's script is the reference for wording and for the block, question and zoom logic.

- A cable is a row per signal; a stereo cable or Y is two rows sharing `pair_id`. The server checks one
  cable or one group per request. Nothing can move a cable: PATCH changes only its item.
- `ux_input_cables_from_port` allows one cable per from-port except from a source.
- Both canvases read the same `['audio-patch', eventId]` query and derive ports from `lib/inputGraph.ts`
  and `lib/outputGraph.ts`.

## Goals / Non-Goals

**Goals:** one model of the patch for both graphs and both forms; every rule testable without a DOM.

**Non-Goals:** channels into mixes; moving on two axes; hiding jacks from the matrix; a matrix in the
PDF; an undo history; desk-to-desk cables.

## Decisions

### D1. One endpoint applies a set of changes

`POST /events/{id}/input-cables/batch` and `…/output-cables/batch`:

```json
{ "seen":   [{ "id": 1, "from_kind": "…", "cable_item_id": 7, "pair_id": null, … }],
  "remove": [4],
  "set":    [{ "id": 1, "from_kind": "…", …, "cable_item_id": 7 }],
  "add":    [{ "shape": "", "legs": [{…}], "cable_item_id": null }] }
```

It answers with the graph's cables after the change. `seen` is every cable of that graph as the client
had it. If it differs from the table, the answer is 409 with `"stale": true` and nothing is written. The
comparison runs again inside the transaction that writes.

The server builds the final set and checks it, so order inside a batch does not matter. Every touched
cable or group goes through the checks a single create uses: kinds, join rules, port ranges, stereo and
Y shapes, items, one cable per port. Those checks take the list of other cables as an argument instead of
reading it.

Moved rows are deleted and inserted again with their own ids, because an UPDATE of twenty rows by one
port hits the unique index halfway.

*Why not a `move` endpoint beside delete and create?* Replace, take along and Put back each mix the
three. Several requests cannot be all-or-none.

### D2. The client works on whole states and sends the difference

`lib/matrix.ts` treats the patch as an array of cables. Every action (patch, unpatch, move, pick, put
back) produces the next array, and `cableChanges(before, after)` turns the pair into a batch. A group
whose members changed, such as a Y whose R leg lands, is removed and added again with its item.

Put back keeps the array from before and the server's answer from after. It is offered while the current
cables equal that answer, and applies the difference back.

### D3. One list decides whether to ask

`sideEffects(before, after, acted, along)` returns what is removed, moved, changed and lost from the
order beyond the cables acted on. An empty result saves; anything else is the question. The question, the held line's
"Also:" sentence and the tests all read this list.

### D4. Lines come from the port functions Flow uses

`lib/matrixModel.ts` builds boxes and lines from `sourcePorts`, `devicePorts`, `stageboxPorts` and the
rest. A line is one click target: a mono port, a stereo jack (two ports) or one side of a pair. Refusals
come from `joinRefusal` and `gestureStep`, so the words stay Flow's.

### D5. Fan-out is allowed where the hop is a channel route

Migration 060 recreates the index for from-kinds other than `source`, `stagebox`, `console_local` and
`console_aux`. The server's check exempts a cable to a `channel`. The down migration keeps the oldest
route of each jack and deletes the others, because the old index cannot hold them.

### D6. State in one hook, two faces

`useMatrix` holds table, folds, selection, held move, question, message and the save. `MatrixGrid` (desk)
and `MatrixHand` (phone) draw it and own only their pointers, scroll and zoom. `MatrixView` picks the face:
`useIsMobile()` or a viewport under 500 px high. The height test belongs to `MatrixView` alone;
`useIsMobile()` does not change. A tablet gets `MatrixGrid`, where a finger scrolls and a tap patches.
The phone's zoom steps are fit, 16, 22, 32 and 44 px; 32 is the working size.

## Risks / Trade-offs

- [A large grid repaints on every pointer move] → marks, hatching and heads are memoised; the crosshair
  is a layer of its own.
- [`seen` makes any other edit refuse a save] → intended by the spec; the message says so, and the grid
  shows the new patch at once.
- [Questions may come often in stage cabling] → accepted by the user on 2026-12-20, to be revisited.
- [Nothing refers to a cable's id] → moved rows keep their ids and nothing in the schema references them,
  so delete and insert loses no link.
- [Touch behaviour differs on real phones] → field test before merging.

## Migration Plan

060 drops and recreates one index; no row changes. Rolling back deletes double patches (D5).
