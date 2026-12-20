## 1. Schema and backend model

- [ ] 1.1 Add migration `061_stage_multi_returns` (up: add `returns`, backfill per design D4, drop `show_in_output_graph`; down: restore flag from `returns > 0`, drop `returns`)
- [ ] 1.2 `domain.StageMulti`: replace `ShowInOutputGraph` with `Returns int` (`json:"returns"`)
- [ ] 1.3 `db/audio_patch.go`: read/insert/update `returns`; add `StageMultiReturnCount`
- [ ] 1.4 `api/audio_patch.go`: reject `returns < 0` on create and update; output-cable port checks (from and to) use `StageMultiReturnCount`, input-cable checks keep `StageMultiChannelCount`
- [ ] 1.5 Backend tests: migration backfill (opted-in, cabled, neither), negative returns → 400, output cable beyond the last return → 400, input cable still sized by channels

## 2. Backend output surfaces

- [ ] 2.1 `service/audio_graph.go`: output node built from returns and shown only when `returns > 0`; delete `stageMultiHasOutputCable`; input node unchanged
- [ ] 2.2 `service/audio_rig.go`: `OutInstalled = Returns`; loom fallback `%g m %d/%d loom` when returns > 0
- [ ] 2.3 Tests: output PDF graph omits a 0-return multi and sizes a 24/8 multi to 8; input graph sizes it to 24; Rig summary row for an uncatalogued 30 m 24/8 loom

## 3. Frontend model and logic

- [ ] 3.1 `types`: `StageMulti.returns: number`, drop `show_in_output_graph`
- [ ] 3.2 `lib/outputGraph.ts`: `stageMultiPorts(multi, graph)` (required `graph`; output = returns labelled `Ret N`); `isStageMultiVisibleInOutputGraph(multi)` = `returns > 0`; the port lookup at the `stage_multi` branch passes `'output'`
- [ ] 3.3 Update every caller found by `tsc -b`: `inputGraph.ts`, `InputGraphCanvas.tsx` → `'input'`; `signalFlow.ts`, `AudioOutputsTab.tsx` (node, `portGroup` count, visibility filters, empty-state check) → `'output'`
- [ ] 3.4 `lib/matrixModel.ts`: `multiBox` takes the graph's ports; output filter uses the new visibility rule
- [ ] 3.5 Catalog prefill helper: `N/M` → `{ channels: N, returns: M }`; channel-only description leaves returns untouched
- [ ] 3.6 Tests: `stageMultiPorts` per graph, visibility rule, output Matrix box of a 24/8 multi, signal path through a return, prefill helper

## 4. Frontend surfaces

- [ ] 4.1 `StageMultiSection.tsx`: Returns `FieldStack` (count width) in edit and add rows in place of the Output graph toggle; card spec gains `ret`; catalog pick uses the prefill helper; check the phone layout of the row
- [ ] 4.2 `rigCopy.ts`: Duplicate copies `returns`; update `rigCopy.test.ts` / `RigDuplicate.test.tsx`

## 5. Verify and close

- [ ] 5.1 Run the Gates (and `golangci-lint` per memory)
- [ ] 5.2 Migrate a `/tmp` copy of the DB with `PATCHPLANNER_DB`; confirm both multis get 0 returns and the app loads the Outputs tab
- [ ] 5.3 Browser walk: set 24/8 on a multi, patch a return on the output flow and Matrix, check the signal path and the output PDF
- [ ] 5.4 Reviewer agent against the specs; fix findings
- [ ] 5.5 Record the slice in `ROADMAP.md`
