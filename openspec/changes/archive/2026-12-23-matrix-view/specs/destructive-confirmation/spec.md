## MODIFIED Requirements

### Requirement: A destructive act is confirmed by the application, not the browser

Every act that removes planned work — an element, a device, a channel, a plot, a catalog
item, a category, a piece of owned gear — SHALL be confirmed by the application's own
confirmation surface. The system SHALL NOT use a browser-native modal (`window.confirm`,
`window.prompt`, `window.alert`) for this.

A bulk act that relocates planned work between containers is confirmed the same way,
because its scale is what the user is being asked about.

Removing cables or routes in the matrix SHALL follow the matrix's own rule instead: it asks when anything
beyond the cables acted on changes, and otherwise saves and offers Put back, which restores them.

#### Scenario: Deleting a stagebox

- **WHEN** the user activates the delete control on a stagebox
- **THEN** an in-application confirmation appears, styled as the rest of the application
- **AND** no browser-native dialog appears at any point
- **AND** the stagebox is not deleted until the user answers affirmatively

#### Scenario: Dismissing without confirming

- **WHEN** a confirmation is open and the user presses `Escape`, activates the scrim, the
  close control, or the cancel control
- **THEN** the confirmation closes and **nothing is destroyed**
- **AND** the surface that raised it is still open and unchanged

#### Scenario: A reversible act is not confirmed

- **WHEN** an act can be undone by the same control that performed it — detaching
  something that the same row's picker can re-attach
- **THEN** no confirmation is raised, because a confirmation on a reversible act teaches
  users to dismiss confirmations

#### Scenario: Unpatching a lone route in the matrix

- **WHEN** a planner clicks a patched route whose removal changes nothing else
- **THEN** it is removed without a question and Put back is offered
