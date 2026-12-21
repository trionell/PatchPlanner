## 1. Schema and data access

- [x] 1.1 Migration 064 (up and down): `users.is_admin`, `users.status`, `app_settings`, `signup_emails`, `audit_log`
- [x] 1.2 `domain.User` gains `IsAdmin`, `Status`; `scanUser` and both column lists read them; `GetSessionUser` requires active
- [x] 1.3 `db/admin.go`: sign-up mode get/set, list/add/remove emails, seed once, `IsOnSignupList`, `GetUserByGoogleSub` (exported), `SetAdmin`, `SetUserStatus` (suspend deletes sessions in the same tx), `ListAdminUsers` with counts, `DeleteAccount` per design
- [x] 1.4 `db/audit.go`: `InsertAudit`, `ListAudit(kind, email, limit)`, `PurgeAuditOlderThan`
- [x] 1.5 DB tests: suspend ends sessions; delete removes owned events (shared too) and inventories, blanks audit emails, nulls invited_by; seed runs once; batch add is all-or-none

## 2. Sign-in gate

- [x] 2.1 `AuthConfig`: replace `AllowedEmails` with `AdminEmails`; `main.go` reads `PATCHPLANNER_ADMIN_EMAILS` and seeds the list from `PATCHPLANNER_ALLOWED_EMAILS`
- [x] 2.2 Callback: suspended → refuse; new account gated by mode/list/admin emails; existing accounts pass; set admin flag; audit each outcome; purge old audit rows
- [x] 2.3 Login handler passes `prompt=select_account` when the request asks for it
- [x] 2.4 Auth tests: every branch above, including an existing account off the list

## 3. Admin API

- [x] 3.1 `RequireAdmin` middleware (404 for non-admins)
- [x] 3.2 `api/admin.go`: the nine routes in design.md, each audited
- [x] 3.3 API tests: 404 for a member, 401 without a session, 403 on an admin (self included), 409 on delete of an active account, 422 naming bad emails, no event/inventory names in any response

## 4. Frontend

- [x] 4.1 `api/admin.ts` and `isAdmin` on the current user type
- [x] 4.2 `pages/Admin.tsx`: Users, Sign-up, Audit log tabs, desk and phone, per the mockup
- [x] 4.3 `Layout.tsx`, `MobileNav.tsx`, `App.tsx`: Admin entry and route only for admins
- [x] 4.4 `Login.tsx`: refusal sentences with the email, another-account button
- [x] 4.5 Vitest: nav hidden for a member and shown for an admin; refusal text; confirm counts; admin rows have no actions

## 5. Design and close-out

- [x] 5.1 `design/`: patterns.md §2, §5, §6 and components.md §5 per design.md
- [x] 5.2 Gates, plus golangci-lint
- [x] 5.3 Reviewer pass; fix findings
- [x] 5.4 ROADMAP.md: Slice 60 status and outcome
