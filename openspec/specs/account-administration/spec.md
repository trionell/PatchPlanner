# account-administration Specification

## Purpose
The operator's view of who has an account, and the means to suspend, reactivate
and delete one, without ever seeing what an account holds.
## Requirements
### Requirement: An admin is named on the server

An account SHALL become an admin when it signs in with an email listed in
`PATCHPLANNER_ADMIN_EMAILS` (comma-separated, case-insensitive). The flag SHALL
then be stored with the account and SHALL stay set if the email is later removed
from the variable. No request SHALL make or unmake an admin.

#### Scenario: First admin

- **WHEN** `PATCHPLANNER_ADMIN_EMAILS` names `ops@example.com` and that person
  signs in
- **THEN** their account is an admin, and `GET /auth/me` reports it

#### Scenario: Removed from the variable

- **WHEN** an admin's email is removed from the variable and the server restarts
- **THEN** the account is still an admin

### Requirement: The admin area does not exist for anyone else

Every route under `/api/v1/admin` SHALL answer 404 to a signed-in account that is
not an admin, and 401 to a request with no session. The app SHALL show no Admin
navigation entry and SHALL register no `/admin` page for a non-admin, so the
address falls through to the dashboard.

#### Scenario: A member probes the API

- **WHEN** a non-admin requests `GET /api/v1/admin/users`
- **THEN** the answer is 404

#### Scenario: A member types the address

- **WHEN** a non-admin opens `/admin`
- **THEN** they land on the dashboard and no Admin entry is shown anywhere

### Requirement: Admin responses carry account data only

No admin endpoint SHALL return an event's or inventory's name, or any of its
content. An account's row SHALL carry: email, name, sign-up time, last sign-in,
admin flag, status, owned events, owned inventories, how many of its owned events
are shared and with how many other people, how many other people's events it is a
member of, and its open sessions.

#### Scenario: Opening an account

- **WHEN** an admin opens an account that owns 14 events, 3 of them shared with 5
  other people
- **THEN** the page shows those counts and no event name

### Requirement: The users list

The Users tab SHALL list every account, newest sign-up first, with a search over
email and name. Suspended accounts SHALL be hidden until "Show suspended" is on.
A summary SHALL count accounts, admins and suspended accounts.

#### Scenario: Searching

- **WHEN** the admin types `rig` in the search
- **THEN** only accounts whose email or name contains `rig` are listed

### Requirement: Suspend and reactivate

Suspending an active account SHALL set it suspended and delete all of its sessions
in the same transaction, so its next request is answered 401. Reactivating SHALL
set it active; it signs in again normally. Neither SHALL ask for confirmation,
because each undoes the other.

#### Scenario: Suspending a signed-in user

- **WHEN** the admin suspends an account that has two open sessions
- **THEN** both sessions stop working at once, and the opened row says the
  sessions ended

#### Scenario: Reactivating

- **WHEN** the admin reactivates a suspended account
- **THEN** its owner can sign in again

### Requirement: Delete only a suspended account, and say what goes with it

Delete SHALL be offered only on a suspended account, and the server SHALL refuse
it (409) on an active one. The confirm SHALL state how many events and inventories
the account owns, how many of those events are shared and how many other people
lose them, that the email leaves the sign-up list, and that its audit lines stay
without the email. The confirm button SHALL carry the event count, or read
"Delete account" when nothing is owned.

Deleting SHALL, in one transaction, delete every event the account owns (shared or
not), every inventory it owns, its memberships, sessions and vocabulary, its
sign-up list entry, and the account itself. An inventory still bound to another
account's event SHALL be left ownerless instead of deleted.

#### Scenario: Deleting an account with shared events

- **WHEN** the admin deletes a suspended account that owns 14 events, 3 shared
- **THEN** all 14 events are gone, including for the people they were shared with

#### Scenario: Delete on an active account

- **WHEN** a client sends delete for an active account
- **THEN** the server answers 409 and nothing changes

### Requirement: No admin acts on an admin

The server SHALL refuse (403) suspend, reactivate and delete on any admin account,
the acting admin's own included. An admin's opened row SHALL show no actions, and
one sentence saying admins are named in `PATCHPLANNER_ADMIN_EMAILS` on the server.

#### Scenario: Suspending yourself

- **WHEN** an admin sends suspend for their own account
- **THEN** the server answers 403 and the account stays active

### Requirement: The admin area works on a phone

The admin area SHALL be usable at 375 px: the same three tabs, rows at least 44 px
tall, and an opened account in a sheet.

#### Scenario: Suspending from a phone

- **WHEN** an admin opens an account on a phone
- **THEN** a sheet shows its counts and a full-width Suspend button

