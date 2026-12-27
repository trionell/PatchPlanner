# reaper-project-export Specification

## Purpose
Governs the REAPER project written from a desk's recorder: its tracks, their inputs and outputs, what
is stated before the download, and who is offered it.
## Requirements
### Requirement: One project per desk's recorder

The system SHALL write one REAPER project per desk, `<event>-<desk>.rpp`, from the desk's saved
recorder routes. A desk with no recorder, or a recorder with nothing routed within its track count, SHALL be refused. A
Generic desk with a recorder SHALL get the same file as any other.

#### Scenario: A Generic desk

- **WHEN** a Generic desk with 24 typed tracks records two channels
- **THEN** its project holds two tracks

### Requirement: Recorder tracks become REAPER tracks

Each used recorder track SHALL become one REAPER track, in track order, named and coloured after the
channel or mix it records, or plays into when it records nothing. Two neighbouring recorder tracks
SHALL become one stereo track when they are L and R of the same channel or mix in every direction they
are used. A side that stays on its own SHALL become a mono track with L or R after its name.

#### Scenario: A stereo pair

- **WHEN** tracks 5 and 6 record Overheads L and R and play back into them
- **THEN** the project has one stereo track named Overheads

#### Scenario: Sides that are apart

- **WHEN** Keys L is on track 6 and Keys R on track 20
- **THEN** the project has two mono tracks, "Keys L" and "Keys R"

#### Scenario: Neighbours routed differently

- **WHEN** tracks 5 and 6 record Overheads L and R but only track 5 plays back
- **THEN** the project has two mono tracks, and the dialog lists Overheads under Changed

### Requirement: Inputs and outputs are set

A track that records SHALL be armed, with the hardware input of its recorder track number (a pair of
inputs when stereo) and input monitoring off. A track that plays into a channel SHALL have the hardware
output of the same number and its master send off. A track that records and plays into nothing SHALL
have no hardware output. A track that only plays back SHALL have no input and SHALL NOT be armed. The
master SHALL have no hardware output, so nothing reaches outputs 1 and 2 by itself. The file SHALL NOT
set an audio device or force a sample rate.

#### Scenario: Soundcheck

- **WHEN** track 3 records Hi-hat and plays back into it
- **THEN** its REAPER track is armed on input 3, has output 3, and does not feed the master

#### Scenario: A recorded mix

- **WHEN** tracks 31 and 32 record Main LR and play into nothing
- **THEN** one stereo track is armed on inputs 31 and 32, with no hardware output

#### Scenario: Walk-in music

- **WHEN** tracks 29 and 30 play into a stereo aux channel as source and record nothing
- **THEN** one stereo track has outputs 29 and 30 and is not armed

### Requirement: The dialog states the file

Before the download a dialog SHALL state the desk, the file name, the figures (REAPER tracks, how many
are stereo, recorder tracks used, armed, soundcheck, source) and that the audio device has to be chosen
in REAPER. It SHALL list, from the code that writes the file: **Left out**, tracks past the recorder's
count; **Changed**, stereo channels or mixes that become two mono tracks; **One side**, stereo channels
with one side recorded. No line SHALL block the download.

#### Scenario: Tracks past the card

- **WHEN** an M32 keeps routes on tracks 33 and 34 from its time as an LV1
- **THEN** the dialog lists both under Left out and the file does not hold them

#### Scenario: Several desks

- **WHEN** the event has three desks
- **THEN** the dialog says which of the three the file is for

### Requirement: The export is offered where there is a file to make

The Recorder table SHALL offer Export to REAPER to every role, on the desktop and on the phone, when
the desk's recorder has a routed track within its count. It SHALL be absent with no recorder, with nothing routed, and
while the table is being edited.

#### Scenario: A viewer

- **WHEN** a viewer opens a desk with recorder tracks routed
- **THEN** Export to REAPER is the only button on the Recorder table

#### Scenario: While editing

- **WHEN** a planner presses Edit tracks
- **THEN** the export is gone until the edit is saved or cancelled

