# legal-documents Specification

## Purpose

The terms of service and the privacy policy: where their text comes from, how a
version is named, and the public page anyone reads them on.

## Requirements

### Requirement: The texts and their versions come from `legal/`

The served texts SHALL be `legal/terms-of-service.md` and `legal/privacy-policy.md`
as committed. Each document's version and effective date SHALL be read from its
own `**Version N · Effective YYYY-MM-DD**` line, so the version a reader is shown
and the version an acceptance stores are the same number. A document's change note
for a version SHALL come from `legal/<document>.changes.md`, under that version's
heading; a version without one has no note. HTML comments in a file SHALL NOT be
served.

#### Scenario: A new version is published

- **WHEN** the terms file says `**Version 2 · Effective 2027-02-01**` and the
  changes file has a `## Version 2` list
- **THEN** the served terms report version 2, effective 2027-02-01, with that list
  as the change note

#### Scenario: The server's copy is stale

- **WHEN** a file under `legal/` differs from the copy the server embeds
- **THEN** the backend test suite fails

### Requirement: A version takes effect on its date

A document's version SHALL be in force from its effective date (UTC). Before that
date the version in force SHALL be the one before it.

#### Scenario: Deployed ahead of its date

- **WHEN** version 2 of the terms is deployed with an effective date tomorrow
- **THEN** an account that accepted version 1 is not stopped today, and is stopped
  from tomorrow

### Requirement: The texts are public

`/terms` and `/privacy` SHALL open without signing in, and the API SHALL serve both
texts to an anonymous request.

#### Scenario: Google's reviewer

- **WHEN** a signed-out browser opens `/privacy`
- **THEN** it shows the privacy policy, with its version and effective date

### Requirement: The reading page

Both documents SHALL share one page outside the app shell, with no sidebar or
bottom bar at any width. It SHALL switch between the two documents, show the
version line under the title, and end each document with a link to the other. Its
right-hand control SHALL be **Sign in** for a signed-out reader and **Back to
PatchPlanner** for a signed-in one; a signed-in reader who has not accepted goes
back to the accept step. On a phone the way back SHALL be a 44 px target. Tables
SHALL stack row by row on a phone. The page's layout values are `design/`'s
reading-page pattern.

#### Scenario: Signed in, from the account page

- **WHEN** a signed-in user opens the terms from `/account` and presses **Back to
  PatchPlanner**
- **THEN** they return to `/account`

#### Scenario: Arrived by a link

- **WHEN** a signed-in user opens `/privacy` directly and presses the back control
- **THEN** they land on the dashboard

### Requirement: The texts are one click from every entrance

Links to both documents SHALL appear under Login's sign-in button, at the foot of
the desk sidebar, at the foot of the phone's More sheet (44 px targets) and in the
start page's footer. The login page SHALL NOT say that signing in accepts the
terms.

#### Scenario: Before signing in

- **WHEN** a visitor opens `/login`
- **THEN** links to the terms and the privacy policy sit under the sign-in button
