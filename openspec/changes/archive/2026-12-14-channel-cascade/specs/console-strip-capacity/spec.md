## MODIFIED Requirements

### Requirement: A real model refuses an illegal strip

On any model but Generic, creating or editing a channel SHALL be refused when its number is past the
pool's last strip, or when (X32 · M32) a stereo channel would start on an even number. A strip another
channel on the same desk and pool holds SHALL be refused when the channel is being created, when only
its width changed, or when no cascade can make room; otherwise the planner is asked as
`channel-cascade` states. The refusal SHALL be shown inline, SHALL name the desk or the strip's holder,
and SHALL offer a fix where one exists ("Use 5–6", "Use 37"). Generic SHALL refuse no number for
capacity and warn as today, and a count of 0 SHALL never warn, but it SHALL NOT save a changed number
onto a taken one.

#### Scenario: Past the end

- **WHEN** a planner sets a channel on an M32 to Aux 9
- **THEN** the save is refused with "Aux 9 is past M32 Live's 8 aux inputs."

#### Scenario: Even start

- **WHEN** a planner makes channel 6 of an M32 stereo
- **THEN** the save is refused, saying a stereo channel starts on an odd number, and offers "Use 5–6"
  or the next free odd pair

#### Scenario: Taken strip

- **WHEN** a planner sets a channel to Aux 7, Aux 7 is Pausmusik L/R's, and there is room to move it
- **THEN** the planner is asked, with "Aux 7 is Pausmusik L/R's.", and nothing is saved until they
  accept

#### Scenario: Width into a taken neighbour

- **WHEN** a planner makes channel 3 of an M32 stereo and 4 is Snare btm's
- **THEN** the save is refused with "Ch 4 is Snare btm's." and the next free pair

#### Scenario: A duplicate on Generic

- **WHEN** a request puts a Generic desk's channel on a taken number without saying what moves
- **THEN** it is refused and nothing changes
