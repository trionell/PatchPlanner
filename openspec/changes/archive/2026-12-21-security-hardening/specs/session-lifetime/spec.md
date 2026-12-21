## Purpose

How long a sign-in lasts: an absolute lifetime, an idle lifetime after which an
unused session stops working, and rotation so that each sign-in starts a fresh
session instead of keeping an old one alive beside it.

## ADDED Requirements

### Requirement: A session ends when it is too old or unused too long

A session SHALL stop authenticating at whichever comes first:

- its absolute expiry: `PATCHPLANNER_SESSION_TTL` after creation, 720 h by
  default;
- its idle expiry: `PATCHPLANNER_SESSION_IDLE` after it last authenticated a
  request, 336 h (14 days) by default.

A request on an ended session SHALL be answered 401, as an unknown session is
today. The time a session was last used SHALL be recorded no more often than
once an hour per session, so that ordinary use adds almost no database writes.

#### Scenario: Back after a long break

- **WHEN** a user signed in 20 days ago and has not used the app for 15 days
- **THEN** their next request is answered 401 and the app returns them to the
  sign-in page

#### Scenario: Regular use keeps a session alive until its absolute expiry

- **WHEN** a user uses the app every few days
- **THEN** their session keeps working until 720 h after they signed in

#### Scenario: Sessions from before this change

- **WHEN** the migration runs over existing sessions
- **THEN** each one counts as last used at the moment of migration, so nobody is
  signed out by the deploy

### Requirement: Signing in replaces the browser's previous session

When a sign-in completes in a browser that still holds a session cookie, the
system SHALL delete that earlier session before issuing the new one. Each
completed sign-in SHALL also delete every session, of any user, that has passed
its absolute expiry.

#### Scenario: Signing in again

- **WHEN** a signed-in user goes through Google sign-in again in the same browser
- **THEN** the old session token no longer authenticates
- **AND** the new one does

#### Scenario: Expired rows are purged

- **WHEN** any user completes a sign-in
- **THEN** no session past its absolute expiry remains in the database
