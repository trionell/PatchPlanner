## MODIFIED Requirements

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
