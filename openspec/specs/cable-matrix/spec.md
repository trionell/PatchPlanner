# cable-matrix Specification

## Purpose
A grid of senders and receivers for patching, moving and reading many cables and desk routes quickly, on
the Audio Inputs and Audio Outputs tabs, at the desk and on a phone.
## Requirements
### Requirement: Matrix is a third view of the same patch

Audio Inputs and Audio Outputs SHALL offer Sheet, Flow and Matrix, remembered like the other two. Matrix
SHALL show every desk of the event and SHALL change the same cables Flow does. Inputs SHALL have the tables
Stage cabling and Into the desk; Outputs SHALL have Out of the desk and Stage cabling, each named with its
count of cables or routes. An event with nothing to patch SHALL say so and offer the Rig to an editor.

#### Scenario: Patched in the matrix

- **WHEN** a planner patches a source to a stagebox jack in the matrix and switches to Flow
- **THEN** Flow draws that cable

### Requirement: Rows send and columns receive

Each sending port SHALL be a row and each receiving port a column, grouped by box in the Rig's order. A
stereo jack SHALL be one line; a stereo channel or desk output SHALL be two. A line SHALL show its number and the name
of what is on it. Row and column heads SHALL stay in view. Pointing at a square SHALL light its row and column and name both
ends under the grid. A cable SHALL be a square in its derived colour, hollow when it reaches no channel or
carries no output. A jack feeding several channels SHALL show how many.

#### Scenario: A jack's name

- **WHEN** Kick is cabled through a multi into Stagebox L 1
- **THEN** the row Stagebox L 1 in Into the desk reads Kick

#### Scenario: Two ends that cannot join

- **WHEN** a planner points where a mono jack meets a stereo jack's input
- **THEN** the square is hatched, offers no control, and the line gives Flow's refusal

### Requirement: Boxes fold, and hidden jacks follow Flow

A box with four or more lines on an axis SHALL fold to one line that keeps its patched count, and a folded
crossing SHALL show how many cables lie behind it. Jacks hidden in Flow SHALL be left out with their count
shown; choosing the count SHALL draw them for that viewer only. Selecting a block SHALL draw the hidden jacks of its boxes.

#### Scenario: Landing on a hidden jack

- **WHEN** a block is moved onto a jack hidden in Flow
- **THEN** the jack was drawn while the block was held, and it stays drawn afterwards

### Requirement: Search narrows both axes

Search SHALL keep the lines that match on each axis. A single point SHALL be patchable while searching; a
block SHALL NOT be movable and a run SHALL NOT be patchable, and the line SHALL say why.

#### Scenario: Moving while searching

- **WHEN** a search is on and a planner tries to move a selected block
- **THEN** nothing moves and the line asks to clear the search

### Requirement: A click patches or unpatches

A click on a free point SHALL patch it and save. A click on a patched point SHALL unpatch the whole cable,
both legs of a stereo cable or Y included. New cables SHALL be saved with no catalog item, and the line
SHALL then offer to pick one for all of them at once. Stereo SHALL follow Flow's rules and words: a stereo
end meeting a mono jack starts a Y, L first, then R or R left not landed, and nothing is saved before that.
Choosing another jack for one side of a landed stereo channel SHALL change that side only.

#### Scenario: A stereo source onto two jacks

- **WHEN** a planner clicks a stereo source's row at LOCAL 3 and then at LOCAL 4
- **THEN** one Y cable is saved with L on LOCAL 3 and R on LOCAL 4

#### Scenario: Picking cables for a run

- **WHEN** twelve new cables were patched as a run and the planner picks XLR 10 m
- **THEN** all twelve carry XLR 10 m and the rental order counts twelve

### Requirement: A box selects or patches a run

A box drawn over patched points SHALL select their cables; a box over only empty points SHALL patch a run
one to one from its top left corner, refused whole when any point cannot join. The line SHALL say which
while drawing.

#### Scenario: A run

- **WHEN** a planner draws a box from jack 1 at channel 1 to jack 8 at channel 8 over empty points
- **THEN** jacks 1 to 8 are patched to channels 1 to 8 in one save

#### Scenario: Half a stereo channel

- **WHEN** a run would give a stereo channel one side only
- **THEN** nothing is patched and the line says why

### Requirement: A block moves as one

A selected block SHALL move along one axis at a time, by dragging or with the arrow keys, and nothing SHALL
be saved until it is dropped or Enter is pressed. Esc SHALL cancel. The line SHALL name the lines before and
after and what stays. The block's own cables SHALL NOT be in its way. It SHALL land whole or not at all:
past the last line, across a box's edge, onto a point that cannot join or onto half a stereo pair it SHALL
NOT land, and the line SHALL say why and offer the next step that fits, if any. Arrows SHALL NOT cross into another
box; a drag MAY carry the block there once all of it fits. Moved cables SHALL keep their type and catalog item.

#### Scenario: Twenty routes down one jack

- **WHEN** Stagebox L 5–24 feed channels 5–24 and the block is moved down one and accepted
- **THEN** Stagebox L 6–25 feed channels 5–24 after one save

#### Scenario: The last jack

- **WHEN** a block ending on the stagebox's last jack is moved down
- **THEN** it stays, and the line says the stagebox ends there

#### Scenario: Cancelled

- **WHEN** a planner moves a block three steps and presses Esc
- **THEN** the patch is as it was

### Requirement: The other side of the jacks may come along

While a moved block sits on box jacks whose other side is also patched, the matrix SHALL offer to move that
other side too, off at first, and SHALL name the first channel that would otherwise get another source.

#### Scenario: Plugs come along

- **WHEN** routes from jacks 5–24 are moved down one with the plugs taken along
- **THEN** the plugs move in the same save and every one of those channels keeps its source

### Requirement: Anything beyond the action asks first

An action that changes only the points acted on SHALL save at once. An action that changes anything else SHALL
first ask one question that lists, as Removed, Moved, Changed and Rental order, every other cable it removes,
every cable taken along, every channel or device input that gets another source or loses it, and every
picked item that leaves the rental order. Adding a channel to a jack, and giving a channel its first
source, SHALL NOT ask. Picking an item for cables that already have another SHALL state the loss in the
picker. Back SHALL return to where the planner was.

#### Scenario: A taken channel

- **WHEN** a planner patches jack 26 to a channel fed by jack 25
- **THEN** the question names the route from jack 25 under Removed, and nothing is saved before it is accepted

#### Scenario: A plug behind two channels

- **WHEN** a planner unpatches the DI from a jack feeding Bass clean and Bass dirty
- **THEN** the question names both channels as losing Bass

#### Scenario: An item leaves the order

- **WHEN** a planner unpatches a cable with XLR 10 m picked
- **THEN** the question says the rental order loses 1 × XLR 10 m

#### Scenario: Picking over an item

- **WHEN** a planner picks XLR 5 m for a block where three cables have XLR 10 m
- **THEN** the picker says the rental order loses 3 × XLR 10 m before it is confirmed

#### Scenario: Nothing else changes

- **WHEN** routes are moved to free channels
- **THEN** it saves with no question

### Requirement: A change is saved whole or refused

Every matrix change SHALL be one save, all or none, checked by the same rules as a cable drawn in Flow. A
save made against a patch that has changed since SHALL be refused whole, the current patch SHALL be shown, and
the line SHALL say so.

#### Scenario: Two planners

- **WHEN** another planner changes a cable while a block is held, and the block is dropped
- **THEN** nothing is moved and the matrix says the patch changed

#### Scenario: A held block survives someone else's change

- **WHEN** another planner changes the patch while a block is held and the block's cables still exist where they were
- **THEN** the block stays held over the new patch, and dropping it again moves it

### Requirement: Put back undoes the last change

After a change the matrix SHALL offer Put back, without a question, until the next change by anyone. It
SHALL restore every cable the change touched with its catalog item, or be refused whole when the patch has changed since.

#### Scenario: After a replacement

- **WHEN** a move removed a cable with an item and the planner presses Put back
- **THEN** the removed cable is back on its jacks with its item, and the block is where it was

### Requirement: The matrix works from the keyboard

Arrows SHALL move a cursor, Space SHALL patch or unpatch, Shift with arrows SHALL draw the box, and with a
block selected the arrows SHALL move it, Enter SHALL drop it and Delete SHALL unpatch it.

#### Scenario: No mouse

- **WHEN** a planner draws a box over five routes with Shift and arrows, presses ↓ and Enter, and accepts any question
- **THEN** the five routes are one jack further down

### Requirement: A viewer reads the matrix

Someone who cannot edit the event SHALL be able to fold, search, scroll, zoom and point, and SHALL be shown
no control that changes the patch.

#### Scenario: A viewer points at a patched square

- **WHEN** a viewer points at it
- **THEN** both ends are named and no patch control appears

### Requirement: The phone has the same grid in the hand

On a phone, and on any screen under 500 px high, Matrix SHALL fill the screen, with a way back to the view
the planner came from. It SHALL have the same tables, lines, folding, questions and Put back as the desk. One finger SHALL
scroll both ways and two SHALL zoom around the point between them, without scrolling or zooming the page.
Buttons SHALL step the zoom, show the whole table and return from it. Heads SHALL stay in view at every zoom and
their text SHALL NOT shrink with the squares. A table SHALL open at working size the first time, and then where it was left on that device. Wider than high, the bars SHALL stand beside the grid.

#### Scenario: Pinch

- **WHEN** a planner spreads two fingers over a square
- **THEN** the grid grows and that square stays between the fingers

#### Scenario: See all and back

- **WHEN** a planner presses See all and then Go back
- **THEN** the whole table is shown, and then the size from before, at the aimed square

### Requirement: On the phone a tap aims and a button patches

A tap on a square SHALL light its row and column and name both ends, at every zoom, and SHALL NOT change the
patch. A button of at least 44 px SHALL patch or unpatch the aimed point, and arrows SHALL move the aim one
line. After a save the button SHALL be gone until the planner aims again. A scroll SHALL NOT patch, aim or fold.
A tap on a line's name SHALL aim at the square it is patched at, and at the next one when there are several.

#### Scenario: Patching

- **WHEN** a planner taps a free square and presses Patch
- **THEN** the point is patched, and pressing the same place again changes nothing

### Requirement: The phone selects with two corners

Select SHALL take two taps as opposite corners, adjustable by handles with 44 px targets that scroll the grid
at its edges. Over patched points the arrows SHALL move the block with the same rules, offers and question as the desk; over empty points the
button SHALL patch the run. On the phone a block SHALL stay within its box.

#### Scenario: Twenty down by one

- **WHEN** a planner selects twenty routes, presses ▼ and then Move, and accepts the question
- **THEN** all twenty are one jack further down after one save

### Requirement: A tap on a box name folds it

On the phone one tap on a box name SHALL fold or open the box, on both axes and at every zoom, keeping the
name under the finger and the other axis still where the table's edge allows. The bar SHALL then say how many of its lines are patched and
offer its hidden jacks. An aim inside a folded box SHALL be kept out of sight until it opens. A box holding a
selection or a held block SHALL NOT fold, and while a question is open nothing SHALL fold; the bar SHALL say why.

#### Scenario: Folding during a move

- **WHEN** a block on Stagebox L is held and the planner taps Stagebox L
- **THEN** it stays open, the block is still held, and the bar says why

