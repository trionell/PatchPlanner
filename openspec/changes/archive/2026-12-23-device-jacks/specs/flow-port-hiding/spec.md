## MODIFIED Requirements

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
