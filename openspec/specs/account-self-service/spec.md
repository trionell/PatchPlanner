# account-self-service Specification

## Purpose

One page where a person sees their account, takes a copy of their data, and deletes
their account and everything it owns.

## Requirements

### Requirement: The account page

`/account` SHALL show, in order: the account (name, email, picture, sign-up date,
"Signs in with Google", read-only); the terms and privacy versions accepted, with
dates and links; **Download my data**; and the delete card, which counts the owned
events, how many are shared and with how many people, the owned inventories and the
events the account is a member of. On desk the header's name and avatar SHALL link
to it; on a phone it SHALL be the first row of More. It SHALL NOT be a sidebar
item.

#### Scenario: Reaching it on a phone

- **WHEN** a phone user opens More
- **THEN** Account is its first row and opens `/account`

### Requirement: Export is one ZIP of JSON

**Download my data** SHALL download `patchplanner-export-<YYYY-MM-DD>.zip`,
containing:

- `README.txt`, whose first line says it is a copy that cannot be imported;
- `account.json`: the profile with the account's defaults and vocabulary, every
  acceptance, and every membership in someone else's event as event name, owner
  and role;
- `sign-ins.json`: the account's own sign-in records with time and IP;
- `events/<id>-<slug>.json` for every owned event, in full, with its members' names,
  emails and roles;
- `inventories/<id>-<slug>.json` for every owned inventory, in full.

It SHALL contain nothing of an event the account does not own beyond the
membership line, and no admin action on the account. A table added to an event or
inventory later SHALL be exported without changing the export. It SHALL share the
export rate limit. An export that fails SHALL answer as an error, never as a
complete or partial download. While it builds the button reads **Preparing…** and is disabled.

#### Scenario: A member of someone else's event

- **WHEN** a contributor on another owner's event exports
- **THEN** `account.json` names that event, its owner and the role, and no file
  holds its content

### Requirement: Deleting your own account

**Delete account…** SHALL open a ConfirmDialog titled "Delete your account?" that:

- states what goes: "This deletes your account and everything it owns: N events
  and M inventories.";
- lists every owned event that has members, with its date and every member by name,
  or by email when there is none;
- counts the unshared events without naming them;
- says "They are not told. If they need anything from these events, tell them
  first.";
- says events the account is a member of stay, with its changes in them;
- offers **Download your data first** inside the text, without closing the dialog;
- answers with **Delete account and N events**.

Confirming SHALL delete the account and every event and inventory it owns, by the
same rule as an admin's delete, end every session, and land on `/login` with a
neutral note naming the counts. There SHALL be no typed confirmation.

#### Scenario: Three shared events

- **WHEN** a user owning 14 events, 3 of them shared with 7 people, opens the
  confirm
- **THEN** it lists those 3 events and all 7 people, and counts the other 11

#### Scenario: Confirmed

- **WHEN** the user confirms
- **THEN** their account, events and inventories are gone, every session of
  theirs is refused, and `/login` says what was deleted

### Requirement: An admin cannot delete their own account

An admin's account page SHALL have no Delete button, and SHALL say that admin is
revoked in the database and the email removed from `PATCHPLANNER_ADMIN_EMAILS`
first. The server SHALL refuse an admin's self-delete with 403. Export SHALL work
as for anyone.

#### Scenario: An admin calls the API

- **WHEN** an admin sends the delete request directly
- **THEN** it answers 403 and nothing is deleted
