# device-routing Specification

## Purpose
States how a signal crosses a device, instead of guessing it from port counts, so signal chains, the
canvas and the printed document follow the real box: a headphone amp pairing mono inputs into stereo
outputs, a DI feeding its output and its link.
## Requirements
### Requirement: A device states which input feeds each output

A device SHALL store, for each of its output and link ports, at most one input port that feeds it. One
input port MAY feed several outputs and links. A device's routing SHALL be part of its profile. A
stagebox SHALL have no routing: send N is port N on both sides.

#### Scenario: A DI with a link

- **WHEN** a mono DI's In feeds Out and Link
- **THEN** a chain into In continues through both Out and Link

#### Scenario: A second feeder

- **WHEN** a planner marks In 3 as feeding Out 1 L, which In 1 already feeds
- **THEN** In 3 feeds Out 1 L and In 1 no longer does

### Requirement: Routing is filled by presets

The routing editor SHALL offer three presets: Channel per channel (port N feeds port N), Thru + link (input
N feeds output N and link N), and One in to every out (the first input feeds every output and link). Any
routing that matches no preset SHALL read as Custom. A new device profile SHALL default to Channel per
channel.

#### Scenario: The headphone amp

- **WHEN** a planner applies Channel per channel to 16 mono inputs and 8 stereo outputs
- **THEN** In 1 feeds Out 1 L, In 2 feeds Out 1 R, … In 16 feeds Out 8 R

#### Scenario: A custom edit

- **WHEN** a planner moves Out 2 L's feeder to In 5
- **THEN** the preset reads Custom

### Requirement: Routing is edited as a matrix on the desktop

On the desktop the routing SHALL be a matrix with input ports as rows and output and link ports as
columns. A filled square SHALL mean "feeds". Every square SHALL be a control; marking a square in a
column that already has one SHALL move it.

#### Scenario: Marking a square

- **WHEN** a planner clicks the square at In 2 and Link 2
- **THEN** In 2 feeds Link 2

### Requirement: Signal chains follow the routing

The output graph's chain SHALL continue from a device's input port to every output and link port that
input feeds, and only those. The input graph's chain SHALL continue from a device's output port to the
one input port that feeds it, and SHALL end there if none does. An input chain SHALL NOT pass through a
link. A stagebox, a stage multi and a desk's jack panel SHALL stay same-number pass-throughs.

#### Scenario: Out 1 R on the headphone amp

- **WHEN** a desk output's R side is cabled into HP amp In 2
- **THEN** its chain continues through Out 1 R

#### Scenario: An output nothing feeds

- **WHEN** a channel's chain arrives backward at a device output with no feeder
- **THEN** the chain ends at that device

### Requirement: A device draws its routing

On both flow canvases a device node SHALL draw a faint dashed line from each input jack to every output
and link jack it feeds. Where mono ports pair into a stereo jack, each mono port SHALL carry an L or R tag
next to its name; where a stereo jack feeds mono ports, the mono ports SHALL carry the tags. In a device
with a stereo jack, the side with fewer rows SHALL place each row level with the centre of the rows it is
routed to, keeping jack order and at least one row pitch between rows; the longer side SHALL keep an even
pitch. A device with only mono jacks SHALL keep an even pitch on both sides. The dashes SHALL curve as a
cable does. A stagebox SHALL draw routing only for a stereo jack, from its two desk slots (see
stereo-cabling, *The desk side of a box is routing*).

#### Scenario: The headphone amp's outputs

- **WHEN** the HP amp is drawn with Channel per channel routing
- **THEN** Out 1 sits level between In 1 and In 2, In 1 is tagged L and In 2 R, and dashes join them

### Requirement: A chain names a jack only where the number would mislead

A hop onto a plain mono jack SHALL read as today, `Amp ch 1`. A hop onto a stereo jack SHALL read as the
jack's name and side, `Drum phones In L`. When a chain leaves a box by a jack other than the same plain
number, the hop SHALL add that jack after `›`: `HP amp ch 1 › Out 1 L`, `SB Stage L ch 5 › HP 1 L`,
`Sub 1 ch 1 › Link 1`. The tab's chains, the patch sheets and the audio PDF's destinations SHALL use the same wording.

#### Scenario: A migrated rig

- **WHEN** a device migrated with mono runs and Channel per channel routing is in a chain
- **THEN** the chain reads exactly as it did before this change

### Requirement: A device is a gap only when nothing on it is wired

A device SHALL be flagged as a gap only when none of its ports carries a cable. A device using some of its
ports SHALL NOT be flagged. An unwired link SHALL never make a device a gap. A gap SHALL be shown on the
node's footer and in the canvas status line.

#### Scenario: Two of sixteen inputs

- **WHEN** an HP amp has cables on In 1 and In 2 only
- **THEN** it is not a gap

#### Scenario: Nothing wired

- **WHEN** a device has no cable on any port
- **THEN** its node says it is a gap and the status line names it

### Requirement: Input-graph devices have links

A device on the input graph SHALL be able to have a Links side, as an output-graph device does. A link
SHALL be an output jack that may be cabled to any free device input and may be left free.

#### Scenario: A bass DI's link

- **WHEN** a planner cables a DI's Link to a bass amp device on the input graph
- **THEN** the cable is drawn and billed, and the bass channel's chain does not mention it

### Requirement: Existing rigs keep their drawing

On upgrade every existing device and stagebox SHALL read as one mono run per side, with its stored connector
type and the names In, Out and Link. A device's routing SHALL become Channel per channel when its input
and output counts match and One in to every out when they do not; Link N SHALL be fed by In N, or by In 1
when there is no In N. Every existing cable SHALL keep its ports.

#### Scenario: A splitter

- **WHEN** an existing device has 1 input and 4 outputs
- **THEN** after upgrade In 1 feeds all four outputs

#### Scenario: More inputs than links

- **WHEN** an existing device has 2 inputs and 1 link
- **THEN** after upgrade Link 1 is fed by In 1 only

