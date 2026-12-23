# flow-port-hiding Specification

## Purpose
TBD - created by archiving change hide-flow-channels. Update Purpose after archive.
## Requirements
### Requirement: A planner can hide the unpatched jacks of a flow panel

Selecting a stagebox, a stage multi, a device, or a desk's LOCAL or LOCAL AUX panel on an audio flow graph
SHALL list its jacks in the inspector and SHALL let someone who can edit the event hide and show each one,
hide every unpatched jack, and show every jack. A pass-through's in and out sides SHALL be one jack. A
device's ins, outs and links SHALL be listed and hidden separately. The Sources panel, desks, and the panels
for channels and outputs on no desk SHALL NOT offer it.

#### Scenario: Hide everything unpatched

- **WHEN** a planner selects a 32 jack stagebox with 6 patched jacks and presses Hide unpatched
- **THEN** the panel draws 6 rows and its cables end at the same jacks as before

#### Scenario: Several at once

- **WHEN** a planner on the desktop holds one shown jack's key and drags across the next four
- **THEN** the unpatched ones among the five are hidden, in one save, when the pointer is released

#### Scenario: One side of a device

- **WHEN** a planner hides Out 5 on a device
- **THEN** In 5 is still drawn

### Requirement: The jack keys work in both reaches

Each jack SHALL be one key. A stereo jack SHALL be one key that hides and shows both its ports together,
and keys SHALL be numbered by jack, so an HP amp with 8 stereo outputs has output keys 1 to 8. Shown,
hidden and patched keys SHALL differ in shape and not only in colour.
Arrow keys SHALL move between keys and Space SHALL toggle one. For a stage multi or a LOCAL panel the inspector SHALL say
which graph the change is for. On a phone each key SHALL be at least 44 px tall and SHALL only take taps,
so a drag scrolls the sheet.

#### Scenario: On a phone

- **WHEN** a planner taps a panel on a phone and taps key 7
- **THEN** jack 7 is hidden, and dragging across the keys scrolls without hiding any

#### Scenario: A stereo jack

- **WHEN** a planner hides output key 3 on an HP amp with stereo outputs
- **THEN** Out 3 L and Out 3 R are both hidden, and the panel draws one row fewer

### Requirement: A patched jack is always drawn

A jack with a cable on either side SHALL be drawn and SHALL NOT be hideable. Patching a hidden jack, from
anywhere, SHALL show it, and it SHALL stay shown when that cable is removed.

#### Scenario: Patched from the Sheet

- **WHEN** jack 12 of a stagebox is hidden and a planner patches a source to it on the Sheet
- **THEN** jack 12 is drawn with its cable, and is still drawn after the cable is removed

#### Scenario: Patched while another planner hides

- **WHEN** a planner hides a range that includes a jack somebody else has just patched
- **THEN** the other jacks in the range are hidden and the patched one is not

### Requirement: A panel shows that jacks are hidden

A panel with hidden jacks SHALL state how many in its footer, and SHALL draw a line between two rows where
the numbers jump. Choosing the footer SHALL select the panel. A panel with every jack hidden SHALL keep its
header and count and SHALL still be draggable. A panel with nothing hidden SHALL look as it did before.
The application SHALL NOT hide a jack by itself.

#### Scenario: Every jack hidden

- **WHEN** all 6 sockets of a LOCAL AUX panel are hidden
- **THEN** the panel shows its name and "All 6 hidden"

### Requirement: Hidden jacks are stored for the event, per graph

Hidden jacks SHALL be the same for everyone on the event. Inputs and Outputs SHALL each keep their own. Someone
who cannot edit the event SHALL see the count and the numbers as text, with no control, and the server SHALL
refuse their change. Changing a box's jack count SHALL keep which jacks are hidden,
including those a lower count leaves out until it is raised again. A jack the box never had before SHALL be shown.

#### Scenario: A stage multi on both graphs

- **WHEN** a planner hides pair 5 of a stage multi on Inputs
- **THEN** pair 5 is still drawn on Outputs

#### Scenario: A viewer

- **WHEN** a viewer selects a panel with jacks 5 to 8 hidden
- **THEN** the inspector says 4 are hidden, names 5-8, and has no keys or buttons
- **AND** on a panel with nothing hidden the inspector says nothing about hiding

### Requirement: The audio PDF leaves out the same jacks

The flow pages of the audio PDF SHALL leave out the jacks hidden on that graph, SHALL add the count to the
box's footer, and SHALL draw a line where the numbers jump. Every cable SHALL still end at its own jacks.

#### Scenario: Export after hiding

- **WHEN** jacks 2 to 8 of a stagebox are hidden, jack 9 is patched to channel 3, and the PDF is exported
- **THEN** the cable to channel 3 starts at the row labelled 9, directly under the row labelled 1

