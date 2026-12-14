## 1. Server

- [ ] 1.1 `domain/desk_strips.go`: `StripMove`, `ApplyMoves` (D1), a taken check for desks `CheckStrip` skips, `Stale` on `StripRefusal`; table tests
- [ ] 1.2 `db/audio_patch.go`: both updates take moves and write them in the row's transaction, guarded by `from`; `OutputStripRows`
- [ ] 1.3 `api/desk_rows.go`, `api/audio_patch.go`: decode `moves`, check channels and outputs when their place changed, 409 with `stale`
- [ ] 1.4 API tests: applied together, stale `from` writes nothing, moves from another desk or pool refused, Generic and output duplicates refused, stored duplicate renamed, cables and routes untouched

## 2. Planner

- [ ] 2.1 `lib/cascade.ts`: plan, step over, empties, passed pairs, runs, gaps, drop target, landing; lanes for channels and outputs
- [ ] 2.2 Tests: the spec's scenarios, exhaustive 8-strip check (no shared strip, in range, odd starts, order kept, step over only when no order-keeping result exists), linked stereo on Generic

## 3. Asking

- [ ] 3.1 `useRowEditor`: held save (D4)
- [ ] 3.2 `CascadePrompt`, desktop and phone sizes; render tests for each wording
- [ ] 3.3 `InputSheet` and `OutputSheet`: ask, accept, back, Esc, stale
- [ ] 3.4 `OutputFlowInspector`: the Out field asks
- [ ] 3.5 Phone sheets: number field and prompt; render tests

## 4. Dragging

- [ ] 4.1 `ui/SheetTable`: `RowGrip`, `DropLine`, `GapMarker`
- [ ] 4.2 `useRowDrag` and its layer; both sheets; render tests for who gets a grip

## 5. Close out

- [ ] 5.1 `design/`: the six approved edits
- [ ] 5.2 Gates, and golangci-lint
- [ ] 5.3 Drive the real app in a browser against a copy of the database: type, back, drag, step over, stale, phone
- [ ] 5.4 Independent review; fix what it finds
- [ ] 5.5 `ROADMAP.md`: Slice 50
