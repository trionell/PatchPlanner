## Context

The legal drafts sit in `legal/` at the repository root, outside the Go module, so
`go:embed` cannot reach them. Slice 60 already wrote `db.DeleteAccount` with this
slice's rule (every owned event, shared or not, and every owned inventory) and the
audit blanking. Every route behind `RequireAuth` is one chi group, and the client
turns a 401 into `/login`. The mockup (`mockup.html`, approved 2026-12-21 with every
assumption accepted) is the visual brief; its 31 decisions are the requirements.

## Goals / Non-Goals

Goals: the public reading page, the accept gate on server and client, `/account`
with export and self-delete, the `design/` additions, `legal/README.md`.

Non-goals: see the proposal.

## Decisions

### The texts: a canonical copy and an embedded mirror

`legal/*.md` (README excepted) is canonical. `backend/internal/legal/docs/` is a
byte-for-byte mirror embedded with `go:embed`, brought into line by
`make sync-legal`. A test in `internal/legal` reads `../../../legal/` and fails
while any file differs or is missing. This is `sync-glyphs`' arrangement, reversed
only in which side is canonical. The alternative, a copy step inside `make build`,
leaves `go test` without the texts.

`internal/legal` parses each document once at start:

- strips `<!-- … -->` comments;
- takes the `# ` title and the `**Version N · Effective YYYY-MM-DD**` line; a
  document without both fails the start (and the test), so a malformed edit never
  ships;
- the body is the rest, as markdown;
- `<doc>.changes.md`, when present, holds `## Version N` sections of `- ` items.

**Version in force.** `InForce(today)` is N when `today ≥ effective`, else N−1.
Before its date a new version is served (the reading page shows it, a new account
accepts it) but nobody is stopped for not having it.

### Storage

Migration 065: `terms_acceptances (id, user_id → users ON DELETE CASCADE,
terms_version, privacy_version, accepted_at)`. Every acceptance is a row; the latest
decides. `DeleteAccount` already deletes the user, and the cascade takes these with
it.

### The gate

`middleware.RequireAcceptance(required func() (terms, privacy int))` runs after
`RequireAuth` in the authenticated group. It reads the user's latest acceptance
(one indexed query) and answers 403 `{"error": "…", "code": "terms_not_accepted"}`
when either version is older. Exempt paths: `GET /auth/me`, everything under
`/account` (summary, accept, decline, export, delete). Sign-out and `/legal/*` are
outside the group already.

`/auth/me` gains `acceptance: {termsVersion, privacyVersion, acceptedAt} | null`
and `needsAcceptance`. The client's `request()` reloads the page on a 403 whose code
is `terms_not_accepted`, so the next `/auth/me` shows the step on the same address.
A reload rather than a query invalidation because `client.ts` has no QueryClient,
and the step replaces the whole app anyway.

### API

| Route | Auth | |
|---|---|---|
| `GET /legal/{terms,privacy}` | none | title, version, effective, body, changes for the current version, version in force |
| `GET /account` | gate-exempt | profile, acceptance, counts, shared events with members, `canDelete` |
| `POST /account/acceptance` | gate-exempt | body `{termsVersion, privacyVersion}`; 409 unless both equal the current versions |
| `POST /account/decline` | gate-exempt | ends the session; deletes the account when it has never accepted, is not admin, owns nothing and belongs to nothing; returns `{deleted}` |
| `GET /account/export` | gate-exempt, export limit | streams the ZIP |
| `DELETE /account` | gate-exempt | 403 for an admin; `DeleteAccount` + delete sessions; clears the cookie; returns the counts |

Accept checks against the *current* (served) versions, not the ones in force, so a
new account during a pre-announcement accepts what it read.

Sessions and acceptances: `DeleteAccount` deletes the user, and both
`sessions.user_id` and `terms_acceptances.user_id` cascade (the DSN turns
`foreign_keys` on for every connection). A test holds this.

### Export: walk the foreign keys

`db/export.go` reads `pragma_foreign_key_list` for every table and computes two
closures from the roots `events` and `inventories`: the tables reachable by
following references *into* a collected table. The inventory closure drops every
table in the event closure (and `events` itself), so a rental row referencing an
inventory item is exported with its event and never with the catalog. Self
references (`power_chain_parent_id`) are ignored.

Each table's rows are selected with nested subqueries back to the root id
(`WHERE plot_id IN (SELECT id FROM stage_plots WHERE event_id IN (SELECT id FROM
events WHERE id = ?))`, OR-ed over the table's in-closure references), so there is
no bind-variable ceiling and no fixed table list: a table added later with a
foreign key is exported unchanged. Tables are written in topological order.

Event file: `{exportedAt, event, members: [{name, email, role}], tables: {name:
[row…]}}`. Inventory file: `{exportedAt, inventory, tables}`. Rows are column maps;
`[]byte` becomes a string. `account.json`: profile (with the user's defaults),
acceptances, memberships (event name, owner name and email, role) and the
reference template. `sign-ins.json`: audit rows with the account as actor and kind
signed in or signed up. The ZIP is built in memory with `archive/zip` and sent
only once complete; `Content-Disposition` names `patchplanner-export-<date>.zip`.
The first version streamed it, and the review found that a failure halfway reached
the browser as a successful download, right before an irreversible delete. The
largest real account exports 180 KB.

`owned_items` has no owner column, so it is not the account's and is not exported.

### Self-delete audit

New kind `deleted_own_account`, actor and subject the account. `DeleteAccount`
takes the record as today; its blanking runs before the insert, so the new row
needs its email omitted, which the caller does by leaving it empty. A decline that
deletes writes the same kind.

### Frontend

- `lib/legalMarkdown.ts`: a pure parser for what the two files use — `##`/`###`
  headings, paragraphs, `- ` lists with continuation lines, pipe tables,
  `**bold**`, `*italic*`, `[text](href)`. Tested with Vitest.
- `pages/Legal.tsx`: the reading page for `/terms` and `/privacy`, routed outside
  `RootGate`. Contents rail from 900 px (`min-[900px]:`), stacked tables on the
  phone.
- `components/AcceptStep.tsx`: rendered by `RootGate` in place of `Layout` while
  `needsAcceptance`. The changed case uses the change notes from `/legal/*`.
- `pages/Account.tsx` and `components/account/DeleteAccountDialog.tsx`, shared by
  the page and the step.
- `ui/ConfirmDialog` gains an optional `pinned` prop that moves its answers into
  `Dialog`'s footer and stacks them full width on a phone, destructive on top.
- Login reads `?declined=new|kept` and `?deleted=<events>,<inventories>` into the
  neutral note box.
- Export downloads through `fetch` → blob → object URL, so the button can show
  **Preparing…** and the saved name.

### `design/`

Per mockup §13: patterns.md gains the reading-page section; §5 the accept step and
the neutral sign-in note; §6 and §7a the account link and the legal links;
tokens.md §2 the running-text link, §4 `leading-6` at the reading page;
components.md §ui/ConfirmDialog the pinned footer.

### Terms text

§11 reads "the next time you use the Service", and the opening "When you sign in,
you accept these terms" becomes "Before you use the Service, you are asked to
accept these terms", since signing in no longer accepts. The privacy policy's
"*Export my data* in your account settings" names **Download my data** on the
Account page. These are edits to the user's text, and the report names them.

## Risks / Trade-offs

- The gate costs one query per authenticated request. Indexed on `user_id`; the
  session lookup already costs one.
- An export is held in memory until it is complete. At 180 KB for the largest real
  account that is nothing; the export limit caps how often.
- The generic walk exports every column, including ids and internal flags. That is
  the honest copy the policy promises, and the README says it is not importable.
- A pre-slice account with nothing in it that declines is deleted. It holds
  nothing, and its next sign-in makes a fresh one.
