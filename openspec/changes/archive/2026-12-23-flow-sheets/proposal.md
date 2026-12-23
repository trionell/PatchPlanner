## Why

A real event's signal flow came out on ten sheets, six of them for the inputs, with
cables 0.8 mm apart in one ink. The user could not follow them across the pages, nor
tell two cables that turned at one point from two that crossed. The same export drew a
StageGrid's stereo HP jack as one row on its desk side too, so two mono sends appeared to
land in one jack (`device-jacks` task 8.6), and printed one stagebox on a page of its own
because its text ran past the page bottom and forced a page break.

## What Changes

- **BREAKING** (document layout): each graph is drawn on one page, the smallest of A4 to
  A0 it reads on, never divided. The stated canvas scale goes; the sheet size is stated.
- Cables are routed on a grid: at least one lane apart, never turning at a point another
  cable uses. Corners are rounded, a crossed vertical has a small gap, and a dot marks
  where one jack's cables part.
- A cable is drawn in its strip colour, crossed to paper by the existing rule.
- Boxes keep their arrangement, but the space between them follows the cables. Boxes left
  on top of each other are moved apart.
- A stagebox's stereo jack has two mono rows on its desk side.
- The outdated stage multi visibility text leaves the spec (the flag went in Slice 57).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `audio-document-export`: how a signal-flow graph is placed, routed and drawn.

## Impact

- `backend/internal/service/flow_layout.go`, `flow_route.go`, `flow_draw.go`,
  `audio_graph.go`, `audio_pdf_sections.go` and their tests. No API, schema, frontend or
  dependency change.
- `design/patterns.md` §8a: R1, R3, R5, R7 and the page rule. Approved 2026-12-23 on
  a prototype PDF, kept out of this public repository because it holds a real event.

## Constitution Check

No deviation from Principles I-V. The design authority is edited in the same change, after
the user's approval of the prototype.
