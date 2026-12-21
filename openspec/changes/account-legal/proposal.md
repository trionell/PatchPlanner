## Why

Slice 63 opens sign-up to anyone, and Google will not move the OAuth client to
Production without a privacy policy URL. The terms and the privacy policy exist only
as drafts in `legal/`. Nobody has agreed to them, and nothing in the app lets a
person take their data or delete their account, both of which the policy promises.

## What Changes

- **`/terms` and `/privacy`**: one reading page outside the app shell, readable
  without signing in, rendering `legal/terms-of-service.md` and
  `legal/privacy-policy.md`. Linked under Login's button, at the foot of the desk
  sidebar, at the foot of the phone's More sheet and in the start page's footer.
- **Versioned texts.** Each file's own `**Version N · Effective YYYY-MM-DD**` line
  is the version. A version's change note lives beside it in
  `legal/<document>.changes.md`. The server embeds a mirror of `legal/`, kept in
  line by `make sync-legal` and a test that fails while the two differ.
- **Accept step.** A signed-in account that has not accepted the version in force
  of either document sees the accept step in place of every app route, and the API
  answers 403 `terms_not_accepted` to everything except the step's own calls,
  `/auth/me`, sign-out, the legal texts, the account summary, export and delete. One
  answer accepts both documents; every acceptance is kept. **BREAKING
  (behaviour):** every existing account meets the step once.
- **Declining** signs out on the server. An account that has never accepted and
  owns nothing is deleted; any other account is kept unchanged.
- **`/account`**, reached from the header's name on desk and the first row of More
  on a phone: who you are (read-only), the versions you accepted, **Download my
  data**, and **Delete account…**.
- **Export**: one ZIP of JSON, built on request and sent once complete. A README, the
  account with every acceptance and membership, your own sign-in records, every
  owned event in full and every owned inventory in full. Nothing of events other
  people own beyond name, owner and role. Shares the export rate limit. No import.
- **Self-delete**: a ConfirmDialog naming every shared event with its date and
  every member, then Slice 60's `DeleteAccount`. Every session ends, the person
  lands on `/login` with a neutral note, and the audit log gains a "Deleted own
  account" row. An admin has no Delete button, and the server refuses one.
- **Terms text**: §11 says the step comes "the next time you use the Service" and
  the opening no longer says that signing in accepts (user's answer to question 3,
  2026-12-21). The privacy policy names the page's real button.
- **`legal/README.md`**: how to change a document and publish a new version.
- **`design/`**, per the approved mockup: a reading-page pattern, the running-text
  line and link, the header's account link, the sidebar and More legal links, the
  accept step and the neutral sign-in note, and ConfirmDialog's pinned footer.

## Capabilities

### New Capabilities

- `legal-documents`: the two texts, their versions and change notes, and the
  public reading page.
- `terms-acceptance`: the accept step, what the API refuses until it is answered,
  declining, and what is stored.
- `account-self-service`: the account page, the export, and deleting your own
  account.

### Modified Capabilities

- `audit-log`: a new recorded kind, "deleted own account".

## Non-goals

- Transferring an event's ownership before leaving (Slice 62).
- A grace period, undo, or restoring one account from backup.
- Editing name, email or picture; re-authenticating before delete.
- Any email: receipts, mailed exports, notices to members.
- Importing an export, a history page of old versions, a cookie banner.

## Constitution Check

- **I, Domain-First**: one table, `terms_acceptances`, by migration 065.
- **II, Extensibility**: the export walks the schema's foreign keys from `events`
  and `inventories`, so a table added later is exported without touching it.
- **III, Monorepo**: one binary. The legal texts are embedded, as the glyphs are,
  with a canonical copy outside `backend/` and a test that holds the mirror to it.
- **IV, Rental**: not touched.
- **V, Pragmatic Simplicity**: no new dependency. `archive/zip` is the standard
  library, and the markdown renderer covers only what the two texts use.

## Impact

- Backend: migration 065; new `internal/legal` (embedded texts, parser);
  `db/terms.go`, `db/export.go`; new `api/account.go`, `api/legal.go`; a gate
  middleware in `api/middleware`; `api/router.go`; `/auth/me` carries the
  acceptance state; `domain/admin.go` gains the audit kind.
- Frontend: new `pages/Legal.tsx`, `pages/Account.tsx`,
  `components/AcceptStep.tsx`, `lib/legalMarkdown.ts`, `api/account.ts`;
  `App.tsx`, `RootGate.tsx`, `Layout.tsx`, `MobileNav.tsx`, `Login.tsx`,
  `StartPage.tsx`, `api/client.ts`, `ui/ConfirmDialog.tsx`, `lib/admin.ts`.
- `Makefile`: `sync-legal`. `legal/`: README, text edits.
- `design/`: patterns.md §5, §6, §7a and a new section; tokens.md §2, §4;
  components.md §ui/ConfirmDialog.
