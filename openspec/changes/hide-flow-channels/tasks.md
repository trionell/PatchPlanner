## 1. Server

- [ ] 1.1 Migration 058; list, set, clear on cable create (both graphs), clear on delete of a stagebox, stage multi, input device, output device and desk (local and aux)
- [ ] 1.2 `POST /hidden-ports`, `hidden_ports` in the response; tests: hide, show, patched skipped, per graph, patch clears and stays, viewer refused, another event's box, bad kind or side, delete clears, dragging a box keeps
- [ ] 1.3 PDF: drop jacks, renumber cable ends, gap lines, footer count; tests for a pass-through, a device with links, all hidden, stale mark on a patched jack

## 2. Canvas

- [ ] 2.1 `lib/hiddenPorts.ts` with tests
- [ ] 2.2 `usePortHiding`; footer and gap line in `NodeShell` and `PortRow`; both canvases, cables and extent redrawn; render tests
- [ ] 2.3 `PortKeys` in both inspectors: keys, sweep, arrows, buttons, viewer note, phone form; render tests

## 3. Close out

- [ ] 3.1 `components.md` (§2 "Ports are never truncated", §3), `patterns.md` §7f, and the comment in `graph/tokens.ts`
- [ ] 3.2 Gates and golangci-lint
- [ ] 3.3 Browser on a copy of the database: hide, sweep, show all, patch from the Sheet, viewer, phone, zoom, both graphs, PDF
- [ ] 3.4 Independent review; fix what it finds
- [ ] 3.5 `ROADMAP.md`: Slice 52
