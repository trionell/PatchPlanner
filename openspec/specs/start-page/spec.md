# start-page Specification

## Purpose
The page a signed-out visitor meets at the root address: what it may claim about
PatchPlanner, the examples a visitor can try, and how its motion is controlled.
## Requirements
### Requirement: The page states how to get in as it is

The page SHALL say that anyone can sign up with a Google account and SHALL offer
sign-in. It SHALL NOT describe the service as a beta, as invite only, or as needing
access to be requested. It SHALL call the service free only as a present fact, as the
terms of service do. It SHALL link to the terms and the privacy policy and show a
contact address.

#### Scenario: A signed-out visitor

- **WHEN** a signed-out visitor opens the root address
- **THEN** the page offers sign-in with Google and says it is open to everyone and free right now

#### Scenario: A stale claim

- **WHEN** the page is rendered
- **THEN** it contains none of "beta", "invite only" or "request access"

### Requirement: The page claims only what exists

Every capability the page names SHALL exist in the application. Example names,
quantities and prices SHALL NOT come from a real event, and prices SHALL be marked
as examples.

#### Scenario: Desk files

- **WHEN** the page names the desks a file can be made for
- **THEN** it names X32 and M32 as a scene file and Waves eMotion LV1 as a session file, and no other desk

### Requirement: A visitor can finish a small patch

The page SHALL open with an example patch of six sources in which the vocal has no
input, and SHALL say so. A visitor SHALL be able to plug a source into a stagebox
input by click, by drag and from the keyboard, and to unplug it. An input SHALL hold
one source. The Flow, Sheet and Matrix views SHALL show and edit the same patch, and
the rental lines beside it SHALL follow it.

#### Scenario: The gap is closed

- **WHEN** the visitor picks the vocal and then a free input
- **THEN** the page says every source reaches the desk, and the cable count goes from 5 to 6

#### Scenario: The input is taken

- **WHEN** the visitor plugs the vocal into the input the kick uses
- **THEN** the vocal has that input and the kick has none

#### Scenario: Another view

- **WHEN** the visitor plugs the vocal in Flow and switches to Matrix
- **THEN** the matrix shows the vocal on that input

### Requirement: The other examples respond

The stage plot SHALL switch between top, front and side views of one set of items.
The rental order SHALL recompute every sum and the total for the chosen number of
days, and SHALL mark a line that asks for more than the supplier has.

#### Scenario: One more day

- **WHEN** the visitor raises the number of days
- **THEN** each sum and the total follow the day rate for that length

### Requirement: Motion can be stopped

Continuous motion SHALL stop while its section is off screen, and a visible control
SHALL stop and restart it. Under a reduced-motion preference nothing SHALL move and
the control SHALL be absent. No content SHALL depend on motion to become visible.

#### Scenario: Paused

- **WHEN** the visitor pauses motion and then plugs in a source
- **THEN** the new cable is drawn at once and nothing keeps moving

#### Scenario: Reduced motion

- **WHEN** the visitor's system asks for reduced motion
- **THEN** the page is still, with its lights on, its faders set and its cables drawn

### Requirement: The page works on a phone

At 360 px wide the page SHALL NOT scroll sideways, and its buttons and jacks SHALL
be usable by touch.

#### Scenario: Plugging by touch

- **WHEN** a phone visitor taps the vocal and then a free input
- **THEN** the vocal is plugged in

### Requirement: The page loads nothing from other sites

The page SHALL load its typeface and every other resource from its own origin.

#### Scenario: Content security policy

- **WHEN** the production build serves the page
- **THEN** the browser reports no blocked resource and no request to another host

