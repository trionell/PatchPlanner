# audit-log Specification

## Purpose
A record of sign-ins, refused sign-ins and admin actions, kept twelve months, that
an admin reads to answer "who did what, when, from where".
## Requirements
### Requirement: What is recorded

The server SHALL record one row for each of these, with time, actor, kind, subject
account where there is one, and client IP:

- signed in, signed up (a sign-in that created the account);
- refused: suspended; refused: not on the list (actor is the refused email, even
  with no account);
- suspended, reactivated, deleted account;
- deleted own account (actor and subject are the account, including a new account
  deleted by declining the terms);
- opened sign-up, closed sign-up;
- added to list, removed from list (subject is the email); seeded the list.

Accepting the terms and exporting data SHALL NOT be recorded.

The client IP SHALL be the one the rate limiter uses.

#### Scenario: A refused stranger

- **WHEN** sign-up is closed and `new@example.com` is refused
- **THEN** the log holds a "Refused: not on the list" row naming that email and
  its IP

#### Scenario: A suspension

- **WHEN** an admin suspends an account
- **THEN** the log holds a "Suspended" row with the admin as actor and the account
  as subject

#### Scenario: A person deletes their own account

- **WHEN** account #3 deletes itself
- **THEN** the log holds a "Deleted own account" row whose actor and subject both
  read "deleted account #3"

### Requirement: Deleted accounts lose their email in the log

When an account is deleted, every row naming it as actor or subject SHALL keep its
account number and drop the email, and SHALL read "deleted account #N".

#### Scenario: After a delete

- **WHEN** account 42 is deleted
- **THEN** its sign-in rows read "deleted account #42" and contain no email

### Requirement: Twelve months

Rows older than twelve months SHALL be removed. Removal SHALL happen at sign-in,
as expired sessions are.

#### Scenario: An old row

- **WHEN** a row is 13 months old and anyone signs in
- **THEN** the row is gone

### Requirement: Reading the log

The Audit log tab SHALL list rows newest first under day headings, with columns
Time, Who, What, Account, IP. It SHALL filter by kind (all, admin actions,
sign-ins) and by an email, which clicking any email in the log fills in. An admin
action row SHALL read in primary ink at medium weight and name its subject; a
sign-in row SHALL read in secondary ink with "—" for account. The opened account
in Users SHALL offer "See in audit log", which opens the tab filtered to that
email. The log SHALL load at most 500 rows per request, newest first.

#### Scenario: Filtering by account

- **WHEN** the admin presses "See in audit log" on an account
- **THEN** the Audit log tab opens filtered to that account's email

