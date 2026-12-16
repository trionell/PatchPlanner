## Context

The three device lists in the Rig drawer share one component, `DeviceSection`, which receives an
`onCreate(data)` callback from each caller. `DeviceRow` already holds every field a device has:
name, item, the counts and connectors, the profile, and the canvas position. Cables live in separate
tables and refer to a device by id. Marks for hidden flow jacks (`hidden_flow_ports`) do the same.

## Goals / Non-Goals

**Goals:** a copy in one press, built entirely in the frontend from the row on screen.

**Non-Goals:** copying cables or hidden-jack marks; copying several at once (a count field); a
server-side duplicate endpoint; duplicating consoles, stageboxes or stage multis.

## Decisions

- **Reuse `onCreate`, no new endpoint.** The row on screen is already complete, and the create call
  takes every field. A server endpoint would add an API route, a handler and a test for no extra
  behaviour. Each caller's create mutation already updates the audio patch and the rental summary.
- **The profile is copied with `structuredClone`,** as the add form does, so the two rows never share
  an object in the cache.
- **Hidden-jack marks are not copied.** They are a view setting, and a mark only matters on an
  unpatched jack (patched jacks are always drawn). Copying them would need a second call after create,
  and a partial failure between the two calls.
- **Position uses the add form's stagger** (`420 + (n % 3) * 220`, `60 + floor(n / 3) * 160`), not
  the original's position plus an offset. Ten copies of one device made with an offset would all land
  on the same spot.
- **Names already sent are held in a ref until the list shows them.** `devices` only grows when
  the refetch after a create lands, so without this, quick presses would all send `IEM 2` to the
  same spot. The held names count as taken and move the stagger along. Found in review.
- **What Duplicate sends is the pure `duplicateData(device, taken, index)`** in
  `components/event/deviceCopy.ts`, beside `rowProfile`, which moved there with it. This way the
  payload can be tested without a DOM.
- **Naming is a pure function, `nextCopyName(name, taken)`, in `lib/utils.ts`,** tested on its own.
  It counts with BigInt, because a serial-number name runs past 2^53.
  `taken` is the names in the same list. It matches a trailing `\d+`, keeps its width with
  `padStart`, and counts up from the original's number + 1, or from 2 when there is no number. The
  prefix keeps its own spacing, so `IEM1` becomes `IEM2`.
- **The button is a `ui/Button` with `size="xs" variant="ghost"`,** the same as Edit, placed before
  Edit. It is hidden when `readOnly` is set, like Edit.

## Risks / Trade-offs

- [A double press makes two copies] → That is the behaviour the user wants for making many copies.
  A wrong copy costs one Delete.
- [A create that fails leaves its name held] → The next copy skips that number. The error shows in
  the section, and a reload clears it.
- [Names are only unique within one list] → `ProcessingDeviceSection` and `TrueOutputDeviceSection`
  show two halves of one table, so the same name can exist in both. Names are not keys anywhere, so
  this is harmless.
