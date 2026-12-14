# channel-cascade Specification

## Purpose
Governs what happens when an audio channel or output is put on a number another row already has, by
typing or by dragging: what is asked, which rows move, and in what order.
## Requirements
### Requirement: A taken number asks before anything moves

Saving a channel or output whose number, strip pool or desk changed onto a number another row of that
desk and pool holds SHALL ask first, on every desk model. Every way of saving SHALL ask, including
opening another row and the keyboard shortcut. Saving a row whose place is unchanged SHALL NOT ask.

#### Scenario: Typing a taken number

- **WHEN** a planner sets Snare top from 3 to 12, which is Gtr Sara's, and saves
- **THEN** nothing is saved yet and the open row says that Ch 12 is Gtr Sara's and how many channels move

#### Scenario: Opening another row

- **WHEN** a taken number is typed and the planner clicks another row
- **THEN** the question opens in the first row, and the clicked row opens only after the planner accepts

#### Scenario: A stored duplicate is renamed

- **WHEN** two outputs are stored on 6 and the planner renames one of them
- **THEN** it saves without a question and both stay on 6

### Requirement: The question is answered in the row

The question SHALL open inside the row editor, never in a dialog. It SHALL name the taken number and
its holder, the count of rows that move, each channel left empty for a stereo pair and why, and the
number the row left when that stays empty. Up to three moves SHALL be named; from four up they SHALL be
written as ranges with the full list folded below. Its answers SHALL be "Make room · moves N" and
"Back". Back, or Esc, SHALL return to the editor with everything typed intact.

#### Scenario: Back

- **WHEN** a planner has typed a new name and a taken number, and presses Back on the question
- **THEN** the editor is still open with both values, and nothing is saved

#### Scenario: An empty channel is named

- **WHEN** the moves leave channel 14 empty so that Keys L/R starts on 15
- **THEN** the question says "Ch 14 stays empty so Keys L/R starts on an odd number."

### Requirement: The row and its moves are saved together

Accepting SHALL save the edited row and every move as one operation: all of it or none. Only numbers
of the other rows SHALL change; their names, cables, routes and 48 V SHALL stay. If the list has changed
since the question was shown so that the moves no longer hold, nothing SHALL be saved and the question
SHALL be asked again from the current list.

#### Scenario: Someone else edited the list

- **WHEN** another planner renumbers one of the rows that would move, before the first planner accepts
- **THEN** nothing is saved, the typed values are kept, and the question reopens for the current list

### Requirement: The cascade keeps the order

The row SHALL get exactly the number asked for. The other rows SHALL keep their order and each move only
as far as needed, using up free numbers on the way: first toward the number the row left and never past
it; if that does not fit, toward higher numbers; if that does not fit, toward lower numbers; and where a
pair lands on two singles, one each way. A row that left no usable number, because it came from another
desk or pool, was past the end, or shared its number, SHALL start at higher numbers. No row SHALL be
moved below 1 or past the last strip. On X32 · M32 a stereo pair that would start on an even number SHALL
go one further, leaving a channel empty. Rows stored on one number SHALL move together.

#### Scenario: Closing the gap

- **WHEN** all 16 strips of an LV1 are taken and the planner moves 3 to 12
- **THEN** 4–12 move to 3–11 and 13–16 stay

#### Scenario: A pair in the way

- **WHEN** an M32 has pairs on 5–6 and 13–14, singles on the rest of 1–18, 19–22 free, and 3 is moved to 12
- **THEN** 12 moves to 13, the pair on 13–14 to 15–16, 15–18 to 17–20, and 3 and 14 are left empty

#### Scenario: Only lower numbers are free

- **WHEN** a channel from another desk is put on a taken LV1 strip and the only free strips are lower
- **THEN** the others move lower to make room

### Requirement: Step over is offered only when the order cannot be kept

When no move keeps the order on X32 · M32, the question SHALL say so, name the pairs in the way, and
offer "Step over · moves N", which leaves single channels on the other side of those pairs. It SHALL
NOT be labelled Make room. When that is impossible too, the save SHALL be refused with today's message
and fix.

#### Scenario: A full desk

- **WHEN** all 32 channels of an M32 are taken with a pair on 5–6, and 3 is moved to 12
- **THEN** the question says the order cannot be kept without a free channel and offers to step over the pair

### Requirement: Rows can be dragged on the desktop sheets

Each row of the desktop Inputs and Outputs sheets SHALL have a grip in its number cell. While a row is
held the rows SHALL stay in place, each number that would change SHALL show its new value, a line SHALL
mark where the row lands with its number and what moves, and free numbers SHALL show as places to drop.
Dropping on a row SHALL take that row's number; dropping on free numbers SHALL take the first free one
that fits. A drop SHALL save without asking, except that one that can only step over SHALL open the row
with the question. Esc, or letting go outside the row's section, SHALL change nothing.

#### Scenario: A drop matches its preview

- **WHEN** a planner drags a row and lets go
- **THEN** every row gets the number it showed while the row was held

#### Scenario: No grip

- **WHEN** the viewer cannot edit, a search or the gaps filter is on, a row editor is open, or the list is No desk
- **THEN** no row can be dragged

### Requirement: The phone can renumber

The phone's channel and output edit sheets SHALL have a number field when editing an existing row. A
taken number SHALL ask above the fields, with 44 px answers, and the sheet's own save button SHALL NOT
become the answer. The phone SHALL NOT drag rows.

#### Scenario: Renumbering on a phone

- **WHEN** a planner sets an output to a taken number on a phone and taps Save output
- **THEN** the question opens above the fields and nothing is saved until Make room is tapped

