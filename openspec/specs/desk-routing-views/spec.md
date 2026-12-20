# desk-routing-views Specification

## Purpose
Governs the Desk Routing tab where a desk's mixes are created and routed — its tables, how a mix is
edited, its canvas, its phone form and read-only behaviour — and how the Inputs and Outputs sheets
show and edit routing.
## Requirements
### Requirement: Desk Routing is an event tab

The event SHALL have a Desk Routing tab between Audio Inputs and Audio Outputs. It SHALL show one desk
at a time using the desk selection shared with Inputs and Outputs, with no "No desk" entry. Its bar
SHALL hold the title, Matrix | Flow, the desk selector, search and + Mix (Matrix only). An event with no
desk SHALL show a refusal with Open Rig. The Buses drawer SHALL no longer exist.

#### Scenario: Switching desk

- **WHEN** a planner selects Monitor on Desk Routing
- **THEN** Inputs and Outputs also open on Monitor

#### Scenario: A stored Sheet

- **WHEN** a planner who last left Desk Routing on Sheet opens it at the desk
- **THEN** it opens on Matrix

### Requirement: Eight tables, one at a time

The Matrix SHALL offer eight tables — Mains, Subgroups (Groups on LV1), Monitors, FX, Matrices, DCAs,
Mute groups, Recorder — one at a time, picked from an index row naming each with its pool fill
(X32 · M32's Subgroups, Monitors and FX all show the shared bus count). The choice SHALL be remembered
per viewer and per event on the device. Every table but Recorder SHALL be drawn as the audio Matrix
(patterns.md §4d): the columns SHALL be that type's mixes in slot order and the rows what can feed them,
channels first, then each type of mix that may feed it; rows a type cannot take SHALL be absent; squares
the desk can never route SHALL be hatched and say why. LV1 matrix channel rows not in use SHALL be
hidden lines that the box's "N hidden" shows. Recorder SHALL stay a list of tracks.

#### Scenario: The LV1 Groups triangle

- **WHEN** the Groups table of an LV1 64 is shown
- **THEN** below the channels it lists the groups as rows, and every square on or below the diagonal is hatched

#### Scenario: An X32 Matrices table

- **WHEN** the Matrices table of an M32 is shown
- **THEN** its rows are LR, M/C and the buses, with no channel rows

### Requirement: Routes are edited in the Matrix

A click on a routable square SHALL route it, and a click on a route SHALL unroute it, each saved at once
with Put back undoing it. A box drawn over empty squares SHALL route every routable square inside it.
A box over routes SHALL hold them as a block that the arrows or a drag move along one axis, and that
Delete or Unpatch removes. Any action that changes a route other than those acted on SHALL ask first,
as the audio Matrix does, and a second click on the square that asked SHALL answer it. A route landing
where the same route already is SHALL merge with it without asking. A save that would give an LV1 matrix
more than 12 sources SHALL send nothing and say so. Several mixes SHALL change as one all-or-none save,
refused as stale if the desk's routes changed since they were read.

#### Scenario: Routing a run of channels to a group

- **WHEN** a planner drags a box from ch 1 to ch 8 down the Drums column
- **THEN** ch 1–8 are routed to Drums in one save, and nothing asks

#### Scenario: Moving monitor sends one mix over

- **WHEN** a planner holds the block of ch 1–4 → Mon 1 and presses the right arrow, then Enter
- **THEN** ch 1–4 feed Mon 2 instead of Mon 1, in one save

#### Scenario: A thirteenth source on an LV1 matrix

- **WHEN** an LV1 matrix has 12 sources and a planner clicks a thirteenth
- **THEN** nothing is saved and the line says the matrix takes 12 sources

### Requirement: A mix is edited from its column head

Clicking a column head SHALL open that mix's fields (slot, name, width, tape) above the Matrix, with
Save, Cancel and Delete (not on a main); Save SHALL write only the fields. One mix SHALL be open at a
time. + Mix SHALL ask the type first and take the first legal free slot.

#### Scenario: Renaming a bus

- **WHEN** a planner clicks the Bus 3 head, types Drums and saves
- **THEN** the column reads Drums and its routes are unchanged

### Requirement: The canvas draws one desk's inside

Flow on Desk Routing SHALL draw only the selected desk: columns of channels, groups or buses, mains,
matrices, outputs and the recorder in signal order; LV1 groups by feed-forward depth so edges run left
to right. Mix → mix and mix → output edges SHALL always be drawn; channel edges only for the selection.
Routes SHALL NOT be drawn by dragging; the inspector rail SHALL list a selection's sources and feeds
and open the mix's table in the Matrix. The Audio Inputs and Outputs Flow canvases SHALL keep showing every desk.

#### Scenario: Selecting a channel

- **WHEN** a planner selects Kick on the canvas
- **THEN** every route from Kick is drawn and the other channels' routes are not

### Requirement: Inputs show and edit a channel's routes

The Inputs sheet's Buses column SHALL become Routes: main and group chips, DCA chips, then a count of
the rest ("1 mon · 2 fx"). The row editor SHALL edit, on the channel's own desk, Routes to (mains and
groups), DCAs and Mute groups, and SHALL state monitor and FX membership with a hand-off to Desk
Routing.

#### Scenario: A channel's monitor sends

- **WHEN** Sång Amanda is in 6 monitor mixes and opened on Inputs
- **THEN** the editor says so and offers "Edit in Desk Routing", without a tick per monitor

### Requirement: Outputs show Fed by

The Outputs sheet SHALL show Fed by before Type, and its row editor (desktop and phone) SHALL set it
from the output's desk's mixes, asking the side when a stereo mix feeds a mono output.

#### Scenario: Setting Fed by

- **WHEN** a planner sets FOH's Center output to be fed by Mtx 1
- **THEN** the row shows Mtx 1 under Fed by and the routing canvas draws Mtx 1 → Center

### Requirement: Phone and read-only

On the phone the selected table's mixes SHALL be rows under the desk picker title, with a table picker
and Sheet | Matrix in the bar; tapping a mix SHALL open a bottom sheet of 44 px tick rows. Matrix SHALL
fill the screen as the audio Matrix in a hand does (patterns.md §7i), with the table picker in its top
bar and Leave returning to the list; it SHALL also apply on any screen under 500 px high. Viewers SHALL
see every table, the Matrix and the phone sheets with no + Mix, no Record every preamp, no control that
changes a route, and column heads as labels.

#### Scenario: A viewer on Desk Routing

- **WHEN** a viewer opens Desk Routing
- **THEN** the tables are shown with no control that changes a route

#### Scenario: Routing on a phone

- **WHEN** a planner on a phone opens Matrix on Groups, aims at ch 3 → Drums and presses Patch
- **THEN** ch 3 is routed to Drums
