## 1. Server

- [ ] 1.1 Migration 057; `ListInputSources`, `CreateInputSource`, `MoveInputSource`
- [ ] 1.2 `POST /input-sources/{id}/move`; tests: middle, last, first, gone neighbour, another event, new source last, cables kept
- [ ] 1.3 `service/audio_graph.go`: sources in list order; test that ports and cables follow

## 2. Canvas

- [ ] 2.1 `lib/sourceOrder.ts` with tests
- [ ] 2.2 `lib/pointerDrag.ts` out of `useRowDrag`; `useSourceDrag`
- [ ] 2.3 Sources panel: grip, line, pending order, cables redrawn; render tests
- [ ] 2.4 Inspector: Order field; render test

## 3. Close out

- [ ] 3.1 `design/` edits
- [ ] 3.2 Gates and golangci-lint
- [ ] 3.3 Browser on a copy of the database: drag, Esc, outside, Order, phone, viewer, zoom; both sheets' drag again
- [ ] 3.4 Independent review; fix what it finds
- [ ] 3.5 `ROADMAP.md`: Slice 51
