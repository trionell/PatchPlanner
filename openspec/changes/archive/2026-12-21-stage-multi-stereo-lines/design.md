## Context

Each cable is a row in `input_cables` or `output_cables`. One row carries one signal. A
stereo cable or a Y cable is two rows, tied together by `pair_id` (the id of the
group's first row, which is the L leg) and `shape` (`stereo` or `y`). Migration 059
and `api/cable_shapes.go` define this. A `stage_multi` end resolves to `monoEnd`
today. Several things assume a single row on each port:

- the table constraint `UNIQUE(to_kind,to_id,to_port)` on both tables (025, rebuilt
  in 027 and 029);
- the partial from-port indexes `ux_output_cables_from_port` (027) and
  `ux_input_cables_from_port` (060);
- the API's `check*CableAmong` occupancy loops;
- several frontend walks that take the first match with `.find()`, mainly
  `inputSignalFlow.ts` `walkBackwardFromPort` and `outputGraph.ts`
  `derivedOutputPortColor`.

## Goals / Non-Goals

**Goals:**
- A one-connector stereo jack's stereo cable lands both of its rows on one multi line.
  That line then feeds a stereo jack through a stereo cable, or two mono jacks through
  a Y.
- The line's width is inferred from its cables, and the stereo and mono rules apply
  to it as they apply to a jack.
- Tracing, colour, counts, the Sheet, the Matrix and the PDF follow L to L and R to R
  through the line.

**Non-Goals:**
- Stageboxes and devices. They are active hardware and keep their declared jack
  widths.
- Width on a desk-side routing slot.
- Desk show-file export. It does not trace through multis today.

## Decisions

### D1: Two rows on one port, not one row for both sides

Both rows of a stereo group keep their own `pair_id` and `shape`, and both point at
the same multi port. This keeps every downstream consumer working on "one row is one
signal", and the L and R roles survive the trip through the multi.

The alternative was one row with a stereo flag on the multi line. It would leave the
R port of the jack unpatched on every surface, and it would need a second notion of
width beside the jack profiles.

### D2: Migration 062 rebuilds both cable tables

Dropping the table-level `UNIQUE(to_kind,to_id,to_port)` requires a table rebuild.
The rebuild follows the copy, drop and rename pattern from 027 and 029, and it keeps
every column, index and foreign key. The constraint comes back as a partial unique
index, `WHERE to_kind != 'stage_multi'`. The from-port partial indexes gain
`stage_multi` in their excluded kinds. The down migration restores the old shape. It
first deletes the R rows of any group that shares a multi port, because the old
constraint cannot hold them. For a Y that is the "R not landed" state the app already
has. A stereo cable is left with one row, a state the app never makes itself. That is
accepted for a rollback, which only runs to undo this change.

### D3: Width is inferred from the source, in one shared rule

The backend and the frontend each have a function that infers the width of
`(graph, multi id, port)` from the rows **into** it, the signal's source side. Rows out
of the line never set the width:

| Rows into the line | Line width |
|---|---|
| A row with `shape = 'stereo'` | stereo |
| Any other row, including a Y leg landing on the line | mono |
| No rows | unset: the line sends on as mono only |

Revised 2026-12-21 after the user's field test. The first build read rows on either
end, so cabling the far end first set the width from the destination, and clicking an
empty return then a stereo jack made a stereo cable. The user ruled that the source
decides: the left side of a return on the output flow, the stage side of a channel on
the input flow. Both are the end the cable comes into. Two follow-up rulings:

- **Unfed line**: its far side takes a plain cable only. A stereo cable or a Y out of
  it is refused, saying to cable the source in first.
- **Late source of the other width**: a cable into the line is refused when the cable
  already out of it carries the other width, and the refusal names that cable. R is
  never dropped without a warning.

A receiving Y, with two mono legs merging into one stereo end, is only allowed into a
channel pair today, so a Y row that ends on a multi is always a mono leg.

When checking a request, the rows that the request removes or replaces are left out
first. A `cable_batch` checks against its final state.

### D4: A multi end resolves by width

`inputEnd` and `outputEnd` get a `stage_multi` case. It is resolved per leg, with the
leg's index in the request:

- **Into the line, every leg of a stereo cable on this same port** (the line's width
  is being set), **or out of a stereo line, every leg of the request on this port**:
  `endJack`. The group is `stage_multi:<id>:<port>`, and the role is L for leg 0 and R
  for leg 1. With this, `groupRefusal`'s "one jack at each end, L to L" holds
  unchanged.
- **Stereo, with a single plain cable**: `endJack`, role L. The existing
  `singleCableRefusal` then says "use a Y cable".
- **Out of an unset line, a stereo cable or a Y**: refused, saying to cable the
  source in first.
- **Into the line**: also refused when the cable already out of it carries the other
  width, naming that cable (D3).
- **Otherwise**: `monoEnd`, labelled `<multi> Ret N` or `<multi> In N`. A mono line
  meeting a stereo cable is refused by the existing mono-to-jack sentences.

Each end carries a `line` marker, so the refusals for a plain cable say "carries
L+R" rather than calling the line a stereo jack. A desk's stereo output or a stereo
input channel never meets a multi: `outputJoinRefusal` and `inputJoinRefusal` already
refuse those joins. A two-jack source resolves to `monoEnd` on each port, so a stereo
cable from it is refused today. No extra pair check is needed.

A Y's R leg landed later through `landInputCableLeg` or `landOutputCableLeg` resolves
the multi end with role R. It shares the port with the L leg when the multi is the
Y's stereo end.

### D5: Occupancy is "one cable per side", with groups as one cable

`check*CableAmong` lets a row onto a `stage_multi` port that is already in use only
when the existing row belongs to the same group. That means the same `pair_id`, or,
inside a request, a leg of the same request. Every other kind keeps today's check, and
the new partial index still enforces it in the database.

### D6: Tracing picks the leg by role

The L row is the row whose `id == pair_id`. A row with no group has no role. Passing
through a multi line, the walk leaves on the outgoing row with the same role as the row
it arrived on. A plain row always matches, because a plain cable out of a mono line
has no role. A group row of the other side never matches: when the side's own row is
missing (a Y leaving the line with R not landed), that side ends at the line rather
than borrowing L's path.

In the Matrix, a line carrying both sides is one port twice, so a leg's side comes
from its row's pair, not from which of the line's ports it sits on. The walk back
(`originOf`, `heard`) keeps the side it arrived on across the line, as the other
walks do.

Every walk that does a `.find()` on a port is replaced with this rule:

- in the frontend: `inputSignalFlow` (backward), `signalFlow` (forward),
  `outputGraph.derivedOutputPortColor`, `matrix.ts` feeds, and the patch Sheet
  chains;
- in the backend: `audio_pdf_sections.go` `inputSourcesByChannel` and
  `outputDestinations`.

Counts that already work on sets of ports stay as they are, so a stereo line counts
as one used line. That covers `multiPairsUsed`, `patchCapacity.usedPorts` and the
node footers.

### D7: The gesture treats a stereo multi port as a stereo jack

`cableGesture` builds a `GestureEnd` for a multi port:

- a stereo line becomes `shape:'jack'` with `ports:[p,p]`;
- a mono line becomes `shape:'mono'`;
- an unset line becomes `shape:'mono'` marked `line`. Into it, a stereo jack lands a
  Y's L leg. A second click on the same line, or the status bar's "Carry L+R on
  <line>" button beside "Leave R not landed", makes one stereo cable on it. The button
  was added after the user's second field test: as a hint in the status text, the
  second click went unnoticed. Out of
  it, a receiving stereo jack is refused, saying to cable the source in first.

`sameEnd` also compares the node and the side, because both ports are now the same
number. The canvas "taken" checks count a group as one cable (D5).

### D8: The canvas draws a stereo line as a jack

When a line carries stereo:

- the multi's `PortRow` gets the stereo ring;
- `mate` is the port itself, so both rows end on the one dot and a stereo cable draws
  as one curve;
- a Y from the line draws its fork from that dot.

`cableGeometry` and `cableEnds.jackPortsOf` accept a jack whose ports are equal. The
Matrix gives a stereo line `ports:[p,p]`, so `readPatch` reads the two rows as one
stereo point.

### D9: design/patterns.md gets one sentence

The new sentence goes after "Stereo meets stereo":

> A stage multi line takes the width of the source cabled into it. A one-connector
> stereo jack's stereo cable rides one line as L+R, and the line wears the ring. Its far
> end follows the stereo rules, and sends on as mono until a source is in. A desk's
> stereo output is two connectors and takes two lines.

The first sentence was revised on 2026-12-21. The first approved wording was "a jack of
whatever first lands on it".

The user waived the mockup on 2026-12-20. No value in `tokens.md` or `components.md`
changes.

## Risks / Trade-offs

- **[The table rebuild on live data]** → It copies every column by name and keeps
  every index. A migration test seeds rows, runs 062 up and down, and checks the rows
  and the constraints.
- **[A missed `.find()` reads the L row for R]** → The tests trace an amp-to-IEM chain
  through `Ret 3` in each consumer: the Sheet, the Matrix, the inspector, the PDF and
  colour. A walk that picks L for R produces a visibly wrong R path.
- **[L and R arrive from different channels]** → The colour falls back to neutral,
  which is the existing `agreedColor` behaviour.
- **[A Sheet label changed beside this one]** → A stereo output over two consecutive
  returns read `Multi A : 3–4`, the multi's channel wording. It now reads
  `Multi A Ret 3–4`, matching the single-return label `Multi A Ret 3`. This was fixed
  here because the stereo-line label is built in the same place. The input side's
  `Loom : 5–6` is unchanged.
- **[A far cable outlives its source]** → If the source is removed, the cable out
  stays and the line reads unset. Nothing is deleted. The next source has to match
  that far cable, and the refusal names it.
