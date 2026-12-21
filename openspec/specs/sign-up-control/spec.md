# sign-up-control Specification

## Purpose
Who may create an account and who may sign in: one closed/open switch, a sign-up
list that an admin edits, and refusals that name the refused account.
## Requirements
### Requirement: The sign-up switch

The server SHALL store one sign-up setting, closed or open, closed by default.
While open, any Google account MAY create an account. While closed, an account
SHALL be created only for an email on the sign-up list or in
`PATCHPLANNER_ADMIN_EMAILS`. Opening sign-up SHALL ask for confirmation, and the
dialog SHALL say that accounts created while open stay when sign-up closes.
Closing SHALL NOT ask.

#### Scenario: Closed, not on the list

- **WHEN** sign-up is closed and `new@example.com`, not on the list and without an
  account, signs in with Google
- **THEN** no account is created and they are returned to the login page with the
  not-on-the-list message

#### Scenario: Open

- **WHEN** sign-up is open and a stranger signs in
- **THEN** an account is created for them

### Requirement: The list gates new accounts only

An existing active account SHALL sign in whether its email is on the list or not,
and whatever the switch says.

#### Scenario: Removed from the list

- **WHEN** an existing account's email is removed from the list
- **THEN** that person still signs in

### Requirement: Only a verified email names an admin or matches the list

An email that Google does not report as verified SHALL NOT make an account admin and
SHALL NOT match the sign-up list. An existing account SHALL still sign in, and open
sign-up SHALL still let such an email create an account.

#### Scenario: Unverified admin email

- **WHEN** a Google account presents an address listed in `PATCHPLANNER_ADMIN_EMAILS`
  that Google has not verified, while sign-up is closed
- **THEN** no account is created

### Requirement: Suspended accounts cannot sign in

A sign-in by a suspended account SHALL create no session and SHALL return the
person to the login page with the suspended message. Its stored profile SHALL NOT
be updated.

#### Scenario: Suspended sign-in

- **WHEN** a suspended account completes Google sign-in
- **THEN** no session is created and the login page reads "x@example.com is
  suspended and cannot sign in. If you think this is a mistake, write to
  info@patchplanner.net."

### Requirement: The sign-up list

The list SHALL hold unique emails, compared case-insensitively. Each entry SHALL
record when it was added and by whom, or "server" for an entry seeded from
`PATCHPLANNER_ALLOWED_EMAILS`. That variable SHALL seed the list once, the first
time the server starts with an empty-and-never-seeded list, and SHALL be ignored
afterwards.

Adding SHALL take several emails at once, separated by commas, spaces or new
lines. Any invalid or already-listed entry SHALL be named and SHALL block the
whole add. Removing an entry SHALL NOT ask.

#### Scenario: Batch add with a duplicate

- **WHEN** the admin adds `a@x.se, b@x.se b@x.se`
- **THEN** nothing is added and `b@x.se` is named as a duplicate

#### Scenario: Seeding

- **WHEN** the server first starts after this change with
  `PATCHPLANNER_ALLOWED_EMAILS=a@x.se,b@x.se`
- **THEN** both are on the list, added by "server", and a later restart with a
  different value changes nothing

### Requirement: Refusals name the refused account

The login page SHALL name the refused email in both refusals:

- not on the list: "Sign-up is closed, and x@example.com is not on the list. If
  you meant to use another Google account, sign in with that one."
- suspended: the sentence in *Suspended accounts cannot sign in*.

After a refusal the sign-in button SHALL read "Sign in with another Google
account" and SHALL ask Google to show its account chooser.

When the sign-in carried an invite link, a not-on-the-list refusal SHALL land on
that link's page instead of `/login`, so the link is not lost, and the page SHALL
show the sign-up-closed state. A link SHALL NOT let a new account in while
sign-up is closed.

A carried link locked to an email SHALL refuse to create an account for any other
email, whatever the switch says, and SHALL land on the link's page with the
wrong-account state. No account SHALL be created and the refusal SHALL be
recorded as a not-on-the-list refusal.

#### Scenario: Picking another account

- **WHEN** a refused person presses "Sign in with another Google account"
- **THEN** Google shows its account chooser instead of reusing the refused account

#### Scenario: Closed sign-up with a link

- **WHEN** sign-up is closed and a person with no account signs in from a live
  invite link
- **THEN** no account is created and they land on the link's page, which says
  sign-up is closed and that the link still works when it opens

#### Scenario: A locked link and another email

- **WHEN** sign-up is open and a person with no account, whose email differs from
  the link's lock, signs in from that link
- **THEN** no account is created and the link's page shows the wrong-account
  refusal

