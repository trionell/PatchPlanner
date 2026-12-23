## Why

Patching many cables in Flow means one drag per cable, and moving 20 channels down by one means
redoing 20 of them. Consoles and DAWs solve this with a matrix. Flow also refuses a patch every digital
desk can make: two channels listening to one physical input.

## What Changes

- **Audio Inputs and Audio Outputs get a third view, Matrix**, beside Sheet and Flow. Senders are rows,
  receivers are columns, and a square is a cable or a route. Each tab has two tables: stage cabling
  (device to device included) and the desk's own routing.
- **A run is patched, and a block is moved, in one gesture and one save**: all of it or none.
- **One rule decides when the matrix asks**: an action that changes anything beyond the points acted on
  asks first and names what else changes.
- **The phone gets the same grid** with pinned names, pinch zoom, tap to aim and a button to patch.
- **A jack on LOCAL, AUX or a stagebox may feed several channels**, in Flow, in the matrix and on the
  server. A channel still takes one jack.
- **The phone's channel editor no longer unplugs a jack another channel listens to.**

## Capabilities

### New Capabilities

- `cable-matrix`: the matrix view on both audio tabs, at the desk and on the phone.
- `input-double-patching`: several input channels fed by one physical input jack.

### Modified Capabilities

- `destructive-confirmation`: removing a lone cable or route in the matrix is not confirmed, because Put
  back restores it. The approved mockup's §05 decides this.

The one-cable-per-port rule this relaxes was written in Slice 12's spec, which is history.

## Impact

**Backend.** One endpoint per graph that applies a set of cable changes at once. Migration 060 relaxes
one unique index on `input_cables`. The input cable check follows it.

**Frontend.** New `lib/matrix*.ts` and `components/event/matrix/`; the view toggle on both tabs and the
phone; Flow's input canvas lets a desk-side jack fan out; `lib/mobileChannelList.ts`.

**`design/`.** `tokens.md` §3, §5, §7; `patterns.md` §1, §2, §4d (new), §5, §7b, §7f, §7g, §7i (new);
`components.md` §2, §5; `principles.md` P9. The list is `mockup.html` §12. The user approved revision 4
of the mockup, with these edits, on 2026-12-20.

**Unchanged on purpose.** One desk's LOCAL input may feed another desk's channel: networked desks share
their inputs, and the user confirmed it on 2026-12-20. Cables from one desk's output to another desk's
input are not part of this change.

**Constitution Check.** Principles I–V are followed. Cables stay rows of one traversable graph and no
second store of the patch is added (I). Vocabularies are untouched (II). A moved cable keeps its
catalog item, so the rental order stays right (IV). One index migration, no new dependency (V).
