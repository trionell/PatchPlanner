## MODIFIED Requirements

### Requirement: Nobody uses the app without having accepted the versions in force

An account SHALL need acceptance when it has no acceptance, or its latest
acceptance names a terms or privacy version older than the one in force. Accounts
that existed before this change have none. While an account needs acceptance:

- every app route SHALL show the accept step in place of the page;
- the API SHALL answer 403 with code `terms_not_accepted` to every request except
  reading the current user, sign-out, the legal texts, accepting, declining, the
  account summary, the export, deleting the account and reading an invite link.

Joining by an invite link SHALL be refused until the account has accepted.

The check SHALL apply on every request, so a version that takes effect during a
session stops that session's next request.

#### Scenario: First sign-in

- **WHEN** a new account completes Google sign-in
- **THEN** it sees the accept step, and `GET /events` answers 403
  `terms_not_accepted`

#### Scenario: A version change mid-session

- **WHEN** a new terms version takes effect while a user has the app open
- **THEN** their next API call is refused and the page shows the accept step

#### Scenario: Joining before accepting

- **WHEN** an account that needs acceptance sends a join for a live link
- **THEN** the server answers 403 `terms_not_accepted` and the link is not used

### Requirement: One answer accepts both documents

The step SHALL name the signed-in email, list both documents with their version and
a link to read each, and offer **Decline and sign out** and **Accept and continue**,
with no checkbox. Accepting SHALL store one record of the terms version, the
privacy version and the time, and SHALL keep every earlier record. Accepting SHALL
write no audit row.

When the step is shown on an invite link's page for a live link the account may
use, it SHALL add the line "Then you join <event> as a <role>." and the primary
SHALL read **Accept and join**; accepting SHALL then join and open the event.
Declining SHALL leave the link unused.

#### Scenario: Accepting

- **WHEN** a user presses **Accept and continue**
- **THEN** the app opens on the address they asked for, and their account holds a
  record of both versions and the time

#### Scenario: Accepting from a link

- **WHEN** a new account that signed in from a live viewer link presses **Accept
  and join**
- **THEN** both versions are recorded, the account is a viewer on the event, and
  the event's Overview opens

#### Scenario: Accepting a version that is no longer current

- **WHEN** an accept request names a version other than the one currently served
  (a page left open across a deploy)
- **THEN** the server refuses it with 409 and stores nothing

#### Scenario: Accepting a version ahead of its date

- **WHEN** a new account accepts a version that is served but not yet in force
- **THEN** the acceptance is stored, since that is the text it was shown
