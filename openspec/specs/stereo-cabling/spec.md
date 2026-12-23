# stereo-cabling Specification

## Purpose
Draws and patches a stereo jack as the one connector it is, keeps stereo and mono apart unless a Y cable
or a device splits them, and bills a stereo cable or a Y once.
## Requirements
### Requirement: A stereo jack is drawn as one connector

On both flow canvases a stereo jack SHALL be one port dot with a second ring, in one row. A cable between
two stereo jacks SHALL be one line. The ring SHALL take the jack's derived colour when patched and the
pending colour while a cable is drawn from it. A desk's stereo output, a stereo channel and a two-jack
stereo source SHALL keep one dot per port. The Sources rail SHALL be one row per connector.

#### Scenario: Two stereo jacks

- **WHEN** a StageGrid's HP 1 is cabled to a headphone's stereo In
- **THEN** one line joins two ringed dots

### Requirement: One click patches both sides of a stereo jack

Clicking a stereo jack SHALL start or land both of its ports at once, L onto L and R onto R. There SHALL be
no gesture that takes one side of a stereo jack alone except a Y cable.

#### Scenario: Stereo to stereo

- **WHEN** a planner clicks HP amp Out 1 and then Drum phones In
- **THEN** both sides are cabled, as one stereo cable

### Requirement: Stereo meets stereo

A stereo jack SHALL land only on another stereo jack or on a pair of ports that are two sides of one
channel (a desk's stereo output, a stereo input channel). A mono port SHALL NOT land on a stereo jack.
Any other pairing SHALL be refused with a sentence naming both jacks and saying a device must sit between
them, except a Y cable.

#### Scenario: Mono into stereo

- **WHEN** a planner clicks the Click source and then Gtr phones In, a stereo jack
- **THEN** no cable is made and the canvas says "Click is mono and Gtr phones In is a stereo jack. A stereo jack takes a stereo cable from a stereo jack or a desk's stereo output; to feed it from mono, put a device between them."

#### Scenario: A desk's stereo output into a stereo jack

- **WHEN** a planner cables a stereo output's L and R to HP 1 on a StageGrid
- **THEN** two lines join at the jack and it counts as one cable, or none into a stagebox send

### Requirement: A Y cable splits a stereo jack onto any two mono jacks

Clicking a stereo jack and then a free mono jack SHALL start a Y cable: the L leg lands on that jack, and
the next free mono jack clicked, on any box, takes the R leg. While R is pending the canvas SHALL offer
Leave R not landed and Cancel the Y, and Esc SHALL cancel. A Y leg aimed at a stereo jack SHALL be refused
with "A Y cable's legs are mono, and <jack> is a stereo jack." When a Y is made, the cable picker SHALL list items whose profile kind is Y cable, or every cable
when no item is marked. A Y SHALL be drawn as one line to a fork,
then one leg to each jack, tagged L and R.

#### Scenario: Legs on two stageboxes

- **WHEN** a planner clicks Synth's stereo jack, then SB Stage L jack 8, then SB Stage R jack 1
- **THEN** one Y is made, with L on SB Stage L 8 and R on SB Stage R 1

#### Scenario: Cancelling

- **WHEN** a planner lands the L leg and presses Esc
- **THEN** no cable is made

### Requirement: A Y may be saved with one leg not landed

A Y SHALL be storable with its R leg not landed. It SHALL be drawn with its R leg ending in an open ring
tagged `R not landed`, SHALL count as one cable, and SHALL NOT make anything a gap. Clicking its stereo
jack again SHALL take up the R leg.

#### Scenario: Landing R later

- **WHEN** a planner clicks a stereo jack whose Y has R not landed, then a free mono jack
- **THEN** the R leg lands there and the Y is whole

### Requirement: A desk's stereo output onto mono jacks is a Y

A desk's stereo output, or a stereo channel's pair, landed on mono jacks SHALL be a Y. Where the hop is not
a physical cable (into a stagebox send or a desk's own jack panel) the Y SHALL be drawn dashed and count
as nothing; otherwise it SHALL be drawn solid and count as one cable.

#### Scenario: A stereo mix to two stagebox sends

- **WHEN** a planner lands a stereo output on StageGrid Out 1 and Out 2
- **THEN** a dashed Y is drawn and nothing is billed for it

### Requirement: A stereo cable or a Y is one cable

A stereo cable and a Y SHALL each be one cable: one catalog item, counted once on the rental order, named
on both sides' chains. Deleting either side or either leg SHALL delete the whole cable. Changing its
catalog item SHALL change it for both sides.

#### Scenario: Deleting one side

- **WHEN** a planner deletes the R side of a stereo cable
- **THEN** the L side is deleted with it

#### Scenario: Counting

- **WHEN** an event has one TRS 3 m stereo cable and one Y cable
- **THEN** the rental order counts one of each

### Requirement: The desk side of a box is routing

A stagebox, LOCAL and the AUX sockets SHALL be treated as jacks on one side and the desk's routing on the
other: the in side on the output graph and the out side on the input graph. Only the desk SHALL reach that
side, always without a cable, and the desk SHALL reach nothing else. A channel SHALL be fed only from a
stagebox, LOCAL or AUX. Any other pairing SHALL be refused on the canvas and by the server with a sentence
saying where to go instead. Cables saved before this rule SHALL stay until they are replanned. The desk
side SHALL be one mono slot per port even where the jack is stereo: a stereo jack's row SHALL show two
numbered slots tagged L and R, joined by routing dashes to the one ringed jack, so two mono sends or one
stereo output can feed it. A Y routed this way SHALL be described as routing in the status line, not as a
cable.

#### Scenario: The desk into a device

- **WHEN** a planner clicks a desk output and then a headphone amp's In 1
- **THEN** the click is refused, saying the desk reaches the amp only through LOCAL or a stagebox

#### Scenario: Two mono sends into a headphone jack

- **WHEN** a planner routes desk outputs 5 and 6 to StageGrid send slots 5 and 6
- **THEN** each is one dashed route, and HP 1 carries them as its L and R

#### Scenario: A stagebox into a stereo channel

- **WHEN** a planner routes SB channel 3 and 4 into a stereo input channel
- **THEN** no cable is picked, the status line says *Routing*, and two dashed lines run from slot 3 to L and slot 4 to R

