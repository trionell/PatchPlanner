# event-membership Specification

## Purpose
Who is on an event and how that changes without a link: adding people you already
work with, leaving an event, and handing an event to another member.
## Requirements
### Requirement: The people list holds only people you already work with

`GET /users` SHALL return only accounts that share at least one event with the
caller — an event either of them owns or is a member of, in any role — and SHALL
NOT return the caller. It SHALL return name, email and picture only. Nobody else's
name or email SHALL reach the page.

#### Scenario: A stranger

- **WHEN** account A shares no event with account B and requests `GET /users`
- **THEN** B is not in the response

#### Scenario: Shared as a viewer

- **WHEN** B is a viewer on an event A owns
- **THEN** each appears in the other's `GET /users`

### Requirement: The drawer adds a co-member at once

In "Who has access", owner and contributors SHALL see **+ Add** in the *People*
heading and **+ Link** in the *Invite links* heading. Each SHALL open its form at
the head of its list, and only one form SHALL be open at a time. The *Add* form
SHALL offer a person (from `GET /users`, minus current members) and a role, and
**Add** SHALL make them a member at once. When nobody is left to offer, it SHALL
read "Everyone you share another event with is already on this one. To bring in
someone new, make a link." with **Make a link**, which opens the link form.

A viewer SHALL see neither control.

The server SHALL refuse with 400 a direct add of anyone the caller shares no
event with, and SHALL answer an unknown account the same way, so a guessed id
cannot put a stranger on an event and read their name and email off the list.

#### Scenario: A guessed id

- **WHEN** a contributor sends a direct add for an account they share no event
  with
- **THEN** the server answers 400 and nobody is added

#### Scenario: Nobody left

- **WHEN** every co-member is already on the event and a contributor presses **+
  Add**
- **THEN** the form says so and **Make a link** opens the link form

### Requirement: A member can leave

A contributor or viewer SHALL see **Leave this event…** at the foot of the
drawer, and the owner SHALL NOT. It SHALL ask, in the application's confirm:
title "Leave this event", body "You lose access to <event> at once. Nothing you
changed in it is undone. To come back, you need a new link from someone who is
still on it.", act **Leave event** in the destructive style. On confirm the
membership SHALL end, the drawer SHALL close and the app SHALL go to Events. The
server SHALL let a viewer leave, and SHALL refuse the owner with 400.

#### Scenario: A viewer leaves

- **WHEN** a viewer confirms **Leave event**
- **THEN** they land on Events, the event is not listed, and opening its address
  answers not found

#### Scenario: The owner tries

- **WHEN** the owner sends the leave request
- **THEN** the server answers 400 and the owner stays owner

### Requirement: The owner hands the event to a member

The owner SHALL see a third choice, **Owner…**, in each other member's role list.
Choosing it SHALL open a dialog, title "Hand the event to <name>", primary **Make
<first name> the owner** (amber, not destructive), which says:

- <name> becomes the owner of <event>; you stay on it as a contributor;
- only the owner can hand the event on, so only <first name> can give it back;
- if <first name> deletes their account, the event is deleted with it;
- <first name> gets their own copy of your catalog, <catalog name>, and the event
  moves onto it; you keep yours; from then on the two are separate: an edit to one
  does not reach the other.

Cancel SHALL put the role list back. On confirm, in one transaction:

- the member SHALL become the owner and the old owner a contributor;
- when the event uses a catalog, a copy of it — its categories, items, fixture
  modes, rate card and pricing terms, with the same name — SHALL be made, owned by
  the new owner, and every reference the event holds to the old catalog's items
  SHALL point at the copy's matching item; the old catalog SHALL be unchanged;
- the new owner's limits on owned events and owned inventories SHALL apply, and a
  refusal SHALL show inline in the dialog and change nothing.

Only the owner SHALL be able to transfer, and only to a current member.

#### Scenario: Handover

- **WHEN** the owner makes contributor Jonas the owner of an event on catalog
  "Maja's gear"
- **THEN** Jonas is owner, the old owner is a contributor, the event uses a new
  "Maja's gear" owned by Jonas, and its rental lines, devices and patch rows name
  that copy's items

#### Scenario: The old owner deletes their account

- **WHEN** after a handover the old owner deletes their account
- **THEN** the event, its catalog and every row that names a catalog item remain

#### Scenario: At the limit

- **WHEN** the new owner already owns 25 inventories
- **THEN** the dialog shows the server's refusal and nothing changes

#### Scenario: A contributor tries

- **WHEN** a contributor sends a transfer request
- **THEN** the server answers 403

### Requirement: Only the owner deletes an event

The server SHALL refuse a delete of an event by anyone but its owner with 403, and
the event SHALL remain. With the handover, it is the one write a contributor does
not have.

The owner SHALL see **Delete this event…** at the foot of *Event details*, below
Save under a rule; nobody else SHALL see it. It SHALL ask in the application's
confirm, title "Delete event", act **Delete event** in the destructive style. The
body SHALL say that the event goes with everything in it, how many other people
lose it (left out when there are none), that it cannot be undone, and that the
owner's catalog stays. On success the app SHALL go to Events; a failure SHALL show
in the confirm and leave the event as it was.

#### Scenario: Deleting a shared event

- **WHEN** the owner of an event with 3 other people opens the confirm
- **THEN** it reads "The 3 other people on it lose it too." and names the catalog
  that stays

#### Scenario: A contributor opens Event details

- **WHEN** a contributor opens *Event details*
- **THEN** it ends at Save

#### Scenario: A contributor tries to delete

- **WHEN** a contributor sends a delete request for the event
- **THEN** the server answers 403 and the event is unchanged

#### Scenario: The owner deletes

- **WHEN** the owner sends the same request
- **THEN** the event is deleted

### Requirement: A duplicated catalog prices as its original

Duplicating an inventory SHALL copy its pricing terms (charged days and VAT) and
its rate card along with its items and their prices.

#### Scenario: Duplicate with a rate card

- **WHEN** an owner duplicates a catalog that has a rate card and 12% VAT
- **THEN** the duplicate has the same rate card and 12% VAT

### Requirement: An unused catalog can be deleted with its contents

Deleting an inventory no event uses SHALL delete it with its items, categories,
fixture modes and rate card, in one transaction, and SHALL touch no other
inventory. One an event uses SHALL still be refused with 409.

#### Scenario: Deleting a duplicate

- **WHEN** an owner deletes a duplicate that no event uses
- **THEN** it is gone and the original keeps every item

