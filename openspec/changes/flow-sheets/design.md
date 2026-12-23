## Context

The canvas draws curves in colour on a plane that scrolls. Paper had one ink and divided
pages. The approved prototype was a PDF of the user's own event, kept out of this public repository.

## Goals / Non-Goals

**Goals:** every cable can be followed on one page, in colour or grey.
**Non-Goals:** the canvas, the stage plot document, choosing the paper size by hand.

## Decisions

1. **One page of whatever size, not A4 tiles.** Following a cable over a page edge is the
   complaint itself. Standard sizes A4 to A0, tried smallest first, at full size and then
   at the 5 pt label floor; past A0 the sheet keeps growing, so nothing is ever cut.
2. **A grid router replaces lanes and carriers.** A grid point holds one horizontal and
   one vertical run, and a turn takes both, so "no shared line" and "no two turns at one
   point" are one rule. Cables are routed by A*, conflicts are priced up and rerouted
   until none is left (negotiated congestion), then each is rerouted once more with the
   rest fixed. The grid step is half a jack row, so jacks sit on it. Patching the old
   lane assignment would have fixed the shared turn and left the detours.
3. **Gaps get the width their cables need**, counted as the most cables turning past one
   height; spare width goes where the canvas had it. A left-to-right cable that has to go
   round the outside of a box means the gap was too narrow, and the next size is tried.
4. **Cables of one jack may share a line, with a dot where they part.** They carry one
   signal, so the shared stretch misstates nothing.
5. **The horizontal line is whole and the vertical has the gap**, always, so the
   convention is one sentence in the key.
6. **Slots.** A stagebox port on the desk side is marked as a slot; stereo collapsing
   leaves it alone and gives the jack opposite the middle of its two rows.

## Risks / Trade-offs

- A2 shrunk to A4 is unreadable → the sheet states its size; screens zoom.
- Routing time grows with sheet and cable count → passes are capped, and a test holds a
  full desk's graph to a time limit.
- A graph that cannot be routed clean at any size → the best attempt is drawn, every
  cable present.
