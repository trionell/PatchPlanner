## Context

Sign-in today (`api/auth.go` callback): exchange the code, check the email against
`AuthConfig.AllowedEmails` (from the env var), upsert the user, rotate the session,
run the legacy claims. The allowlist check runs before any write so a refusal
leaves no trace. There is no role, no status and no record of sign-ins.

The approved mockup is `mockup.html` in this directory
(https://claude.ai/artifact/1h6EUxCuXxr3DMzxg7DNnq). Its decision list, and the
user's answers to its five questions (2026-12-21), are the requirements:

1. No admin acts on any admin, self included. Revoking admin is out of scope.
2. The list gates new accounts only.
3. Refused sign-ins are logged, the stranger's email included.
4. The contact address in the suspended message is a constant in the code.
5. Delete only after suspend.

## Goals / Non-Goals

**Goals:** the decisions above, with every `/admin` route checked server-side and
answering account data only.

**Non-goals:** see the proposal.

## Decisions

### Schema (migration 064)

```
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active','suspended'));

CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO app_settings VALUES ('signup', 'closed');

CREATE TABLE signup_emails (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL  -- NULL = server
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actor_user_id INTEGER,      -- no FK: survives the delete
  actor_email TEXT,           -- NULL once the account is deleted
  kind TEXT NOT NULL,
  subject_user_id INTEGER,
  subject_email TEXT,
  ip TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_audit_log_at ON audit_log(at);
```

The seeded flag is `app_settings('signup_seeded','1')`, written in the same
transaction as the seed. *Alternative considered:* seed in the migration. The
migration cannot read the environment, so seeding happens in `main.go` after
`db.Open`.

`audit_log` holds the email beside the id so a refused stranger, who has no id,
is recorded the same way as an account, and so deleting the account can blank
the email without losing the row.

### The sign-in gate

In the callback, after the exchange and before any write:

1. Look the account up by `google_sub`.
   An email Google does not report as verified (`verified_email`) is treated as
   neither an admin email nor on the list (review finding, 2026-12-21).
2. Exists and suspended → log *refused_suspended*, redirect `error=suspended`.
3. Does not exist → allowed when sign-up is open, the email is in
   `PATCHPLANNER_ADMIN_EMAILS`, or it is on the list. Otherwise log
   *refused_not_listed*, redirect `error=not_allowed`.
4. Upsert; if the email is in `PATCHPLANNER_ADMIN_EMAILS`, set `is_admin = 1`
   (never cleared). Log *signed_up* or *signed_in*.
5. Purge expired sessions and audit rows over twelve months old.

An existing account whose email changed on Google's side is still looked up by
`google_sub`, so it is not mistaken for a new one.

`GetSessionUser` also requires `status = 'active'`, so a session that somehow
outlives a suspension still answers 401.

**Deviation from the mockup, decision 18.** The mockup has a suspended user who
is mid-session land on `/login?error=suspended`. Suspension deletes the sessions,
so the server no longer knows whose request it is and answers a plain 401; the
person lands on `/login` and sees the suspended message the moment they try to
sign in. Keeping the session to say "suspended" would mean keeping a suspended
account's session alive, which is what suspension is for ending.

### Admin endpoints

All under `/api/v1/admin`, inside the authenticated group, behind a
`RequireAdmin` middleware that answers 404 for a non-admin.

| Method | Path | |
|---|---|---|
| GET | `/admin/users` | every account with its counts |
| POST | `/admin/users/{id}/suspend` | 403 on an admin, 409 if already suspended |
| POST | `/admin/users/{id}/reactivate` | 403 on an admin, 409 if active |
| DELETE | `/admin/users/{id}` | 403 on an admin, 409 if active |
| GET | `/admin/signup` | `{ mode, emails: [{email, addedAt, addedBy}] }` |
| PUT | `/admin/signup/mode` | `{ mode: "open" \| "closed" }` |
| POST | `/admin/signup/emails` | `{ emails: [...] }`, all-or-none, 422 names the bad ones |
| DELETE | `/admin/signup/emails/{email}` | |
| GET | `/admin/audit?kind=all\|admin\|signin&email=` | newest 500 |

The user list is small enough (hundreds at most before anything else breaks) to
return whole and filter in the client; the detail counts come in the same rows,
from grouped subqueries, so opening a row needs no second request.

`GET /auth/me` gains `isAdmin`. `domain.User` gains `IsAdmin` and `Status`.

### Deleting an account

One transaction, in this order, because `events.owner_user_id`,
`inventories.owner_user_id` and `event_memberships.invited_by_user_id` carry no
`ON DELETE` action:

1. Delete the account's owned events (their children cascade). Then delete the
   owned inventories' items and categories, which reference their inventory with
   no `ON DELETE` action (review finding: an account with a non-empty catalog
   could not be deleted).
2. Set `owner_user_id = NULL` on owned inventories still bound to any event; the
   existing sign-in claim adopts such an inventory for its event's owner. Events
   bind only to their owner's inventory, so this is the legacy case only.
3. Delete the remaining owned inventories.
4. Null `invited_by_user_id` where it names the account.
5. Delete its `signup_emails` row (by email), and null `added_by_user_id` is
   handled by the FK.
6. Blank `actor_email` / `subject_email` on its audit rows.
7. Delete the user (sessions, memberships and vocabulary cascade).
8. Log *deleted_account* with subject id and no subject email.

### Frontend

- `pages/Admin.tsx`: `ui/Tabs` over three `PatchPanel`s on the desk, `MobilePanel`
  with `CondensedListRow` and a `Sheet` on the phone, per the mockup.
- `Layout.tsx`: the Admin nav item, last, shield icon, only when `isAdmin`.
  `MobileNav.tsx`: a More-sheet row above My Defaults. `App.tsx`: the `/admin`
  route only when `isAdmin`.
- `Login.tsx`: the two refusal sentences with the email, and
  `?prompt=select_account` on the sign-in link after a refusal; the login handler
  passes `prompt=select_account` to Google when asked.
- `CONTACT_EMAIL = 'info@patchplanner.net'` in `Login.tsx`.

### design/

The three edits the mockup named, written in the same commit as the code:
patterns.md §6 and components.md §5 (the Admin entry), patterns.md §2 (an opened
row may hold facts and actions with no field), patterns.md §5 (a refusal names
the refused account).

## Risks / Trade-offs

- **No admin at first start** if `PATCHPLANNER_ADMIN_EMAILS` is unset. The
  operator sets it on deploy; until then the app behaves as before for everyone
  on the seeded list.
- **Refused strangers' emails are stored** for twelve months. The privacy draft's
  "Security records: sign-ins and administrator actions" arguably covers attempts;
  wording is Slice 61's to settle.
- **The pre-existing `ui/Tabs` phone height** (≈29 px) is copied, as Inventories
  ships it. Not fixed here.
