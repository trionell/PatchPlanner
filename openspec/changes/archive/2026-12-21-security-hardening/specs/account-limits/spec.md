## Purpose

How much one account may own, so that open sign-up cannot fill the server's disk
from a single account, and how the app tells a user they have reached a limit.

## ADDED Requirements

### Requirement: An account owns at most 500 events

The system SHALL refuse to create an event for a user who already owns 500. The
refusal is 403, with an error that names the limit. Events the user is a
contributor or viewer on SHALL NOT count.

#### Scenario: Creating the 501st event

- **WHEN** a user who owns 500 events creates another
- **THEN** the server answers 403 with "You can own at most 500 events."
- **AND** no event is created
- **AND** the create form shows that message through its existing error display

#### Scenario: Shared events do not count

- **WHEN** a user who owns 10 events and is a member of 600 others creates an
  event
- **THEN** it is created

### Requirement: An account owns at most 25 inventories

The system SHALL refuse to create or duplicate an inventory for a user who
already owns 25. The refusal is 403, with an error that names the limit.

#### Scenario: Duplicating at the limit

- **WHEN** a user who owns 25 inventories duplicates one
- **THEN** the server answers 403 with "You can own at most 25 inventories."
- **AND** no inventory is created

#### Scenario: Below the limit

- **WHEN** a user who owns 24 inventories creates one
- **THEN** it is created
