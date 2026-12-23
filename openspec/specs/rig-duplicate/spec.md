# rig-duplicate Specification

## Purpose
Lets a planner set up one device, stagebox or stage multi in the Rig drawer and copy it as many
times as the rig needs, so identical gear is configured once and only renamed.
## Requirements
### Requirement: Every device card offers Duplicate
Each card in the Rig drawer's device lists (input devices, processing devices, destinations), its
stagebox list and its stage multi list SHALL show a Duplicate button in the card header, beside
Edit. Consoles SHALL NOT offer Duplicate. The button SHALL be absent when the
event is read-only for the user.

#### Scenario: Planner sees Duplicate
- **WHEN** a planner who can edit the event opens the Rig drawer
- **THEN** every device, stagebox and stage multi card shows Duplicate beside Edit, and no console card does

#### Scenario: Viewer does not see Duplicate
- **WHEN** a user whose access is read-only opens the Rig drawer
- **THEN** no device card shows Duplicate

### Requirement: Duplicate creates a full copy at once
Pressing Duplicate SHALL create one new device in the same list and the same event right away, with
no confirmation. The copy SHALL have the same catalog item or owned item and the same jack profile
(jacks, widths, connectors and routing) as the device it was copied from, including jack changes
made only on that device. The copy SHALL NOT carry any cable. The device it was copied from SHALL
NOT change.

#### Scenario: Configured device is copied
- **WHEN** a planner presses Duplicate on a body pack whose jacks were edited after it was placed
- **THEN** a new device appears in the same list with the same item and the same edited jacks and routing
- **AND** the new device shows "differs from catalog" exactly when the original does

#### Scenario: Cables stay with the original
- **WHEN** a planner duplicates a device that has cables on its jacks
- **THEN** the copy has no cables, and the original keeps all of its cables

#### Scenario: Stagebox is copied
- **WHEN** a planner presses Duplicate on a stagebox
- **THEN** a new stagebox appears with the same item, model, connection type and jacks, and no cables

#### Scenario: Stage multi is copied
- **WHEN** a planner presses Duplicate on a stage multi
- **THEN** a new stage multi appears with the same item, channels, returns, connector and length, and no cables

#### Scenario: Open add form is untouched
- **WHEN** a planner has the add form of a list open and presses Duplicate on a card in that list
- **THEN** the add form stays open and keeps what was typed in it

#### Scenario: Copy is a rental line
- **WHEN** a planner duplicates a device placed from a rental item
- **THEN** the event's rental count goes up by one, as it does when that device is added by hand

### Requirement: Quick presses each count up
Each press SHALL count names sent by earlier presses as taken, even before they are saved and shown
in the list, and SHALL place each copy at its own spot on the flow canvases.

#### Scenario: Presses faster than the list updates
- **WHEN** a planner presses Duplicate on `IEM 1` three times before the list shows the first copy
- **THEN** the copies are named `IEM 2`, `IEM 3` and `IEM 4`, each at a different canvas position

### Requirement: The copy's name counts up
The copy's name SHALL come from the original's name. When the name ends in a number, the copy SHALL
take the smallest number above it that no device in the same list uses with the same prefix, and
SHALL keep the number's zero padding. When the name does not end in a number, the copy SHALL take the
name followed by a space and the smallest number from 2 up that no device in the same list uses.

#### Scenario: Trailing number counts up
- **WHEN** a planner duplicates `IEM 1` and the list holds no `IEM 2`
- **THEN** the copy is named `IEM 2`

#### Scenario: Repeated duplicates of one device
- **WHEN** a planner presses Duplicate on `IEM 1` ten times
- **THEN** the list holds `IEM 1` through `IEM 11`

#### Scenario: Used numbers are skipped
- **WHEN** a planner duplicates `IEM 1` and the list already holds `IEM 2` and `IEM 3`
- **THEN** the copy is named `IEM 4`

#### Scenario: Name without a number
- **WHEN** a planner duplicates `Body pack`
- **THEN** the copy is named `Body pack 2`, or `Body pack 3` if `Body pack 2` exists

#### Scenario: Zero padding is kept
- **WHEN** a planner duplicates `Pack 01`
- **THEN** the copy is named `Pack 02`

