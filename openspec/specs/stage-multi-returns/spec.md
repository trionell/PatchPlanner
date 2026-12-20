# stage-multi-returns Specification

## Purpose

A stage multi's returns: the pairs in the loom that run from FOH back to the stage.
This covers how a planner sets the return count and where those returns can be
patched in the audio output plan.

## Requirements

### Requirement: A stage multi carries a return count

Every stage multi SHALL carry a return count, a whole number of zero or more, stored
separately from its channel count. A planner SHALL be able to set it when creating a
stage multi and when editing one. A stage multi created without a return count SHALL
have zero returns. Both directions SHALL share the multi's single connector type.

#### Scenario: A planner sets returns on a new multi

- **WHEN** a planner creates a stage multi with 24 channels and 8 returns
- **THEN** the stage multi is saved with 24 channels and 8 returns

#### Scenario: A multi created without returns has none

- **WHEN** a stage multi is created without a return count
- **THEN** its return count is zero

#### Scenario: A negative return count is rejected

- **WHEN** a request sets a stage multi's return count below zero
- **THEN** the request fails with a validation error and nothing is saved

### Requirement: A catalog item's N/M count fills channels and returns

When a planner picks a catalog item for a stage multi and the item's name or
description contains an `N/M` count, the form SHALL fill channels with N and returns
with M. Catalogs often write the count in the name ("EWI 16/4 30m. Fanout."), so the
form reads both. The planner SHALL be able to change either value afterwards. When
neither has an `N/M` count, the form SHALL leave returns unchanged.

#### Scenario: Picking a 24/8 loom

- **WHEN** a planner picks the catalog item named "Peavey 24/8 30m vinda. Multidon."
- **THEN** the form shows 24 channels and 8 returns

#### Scenario: Picking an item with only a channel count

- **WHEN** a planner picks a catalog item described "12 ch" while returns read 4
- **THEN** channels become 12 and returns stay 4

### Requirement: Returns are the multi's only ports on the output side

On the audio output flow graph, in the output Matrix and in the exported output-flow
PDF, a stage multi SHALL appear if and only if it has at least one return. It SHALL
offer exactly one pass-through per return. The FOH end takes the return's input from
the desk or a stagebox, and the stage end is the onward cable to a device. Wherever a
port is named in text (the inspector, the signal path, the output sheet's chain, the
Matrix), a return SHALL be named `Ret N`, numbered from 1, after the multi's name
(`Drums multi Ret 3`). On the canvas a return's row SHALL keep the plain
number that every pass-through row uses. The multi's send channels SHALL
NOT appear on the output side. An output cable to or from a stage multi SHALL be
rejected when its port does not name one of the multi's returns.

#### Scenario: A 24/8 multi on the output flow

- **WHEN** a stage multi has 24 channels and 8 returns
- **THEN** the output flow graph shows it with 8 ports on each side, rows 1 to 8
- **AND** the output Matrix offers the same 8 returns, named `<multi> Ret 1` to `<multi> Ret 8`

#### Scenario: A multi with no returns is absent from the output side

- **WHEN** a stage multi has zero returns
- **THEN** it appears on neither the output flow graph, the output Matrix nor the
  output-flow PDF
- **AND** it still appears on the input flow graph, the input Matrix, the Rig drawer
  and the output tab's search and palette

#### Scenario: A signal is followed through a return

- **WHEN** a mix is routed into a stagebox jack, cabled into return 3 of a multi, and
  return 3's stage end is cabled to a wedge
- **THEN** the output's signal path reads through `<multi> Ret 3` to the wedge

#### Scenario: A cable beyond the last return is rejected

- **WHEN** a request patches an output cable into port index 8 of a multi with 8
  returns
- **THEN** the request fails with a validation error

### Requirement: Returns cannot be lowered under a patched return

Lowering a stage multi's return count SHALL be refused while an output cable uses a
return at or above the new count. The refusal SHALL name the highest patched return,
and nothing SHALL be saved or deleted. Raising the count, or lowering it above every
patched return, SHALL be saved as usual.

#### Scenario: Lowering past a patched return is refused

- **WHEN** a multi has 8 returns and `Ret 8` is patched
- **AND** a planner sets its returns to 7
- **THEN** the update is refused with a message naming `Ret 8`, and the multi keeps 8
  returns and its cable

#### Scenario: Raising the count is saved

- **WHEN** a multi has 8 returns and `Ret 8` is patched
- **AND** a planner sets its returns to 10
- **THEN** the multi is saved with 10 returns

### Requirement: Returns never appear on the input side

The input flow graph, the input Matrix and the input-flow PDF SHALL show a stage
multi's send channels only, whatever its return count.

#### Scenario: Returns do not add input ports

- **WHEN** a stage multi has 24 channels and 8 returns
- **THEN** the input flow graph shows it with 24 ports on each side

### Requirement: The Rig shows a multi's returns

The Rig drawer's card for a stage multi SHALL show its return count, and the Rig
summary SHALL count its returns as the multi's outputs. An uncatalogued multi with
returns SHALL be described as `<length> m <channels>/<returns> loom`. Duplicating a
stage multi SHALL copy its return count.

#### Scenario: An uncatalogued 24/8 loom in the Rig summary

- **WHEN** an uncatalogued 30 m stage multi has 24 channels and 8 returns
- **THEN** the Rig summary describes it as `30 m 24/8 loom` with 24 inputs and 8
  outputs

#### Scenario: Duplicate keeps returns

- **WHEN** a planner duplicates a stage multi with 8 returns
- **THEN** the copy has 8 returns

### Requirement: Existing output use survives the upgrade

When the return count is introduced, every existing stage multi that was opted into
the output flow graph, or had an output cable to or from it, SHALL receive a return
count equal to its channel count. Its output cables, port numbers and hidden-jack
marks SHALL therefore stay valid. Every other stage multi SHALL receive zero returns.

#### Scenario: An opted-in multi keeps its output ports

- **WHEN** a 12-channel stage multi was opted into the output flow graph before the
  upgrade
- **THEN** after the upgrade it has 12 returns and still appears on the output flow
  graph with 12 ports on each side
