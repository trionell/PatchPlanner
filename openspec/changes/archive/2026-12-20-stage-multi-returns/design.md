## Context

`stage_multis.channels` sizes a multi's ports on **both** graphs today. The output
graph's pass-through reuses the same N ports (`stageMultiPorts`, `audio_graph.go`
`multi.Channels`, `StageMultiChannelCount` for output-cable validation). Whether the
multi shows there at all is decided by `show_in_output_graph` or by the presence of
an output cable (`isStageMultiVisibleInOutputGraph`, `stageMultiHasOutputCable`).
Output cables and hidden-port marks address a multi's port by its index, with kind
`stage_multi`. See proposal.md for why this changes.

## Goals / Non-Goals

**Goals:**
- On the output side, the multi's port count is its returns everywhere: canvas,
  Matrix, signal-path walk, PDF and API validation.
- Existing output cables and hidden marks need no rewrite.

**Non-Goals:**
- No per-return connector type or names. Returns are numbered `Ret 1..N`.
- No `ConnectorProfile` for multis. Device-jacks profiles stay with stageboxes and
  devices.
- No change to how a multi is billed in the rental order.

## Decisions

### D1. `stage_multi` keeps its kind and means "returns" on the output graph

Output cables keep `from_kind`/`to_kind = 'stage_multi'`, and the port index is the
return index. No `stage_multi_return` kind is added.
*Alternative*: a new kind for returns. Rejected because kinds already split by graph
(output cables live in their own table), so the graph supplies the meaning. A new
kind would also touch every kind enum, the hidden-ports API and the Matrix box keys
for no gain.

### D2. Port helpers take the graph explicitly

`stageMultiPorts(multi, graph)` with `graph: 'input' | 'output'` returns `channels`
ports labelled `In/Out N` on input and `returns` ports labelled `Ret N` on output.
`graph` is a required argument, not optional with a default, so the type checker
finds every existing caller. Backend mirrors this: `StageMultiChannelCount` keeps
serving the input-cable checks (`api/audio_patch.go` 1164, 1246). A new
`StageMultiReturnCount` serves the output-cable checks (1827, 1880).

### D3. Visibility on the output side is `returns > 0`

`isStageMultiVisibleInOutputGraph(multi)` drops its `cables` parameter and becomes
`multi.returns > 0`. The PDF builder applies the same rule, and
`stageMultiHasOutputCable` is deleted. A cable can only exist on a valid return
(D2), so the "cable keeps it visible" rule is redundant.

### D4. Migration 061 backfills, then drops the flag

```
ALTER TABLE stage_multis ADD COLUMN returns INTEGER NOT NULL DEFAULT 0;
UPDATE stage_multis SET returns = COALESCE(channels, 24)
 WHERE show_in_output_graph = 1
    OR id IN (SELECT from_id FROM output_cables WHERE from_kind = 'stage_multi')
    OR id IN (SELECT to_id   FROM output_cables WHERE to_kind   = 'stage_multi');
ALTER TABLE stage_multis DROP COLUMN show_in_output_graph;
```
The down migration re-adds the flag as `returns > 0` and drops `returns`.
*Alternative*: delete output cables on multis. Rejected because it is destructive
when the backfill already keeps them valid.

### D5. Form: Returns replaces the "Output graph" toggle

In `StageMultiSection`, a `Returns` `FieldStack` at `width="count"` sits next to
Channels, in both the edit and the add rows, and takes the slot of the removed
toggle. The card's spec line gains `ret` after `ch`. The catalog pick reads the
item's name and description together (the walk found the catalog writes `16/4`
in the name) and uses `parseInOut` first (`N/M` → channels, returns) and falls back to `parseChannels`
for channels only, so returns stay as they were. The API rejects `returns < 0` with
400, and `channels` keeps its existing default of 24.

### D6. Rig summary

`OutInstalled = multi.Returns`. The loom fallback reads `%g m %d/%d loom` when
returns > 0, and keeps `%g m %d-pair loom` otherwise.

## Risks / Trade-offs

- [`Ret N` is wider than the plain number the canvas pass-through rows use today]
  → Use `Ret N` for the port label (inspector, signal path, sheet chain). The
  Matrix names a line by its box and number, so the multi's output-side box is
  named `<multi> Ret`, which makes its lines read "Drums multi Ret 3". The canvas
  `SplitPortRow` keeps its plain number, as stagebox rows do. The node's footer or
  badge context already says it is the multi.
- [A planner who used the adapter path now sees a multi with returns equal to its
  channels] → That matches what they had drawn. The planner can lower it, and
  validation then rejects a lower count only through cables that would dangle
  (next risk).
- [Lowering returns below a patched return would strand a cable on a multi that,
  at 0 returns, is no longer drawn at all] → The update endpoint refuses (409,
  naming the highest patched return) rather than deleting the cable. Found by the
  review. Lowering `channels` keeps its old, unguarded behaviour, as a stagebox's
  counts do.

## Migration Plan

Migration 061 runs on startup like every other. Rollback is `061 down`, which
restores the flag from `returns > 0`. Only the return count itself is lost.
