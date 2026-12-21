## Why

Who may sign in is `PATCHPLANNER_ALLOWED_EMAILS`, read once at startup. Changing it
means editing the server's environment and restarting. Nobody can see who has an
account, nobody can shut an account out, and nothing records who signed in. Slice
63 opens sign-up to anyone, and before that the operator needs a role, a console
and a record.

## What Changes

- **Admin role**: `users.is_admin`, set from `PATCHPLANNER_ADMIN_EMAILS` when a
  listed email signs in. After that it lives in the DB. The console cannot make or
  unmake an admin.
- **Account status**: `users.status`, active or suspended. Suspending ends every
  session of the account at once. A suspended account cannot sign in.
- **Sign-up switch** in the DB: closed or open. While closed, the sign-up list
  decides who may *create* an account. **BREAKING (behaviour):** an existing
  account keeps signing in whether its email is on the list or not; suspension is
  the tool for keeping someone out. Admin emails always pass.
- **The sign-up list moves into the DB.** `PATCHPLANNER_ALLOWED_EMAILS` seeds it
  once, on the first start after this ships, and is ignored from then on.
- **`/admin`**, three tabs:
  - *Users*: every account with email, name, sign-up date, last sign-in, owned
    events and inventories, status. Opening one shows more counts and the
    actions: suspend, reactivate and, only on a suspended account, delete.
  - *Sign-up*: the switch and the list (add several emails at once, remove one).
  - *Audit log*: sign-ins, refusals and admin actions, with time, who, what,
    account and IP, filtered by kind and by email.
- **Deleting an account** deletes every event it owns, shared ones included, and
  every inventory it owns (Slice 61's rule, ruled 2026-12-21). The confirm states
  the counts. Its audit rows stay, without the email.
- **No admin acts on an admin**, the admin's own account included.
- **The login page names the refused email** for a suspended account and for one
  not on the list, and offers to sign in with another Google account.
- Nothing under `/admin` or `/api/v1/admin` exists for anyone else: no nav item,
  no route, and the API answers 404.

## Capabilities

### New Capabilities

- `account-administration`: the admin role, account status, the users list, and
  suspend, reactivate and delete.
- `sign-up-control`: the closed/open switch, the sign-up list, and what a sign-in
  is refused for and how the refusal reads.
- `audit-log`: what is recorded, for how long, and what an admin can read of it.

### Modified Capabilities

None. `session-lifetime` is unchanged: suspension deletes sessions, which that
spec already treats as ending them.

## Non-goals

- Making or unmaking an admin in the console. Revoking an admin is a manual DB
  edit for now (user's ruling 2026-12-21).
- Any view of an account's event or inventory names or content, impersonation,
  or an admin granting itself access to an event.
- A waitlist, an approval queue, or email of any kind.
- Exporting an account's data before deleting it (Slice 61).
- Column sorting, bulk actions on accounts, or exporting the log.

## Constitution Check

- **I, Domain-First**: three new tables (`app_settings`, `signup_emails`,
  `audit_log`) and two columns on `users`, all by migration.
- **II, Extensibility**: not touched.
- **III, Monorepo**: one handler package, one page; same binary.
- **IV, Rental**: not touched.
- **V, Pragmatic Simplicity**: no new dependency. Audit purging happens at
  sign-in, as session purging does, with no scheduler.

## Impact

- Backend: migration 064; `db/users.go`, `db/sessions.go`, new `db/admin.go` and
  `db/audit.go`; `api/auth.go` (the sign-in gate); new `api/admin.go`;
  `cmd/main.go` (env vars).
- Frontend: new `pages/Admin.tsx` and `api/admin.ts`; `Layout.tsx`,
  `MobileNav.tsx`, `App.tsx`, `Login.tsx`.
- `design/`: patterns.md §2, §5, §6 and components.md §5 MobileNav, per the
  approved mockup.
- Deploy: `PATCHPLANNER_ADMIN_EMAILS` must be set before the first start, or no one
  is admin.
