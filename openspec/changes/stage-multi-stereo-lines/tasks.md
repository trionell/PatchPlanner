## 1. Schema

- [x] 1.1 Migration 062 up: rebuild `input_cables` and `output_cables`. Replace the table-level `UNIQUE(to_kind,to_id,to_port)` with a partial unique index `WHERE to_kind != 'stage_multi'`. Add `stage_multi` to the excluded kinds of both from-port partial indexes. Keep every other column, index and foreign key.
- [x] 1.2 Migration 062 down: delete the R rows that share a multi port with their L row, then restore the old constraints.
- [x] 1.3 Migration test (`db/`): seed cables of every shape, then run 062 up and down. Check that the rows survive. Check that two rows on one multi port are accepted after up and refused on any other kind.

## 2. Backend rules

- [x] 2.1 Add a shared multi-line width rule (D3) with unit tests covering each row of the table.
- [x] 2.2 Add a `stage_multi` case to `inputEnd` and `outputEnd`, resolved by width and leg index (D4), with a line marker. (No pair check is needed: the join rules keep a desk pair away from a multi.)
- [x] 2.3 In `check*CableAmong`, let a multi port be shared within one group (D5). Cover batch legs that have no `pair_id` yet.
- [x] 2.4 Make the Y R-leg landing (`land*CableLeg`) resolve a multi stereo end as role R.
- [x] 2.5 API tests in input and output:
  - an amp's stereo jack to Ret 3 to a stereo jack is accepted;
  - a stereo line into a Y is accepted;
  - a plain cable from a stereo line is refused;
  - a stereo cable onto a mono line is refused;
  - a two-jack source onto one line is refused;
  - setting the width far end first works;
  - a second cable on an occupied side is refused;
  - a Y from a jack onto two lines still works.

## 3. Backend tracing

- [x] 3.1 Pick the leg by role (D6) in `audio_pdf_sections.go` `inputSourcesByChannel` and `outputDestinations`.
- [x] 3.2 Check the graph edges, colour, footers and `multiPairsUsed` on a stereo line. A stereo line counts as one used line.
- [x] 3.3 Service tests: the PDF Via or route for the amp's L and R sides through `Ret 3`, and the rig shows 1/4 out.

## 4. Frontend lib

- [x] 4.1 Add a `multiLineWidth` helper mirroring D3, with tests.
- [x] 4.2 `cableGesture`: a multi end by width (D7), and `sameEnd` by node and side. Tests: a stereo jack onto an unset line, a stereo line out to a stereo jack and to a Y, and refusals.
- [x] 4.3 Make the walks pick the leg by role (D6):
  - `inputSignalFlow` (backward), with a test;
  - `signalFlow` (forward), with a test;
  - `outputGraph.derivedOutputPortColor`, with a test.
- [x] 4.4 `patchSheet` chains: L and R through one multi line read `Ret 3` once and reach the right side. Test it.
- [x] 4.5 Matrix:
  - `matrixModel` gives a stereo line `ports:[p,p]`;
  - `matrix.ts` `readPatch` and feeds treat the two rows as one stereo point;
  - batch building from a stereo line.
  - Tests.
- [x] 4.6 Make the "taken" checks in `inputGraph` and `outputGraph`, `InputGraphCanvas` and `AudioOutputsTab` treat a group as one cable. Check `mobileChannelList`'s `.find` on `to_port`.

## 5. Frontend canvas

- [x] 5.1 Give a multi `PortRow` the stereo ring and a self-`mate` when the line carries stereo. Do it on both canvases.
- [x] 5.2 Make `cableGeometry` and `cableEnds` accept a jack with equal ports: a stereo cable is one curve, and a Y forks from the line's dot. Tests.

## 6. Design and close-out

- [x] 6.1 Add the D9 sentence to the "Stereo meets stereo" rule in `design/patterns.md`.
- [x] 6.2 Run the gates: backend gofmt, vet, test and golangci-lint; frontend tsc -b, eslint, vitest and vite build.
- [x] 6.3 Browser walk on a DB copy: the amp's stereo out to Ret 3 to an IEM stereo in, on the output Flow, the Matrix, the Sheet and the PDF, plus one refusal.
- [x] 6.4 Run the reviewer agent and fix what it finds.
- [x] 6.5 Add the slice row to `ROADMAP.md`.

## 7. The source decides the width (revision, 2026-12-21)

- [x] 7.1 `domain.MultiLineWidth` and `multiLineWidth` read only the rows into the line.
- [x] 7.2 `multiLineEnds`: out of an unfed line, a stereo cable or Y is refused; into a line, a cable of the other width than the cable out is refused, naming it.
- [x] 7.3 Gesture and Matrix: an unfed line's out side no longer runs a stereo cable to a stereo jack; it is refused with the same sentence.
- [x] 7.4 Tests for both rulings, backend and frontend.
- [x] 7.6 A "Carry L+R on <line>" button beside "Leave R not landed" on both flow canvases and both Matrix bars: the second click on the same line was only a hint in the status text, and the user did not find it.
- [ ] 7.5 Revise the `design/patterns.md` sentence, after the user approves the wording.

