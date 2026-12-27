# desk-recorder Specification

## Purpose
Governs the multitrack recorder a desk carries — the X32 · M32 card or an LV1's SoundGrid recorder —
what each track records, what it plays back into, and its capacity.
## Requirements
### Requirement: A desk has one recorder

Every desk SHALL have at most one recorder, declared on its Rig card and never shared with another
desk. Its track count SHALL be 32 record / 32 playback on X32 · M32 (the card), 64 / 64 on LV1 (a
recorder over SoundGrid), and typed on Generic. On a real model the count SHALL be read-only.

#### Scenario: An M32's card

- **WHEN** a planner declares the recorder on an M32 desk
- **THEN** it is the card with 32 tracks each way

### Requirement: A track records a preamp or a mix

A record track SHALL take either a channel's preamp (named by the port and the channel it feeds,
"Scen A 5 · Kick") or one side of a mix ("Main LR · L"). A stereo channel's preamp SHALL name its
side, L or R, as a stereo mix does; a mono channel has none, and a save naming one SHALL be refused.
A track past the recorder's count SHALL be refused inline, naming the desk. In the editor a stereo
channel or mix SHALL be offered as L + R, L and R; L + R fills this track and the next, and SHALL be
offered only when the next track is free or already holds that R.

#### Scenario: Recording LR

- **WHEN** a planner sets tracks 33 and 34 to Main LR L and R on an M32
- **THEN** the save is refused because the card has 32 tracks

#### Scenario: Both sides at once

- **WHEN** a planner picks "OH · L + R" on track 5 and track 6 is free
- **THEN** track 5 records OH L and track 6 records OH R

#### Scenario: A side on a mono channel

- **WHEN** a save records side R of a mono channel
- **THEN** it is refused and nothing changes

### Requirement: A track plays back into a channel

A playback track SHALL feed at most one side of one channel on the same desk, either as
**soundcheck** (it replaces that channel's preamp when virtual soundcheck is on) or as **source** (the
channel's input, e.g. walk-in music). Each side of a channel SHALL be fed by at most one playback
track, and both sides of a stereo channel SHALL share one mode. A track recording a stereo mix SHALL
name its side; a mono mix has none. Record and playback SHALL be stored as routes to and from the
recorder's track ports. A stereo channel or mix made mono SHALL lose its R side's recorder routes.
Routes past the recorder's count, kept after a model switch, SHALL NOT count against these limits.

#### Scenario: Virtual soundcheck

- **WHEN** track 5 records OH L's preamp and plays back into OH L as soundcheck
- **THEN** the Recorder table shows track 5 in and out on OH L, marked soundcheck

#### Scenario: Two tracks into one side

- **WHEN** a save plays tracks 5 and 9 into OH L
- **THEN** it is refused, saying a side plays back from one track at most

### Requirement: Record every preamp

"Record every preamp" SHALL give each patched channel on the desk its record tracks, in channel order
on the first free tracks, each playing back into its own channel side as soundcheck. A stereo channel
SHALL take two tracks side by side, L then R, whether or not its R input is patched; when free tracks
remain but no two are side by side, it SHALL take separate ones. A side added to a channel recorded on
one side SHALL go beside it, R after L or L before R, when that track is free. When it is not, the action SHALL change nothing
and answer with the tracks it would move, and SHALL move them only once the planner agrees. Moving
SHALL keep what each track plays into, and SHALL never move a track that records a mix, only plays
back, or is past the recorder's count. An added side SHALL play back only when the side already recorded
plays back into itself, in the same mode; a channel that another track already plays into SHALL get no
playback. It SHALL be refused, changing nothing, when the sides do not fit the recorder.

#### Scenario: Thirty preamps on a card

- **WHEN** an M32 has 30 patched mono preamps and no tracks used, and the planner presses Record every preamp
- **THEN** tracks 1–30 record them in channel order and play back into their channels

#### Scenario: A stereo channel between mono ones

- **WHEN** Tom, stereo Overheads and Bass are patched and the recorder is empty
- **THEN** track 1 records Tom, tracks 2 and 3 Overheads L and R, and track 4 Bass

#### Scenario: No room beside L

- **WHEN** Overheads L is on track 2, Bass on track 3, and the planner presses Record every preamp
- **THEN** nothing changes and the question lists Bass 3 → 4
- **WHEN** the planner agrees
- **THEN** Overheads R is on track 3 and Bass on track 4

#### Scenario: Walk-in music that is also recorded

- **WHEN** tracks 29 and 30 play into a patched stereo channel as source, it is not recorded, and the planner presses Record every preamp
- **THEN** its two sides get record tracks with no playback, and 29 and 30 stay as they are

#### Scenario: The plan changed while the question was open

- **WHEN** the moves or the added tracks are no longer the ones asked about, and the planner agrees
- **THEN** nothing is written and the question is asked again with the new moves

### Requirement: Record Main LR

While a side of the desk's Main LR has no record track, a planner SHALL be offered "Record Main LR",
beside "Record every preamp". It SHALL record L and R on the last two free tracks that are side by
side, playing back into nothing; a side already recorded SHALL get the other beside it. It SHALL never
move a track, and SHALL be refused, changing nothing, when there is no room.

#### Scenario: An M32 with ten channels recorded

- **WHEN** tracks 1–10 are used and the planner presses Record Main LR
- **THEN** tracks 31 and 32 record Main LR L and R, and the REAPER project has one stereo track for it

#### Scenario: No room

- **WHEN** no two free tracks are side by side
- **THEN** nothing changes and the table says why

### Requirement: A channel recorded on one side says so

A stereo channel with one side recorded SHALL be marked on its row with the side that is missing ("R
not recorded"), and the panel's strip SHALL count and name these channels. Existing setups SHALL NOT
be changed until a planner fills or edits them.

#### Scenario: A setup made before sides existed

- **WHEN** a planner opens a desk whose stereo Overheads is recorded on one track
- **THEN** the row reads "Overheads · L" with "R not recorded", and no route has changed

