## Why

Rearranging the audio Inputs sheet means moving every channel by hand, because a taken number is
refused. Outputs, and inputs on a Generic desk, have the opposite fault: they save two rows on one
number without a word.

## What Changes

- **A taken number asks, then the others make room.** Saving a channel or output onto a taken number
  opens a question in the row editor that says what will move. One press saves the row and every move
  together. This holds on every desk model, for inputs and outputs, on the desktop sheets, the phone
  sheets and the Flow rail's Out field.
- **The cascade keeps the order.** Others shift toward the number the row left and stop at the first
  free one. If that does not fit they shift higher, then lower. On X32 · M32 a channel is left empty
  where a stereo pair would otherwise start on an even number.
- **Step over, when the order cannot be kept.** Only then, the question offers to let single channels
  pass the pairs in the way. The planner chooses each time.
- **Rows can be dragged** by a grip in the number cell on the desktop sheets. Rows show the numbers
  they would get, so a drop does not ask. A drop that can only step over opens the question.
- **The phone gets a number field** on both edit sheets.
- **BREAKING** (API): a PATCH that moves an output, or a channel on a Generic desk, onto a taken
  number without saying what moves is now refused with 409. Duplicates already stored stay until moved.

## Capabilities

### New Capabilities

- `channel-cascade`: what happens when a row is put on a taken number, by typing or by dragging.

### Modified Capabilities

- `console-strip-capacity`: a taken strip asks rather than refuses when the number, strip or desk
  changed; Generic no longer saves a duplicate.
- `desk-scoped-patch-sheets`: a row moved to another desk onto a taken number asks to make room.

## Impact

**Backend.** `domain/desk_strips.go` (move validation), `api/desk_rows.go` and `api/audio_patch.go`
(`moves` on the two PATCH payloads, the output check), `db/audio_patch.go` (one transaction). No
migration.

**Frontend.** New `lib/cascade.ts`, `components/event/CascadePrompt.tsx`, `hooks/useRowDrag.ts`,
`components/event/RowDragLayer.tsx`; `hooks/useRowEditor.ts` (a save can be held), `InputSheet`,
`OutputSheet`, `OutputFlowInspector`, `RowEditor`, `ui/SheetTable`, both phone edit sheets.

**`design/`.** Six edits, in the words of mockup §07: `patterns.md` §2 (two), §7d, §7g;
`components.md` §2; `tokens.md` §5. Design approved by the user 2026-12-14 (revision 2).

**Constitution Check.** No deviation from Principles I–V. Rules live in pure functions (I), no
dependency is added for dragging (V), and the server still refuses any write that would put two rows
on one strip (I).
