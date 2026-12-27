## ADDED Requirements

### Requirement: A recorder track carries its channel's side

A recorder track SHALL be written from and to the side of the channel it names. On X32 · M32 a record
track SHALL take the input patched to that side, a source track SHALL feed that side's strip of the
linked pair, and a soundcheck track SHALL count as lined up when its number is that strip's. On LV1
both directions SHALL use the stereo strip's own left or right.

#### Scenario: Overheads on an M32

- **WHEN** stereo Overheads is on channels 5–6, fed from Local 5 and 6, and recorded on tracks 5 and 6
- **THEN** the scene sends Local 5 to card 5 and Local 6 to card 6, with no line about soundcheck alignment

#### Scenario: Keys on an LV1

- **WHEN** tracks 6 and 7 play back into stereo Keys L and R
- **THEN** the session routes them to the left and right of Keys' strip
