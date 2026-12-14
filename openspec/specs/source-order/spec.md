# source-order Specification

## Purpose
Governs the order of an event's input sources: where it shows, and how a planner changes it.
## Requirements
### Requirement: Sources have a stored order

An event's input sources SHALL have one stored order, shared by everyone on the event. The Sources
panel and the input flow page of the audio PDF SHALL list them in it. A new or duplicated source SHALL
go last. Events that existed before the order was stored SHALL keep the order they showed.

#### Scenario: The PDF follows

- **WHEN** a planner moves the last source to the top and exports the audio PDF
- **THEN** the input flow page lists that source first, and each cable still starts at its own source

#### Scenario: An existing event

- **WHEN** an event made before this change is opened
- **THEN** its sources are in the order they were added

### Requirement: Moving a source changes only the order

Moving a source SHALL change its place and nothing else: the other sources SHALL keep their order, and
every cable, channel number and field of a source SHALL stay. A stereo source SHALL move as one. Moving
SHALL NOT ask for confirmation. A source that cannot be placed, because the one it was put before is
gone, SHALL leave the order as it was and say so.

#### Scenario: Cables stay

- **WHEN** a planner moves Kick in below Bass DI
- **THEN** Kick in is still cabled to channel 1, and no channel number changes

#### Scenario: The neighbour was deleted

- **WHEN** a source is put before one that another planner has just deleted
- **THEN** nothing is moved and the planner is told the list changed

### Requirement: Sources can be dragged on the desktop graph

Each row of the desktop Sources panel SHALL have a grip. While a source is held the rows SHALL stay in
place and a line SHALL mark where it lands; where it would not move there SHALL be no line. Esc, or
letting go outside the panel, SHALL change nothing. Clicking a name SHALL still select the source, and
dragging from a port SHALL still make a cable. Someone who cannot edit the event SHALL see no grip.

#### Scenario: Esc

- **WHEN** a planner holds a source over another place and presses Esc
- **THEN** the order is unchanged

### Requirement: The inspector can set the place

A selected source's inspector SHALL show its place and the number of sources, and SHALL accept a new
place, on the desktop and on the phone. A place past the end SHALL mean last, and one below 1 first. The
phone SHALL NOT drag sources. Someone who cannot edit the event SHALL see the place but not change it.

#### Scenario: On a phone

- **WHEN** a planner taps a source on a phone and sets Order to 1
- **THEN** it is first in the panel

