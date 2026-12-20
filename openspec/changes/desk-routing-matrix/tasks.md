## 1. Server

- [ ] 1.1 `POST /events/{id}/consoles/{consoleID}/routes/batch`: stale check, remove/set/add validation, matrix limit, one transaction (D6)
- [ ] 1.2 Go tests: route, move, stale, refused rule, LV1 13th source, a route from another desk, duplicate ids

## 2. Shared Matrix library

- [ ] 2.1 `graph: 'routing'`, `refuse`, `check`, `Line.gathers`, string `TableId` (D2, D3, D5)
- [ ] 2.2 `inTheWay`, `readSquare`, `pointColor`, `isBillable`, `rangeName` for mixes, Legend (D3, D8)
- [ ] 2.3 Box fill over gathering columns (D4)
- [ ] 2.4 `useMatrix`: saver, controlled table, `check` before send (D1, D2, D5)
- [ ] 2.5 `lib/routingMatrix.ts`: `buildRoutingMatrix`, route rows as cable rows and back
- [ ] 2.6 Unit tests: build, fill, move, merge, LV1 limit, refusal words, batch from a click

## 3. Desk Routing tab

- [ ] 3.1 Matrix │ Flow, stored Sheet reads as Matrix (D7); Flow's inspector opens the Matrix
- [ ] 3.2 `RoutingMatrix`: the grid for a mix table, column head opens the mix form, saves fields only
- [ ] 3.3 Phone: Sheet │ Matrix in the list's bar, hand Matrix with Leave back to the list; short screens
- [ ] 3.4 Delete `RoutingGrid` and its test; render tests for the new pieces
- [ ] 3.5 `design/`: §4d, §7i and components.md name Desk Routing; RoutingGrid row removed

## 4. Close

- [ ] 4.1 Gates and golangci-lint
- [ ] 4.2 Browser walk on a copy of the DB: desk and phone, editor and viewer
- [ ] 4.3 Reviewer subagent; fix findings
- [ ] 4.4 ROADMAP Slice 56 entry
