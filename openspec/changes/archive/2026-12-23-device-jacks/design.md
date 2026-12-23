## Context

See proposal.md for why. The approved design is `mockup.html` revision 3; the specs carry its
decisions as requirements.

Where things stand:

- A port is identified by `(kind, id, port)`. Output and input devices store typed counts and one
  connector per side (`output_devices`, `input_devices`; links only on the output side); stageboxes
  store `input_count`/`output_count`. Cable validators resolve port ranges from those counts live
  (`api/audio_patch.go` `nodeOutputPortCount`, `nodeInputPortCount`, `inputNode*PortCount`).
- Three independent guesses of a device's inside: `signalFlow.ts` `channelPerChannel`,
  `inputSignalFlow.ts` `upstreamPort`, and the PDF's `outputDestinations` in
  `service/audio_pdf_sections.go`.
- The PDF rebuilds port derivation in Go (`service/audio_graph.go`), mirroring `lib/outputGraph.ts`
  and `lib/inputGraph.ts`.
- Both canvases carry their own `NodeShell`/`PortRow`/`PortDot` copies beside `components/event/graph/`.
- Cables: `UNIQUE(to_kind,to_id,to_port)`, plus one cable per from-port except from the mixer (output)
  and from a source (input). Rental counts every cable row with a non-null `cable_item_id`.
- Gaps: `signalFlow.ts` `hasUnfilledInput` flags a device in a chain whose inputs are not all wired.
- Connector types are free text with suggestions today, on devices and multis alike. Runs use the same
  vocabulary (Principle II: it is data, not a code enum).

## Goals / Non-Goals

**Goals:**
- One description of a box (the profile), used by the API validators, both canvases, both chain walks,
  the patch sheets and the PDF.
- Every existing event reads and prints as before until someone edits a device.

**Non-Goals:**
- No device routing on the PDF drawing. It draws ringed jacks and Ys, not the dashes inside a box.
- No connector-type registry. Runs use the same connector vocabulary devices use now.
- No fix for `output_devices` rental ignoring `owned_item_id`. Noted for the user, not changed here.

## Decisions

### D1. A profile is one JSON document per row, validated in Go

`profile TEXT` (nullable) on `inventory_items`, `owned_items`, `output_devices`, `input_devices` and
`stageboxes`:

```json
{ "kind": "device",
  "inputs":  [{ "count": 16, "connector": "xlr", "width": "mono",   "name": "In" }],
  "outputs": [{ "count": 8,  "connector": "trs", "width": "stereo", "name": "Out" }],
  "links":   [],
  "routes":  [{ "to": "out", "port": 0, "from": 0 }, { "to": "out", "port": 1, "from": 1 }] }
```

`kind` is `device`, `stagebox` or `ycable`. A `ycable` profile has no runs and no routes: it only marks
a catalog item for the Y picker, which lists marked items, or every cable when none is marked.

`routes` is explicit, one entry per fed output or link port. Presets are a client-side way to fill it
and are recognised by comparing, never stored.

*Why not tables* (`jack_runs`, `device_routes`, polymorphic on owner)? The profile is always read,
written, copied and compared whole, never queried into. Copy-on-place and the "differs" comparison
become a value copy and a canonical-JSON equality. Five owner kinds would make polymorphic tables with
no FK, the shape this repo accepts only for cables, where traversal needs it. Principle I is met:
cables stay a traversable graph, and a profile describes one box.

### D2. Stored counts stay, written by the server from the profile

The existing count and connector columns stay and are rewritten from the profile on every save.
Migration 059 adds `link_port_count`/`link_connector_type` to `input_devices`, so input-graph links
follow the same rule; the input-side resolvers gain a `device_link` case mirroring the output side's.
Every other port-range resolver, the rental query and the hidden-port checks keep working unchanged. The profile is
the source of truth whenever it is set.

### D3. A row with no profile synthesises one on read

The db layer builds a profile for a device or stagebox whose `profile` is NULL: one mono run per side
from the stored counts and connectors, named In/Out/Link, with routing Channel per channel when input
and output counts match, else One in to every out, and Link N fed by In N or else In 1. The API always
returns a profile; the first save stores it.

*Why not a startup data migration?* The synthesis is the migration, done lazily, so no Go migration
sequence, no risk of running twice, and no rows rewritten in the production DB on upgrade. The
"existing rigs keep their drawing" requirement holds because the synthetic profile is the current guess.

### D4. Jack derivation is one module per language, tested for parity

`frontend/src/lib/jacks.ts` and `backend/internal/domain/jacks.go` each turn a profile into ordered
jacks (`side, number, name, label, width, ports[]`), port→jack lookup, labels (`Out 1 L`), counts,
preset recognition and routing lookups (`feeders(outPort)`, `fedBy(inPort)`). Go validates a profile on
save:
- counts ≥ 1 per run, width mono or stereo, connector non-empty;
- a Stagebox has no links and no routes;
- every route's ports exist, at most one feeder per output port.

A shared fixture set (HP amp, StageGrid 1000, stereo DI, stereo-in DI, migrated splitter) is
asserted in both test suites with the same expected jacks.

### D5. Routing replaces all three guesses

- `signalFlow.ts` forward walk: from a device input port, continue on `fedBy(inPort)` outputs and links.
- `inputSignalFlow.ts` backward walk: from a device output port, step to `feeders(outPort)`; none ends it.
- The PDF's `outputDestinations`: the same forward rule.

Stageboxes, multis and desk panels keep same-number pass-through.

### D6. Stereo cables and Ys are cable rows tied by `pair_id`

Migration `059_device_jacks` adds to `output_cables` and `input_cables`:
- `pair_id INTEGER` (nullable): the id of the group's first row;
- `shape TEXT` (nullable): `'stereo'` or `'y'`.

A stereo cable or a Y with both legs is two rows: L and R, one per port, each with the same
`cable_item_id`. A half-landed Y is one row (the L leg), with `shape='y'` and `pair_id = id`.

- **Rental:** count a row when `cable_item_id` is set and (`pair_id IS NULL OR pair_id = id`). Old
  Slice 12 splitter rows, whose second half has a NULL item, still count once.
- **Delete:** deleting any row deletes every row with its `pair_id`.
- **Item change:** a change of `cable_item_id` writes every row of the group.
- **New endpoints:**
  - `POST …/output-cables/group` and `…/input-cables/group` create a group atomically:
    `{shape, legs:[{from…,to…}, {…}?], cable_item_id}`.
  - `POST …/{id}/land` adds the R leg to a half-landed Y.
- **Validation:** the single-row create refuses any port that belongs to a stereo jack. The pair
  create checks:
  - `stereo`: both ends are stereo jacks, or a stereo jack and a two-port channel pair (mixer stereo
    output, stereo input channel), L↔L and R↔R;
  - `y`: one end is a stereo jack or a channel pair, and each leg's other end is a free mono port.
    A receiving stereo jack is never a Y's stereo end (mono never feeds stereo). Both legs are
    cables or both are routing: one leg into a stagebox send and one into a jack is refused, at
    create and at land, so a Y is billed once whichever leg is L.

Refusals return 409 with the spec's sentence, so the canvas shows the server's words.

The unique indexes stay as they are: each leg occupies a distinct port on each end. A stereo jack's L
and R are distinct ports.

*Why not one row for a stereo cable?* Every walker, colour derivation, hidden-port lock and PDF edge
builder works per port. One row per signal keeps all of them unchanged, as the mockup argued.

A Y from a desk stereo output into a stagebox or desk panel is a pair with no item (cableless), drawn
dashed by the existing cableless rule.

### D7. The canvas draws jacks from the shared kit

The two canvases' local `PortRow`/`PortDot` copies take a jack instead of a port:
- a stereo jack is one row, one dot with a ring (box-shadow), and one line drawn to the L port's
  anchor;
- a pair is drawn once, from the group's first row;
- a Y is drawn as one line to a fork 32 px before the nearer leg's box, then one leg to each jack;
- an unlanded leg ends in a 3.5 px open ring.

Device layout: `lib/jacks.ts` exports `jackRowOffsets(profile)`. The longer side is racked at the
existing pitch. The shorter side is placed at the mean of its routed rows, clamped to ≥ 22 px apart
and kept in order. Dashes and L/R tags are SVG inside the node.

Click state machine:
- clicking a stereo jack sets a pending jack;
- a second click on a stereo jack or a channel pair posts a `stereo` pair;
- a second click on a mono port enters `yPendingR` (L landed in local state, nothing posted yet);
- a third click on a mono port posts the `y` with both legs;
- "Leave R not landed" posts it with one leg;
- Esc or "Cancel the Y" clears local state.

A desk's stereo output (mixer) or a stereo input channel is two dots, so it starts the gesture as a
*channel pair*: clicking either dot of a stereo channel sets a pending pair. Its second click lands on a
stereo jack (`stereo`: two lines joining) or on a mono port (`yPendingR`, as from a stereo jack). A
single mono channel or a two-jack source keeps today's one-port click.

Posting only on completion means a cancelled Y never touches the server.

### D8. Gap is per device, computed on the canvas

`hasUnfilledInput` is replaced by "no port of this device carries a cable". Chains no longer mark a
device as a gap; the canvas footer and status line list unwired devices from one helper in
`lib/jacks.ts`, used by both graphs.

### D9. Placing and comparing

The Rig pickers read item profiles (included in the inventory and owned item payloads). On create, the
client sends `profile` copied from the chosen item, or counts when the item has none; the server stores
it and derives counts. `stageboxes` gain `owned_item_id`, so an owned Stagebox-kind item can be placed.
"Differs" is `canonical(device.profile) != canonical(item.profile)`, computed in the client. A row
with no item, or whose item has no profile, shows no pill and no Reset.

Reset is a PUT with the item's profile. Any profile PUT (Reset or an ordinary edit) that would strand
cables is refused with 409 listing them unless `?confirm=1` is passed, in which case it deletes:
- cables on ports that no longer exist;
- cables whose port changed width;
- whole groups for any of those.

The ConfirmDialog shows that list first.

### D10. Sources store a jack count

`input_sources.jacks INTEGER NOT NULL DEFAULT 2`, meaningful only when `width = 'stereo'`. Existing
stereo sources stay two jacks, so nothing redraws.

### D11. Hidden jacks

No schema change. A stereo jack's key writes or clears both of its ports' marks. `lib/hiddenPorts.ts`
groups keys by jack via `lib/jacks.ts`, and `service/flow_hidden.go` does the same in Go.

## Risks / Trade-offs

- **[Drift between `jacks.ts` and `jacks.go`]** → shared fixture expectations in both suites (D4), and
  `audio_graph_test.go` asserts a stereo jack's ports.
- **[Stored counts drift from the profile]** → only the server writes either. Every profile save
  rewrites the counts in the same statement, with a db test.
- **[Two 2,000-line canvases change in parallel]** → jack rendering and the click machine go in
  shared helpers first (`graph/JackRow.tsx`, `lib/cableGesture.ts`). Each canvas swaps to them, so the
  logic is tested once, without a DOM, through `renderToStaticMarkup` and pure reducer tests.
- **[Cancelled Ys leave rows]** → avoided by posting only on completion (D7).
- **[Old Slice 12 splitter rows look like two mono cables]** → they still count once by the
  NULL-item rule. They are drawn as two lines, as today, because they have no `pair_id`.
- **[Profile JSON is unqueryable]** → acceptable: nothing queries into it (D1).

## Migration Plan

1. `059_device_jacks.up.sql`:
   - `profile` on the five tables;
   - `owned_item_id` on `stageboxes`;
   - `jacks` on `input_sources`;
   - `pair_id` and `shape` on both cable tables, with an index on `pair_id`.

   `down.sql` drops them.
2. No data rewrite (D3).
3. Verify against a `/tmp` copy of the DB:
   - every event's chains, before and after, produce identical text;
   - the rental summary is identical.

Rollback is the down migration. Profiles stored after the upgrade are lost, and the counts written
from them remain valid.
