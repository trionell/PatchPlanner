## Why

A rig often holds many identical devices that differ only by name. Eleven IEM body packs is one
case. Today each one is added through the full add form: item, jacks and routing every time. The
planner wants to set one up, copy it, and then rename the copies.

## What Changes

- **Every device, stagebox and stage multi card in the Rig drawer gets a Duplicate button** in its
  header, beside Edit. It is hidden when the event is read-only, like Edit. Consoles do not get one:
  their mixes, routing and channel assignments live in other tables, so what a console copy carries
  is a separate decision.
- **One press makes one copy at once, with no dialog.** The copy goes into the same list and has the
  same catalog or owned item and the same jacks and routing. A jack change made on this device only
  is copied too.
- **Cables are not copied.** Each jack holds one cable, so the copy has none.
- **The copy's name counts up.** `IEM 1` becomes `IEM 2`, or the next free number. A name that does
  not end in a number gets ` 2`.

## Capabilities

### New Capabilities

- `rig-duplicate`: copying a device, stagebox or stage multi in the Rig drawer, and how the copy is named.

### Modified Capabilities

None.

## Impact

**Frontend only.** `DeviceSection`, `StageboxSection` and `StageMultiSection` (the button); new
`components/event/rigCopy.ts` (what each copy sends) and `hooks/useCopyNames.ts`; a pure naming
function in `lib/utils.ts`. The three device callers do not change.

**Backend.** None. The copy uses the create endpoint each table already has.

**`design/`.** Not changed. The button is a `ui/Button` at the same size and variant as Edit beside
it. The user waived the mockup on 2026-12-16.

**Constitution Check.** Principles I–V are followed. No schema change and no new dependency (V).
Each copy is a full row, so it becomes its own rental line like any other (IV). Stageboxes and stage multis were added on 2026-12-17 at the user's request.
