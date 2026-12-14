## 1. Server

- [x] 1.1 Migration 057; `ListInputSources`, `CreateInputSource`, `MoveInputSource`
- [x] 1.2 `POST /input-sources/{id}/move`; tests: middle, last, first, gone neighbour, another event, new source last, cables kept
- [x] 1.3 `service/audio_graph.go`: sources in list order; test that ports and cables follow

## 2. Canvas

- [x] 2.1 `lib/sourceOrder.ts` with tests
- [x] 2.2 `lib/pointerDrag.ts` out of `useRowDrag`; `useSourceDrag`
- [x] 2.3 Sources panel: grip, line, pending order, cables redrawn; render tests
- [x] 2.4 Inspector: Order field; render test

## 3. Close out

- [x] 3.1 `design/` edits
- [x] 3.2 Gates and golangci-lint
- [x] 3.3 Browser on a copy of the database: drag, Esc, outside, Order, phone, viewer, zoom; both sheets' drag again
- [x] 3.4 Independent review; fix what it finds
- [x] 3.5 `ROADMAP.md`: Slice 51
