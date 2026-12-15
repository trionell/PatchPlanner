## Why

A panel on the audio flow graphs draws every jack it has. A 32 jack stagebox is 611.5 px tall whether 6
or 32 are patched, so a real rig needs a lot of scrolling to see a few cables.

## What Changes

- **The inspector hides and shows jacks.** Selecting a stagebox, stage multi, device, LOCAL or LOCAL AUX
  panel lists its jacks as numbered keys, with *Hide unpatched* and *Show all*. On the desk and on the phone.
- **Patched jacks are always drawn.** Their keys are locked, and patching a hidden jack shows it again.
- **The panel says what is missing:** a count in its footer, and a line where the numbers jump.
- **The choice is stored for the event**, separately for Inputs and Outputs. Everyone sees it, viewers
  cannot change it, and the audio PDF's flow pages leave out the same jacks.
- Sources, desks and the panels for channels and outputs on no desk are left out.

## Capabilities

### New Capabilities

- `flow-port-hiding`: which jacks a flow panel draws, who can change it, and how a panel shows that some are hidden.

### Modified Capabilities

None.

## Impact

**Backend.** Migration `058_hidden_flow_ports`; new `db/hidden_ports.go` and `api/hidden_ports.go`
(`POST /hidden-ports`); `hidden_ports` in the audio patch response; creating a cable clears the marks at
its ends, and deleting a box clears its marks; `service/flow_hidden.go` for the PDF.

**Frontend.** New `lib/hiddenPorts.ts`, `hooks/usePortHiding.ts`, `graph/PortKeys.tsx`. Changed: `NodeShell`,
`PortRow`, both canvases, both inspectors.

**`design/`.** `components.md` §2 and §3, `patterns.md` §7f. This replaces the rule "Ports are never
truncated". Design and rule approved by the user 2026-12-14 (`mockup.html`, revision 1).

**Constitution Check.** No deviation from Principles I–V. The schema change is a versioned migration
(III), and there is no new dependency (V).
