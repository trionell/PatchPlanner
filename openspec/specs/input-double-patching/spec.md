# input-double-patching Specification

## Purpose
Lets two or more input channels listen to one physical input jack, as a digital desk does for a clean
and a processed channel of the same source.
## Requirements
### Requirement: One input jack may feed several channels

On the input graph a jack on LOCAL, AUX or a stagebox SHALL be routable to any number of channels, of any
desk in the event. A channel port SHALL still take one jack. Every other sending port except a source
SHALL still take one cable. Flow, the matrix and the server SHALL enforce the same rule.

#### Scenario: Clean and dirty bass

- **WHEN** Bass is cabled through a DI into Stagebox L 12, which feeds Bass clean, and the planner routes Stagebox L 12 to Bass dirty
- **THEN** both channels are fed by Stagebox L 12 and nothing was removed

#### Scenario: In Flow

- **WHEN** a planner presses a stagebox jack's desk side that already feeds a channel and then a free channel
- **THEN** the jack feeds both channels

#### Scenario: A device output

- **WHEN** a second cable is drawn from a DI's output that already has one
- **THEN** it is refused

#### Scenario: Another desk's input

- **WHEN** a planner routes a LOCAL jack of FOH to a channel of Monitor
- **THEN** it is saved

### Requirement: A shared jack keeps its plug

Changing one channel's input in the phone's channel editor SHALL leave the plug in the old jack while
another channel is fed by that jack. Changing the plug of a jack another channel listens to SHALL ask
first, naming that channel; a first plug into an empty jack does not ask.

#### Scenario: The dirty channel moves

- **WHEN** Bass clean and Bass dirty share Stagebox L 12 and Bass dirty is changed to Stagebox L 20 on the phone
- **THEN** Bass clean is still fed by the DI through Stagebox L 12

#### Scenario: The shared plug changes

- **WHEN** Bass clean and Bass dirty share Stagebox L 12 and Bass dirty's source is changed to Kick on the phone
- **THEN** the save asks first, naming ch Bass clean as getting Kick instead of Bass

### Requirement: Chains, sheets and exports read each channel by itself

The Inputs sheet, signal chains, the audio PDF and the console export SHALL show the shared jack for every
channel it feeds. A cable into a shared jack SHALL be counted once on the rental order.

#### Scenario: The sheet

- **WHEN** Bass clean and Bass dirty share Stagebox L 12
- **THEN** both rows show Bass, the DI and Stagebox L 12

