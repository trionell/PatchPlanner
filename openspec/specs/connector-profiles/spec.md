# connector-profiles Specification

## Purpose
Lets a piece of audio gear state its physical connectors once, on its catalog or owned item: which jacks
it has on each side, of what connector, mono or stereo, so a placed device or stagebox is drawn and
patched as the real box is.
## Requirements
### Requirement: A side is a list of jack runs

A side of a device (Inputs, Outputs, Links) or of a stagebox (Inputs, Outputs) SHALL be a list of runs.
A run SHALL state a count, a connector type from the connector vocabulary devices already use, a width (Mono or
Stereo), and a name. A mono jack SHALL be one port and a stereo jack two ports, L then R. Runs SHALL be
numbered in order; runs sharing a name SHALL continue one numbering, and a name used by a single jack SHALL
carry no number. A side's port count SHALL be derived from its runs and SHALL NOT be typed separately.
A new run SHALL default its name to In, Out or Link for its side.

#### Scenario: Two runs sharing a name

- **WHEN** a device's outputs are 7 XLR mono named Out and 1 TRS mono named Out
- **THEN** its output jacks read Out 1 to Out 8, and it has 8 output ports

#### Scenario: A stereo run

- **WHEN** a device's outputs are 8 TRS stereo named Out
- **THEN** it has 8 output jacks and 16 output ports, Out 1 L, Out 1 R … Out 8 R

#### Scenario: A single jack

- **WHEN** a mono DI's inputs are 1 jack named In
- **THEN** the jack reads In, without a number

### Requirement: A catalog or owned audio item carries a connector profile

An audio item in an inventory, and an audio item in Owned gear, SHALL be able to carry a connector profile:
its kind (Device, Stagebox or Y cable), its runs per side, and for a Device its routing. A Y cable
profile SHALL have no runs and no routing; it only marks the item as a Y. A Stagebox profile SHALL
have no Links side and no routing. The profile SHALL be edited inside the item's row editor, in the
place a lighting item keeps its DMX modes. The catalog sheet SHALL summarise the profile in a Jacks
column, for example `16 → 8 st` or `8 / 4 + 2 st`. Only someone who can edit the inventory or the owned
gear SHALL change a profile.

#### Scenario: The StageGrid 1000

- **WHEN** a planner gives a stagebox item 8 XLR mono inputs, 4 XLR mono outputs named Out and 2 TRS stereo outputs named HP
- **THEN** the item has 8 output ports, and HP 1 is sends 5 and 6, HP 2 sends 7 and 8

#### Scenario: Owned gear

- **WHEN** a planner opens an audio item on the Owned gear page
- **THEN** the same profile editor opens under it

#### Scenario: A viewer

- **WHEN** someone who cannot edit the inventory opens an item
- **THEN** the profile is shown and cannot be changed

### Requirement: Placing an item copies its profile

Placing an item with a profile as a device or a stagebox SHALL copy the profile onto the placed row.
After that the two SHALL be independent: editing the item SHALL NOT change any placed copy, and editing
a placed copy SHALL NOT change the item. Placing an item without a profile SHALL ask for counts and
connectors as today and SHALL make one mono run per side from the answers. A placed device or stagebox
SHALL be editable with the same run and routing editor, which replaces the typed port counts.

#### Scenario: Editing the catalog after placement

- **WHEN** a planner changes an item's Out 8 to TRS after the item was placed on an event
- **THEN** the placed device keeps its XLR Out 8

#### Scenario: An item with no profile

- **WHEN** a planner places an item that has no profile and enters 2 inputs and 2 outputs, XLR
- **THEN** the device has one mono XLR run of 2 per side and Channel per channel routing

### Requirement: A placed copy says when it differs from its item

A placed device or stagebox whose runs or routing differ from its item's current profile SHALL show a
neutral "differs from catalog" pill on its card, and its form SHALL list what differs. Whether it differs
SHALL be derived each time it is shown and SHALL NOT be stored. Reset SHALL restore the item's profile
after a confirmation that names the cables it will remove. Reset SHALL remove only cables whose ports no
longer exist or no longer match their width. A placed row with no item, or whose item has no profile,
SHALL show no pill and offer no Reset.

#### Scenario: No profile to compare

- **WHEN** a placed device's item has no profile
- **THEN** its card shows no "differs from catalog" pill and its form offers no Reset

#### Scenario: One jack rebuilt

- **WHEN** a placed HP amp's Out 8 was changed to TRS while the item's is XLR
- **THEN** the card shows "differs from catalog" and the form lists Out 8

#### Scenario: Reset removes cables

- **WHEN** a planner resets a device whose current Out 8 carries a cable that the item's profile cannot carry
- **THEN** the confirmation names that cable, and confirming removes it and restores the profile

### Requirement: An edit that would strand cables asks first

Saving a placed device or stagebox whose new profile removes a cabled port, or changes the width of a
cabled jack, SHALL first ask for confirmation naming the cables that will be removed, and SHALL remove
them (whole stereo cables and Ys) only when confirmed.

#### Scenario: Shrinking a cabled side

- **WHEN** a planner cuts a device's outputs from 4 to 2 while Out 3 carries a cable
- **THEN** a confirmation names that cable, and cancelling leaves the device unchanged

### Requirement: A Rig picker lists the items of its kind

The device picker in the Rig drawer SHALL list items whose profile kind is Device, and the stagebox picker
items whose kind is Stagebox. Items with no profile SHALL be listed in both.

#### Scenario: A stagebox item

- **WHEN** a planner opens the device picker
- **THEN** the StageGrid 1000 is not listed, and a cable item with no profile is

### Requirement: The phone edits an item in a sheet

On a phone, tapping a row in the catalog list SHALL open an item edit sheet with the item's fields and its
connector profile, for someone who can edit the inventory. The sheet SHALL edit routing as a list of
outputs, each a row at least 44 px tall with a picker of inputs.

#### Scenario: Editing routing on a phone

- **WHEN** a planner on a phone opens the HP amp and sets Out 3 L to In 6
- **THEN** the profile saves with In 6 feeding Out 3 L, and the desktop matrix shows the same

### Requirement: A stereo source states one jack or two

A stereo input source SHALL store whether it is one stereo jack or two mono jacks. The choice SHALL be set
in the source inspector beside the width, and SHALL be shown only while the width is Stereo. A one-jack
stereo source SHALL be drawn as one stereo jack, a two-jack source as two mono jacks.

#### Scenario: A laptop

- **WHEN** a planner sets a stereo source's Jacks to One
- **THEN** it is drawn as one stereo jack on the Sources rail

