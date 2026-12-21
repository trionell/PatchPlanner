# stage-multi-stereo-lines Specification

## Purpose

A stage multi line is passive copper, so it can carry a one-connector stereo jack's L+R
from one end to the other. This capability covers how a line's width follows its
source, how width is checked end to end through the multi, and how each surface shows
and traces a line that carries stereo.

## Requirements

### Requirement: A multi line's width follows its source

A stage multi line is one channel on the input graph or one return on the output graph.
A line SHALL carry no width of its own. The cable into the line, from the signal's
source, SHALL set its width: stereo when it is the stereo cable of a one-connector
stereo jack, mono otherwise. The cable out of the line SHALL never set the width; it
follows it. A line with nothing cabled into it SHALL send on as mono only. The width
SHALL never be stored or edited by hand.

#### Scenario: A stereo jack's cable makes the line stereo

- **WHEN** a planner cables a headphone amp's one-connector stereo out jack to return 3 of a stage multi with a stereo cable
- **THEN** both of the cable's sides land on return 3
- **AND** return 3 carries L+R

#### Scenario: A mono cable makes the line mono

- **WHEN** a planner cables a mono jack to channel 5 of a stage multi
- **THEN** channel 5 carries mono, exactly as before this change

#### Scenario: A line with no source sends on as mono only

- **WHEN** nothing is cabled into return 2 and a planner tries to cable return 2 on to a stereo jack with a stereo cable, or to two mono jacks with a Y
- **THEN** the request is refused with a sentence saying to cable the source into return 2 first
- **AND** a plain cable from return 2 to a mono jack is saved

#### Scenario: A source that does not fit the far side is refused

- **WHEN** return 2 sends on as mono to a wedge and a planner tries to cable a stereo jack into return 2 with a stereo cable
- **THEN** the request is refused with a sentence naming the wedge's cable to remove first
- **AND** **WHEN** return 3 sends on in stereo and its source was removed, a mono cable into return 3 is refused the same way, naming the stereo cable out

### Requirement: Only a one-connector stereo jack shares a line

A stereo cable SHALL land on a single multi line only when the end it comes from is
one connector carrying both sides: a stereo jack on a device, a stagebox or a source,
or another multi line that carries L+R. A stereo source on two jacks is two physical
connectors, so a stereo cable from it to one multi line SHALL be refused. A desk's
stereo output never reaches a multi directly: the existing rule already sends it
through a stagebox or LOCAL. A Y cable whose legs land on two multi lines SHALL keep
working as it does today.

#### Scenario: A two-jack stereo source cannot share one line

- **WHEN** a planner tries to land a stereo source that plugs in on two jacks on one multi channel line with a stereo cable
- **THEN** the request is refused

#### Scenario: A Y still splits onto two lines

- **WHEN** a planner lands a Y cable from a stereo jack with its L leg on return 1 and its R leg on return 2
- **THEN** the Y is saved, and returns 1 and 2 each carry mono

### Requirement: Width is checked where the signal leaves the multi

The rules for stereo and mono cables SHALL apply to a multi line exactly as they apply
to a jack of the width the line carries. A line that carries L+R SHALL feed only a
stereo jack, through a stereo cable, or two mono jacks, through a Y cable whose legs
both leave the same line. Any other cable from it SHALL be refused. A line that carries
mono, or has nothing cabled into it, SHALL follow today's mono rules. Each refusal SHALL
name both ends, as the existing stereo refusals do.

#### Scenario: A stereo line feeds a stereo jack

- **WHEN** return 3 carries L+R and a planner cables it to an IEM transmitter's stereo in jack with a stereo cable
- **THEN** the cable is saved, L to L and R to R

#### Scenario: A stereo line feeds a Y

- **WHEN** return 3 carries L+R and a planner cables it to two mono jacks with a Y cable
- **THEN** the Y is saved, with both legs leaving return 3

#### Scenario: A plain cable from a stereo line is refused

- **WHEN** return 3 carries L+R and a planner tries to cable it to a mono jack with a plain cable
- **THEN** the request is refused with a sentence naming return 3 and the mono jack and saying to use a Y cable

#### Scenario: A stereo cable out of a mono line is refused

- **WHEN** channel 5 carries mono and a planner tries to cable channel 5 on with a stereo cable
- **THEN** the request is refused with a sentence naming both ends

### Requirement: A multi line holds one cable per side

Each side of a multi line SHALL hold at most one cable: one plain cable, the two sides
of one stereo cable, or the two legs of one Y. A second cable on an occupied side
SHALL be refused, as it is today.

#### Scenario: A second cable on an occupied stereo line is refused

- **WHEN** a stereo cable already lands on return 3 and a planner tries to land another cable on return 3's same side
- **THEN** the request is refused and the existing cable is unchanged

### Requirement: A stereo line is traced L to L and R to R

Every surface that follows a signal through a stage multi SHALL follow a stereo line's
L side to its L side and R side to its R side. These surfaces are:

- the flow canvases;
- the Matrix;
- the patch Sheet;
- the output inspector;
- the Rig summary;
- the audio PDF.

A line that carries L+R SHALL count as one used line in every count of used lines.
Where a surface names the hop through the multi, it SHALL name the line once, in the
form it already uses, such as `Ret 3` or `In 5`. On the flow canvases a line that
carries L+R SHALL draw as a stereo jack, following `design/`.

#### Scenario: The Sheet follows each side through the multi

- **WHEN** a headphone amp's stereo out runs over return 3 into an IEM transmitter's stereo in
- **THEN** the Sheet chain for the amp's L side reaches the transmitter's L side through `Ret 3`, and its R side reaches the transmitter's R side through `Ret 3`

#### Scenario: A stereo line is one used return

- **WHEN** a multi with 4 returns carries a stereo signal on return 3 and nothing else
- **THEN** the multi's returns read 1 of 4 used

#### Scenario: The flow canvas rings a stereo line

- **WHEN** return 3 carries L+R
- **THEN** return 3's dots on the output flow canvas wear the stereo-jack ring and a stereo cable draws as one line into each
