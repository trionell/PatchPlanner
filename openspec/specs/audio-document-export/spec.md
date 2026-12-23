# audio-document-export Specification

## Purpose
What the application produces when asked for an event's audio plan on paper: one generated
document that states the patch, the rig it runs on, and the signal flow as a drawing every
cable can be traced through. It exists because a signal path compressed into a table column
is not readable, and because a browser cannot be told to repeat a header, change orientation
mid-document, or route a line.
## Requirements
### Requirement: One audio document, requested from anywhere

The system SHALL produce the audio plan as a single downloadable PDF containing, in this
order: the input patch, the output patch, the stage rig, the signal flow of the input graph,
and the signal flow of the output graph.

Every audio surface that offers an export SHALL deliver this same document. The surface the
request came from SHALL NOT change what the document contains.

The document SHALL be requestable by URL alone, without any state computed by a browser.

An event with no audio planning at all SHALL still produce a document, whose sections state
that they are empty rather than being omitted.

#### Scenario: Requesting the export from the input patch

- **WHEN** a user with read access to an event requests the audio export
- **THEN** the response is a PDF attachment named for the event
- **AND** it contains all five sections in the order above

#### Scenario: The same document from the signal flow surface

- **WHEN** the same user requests the audio export from the signal-flow surface instead
- **THEN** the document is byte-for-byte the document section 1 would have produced for that
  event at that moment

#### Scenario: A user without access

- **WHEN** a user who is not a member of the event requests its audio export
- **THEN** the request is refused with the same status the event's other reads use
- **AND** no part of the document is returned

#### Scenario: An event with nothing planned

- **WHEN** an event has no channels, outputs, boxes or cables
- **THEN** a document is still produced
- **AND** each section states that it holds nothing rather than being absent

### Requirement: The document identifies the event on every page

The first page SHALL carry a header block stating the event name, the venue, the event
dates, the bound inventory's name, the generation date, and a count of what the document
describes.

Every page after the first SHALL carry a running head naming the section it is inside and
marking it as a continuation.

Every page SHALL carry a footer stating the document's title and the page number against the
total page count.

#### Scenario: A patch that runs past one page

- **WHEN** the input patch has more channels than fit on the first page
- **THEN** the continuation page carries a running head naming the input patch
- **AND** the table's column headers are repeated above the first row on that page
- **AND** the footer states the correct page number and total

### Requirement: The input patch states channel identity and source in one table

The input patch SHALL present one row per channel, ordered by channel number, stating: the
channel number, its name, whether it is mono or stereo, the name of the source feeding it,
the catalogue item used as microphone or DI, the catalogue item used as a stand, whether
phantom power is switched on, the connector type, and the channel's group and DCA membership.

Group membership and DCA membership SHALL be distinguishable from one another without
relying on colour.

The system SHALL NOT print the signal path as a joined string of steps in a table column.

#### Scenario: A channel fed by a microphone on a stand

- **WHEN** a channel is fed by a source of kind `mic` with a microphone item, a stand item,
  phantom power on, and an XLR connector
- **THEN** its row names the source, the microphone item, the stand item, the connector
- **AND** marks phantom power

#### Scenario: A channel fed by a line source

- **WHEN** a channel is fed by a source of kind `line`
- **THEN** the microphone, stand and phantom cells state that they do not apply rather than
  being blank

#### Scenario: A channel with nothing patched into it

- **WHEN** no cable path reaches a channel from any source
- **THEN** the row states that the channel has no source
- **AND** the document does not present the channel as complete

### Requirement: The output patch states each output's destination

The output patch SHALL present one row per output, ordered by output number, stating: the
output number, its name, its output type, whether it is mono or stereo, the far end of its
chain, the box it leaves the desk through, and the connector type.

#### Scenario: An output reaching a speaker through a stagebox

- **WHEN** an output is cabled from the desk through a stagebox to an output device
- **THEN** its row names the output device as the destination
- **AND** names the stagebox and its jack as the route

#### Scenario: An output that reaches nothing

- **WHEN** an output is patched at the desk but no cable leaves it
- **THEN** the row states that the output reaches nothing
- **AND** the destination and route are not left silently blank

### Requirement: A row may carry a continuation line

Where a row has a note, or states an incompleteness, the system SHALL print that text as a
second line beneath the row spanning the full text block, rather than as a table column.

A row without such text SHALL cost no additional height.

#### Scenario: A channel with a note

- **WHEN** a channel carries a note
- **THEN** the note prints on its own line directly beneath that channel's row
- **AND** the rows above and below are unchanged in height

### Requirement: The document states the rig the patch runs on

The stage rig section SHALL list every stagebox, stage multi, input device, output device and
console belonging to the event, stating for each: its name, its catalogue item, what kind of
box it is, its connection type, how many of its input jacks are patched against how many are
installed, the same for its output jacks, and the resulting spare capacity.

A console's figures SHALL exclude its local jack panel, which SHALL be stated separately.

The section SHALL close with the totals across the whole rig.

The system SHALL NOT state where a box is physically located. Stored node positions are
placement within a signal-flow graph and SHALL NOT be presented as a physical location.

#### Scenario: A stagebox partly in use

- **WHEN** a stagebox with 32 input and 24 output jacks has 8 inputs and 4 outputs patched
- **THEN** its row states 8 of 32 and 4 of 24
- **AND** states 24 input and 20 output jacks spare

#### Scenario: A desk with a local panel

- **WHEN** a console has both networked and local jacks
- **THEN** its counts cover the networked jacks
- **AND** its local panel's counts are stated on their own line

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

### Requirement: The document is complete without colour

Where the document carries colour it SHALL be carrying a value the planner chose — a channel
or output strip colour. Every fact the document states SHALL remain legible when the document
is printed in monochrome.

The system SHALL NOT depend on any character outside the document's encoding to convey
meaning; marks that cannot be represented as text SHALL be drawn.

#### Scenario: Printed on a monochrome printer

- **WHEN** the document is printed without colour
- **THEN** every channel, output, jack state and phantom-power state remains identifiable
- **AND** no piece of information is available only through a hue

### Requirement: Lighting is not part of this document

The lighting rig sheet SHALL remain available through the browser's own print path and SHALL
NOT be included in the audio document.

#### Scenario: Exporting from the lighting surface

- **WHEN** a user asks to print from the lighting surface
- **THEN** the browser print path is used, as before
- **AND** no audio document is produced

### Requirement: The phone exports the document, never the page

Every audio surface the phone shows that offers an export (the input patch, the output
patch and the signal flow) SHALL offer it as **Export PDF**, and SHALL deliver the
audio document this capability defines.

No audio surface, on any screen width, SHALL offer an action that opens the browser's
print dialog, because no audio surface has a printable form.

#### Scenario: Exporting from the input patch on a phone

- **WHEN** a user on a phone opens the ⋯ menu of Audio Inputs
- **THEN** it offers Export PDF and no print action
- **AND** choosing it downloads the event's audio document

#### Scenario: Exporting from the output patch on a phone

- **WHEN** a user on a phone opens the ⋯ menu of Audio Outputs
- **THEN** it offers Export PDF and no print action
- **AND** choosing it downloads the event's audio document

#### Scenario: A viewer on a phone

- **WHEN** a user with read-only access opens either menu on a phone
- **THEN** Export PDF is offered, as it is to every role

