## 1. Schema and profile model (backend)

- [x] 1.1 Migration `059_device_jacks` up/down: `profile` on inventory_items, owned_items, output_devices, input_devices, stageboxes; link count/connector on input_devices; `owned_item_id` on stageboxes; `jacks` on input_sources (default 2); `pair_id` + `shape` on output_cables and input_cables, index on `pair_id`
- [x] 1.2 `domain/jacks.go`: Profile/Run/Route types, jack derivation, labels, counts, feeders/fedBy, preset recognition, validation (D4); tests on the shared fixtures (HP amp, StageGrid 1000, stereo DI, stereo-in DI, migrated splitter)
- [x] 1.3 Synthesised profile for rows with NULL profile (D3), in the db scan for devices and stageboxes; test that it equals today's guess
- [x] 1.4 Profile on inventory and owned items (kinds device, stagebox, ycable): decode, validate, store, return; round trip and validation tested in api/device_jacks_test (`TestItemProfileRoundTrip`). No viewer-refusal test of its own: the profile is a field on the item request, whose role gate is unchanged
- [x] 1.5 Device and stagebox create/update accept a profile, validate it, write derived counts in the same statement (D2); counts-only create still works; stagebox `owned_item_id`; tests
- [x] 1.6 Reset and edit path: any profile PUT that would orphan cables returns 409 listing them; with confirm deletes them (and whole groups) (D9); tests
- [x] 1.7 Input sources: `jacks` field, validated only for stereo; tests

## 2. Cables: stereo pairs and Ys (backend)

- [x] 2.1 Single-row cable create refuses a port on a stereo jack, with the spec's sentence (both graphs)
- [x] 2.2 Pair create endpoints for both graphs (`stereo`, `y` with one or two legs), atomic, width rules and refusal sentences (D6); tests for every row of the mockup's landing table
- [x] 2.3 Land-R endpoint for a half-landed Y; tests
- [x] 2.4 Delete deletes the whole group; item change writes the whole group; tests (`TestStereoCableBetweenStereoJacks`, `TestChangingOneSideChangesTheWholeCable`)
- [x] 2.5 Rental query counts a group once (`pair_id IS NULL OR pair_id = id`); covered end to end in api/device_jacks_test (stereo, Y, half Y, cableless Y), not in rental_test
- [x] 2.6 Input devices accept link runs (stored link count); input-side resolvers and cable validation accept `device_link` as from-kind; tests

## 3. Routing in the walks and the PDF (backend)

- [x] 3.1 `service/audio_pdf_sections.go` `outputDestinations` and the input feed lookup follow routing (D5) and name jacks with the chain wording; tests with the HP amp and a DI link
- [x] 3.2 `service/audio_graph.go`: jacks per box from the profile, stereo jacks as one jack, pair edges as one line, Y edges with fork and unlanded leg; `flow_draw.go` ringed jack mark and open ring; audio_graph_test / audio_pdf_test
- [x] 3.3 `service/flow_hidden.go` groups hidden ports by jack (D11); flow_hidden_test

## 4. Frontend model

- [x] 4.1 Types and API client: profile on items, devices, stageboxes; `jacks` on sources; `pair_id`/`shape` on cables; pair and land mutations
- [x] 4.2 `lib/jacks.ts` mirroring `jacks.go`, plus presets (Channel per channel, Thru + link, One in to every out, Custom), `jackRowOffsets`, `unwiredDevices`, canonical compare; tests on the same fixtures as 1.2
- [x] 4.3 `signalFlow.ts` and `inputSignalFlow.ts` follow routing; links never in input chains; `hasUnfilledInput` removed from chains (D5, D8); chain wording with `›` and stereo sides; tests incl. "migrated rig reads as before"
- [x] 4.4 `outputGraph.ts` / `inputGraph.ts`: ports from the profile, input-device links, one-jack stereo source, `portsConnectable` width rules; tests
- [x] 4.5 `patchSheet.ts` / `patchCapacity.ts` wording follows 4.3; tests
- [x] 4.6 `lib/hiddenPorts.ts` keys per jack; hiddenPorts.test
- [x] 4.7 `lib/cableGesture.ts`: pure reducer for the click machine (pending jack, pending channel pair, stereo, Y pending R, leave, cancel, refusals) (D7); tests

## 5. Frontend surfaces

- [x] 5.1 `ConnectorProfileEditor`: runs per side, width toggle, connector, name, preset picker, routing matrix (all-controls grid), stagebox send note; renderToStaticMarkup tests
- [x] 5.2 Mount it in the InventorySheet and OwnedGearManager row editors (notice slot); Jacks column on the catalog sheet; read-only for viewers
- [x] 5.3 Phone item edit sheet opened from `MobileInventoryDetail` rows, with the routing list form; tests
- [x] 5.4 Rig drawer: pickers filter by kind; placing copies the profile; DeviceSection/StageboxSection edit with the profile editor instead of counts; "differs from catalog" pill (none without an item profile), differences note, Reset and stranding edits via ConfirmDialog listing cables
- [x] 5.5 `graph/JackRow` (ringed dot, L/R tag) and the device inside (dashes, routed layout) in both canvases' Device/Stagebox/Sources nodes; one row per connector on the Sources rail
- [x] 5.6 Both canvases use `cableGesture`: stereo pair, Y leg-by-leg with status-line Leave/Cancel and Esc, refusal sentences from the server; draw pairs as one line, Ys with a fork, unlanded leg open ring, cableless Y dashed; Y picker lists Y-cable items first
- [x] 5.7 Gap footer and status line from `unwiredDevices`
- [x] 5.8 Source inspector: Jacks One | Two when stereo
- [x] 5.9 Inspectors and PortKeys key per jack; phone inspector lists jacks

## 6. Design language

- [x] 6.1 Amend `design/` as approved: ringed stereo jack (P5, tokens §3, components event/graph), stereo meets stereo + Y (patterns §4), device draws its inside + tokens §3 pitch exception, `›` hop suffix (components ChainCell), grid inside an open editor (patterns §2), a copy says it differs, phone routing list and item sheet (components §5); source rail one row per connector

## 7. Verify and close

- [x] 7.1 Gates: backend gofmt/vet/test, golangci-lint if installable; frontend tsc -b, eslint, vitest, vite build
- [x] 7.2 Against a `/tmp` copy of the DB: every event's chain text and rental summary identical before and after
- [x] 7.3 Browser walk of the mockup's cases on desktop and phone width (HP amp, StageGrid, DI links, Y on two boxes, refusal, Reset)
- [x] 7.4 Reviewer agent against the specs; fix findings
- [x] 7.5 Record the change in ROADMAP.md

## 8. Field test, round 1

- [x] 8.1 Routing dashes curve as cables do (DeviceJacks)
- [x] 8.2 The add forms for devices and stageboxes show the full jacks editor at once
- [x] 8.3 The desk side of a box is routing: join rule on the canvas (lib/cableRules) and the server (api/cable_rules.go), every leg; API fixtures rerouted through a send or a stagebox
- [x] 8.4 A stagebox's desk side is one mono slot per port: server end class, `stageboxPorts`, `StereoSlotRows`
- [x] 8.5 A Y into a stereo channel draws one line per dot; a routing Y's status line says *Routing*
- [ ] 8.6 The PDF still draws a stagebox's stereo jack as one row on both sides

