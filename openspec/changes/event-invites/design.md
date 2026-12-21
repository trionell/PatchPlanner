## Context

The approved mockup is `mockup.html` in this directory, revision 2
(https://claude.ai/artifact/1HGp9ancGAaByuhrWXLUSL), approved 2026-12-21. Its
decisions are the specs. User rulings: the inviter chooses once or until expiry;
expiry defaults to 7 days (1/7/30); direct add stays for co-members; a transfer
copies the catalog for the new owner (revision 2); the mockup's other five
assumptions stand.

Today: sharing is `EventMembersDrawer.tsx` with an always-open picker over
`GET /users` (every account). `RequireEventAccess` refuses every write by a
viewer. The OAuth callback always lands on `/`. An event's catalog is
`events.inventory_id`, and every event row that names a catalog item does so by
`inventory_items.id` across 12 columns in 11 tables.

## Goals / Non-Goals

**Goals:** the specs, with the token never stored or returned after creation, and
a transfer that leaves the event independent of the old owner's account.

**Non-goals:** see the proposal.

## Decisions

### Schema (migration 066)

```
CREATE TABLE event_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,          -- hex SHA-256 of the token
  role TEXT NOT NULL CHECK (role IN ('contributor','viewer')),
  locked_email TEXT COLLATE NOCASE,         -- NULL = anyone
  single_use INTEGER NOT NULL,
  use_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,                 -- UTC 'YYYY-MM-DD HH:MM:SS'
  revoked_at TEXT,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_event_invites_event ON event_invites(event_id);
```

A revoked or used-up row is kept so the landing can tell revoked, used up and
unknown apart. *Alternative:* delete on revoke. Then a revoked link reads as
unknown, and the person cannot be told someone turned it off.

`created_by_user_id` is `SET NULL` so a link outlives its maker's account; the
landing then reads "You are invited to <event>" and the card "Made by a deleted
account".

### Tokens

16 bytes from `crypto/rand`, base64url (22 characters, 128 bits). Stored as hex
SHA-256. A plain hash, not a slow one: 128 random bits cannot be guessed
offline, and lookup must be by equality. Token shape is checked
(`^[A-Za-z0-9_-]{22}$`) before any lookup, cookie or redirect uses it.

Time comes from a `Now func() time.Time` on the handler (nil is `time.Now`), as
`Terms` does, so expiry is testable.

### Routes

| Route | Gate | Does |
|---|---|---|
| `GET /events/{id}/invites` | event access; viewer 403 | live links |
| `POST /events/{id}/invites` | event access (viewer refused by the middleware) | make one; returns `url` once; 20-cap |
| `DELETE /events/{id}/invites/{inviteID}` | event access | revoke (sets `revoked_at`) |
| `GET /invites/{token}` | none; IP-limited like sign-in | the landing's state |
| `POST /invites/{token}/join` | auth + acceptance | join |
| `POST /events/{id}/leave` | auth + acceptance + any role | leave; owner 400 |
| `POST /events/{id}/transfer` | event access; owner only | transfer |

`GET /invites/{token}` reads the session cookie itself, without `RequireAuth`,
because a signed-out caller is a normal case and the client turns every 401 into
a redirect to `/login`. With a valid session it adds the account's email and
answers `member` or `wrong_account` where they apply. The response carries the
event only in `live` and `member`.

Leave sits outside `RequireEventAccess`, because that middleware refuses every
write by a viewer and leaving is the one write a viewer has. It does its own
lookup: no role is 404, owner is 400. *Alternative:* an exception list in the
middleware. That puts a route's rule in the wrong file.

### Sign-in carries the link

`GET /auth/google/login?invite=<token>` sets `pp_invite` (HttpOnly, Lax, 600 s,
like the state cookie) beside `pp_oauth_state`. The callback reads and clears it:

1. Before the sign-up gate: a carried live **locked** link and a **new** account
   whose email differs → no account, audit as not-on-the-list, redirect
   `/invite/<token>?error=wrong_account&email=…`.
2. The sign-up gate refuses a new account → redirect to
   `/invite/<token>?error=not_allowed&email=…` instead of `/login`.
3. After the session is made, **only when the sign-in request carried
   `Sec-Fetch-Site: same-origin`** (the landing's own button; the cookie value
   is then `join.<token>`): if the account needs no acceptance, the server
   tries the join; success redirects to `/events/<id>`, anything else to
   `/invite/<token>`, where the page shows the state. If it needs acceptance,
   redirect to `/invite/<token>` and the page shows the accept step.

Without that header the callback lands on `/invite/<token>` and joins nothing
(found in review): a link to the sign-in route on any page would otherwise join a
signed-in visitor, because Google reuses its session with no prompt. A browser
that sends no `Sec-Fetch-Site` gets the landing and its **Join** button.

The join on return happens on the server, so the client has no "just came back"
flag to carry. *Alternative:* a `?auto=1` the page acts on. That is a URL that
joins on load, and a signed-in person would join from a forwarded address without
seeing what it is.

### Joining

One transaction whose **first** statement is the take: `UPDATE event_invites SET
use_count = use_count + 1 WHERE token_hash = ? AND <live> AND <lock satisfied>
AND <not owner> AND <not member> RETURNING …`; then the membership insert with
`invited_by_user_id = created_by_user_id`. Taking the write lock before any read
lock matters in rollback-journal mode: a transaction that reads first and then
writes cannot use the busy handler, so a racing join failed with *database is
locked* (found in review). Zero rows → roll back and answer with the landing's
own read of the state.

A lock is satisfied only by a **verified** email. `users.email_verified`
(migration 067) is written at every sign-in from Google's answer, because the
join happens in a later request that never sees the profile.

### Transfer and the catalog copy

`db.TransferEventOwnership(db, eventID, fromID, toID, now)`, one transaction:

1. `toID` must be a member; the caps (500 events, 25 inventories, the latter only
   when the event has a catalog) are counted inside the transaction and refused
   with a typed error the handler answers 403 with.
2. Copy the catalog: the existing `DuplicateInventory` body becomes
   `copyInventory(tx, sourceID, ownerID, name, withPricing) (newID, itemMap)`.
   The transfer passes the same name and `withPricing = true`: `charged_days`,
   `vat_percent` and `inventory_rent_factors` come along, so rental prices do not
   move. `DuplicateInventory` keeps its present behaviour (`" (copy)"`, no
   pricing) — changing it is outside this slice.
3. Remap: load the map into a temp table, then for every table in the event's
   closure (the Slice 61 export walk) with a foreign key into `inventory_items`,
   `UPDATE t SET col = (map) WHERE col IN (map) AND <export where for the event>`.
   Schema-driven, so a table added later is covered; a test pins the 12 columns
   so a silent drop is caught.
4. `events.inventory_id` → copy; `owner_user_id` → `toID`; delete `toID`'s
   membership; insert `fromID` as contributor, invited by `toID`.

*Alternative:* move the old catalog to the new owner. That strips the old owner
of a catalog their other events use.

### `GET /users`

`db.ListCoMembers(userID)`: events the caller owns or is a member of, then their
owners and members, minus the caller. The response is `{id, name, email,
pictureUrl}` only: a link makes strangers co-members, and sign-up and last
sign-in times are not the picker's to hand out.

### Frontend

- `EventMembersDrawer`: `DrawerSection` headings carry **+ Add** / **+ Link**;
  one `form` state (`'add' | 'link' | null`). The new link's card holds the
  address in component state until the drawer closes. Troughs are the existing
  segmented control. Leave is a red ghost button at the foot; transfer is an
  `Owner…` option in the role `Select` that opens a `Dialog`.
- `pages/Invite.tsx` at `/invite/:token`, outside `RootGate`, reusing Login's
  ground. With `user.needsAcceptance` and a live link, it renders `AcceptCard`
  with a `join` prop (the line, the label, and a join-then-navigate after accept).
- After leave, `navigate('/events')` and invalidate the events list.

### design/

Per mockup §12, in the same commit as the code: `patterns.md` §5 gains *A link's
landing* and the accept step's join line; `components.md` §`ui/GearList` gains *a
secret shown once*.

## Risks / Trade-offs

- [A link forwarded beyond its recipient admits whoever opens it first] → once is
  the default; the email lock exists; revoke is one press.
- [The token sits in the browser history and any chat it was pasted into] → it is
  the credential by design; expiry caps its life at 30 days.
- [A transfer of a large catalog is a long transaction] → the largest real catalog
  is a few thousand items; one temp-table `UPDATE` per column, not per item.
- [The copy has the same name as the old owner's catalog] → the dialog says so.
  The mockup's "After" specimen reads "Maja's gear, Jonas's copy" in the
  Overview's Inventory row; nothing records that a catalog is a copy, so the row
  keeps showing the catalog's name. Not built.

## Migration Plan

Migrations 066 and 067 are additive. Down drops the table and the column. No
data conversion; every existing account reads unverified until its next sign-in,
which only matters for a link locked to its email.
