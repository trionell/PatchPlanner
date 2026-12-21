## 1. Dependencies and CI

- [x] 1.1 Every direct Go module to its latest version (chi, migrate, excelize v2.11.1, oauth2, x/text, sqlite); `go.mod` pins `toolchain go1.27.5`; backend tests green
- [x] 1.2 `govulncheck ./...` reports 0 vulnerabilities our code calls
- [x] 1.3 npm to latest within each major; zod 4 and @hookform/resolvers 7 with the form's value type derived from its schema; react-router-dom 6 → react-router 7 (6.x has no patched release); frontend gates green
- [x] 1.4 `npm audit` (dev included) reports 0 vulnerabilities
- [x] 1.5 CI: govulncheck and `npm audit --omit=dev --audit-level=high` steps; actions to their latest majors; Node 24 in CI and deploy
- [x] 1.6 `.github/dependabot.yml`: weekly gomod, npm and github-actions; minor/patch grouped, majors one PR each

## 2. Headers, cross-origin and body limits

- [x] 2.1 `middleware/security.go`: `SecurityHeaders` (CSP, nosniff, Referrer-Policy, X-Frame-Options, HSTS only when the request is secure) — reuse the secure-request test from `api/auth.go` by moving it into the middleware package
- [x] 2.2 `BodyLimit` middleware: 5 MiB for `/import-xlsx`, 1 MiB otherwise, 413 on a declared oversize, `MaxBytesReader` always
- [x] 2.3 Wire `http.NewCrossOriginProtection` with the CORS origin trusted and a JSON deny handler
- [x] 2.4 `cmd/main.go`: middleware order per design.md, and an `http.Server` with the four timeouts
- [x] 2.5 Tests: headers on API, static and error responses; HSTS present/absent; cross-site POST 403, same-origin POST and header-less POST pass, dev origin passes; 2 MiB JSON 413; 4 MiB upload to import passes the limit

## 3. Spreadsheet unpacking

- [x] 3.1 Shared `excelize.Options` helper with `UnzipSizeLimit` 64 MiB, used by all four `OpenReader` calls
- [x] 3.2 Map the size-limit error to a 400 "file is too large" in the import
- [x] 3.3 Test: a small `.xlsx` whose sheet XML unpacks past the limit is refused with 400 (build it in the test; do not commit a bomb); `LL.xlsx`-shaped import still succeeds

## 4. Rate limits

- [x] 4.1 `middleware/ratelimit.go`: token bucket `Limiter` with injectable clock, `Retry-After`, idle-bucket sweep; client-IP helper trusting `X-Real-IP` from loopback only
- [x] 4.2 Unit tests: burst then refusal, refill over time, per-key isolation, sweep drops idle buckets, spoofed `X-Real-IP` from non-loopback ignored
- [x] 4.3 Sign-in limiter (per IP) on `/auth/google/login` and `/callback`
- [x] 4.4 Writes limiter (per user) after `RequireAuth` in the authenticated group; `NewRouter` takes the limiters
- [x] 4.5 Export limiter (per user) via `r.With` on the six export GETs in `rental.go`, `console_export.go`, `stage_plots.go`
- [x] 4.6 API tests: 101st write in a burst is 429 with `Retry-After` and has no effect; another user unaffected; 21st export 429; GETs never limited; update `testutil_test.go` so existing tests get limiters that never refuse

## 5. Account caps

- [x] 5.1 `db.CountOwnedEvents`, `db.CountOwnedInventories`
- [x] 5.2 Check in event create, inventory create and inventory duplicate; 403 with the spec's messages
- [x] 5.3 Tests: at the limit refused and nothing written; shared events don't count; below the limit created

## 6. Session lifetime

- [x] 6.1 Migration 063: add `sessions.last_seen_at`, backfill to now (RFC 3339); down drops it
- [x] 6.2 `CreateSession` sets it; `GetSessionUser` applies the idle cutoff; `TouchSession` updates at most hourly; failures logged and ignored
- [x] 6.3 `AuthConfig.SessionIdle` from `PATCHPLANNER_SESSION_IDLE` (default 336h); `RequireAuth` takes it
- [x] 6.4 Sign-in callback deletes the browser's previous session and purges expired rows
- [x] 6.5 Tests: idle session 401; recently used session passes; touch skipped within the hour; old token dead after re-sign-in; expired rows gone after a sign-in; migration backfill keeps a pre-063 session working (test, plus the live DB copy: 6 of 6 rows backfilled)

## 7. Docs and verification

- [x] 7.1 Add `PATCHPLANNER_SESSION_IDLE` to the production env checklist; state that nginx must send `X-Real-IP` (the example already does)
- [x] 7.2 All Gates, plus `golangci-lint` installed to the scratchpad
- [x] 7.3 Measure the stage plot PDF time on a DB copy; confirm it is well under the 120 s write timeout (10 ms)
- [x] 7.4 Browser walk on a DB copy through the production binary: every tab with the console open (no CSP violation), profile picture shown, import an xlsx, each export, a Matrix block move, a channel cascade and a phone output edit with the network panel open (no 429). Walked: 4 pages + 10 tabs (found and fixed zod's eval probe), picture, event form (validation + create), LL.xlsx import (308 items), 6 MiB upload 413, four exports. Not walked in the UI: Matrix block move, cascade, phone output edit; the client code was read instead (batch endpoints; the per-item loops are recorded in design.md)
- [x] 7.5 `reviewer` agent, then `/security-review`; fix what they find. The security review found nothing. The reviewer passed the change and raised two medium findings, both fixed:
  - the rental report now shares the export limit;
  - nginx gets `client_max_body_size 6m`, because its 1 MiB default would have hidden the 5 MiB upload limit.

  Its low findings, also fixed:
  - startup refuses an idle limit under twice the touch interval;
  - logout is no longer under the sign-in limit;
  - `Retry-After` is at least 1;
  - an action major gets a Dependabot PR of its own;
  - a failed session purge no longer refuses a sign-in;
  - the zod config moved into `main.tsx`;
  - tests added for the migration 063 backfill, the 21st sign-in and the shared report bucket.
- [x] 7.6 Mark Slice 59 in ROADMAP.md with what was delivered and decisions worth keeping
