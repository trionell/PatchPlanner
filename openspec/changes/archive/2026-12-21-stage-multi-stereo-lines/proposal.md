## Why

A stage multi is passive copper: each line is one connector at each end with nothing
in between. A one-connector stereo jack, such as a headphone amp sending unbalanced L+R
on a single XLR, can run down one multi line and come out the far end unchanged. Today
the app refuses this, because a multi line counts as a mono jack and a stereo jack never
lands on a mono jack. This blocked a real production plan on 2026-12-20. The width check
belongs where the signal leaves the multi, not at the multi itself.

## What Changes

- A stage multi line, either a channel (input graph) or a return (output graph),
  takes the width of the source cabled into it. If a stereo cable from a one-connector
  stereo jack feeds it, the line carries L+R. If a mono cable feeds it, the line carries
  mono. The cable out of the line never sets the width.
- **Width is checked end to end.** A line that carries L+R can only feed a stereo jack
  (a stereo cable) or a Y cable. A line that carries mono keeps today's rules. A line
  with nothing cabled into it sends on as mono until its source is in. (Revised
  2026-12-21 after the user's field test: the first build let whichever end was cabled
  first set the width.)
- **Only a one-connector stereo jack can share a line.** A desk's stereo output or a
  stereo input channel is two physical connectors, so it still uses two lines. A Y that
  lands its legs on two multi lines works as it does now.
- **BREAKING (schema)**: a stage multi port may now hold two cable rows on one side,
  the L and R legs of one stereo cable or Y. This one-cable-per-port exception applies
  only to `stage_multi`.
- Every surface that traces a signal through a multi follows L to L and R to R:
  - the flow canvases, where a stereo line's dot wears the stereo-jack ring;
  - the Matrix, the patch Sheet, the output inspector and the Rig "used" counts;
  - the audio PDF.
- **Design**: one sentence is added to the "Stereo meets stereo" rule in
  `design/patterns.md`. The user waived the mockup on 2026-12-20, because the change
  reuses the existing stereo-jack ring and the L/R tags.

## Capabilities

### New Capabilities
- `stage-multi-stereo-lines`: covers a multi line that carries a stereo jack's L+R, how
  its width is set and checked end to end, and how each surface shows and traces it.

### Modified Capabilities
- (none)

`stage-multi-returns` keeps all of its requirements. It sizes a multi's output ports
and does not mention width.

## Impact

- **Migration**: the from-port unique indexes on `input_cables` and `output_cables`
  stop applying to `stage_multi`. The API takes over the rule there: at most one plain
  cable, or the two legs of one group, per multi port on each side.
- **Backend**:
  - `api/cable_shapes.go`: an end on a multi line resolves to the line's width.
  - `api/audio_patch.go` and `api/cable_batch.go`: the occupancy checks change.
  - `service/`: graph tracing, Rig counts and PDF routes.
- **Frontend**:
  - `lib/cableGesture`, `lib/cableRules`, `lib/signalFlow`, `lib/inputSignalFlow`,
    `lib/patchSheet`, `lib/matrixModel`, `lib/outputInspector` and
    `lib/patchCapacity`: tracing and validation.
  - The flow canvases: the ring and the cable geometry.

## Constitution Check

- **I. Domain-first**: the model follows the hardware. A multi line is one connector
  with no electronics, so its width comes from its cables and is never stored on the
  line.
- **II. Extensibility**: no new vocabulary. The existing `shape`/`pair_id` grouping
  carries the stereo legs.
- **III. Monorepo**: the migration, the Go checks and the React tracing ship in one
  change.
- **IV. Inventory-driven**: no rental change. A stereo cable or Y into or out of a
  multi is billed once per group, as today.
- **V. Simplicity**: the width is inferred, so there is no per-line setting to keep in
  step. The one schema change narrows an index.
