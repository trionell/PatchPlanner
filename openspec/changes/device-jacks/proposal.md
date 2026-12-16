## Why

Both audio flow graphs treat one port as one physical jack, and guess a device's inside from its port
counts: equal counts carry channel N to N, anything else sends input 1 to every output. The user's own
gear breaks this. An 8-channel stereo headphone amp takes 16 mono inputs into 8 stereo jacks. A DSPRO
StageGrid 1000/4000 carries sends 5–8 (17–20) on two stereo TRS headphone jacks. A DI box has a link
out, and input-graph devices have no link ports at all. Every placed device is also typed in by hand,
because catalog items carry no port information.

## What Changes

- **A jack groups one or two ports.** A port is still one signal. A jack is a connector with a type and
  a width, mono or stereo. A side of a device or stagebox is a list of runs: count × connector × width ×
  name. Port counts are derived from the runs and are no longer typed.
- **Catalog and owned items carry a connector profile**: its kind (Device, Stagebox or Y cable), its runs,
  and for a device its routing. A Y cable kind marks an item for the Y picker. It is edited in the item's row editor, on the inventory sheet and on Owned gear,
  and on the phone in a new item edit sheet. Placing an item copies the profile; the placed copy says
  when it differs from the item, and Reset restores it. Each Rig picker lists only items of its kind,
  and items with no profile in both.
- **A device stores its routing**: which input port feeds each output and link port, one feeder per
  output, many outputs per input. Three presets: Channel per channel, Thru + link, One in to every out.
  Edited as a matrix on the desktop and as a list of outputs with an input picker on the phone. A
  stagebox has none: send N is port N. This replaces the guess in both signal-flow walks.
- **Input-graph devices gain link runs.** A link may be cabled onward or left free.
- **A stereo source stores one jack or two.**
- **The canvas draws a stereo jack as one connector**: one dot with a second ring, one row, one line.
  A device draws its routing as faint dashes, with L/R tags where mono ports pair into a stereo jack or
  a stereo jack splits. Where a device has a stereo jack, its shorter side lines up with its routing.
- **Stereo meets stereo.** A stereo jack never lands on a mono jack, nor a mono jack on a stereo jack.
  Splitting takes a device or a **Y cable**, whose two legs land one at a time on any free mono jacks,
  on any box. A Y may be saved with its R leg not landed. A desk's stereo output onto mono jacks is
  always a Y, dashed where the hop is not a physical cable.
- **Counting.** A stereo cable and a Y are each one cable on the rental order. Deleting any part of
  one deletes all of it.
- **Gaps.** A device is a gap only when nothing on it is wired. **BREAKING** for the rule that any
  unwired input is a gap.
- **Chain wording** names a jack only where the number would mislead: `HP amp ch 1 › Out 1 L`,
  `Drum phones In L`. Migrated rigs read as before.
- **Hidden jacks** are keyed per jack, so a stereo jack hides as one.
- **Migration.** Every existing device and stagebox gets one mono run per side. Routing becomes Channel
  per channel when counts match, otherwise One in to every out; Link N is fed by In N, else In 1.
  **BREAKING**: a device with more inputs than links loses the link hop from its other inputs. The
  user accepted this on 2026-12-15.

Left out on purpose: summing inputs into one output, per-jack names, switches and pads, the catalog
updating placed devices, profiles on stage multis and desk panels, and patching on the phone.

## Capabilities

### New Capabilities

- `connector-profiles`: jacks, runs and widths; the profile on catalog and owned items; copying onto a
  placed device or stagebox, "differs" and Reset; the kind-filtered Rig pickers; the phone item sheet;
  a source's one-jack/two-jack choice.
- `device-routing`: a device's routing map, its presets and editors, how both signal-flow walks use it,
  how a device draws it on the canvas, chain wording through a jack, the gap rule, and the migration.
- `stereo-cabling`: how a stereo jack is drawn and patched, the stereo/mono refusal, Y cables and their
  legs, and how stereo cables and Ys are stored, deleted and counted.

### Modified Capabilities

- `flow-port-hiding`: a key hides a jack, not a port, so a stereo jack is one key.
- `audio-document-export`: the printed graphs draw a stereo jack and a Y as the canvas does, and the
  printed chains use the new wording.

## Impact

**Backend.** One migration: profile columns or tables on `inventory_items` and `owned_items`; jack runs on
output and input devices and stageboxes; device routing; link runs on input devices; jack count on input
sources; a pair/Y id and an unlanded leg on cables. Existing rows with no stored profile read as one synthesised from their counts, so no
data is rewritten on upgrade. Cable validation gains width matching and Y legs. Rental aggregation counts a pair or Y
once. The PDF draws jacks and Ys.

**Frontend.** Catalog and owned-gear row editors, a phone item edit sheet, the Rig drawer, both flow
canvases and inspectors, `outputGraph.ts`, `inputGraph.ts`, `signalFlow.ts`, `inputSignalFlow.ts`,
hidden-jack keys.

**`design/`.** New rules for a ringed stereo jack, "stereo meets stereo" with Y cables, a device drawing
its inside (with an exception to tokens §3's constant pitch), the `›` hop suffix, a grid inside an open
editor, a copy that says it differs, and the phone routing list and item sheet. Design and rules
approved by the user 2026-12-15 (`mockup.html`, revision 3, plus the ruling that a desk's stereo output
onto mono jacks is always a Y).

**Constitution Check.** Principle I: jacks, links and Y cables are real AVL concepts, and routing stays a
traversable port graph. Principle II: a profile is data, and runs use the free-text connector vocabulary devices use
today; no connector enum enters code. Principle III: schema changes are versioned migrations. Principle IV: a Y and a stereo cable still
reference catalog items and count once. Principle V: no new dependency or service. No deviation.
