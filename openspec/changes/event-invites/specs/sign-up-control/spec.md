## MODIFIED Requirements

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
