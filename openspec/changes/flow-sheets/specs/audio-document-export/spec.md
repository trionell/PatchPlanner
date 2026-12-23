## MODIFIED Requirements

### Requirement: The signal flow is drawn, and inputs and outputs are drawn separately

The input graph and the output graph SHALL each be drawn as their own section, each on a
page of its own in landscape orientation. They SHALL NOT be combined into one drawing.

Each drawing SHALL place its boxes according to the positions already stored for that graph,
preserving their relative arrangement, and SHALL draw one line per cable between the jacks
that cable connects. The space between boxes SHALL follow what the cables need. Boxes stored
on top of each other SHALL be moved apart.

Each box SHALL state its name, its kind, its jacks, and which of those jacks are patched.
Whether a jack is patched SHALL be legible without colour.

A stereo jack SHALL be drawn as one jack mark with a second ring, in one row, and a stereo cable
between two stereo jacks SHALL be one line. A Y cable SHALL be drawn as one line that forks into
its legs, and a leg not landed SHALL end in an open ring.

A stagebox's desk side is routing, not jacks: opposite a stereo jack it SHALL have two mono rows,
numbered as the box's ports, drawn as leading into that jack.

A stage multi SHALL be drawn on the output graph only when it has returns, and always on the
input graph.

#### Scenario: A graph drawn from stored positions

- **WHEN** a planner has arranged the input graph's boxes on the canvas
- **THEN** the drawing preserves that arrangement
- **AND** a box the planner placed left of another is drawn left of it

#### Scenario: A jack with nothing in it

- **WHEN** a box has jacks that no cable reaches
- **THEN** those jacks are drawn and marked as free
- **AND** the distinction from a patched jack survives monochrome printing

#### Scenario: A stereo jack

- **WHEN** an HP amp's stereo Out 1 is cabled to a headphone's stereo In and the PDF is exported
- **THEN** each end is one ringed jack mark and one line joins them

#### Scenario: A stagebox's stereo jack

- **WHEN** a stereo mix is routed to a stagebox's HP 1, which is ports 5 and 6
- **THEN** two lines land on two mono rows, In 5 and In 6
- **AND** HP 1 is one ringed jack on the other side, beside both

#### Scenario: A stage multi without returns

- **WHEN** an event has a stage multi with no returns
- **THEN** it is drawn on the input graph and not on the output graph

### Requirement: No two cable lines share a line

Two parallel runs that touch cannot be told apart, and two cables turning at one point look
like a crossing. The system SHALL route cable lines such that no two lines of different jacks
are collinear over any shared length and no line turns at a point another line passes or turns at.

- Lines SHALL run only horizontally and vertically, and their corners SHALL be rounded.
- Parallel lines SHALL be at least half a jack row apart.
- A line SHALL NOT pass beneath a box. It SHALL route around it.
- Lines that leave the same jack, or arrive at the same jack, MAY share a line, and a dot
  SHALL mark where they part or join.
- Where two lines cross, the horizontal one SHALL be whole and the vertical one SHALL have a
  small gap. The drawing's key SHALL say so.
- A line SHALL be drawn in the strip colour of the signal it carries, darkened until it reads on
  white, and in the document's ink where there is none.

#### Scenario: Many cables into one box

- **WHEN** eight sources are cabled into eight jacks of the same stagebox
- **THEN** eight distinct lines are drawn
- **AND** no two of them share ink over any length

#### Scenario: A box in the way

- **WHEN** a cable runs between two boxes and a third box lies on the straight route
- **THEN** the line routes around that box
- **AND** does not pass beneath it

#### Scenario: One jack feeding two places

- **WHEN** one jack is cabled to two different destinations
- **THEN** both lines leave that jack
- **AND** a dot marks where they part

#### Scenario: Two cables crossing

- **WHEN** two cable lines must cross to reach their destinations
- **THEN** they are drawn crossing at a right angle, the vertical one with a gap
- **AND** neither turns at that point

### Requirement: The drawing fits the page or says that it does not

Each graph SHALL be drawn whole on one page. The page SHALL be the smallest of A4, A3, A2, A1 and
A0 on which its boxes and cables fit with jack labels at or above the document's legibility floor,
and larger than A0 where none does. The page SHALL state its size. The drawing SHALL NOT be
divided.

#### Scenario: A graph that fits

- **WHEN** a small graph fits A4 with labels above the legibility floor
- **THEN** it is drawn on an A4 page

#### Scenario: A graph too large for A4

- **WHEN** fitting a graph to A4 would take its labels below the legibility floor
- **THEN** it is drawn on one page of the next size that holds it
- **AND** that page states its size
