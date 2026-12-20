## Why

A stage multi has one count, its channels, which only runs stage → FOH. Real looms
also carry returns that run FOH → stage, such as the catalog's "Peavey 24/8": 24
sends, 8 returns. Today a planner can't express those returns. The only output-side
use of a multi is a "connector adapter" pass-through that reuses the send count,
which is hidden behind an opt-in flag. That models the wrong thing: a loom's returns
are a fixed, separate set of pairs.

## What Changes

- A stage multi gains a **returns** count (default 0) next to its channels. Both
  directions share the one connector type.
- On the audio **output** flow graph, the output Matrix and the exported output-flow
  PDF, a multi offers its returns as a pass-through, one port per return on each side,
  labelled `Ret N`. It appears there when it has at least one return.
- **BREAKING** The output-side adapter pass-through on the send channels is retired,
  along with the `show_in_output_graph` flag and its "Output graph" toggle in the
  multi form. No user-facing data is lost: the migration gives every multi that was
  opted in or had an output cable a returns count equal to its channels. Its
  existing output cables, port indices and hidden-jack marks then stay valid. On the
  live DB copy (2026-12-20) no multi was opted in or cabled.
- Picking a catalog item whose description reads `N/M` fills channels = N and
  returns = M.
- The Rig drawer card and the Rig summary show the returns (an uncatalogued loom
  reads `30 m 24/8 loom`), and Duplicate copies them.
- The input side is unchanged. Returns never appear on the input flow graph or the
  input Matrix.

## Capabilities

### New Capabilities
- `stage-multi-returns`: a stage multi's return count, how it is set (form and
  catalog), and where returns appear (output flow, output Matrix, output PDF, Rig).

### Modified Capabilities
- `stage-multi-output-visibility`: all requirements removed. The flag and the
  "always shown when cabled" rule are replaced by "shown when it has returns".

## Impact

- **Migration 061**: `stage_multis.returns INTEGER NOT NULL DEFAULT 0`, backfilled
  as above; drops `show_in_output_graph`.
- **Backend**: `domain.StageMulti`, `db/audio_patch.go` (columns, a returns-count
  query for output-port validation in `api/audio_patch.go`), `service/audio_graph.go`
  (output node from returns), and `service/audio_rig.go` (Rig summary out count and loom label).
- **Frontend**: `types`, `lib/outputGraph.ts` (`stageMultiPorts` split per graph,
  `isStageMultiVisibleInOutputGraph`), `lib/signalFlow.ts`, `lib/matrixModel.ts`,
  `lib/utils.ts` (catalog prefill), `StageMultiSection.tsx`, `AudioOutputsTab.tsx`,
  `rigCopy.ts`.
- **Design**: no `design/` edits. The returns field reuses `FieldStack` at count
  width and the existing pass-through node and Matrix box. The user waived the
  mockup on 2026-12-20.

## Constitution Check

- **I. Domain-first**: returns are a physical property of the loom, stored as a
  column on the multi, not derived from its description.
- **II. Extensibility**: a count, not a vocabulary, so nothing here needs to be
  reference data.
- **III. Monorepo**: one migration, Go API and React UI in the same change.
- **IV. Inventory-driven**: the catalog item stays the reference. The `N/M`
  description only pre-fills the form and the planner can override it. Rental lines
  are unchanged.
- **V. Simplicity**: one integer replaces a flag plus a cable-presence rule. No new
  node kind and no new port kind: `stage_multi` on the output graph simply means its
  returns.
