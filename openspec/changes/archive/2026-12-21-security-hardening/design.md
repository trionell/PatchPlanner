## Context

How the server is built today:

- One Go binary behind nginx on the same host. `cmd/main.go` builds a chi router
  with go-chi/cors and mounts `api.NewRouter`, and serves it with a bare
  `http.ListenAndServe`, which has no timeouts.
- Nginx already sets `X-Real-IP` and `X-Forwarded-Proto` (`deploy/nginx.conf.example`).
- About 60 handlers decode JSON straight from `r.Body`. One handler,
  `importXLSX`, calls `r.FormFile`.
- Every route that needs a session sits in one `r.Group` behind
  `middleware.RequireAuth`.
- Sessions are rows of `(token_hash, user_id, created_at, expires_at)` with
  RFC 3339 text timestamps. `RequireAuth` turns a database error into a 500, not
  a 401, on purpose: a SQLITE_BUSY must not sign the user out.
- Four `excelize.OpenReader` calls read spreadsheets: three on import, and one in
  `rental_export.go` on the inventory's stored source workbook. All four use the
  default options, under which an archive may unpack to 16 GiB.

Measured on a copy of the live DB (2026-12-21): two users, 4 events and 4
inventories each, at most 342 items in an inventory. The one real price list in
the repo is 103 KB. The limits in the specs are set one to two orders of
magnitude above this.

## Goals / Non-Goals

**Goals:** every protection in the specs, applied at one place each, not
handler by handler.

**Non-Goals:** none beyond those in the proposal. There is no change to the
frontend beyond the dependency bumps.

## Decisions

### Middleware order in `cmd/main.go`

The outermost layer comes first:
`SecurityHeaders → CrossOriginProtection → BodyLimit → cors → routes`.

Headers come first so that a 403, 413 or 429 also carries them. The
cross-origin check comes before the body limit so that a forged request is
refused without its body being looked at. Static files go through all of them.
The CSP and frame headers are what matter for the HTML shell.

### Cross-origin writes: `http.CrossOriginProtection` (Go 1.25)

It checks `Sec-Fetch-Site` first, then compares `Origin` with `Host`, and lets
requests that carry neither header through. The specs require exactly that.
`AddTrustedOrigin(corsOrigin)` keeps the Vite dev proxy working. A JSON deny
handler replaces its plain-text 403, so the client's existing error path reads
the message.

*Alternatives:*

- A synchronizer CSRF token. It needs a new endpoint and every client write
  changed, for a threat this check plus `SameSite=Lax` already covers.
- Requiring `Content-Type: application/json`. The import is multipart, so it
  would need an exception, and it adds nothing once `Sec-Fetch-Site` is checked.

### Body limit: one middleware, chosen by path

The middleware picks 5 MiB for paths ending `/import-xlsx` and 1 MiB for
everything else. It answers 413 when `Content-Length` declares more than the
limit, and otherwise wraps the body in `http.MaxBytesReader`. Browsers always
send `Content-Length` for `fetch` with a string or `FormData` body, so the 413
path is the one real clients hit. A chunked body over the limit fails inside the
handler's decode as the handler's usual 400. The spec only requires that the
server never reads past the limit, and wrapping the body guarantees that.

*Alternative:* `MaxBytesReader` inside each of the ~60 decode sites. That is 60
edits, and the next handler written would forget it.

### Spreadsheet unpacking: one shared `excelize.Options`

`UnzipSizeLimit = 64 MiB`. `UnzipXMLSizeLimit` keeps its default of 16 MiB;
above that, excelize spills the part to a temporary file rather than memory. All
four `OpenReader` calls use the helper. The stored source workbook was itself
uploaded by a user, so it gets the same limit. The import maps excelize's
size-limit error to the "file is too large" 400.

### Rate limiter: our own token bucket, in memory

`middleware/ratelimit.go` holds a `Limiter{rate, burst, clock}` with a mutex and
a `map[string]*bucket`. `Allow(key)` refills the bucket from the time elapsed,
then takes a token. On a refusal it returns the wait until the next token, which
becomes `Retry-After` rounded up. Once a minute, on access, a sweep drops buckets
that have been full and untouched for 10 minutes, so memory follows active users
rather than every IP ever seen. The clock is injectable so that tests need no
sleeping.

There are three instances:

- **Sign-in**: per client IP, on `/auth/google/login` and `/auth/google/callback`
  only. Logout is not a sign-in and is not limited.
- **Writes**: per user ID. This is a `Use` in the authenticated group, placed
  after `RequireAuth` because it needs the user. It passes GET, HEAD and OPTIONS
  through.
- **Exports**: per user ID, attached with `r.With(exportLimit)` on the six
  export GETs, where each handler registers them, and on
  `/rental-export/report`. The review found that the report runs the whole
  price-list export from the stored workbook and skips only the writing, so it
  costs what an export costs. It runs on a button press. `/console-export/preview`
  stays unlimited: it is a live query that refetches as export options change,
  and it parses no workbook.
- `Retry-After` is at least 1 second. Float drift can leave a bucket a hair
  under one token, and "retry in 0 seconds" would invite a hot loop.

The writes limiter is passed into `NewRouter`. One process means one map. A
restart forgets the counts, which only ever errs towards letting a user through.

The client IP is the host part of `RemoteAddr`. Only when that is a loopback
address does the limiter use `X-Real-IP`. `X-Forwarded-For` is never read,
because a client can prepend anything to it.

*Alternative:* `golang.org/x/time/rate`, a new module for one small type whose
eviction we would still write ourselves.

### Caps: a count before the insert

`db.CountOwnedEvents(userID)` and `db.CountOwnedInventories(userID)` count the
`owner_user_id` rows. The checks sit in `EventsHandler.create`,
`InventoriesHandler.create` and `InventoriesHandler.duplicate`, before anything is
written. The limits are package constants next to the handlers: Slice 60's
console may later make them per-user, and it is not built yet. Two concurrent
creates can land at 501. That is an accepted overshoot of one, not a security
boundary.

### Sessions: `last_seen_at`, touched at most hourly

Migration 063 adds `sessions.last_seen_at TEXT`. SQLite refuses `ADD COLUMN`
with a non-constant default, so the migration adds the column, then sets it to
now in RFC 3339 on every existing row.

`CreateSession` sets it on insert. `GetSessionUser` gains
`AND s.last_seen_at > ?`, using now minus the idle limit. After a successful
lookup, `RequireAuth` runs
`UPDATE … SET last_seen_at = now WHERE token_hash = ? AND last_seen_at < now-1h`.
A failed touch is logged and ignored. Turning it into a 500 would undo
RequireAuth's own rule that a busy database must not interrupt the user, and the
worst a missed touch can do is shorten the idle window by an hour.

At the sign-in callback, an existing `pp_session` cookie's row is deleted before
`CreateSession`. `DELETE FROM sessions WHERE expires_at <= now` runs on the same
path. Sign-in is rare enough that the purge needs no scheduler. A failed purge
is logged and does not refuse the sign-in. The next sign-in retries it.

Use is recorded at most once an hour, so an idle limit of an hour or less would
end every session however much it was used. `cmd/main.go` therefore refuses to
start with a `PATCHPLANNER_SESSION_IDLE` under twice the touch interval.

`RequireAuth` needs the idle duration, so its signature gains a config argument.
`AuthConfig` gains `SessionIdle`, which `cmd/main.go` parses the same way as
`SessionTTL`.

### Server timeouts

`http.Server{ReadHeaderTimeout: 10s, ReadTimeout: 60s, WriteTimeout: 120s,
IdleTimeout: 120s}`. The WriteTimeout leaves room for the slowest PDF.
Measured on the DB copy during apply, every document takes about 10 ms: the
four-sheet stage plot PDF (90 KB) took 10 ms, and the audio PDF 7 ms. That
leaves a margin of four orders of magnitude.

### CSP

```
default-src 'self'; script-src 'self'; style-src 'self';
img-src 'self' data: blob: https://*.googleusercontent.com;
font-src 'self' data:; connect-src 'self'; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

No `'unsafe-inline'` for styles. React sets `style={}` through the CSSOM, which
CSP does not govern, and the bundle injects no `<style>` elements. The frontend
has no style-in-JS library and no `insertRule`. The browser walk is what proves
this, and it did: no style violation on any page or tab.

It found an **eval** violation on every page instead. Zod 4 probes
`new Function("")` to decide whether to compile its validators. The probe is
caught, but the browser still reports a policy violation.
`frontend/src/lib/zodConfig.ts` sets `z.config({ jitless: true })`, which skips
the probe. `main.tsx` imports it first, so no schema defined later can run the
probe before it. The walk is then clean.
`script-src` stays without `'unsafe-eval'`.

### Dependencies: current, not merely patched

The user's ruling (2026-12-21) is to keep dependencies up to date, not only
to bump what an advisory names. So:

- Every direct Go module goes to its latest version. The sqlite driver bump raised
  the `go` directive to 1.26.0. `toolchain go1.27.5` makes CI build and run
  govulncheck with a patched standard library. Before this change, CI built with
  whatever `go 1.25.0` resolved to.
- npm: every package goes to the latest version within its major. Two majors were
  forced:
  - **React Router 7.** 6.30.6 is still inside the advisory's range, so
    `react-router-dom` 6 is replaced by `react-router` 7.18.8. That version
    supports React 18; 8.x requires React 19. The only code change is the import
    path.
  - **zod 4** with @hookform/resolvers 7. zod 4's stricter inference exposed a
    schema that declared the dates optional while the form type declared them
    required. The schema now says what the form holds (always a string), and the
    type is `z.infer` of it.
- Left at their current major, for a slice of their own:
  - React 19 and its types;
  - Tailwind 4, with tailwind-merge 3;
  - Vite 8 with plugin-react 6, and Vitest 5;
  - TypeScript 7;
  - lucide-react 1.

  Each is a migration rather than a bump, and none has an advisory.
  `npm audit` is clean with dev dependencies included.
- Dependabot opens weekly PRs for gomod, npm and GitHub Actions. In all three
  ecosystems, minor and patch bumps are grouped, and each major is a PR of its
  own.
- The CI steps are `go run golang.org/x/vuln/cmd/govulncheck@latest ./...` and
  `npm audit --omit=dev --audit-level=high`. Dev dependencies never ship, so they
  do not gate the build. The actions move to their current majors, and Node goes
  from 20 (end of life) in deploy and 22 in CI to 24 in both.

## Risks / Trade-offs

- **[The equipment picker saves one PUT per picked item]** →
  `MobileEquipmentEditSheet` and `EquipmentSheet` save a multi-select one item
  at a time, so a batch of more than about 100 items hits the write limit
  partway. Both sheets already keep the items that failed, and say so; pressing
  confirm again retries exactly those. A real batch is a handful of items, so
  this stays as it is. A batch endpoint is the fix if it ever matters.

- **[A legitimate client flow sends more than 100 writes in a burst]** → None was
  found: the Matrix and Desk Routing use batch endpoints. The mobile output sheet
  loops `routingPosts`, at most a handful of requests. The browser walk watches
  the network panel for 429 during a cascade, a Matrix block move and a phone
  output edit.
- **[A strict CSP breaks something the static checks missed]** → The browser walk
  goes over every tab with the console open. The fallback is above.
- **[govulncheck reports a new advisory on a later day and turns CI red with no
  code change]** → That is the step's purpose. The fix is a dependency bump, not
  skipping the step.
- **[The idle timeout signs out a user who plans one show every three weeks]** →
  Signing in again is one Google click. `PATCHPLANNER_SESSION_IDLE` can be raised
  with a restart and no code change.
- **[Behind a different proxy setup, every user shares nginx's loopback
  address]** → `X-Real-IP` is honoured from loopback exactly for this. The
  deployment docs state the header as required.

## Migration Plan

Migration 063 is additive. Its down migration drops the column. Deploy as usual;
existing sessions survive because of the backfill. Rollback is the previous
binary plus `migrate down 1`. Nothing else is stateful.
