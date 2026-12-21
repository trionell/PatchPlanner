## Why

Today only a handful of allow-listed people can sign in. Slice 63 opens sign-up
to anyone, and the server is not ready for strangers:

- no handler limits a request body;
- the `http.Server` has no timeouts;
- nothing is rate-limited;
- no response carries a security header;
- one account can create events and inventories without end;
- a session lives 30 days whether it is used or not.

The inventory import also parses uploaded spreadsheets with excelize v2.10.1, and
`govulncheck` reports 14 vulnerabilities in it that our code reaches. Several are
out-of-memory crashes triggered by a crafted `.xlsx`. With open sign-up, one bad
upload could take the server down for everyone.

## What Changes

- **Security headers on every response**: CSP, `frame-ancestors 'none'`, nosniff,
  Referrer-Policy, and HSTS over HTTPS.
- **Cross-origin writes refused**: Go 1.25's `http.CrossOriginProtection`
  checks `Sec-Fetch-Site` and `Origin` on every non-GET request.
- **Body limits**: 1 MiB for JSON, 5 MiB for the inventory upload. The spreadsheet
  parser's limit on unzipped size drops from excelize's default 16 GiB to a size a
  real price list never reaches.
- **Server timeouts** on the `http.Server`, against connections held open
  deliberately (slowloris).
- **Rate limits** (429 with `Retry-After`):
  - per client IP on sign-in;
  - per user on writes;
  - per user on the document exports (PDF, XLSX, console files).
- **Per-user caps**: an account owns at most 500 events and 25 inventories. A
  create or duplicate past the cap is refused, naming the limit.
- **Sessions**:
  - a session unused for 14 days stops working (`PATCHPLANNER_SESSION_IDLE`);
  - signing in deletes the session the browser already had;
  - expired sessions are purged.
- **Dependencies, kept current**:
  - every direct Go module goes to its latest version, and the Go toolchain is
    pinned;
  - npm packages go to the latest version within each major;
  - React Router moves from 6 to 7, because no 6.x release is patched;
  - zod moves from 3 to 4, with @hookform/resolvers 7;
  - Dependabot opens weekly update PRs.
- **CI** gains `govulncheck` and `npm audit --omit=dev --audit-level=high`. The
  actions move to their current majors, and Node to 24.

## Capabilities

### New Capabilities

- `request-protection`: headers, the cross-origin check, body limits, server
  timeouts and rate limits. Covers what every request is held to.
- `account-limits`: how many events and inventories one account may own, and how
  a refusal reads.
- `session-lifetime`: the absolute and idle lifetime of a session, and rotation at
  sign-in.

### Modified Capabilities

None. Authentication and sharing predate OpenSpec and have no spec here.

## Non-goals

- Admin roles, suspension and the audit log are Slice 60. Invites and the
  shrinking of `GET /users` are Slice 62.
- Rate limits on plain reads. Reads are cheap, and the read paths an abuser could
  make expensive are the exports, which are limited.
- Distributed rate limiting. There is one process, so the limiter state lives in
  memory and resets on restart.
- Dev-only npm advisories (Vite, ESLint and similar). They never ship.

## Constitution Check

- **I–IV**: no domain model, extensibility, architecture or rental change. The one
  migration adds `sessions.last_seen_at`.
- **V, Pragmatic Simplicity**:
  - Limiter state is in memory; there is no Redis.
  - The cross-origin check uses the standard library.
  - The token bucket is about 40 lines of our own code rather than a new module.
  - The CSRF token scheme that was considered is dropped:
    `CrossOriginProtection` together with `SameSite=Lax` covers the same threat.

No deviations.

## Impact

- Backend:
  - `cmd/main.go`: the `http.Server` and the middleware order;
  - `internal/api/middleware`: new `security.go` and `ratelimit.go`;
  - `internal/api/auth.go`: rotation at sign-in, and the sign-in IP limit;
  - `internal/db/sessions.go`: idle check, touch, purge;
  - `internal/api/events.go` and `inventories.go`: caps;
  - the inventory import's `excelize.OpenReader` options;
  - migration 063.
- Frontend: `package.json`, the react-router import path, and the one zod
  schema. No visible change: a 429 or a cap refusal arrives through the
  existing error path.
- CI: `.github/workflows/ci.yml` and `deploy.yml`, plus a new
  `.github/dependabot.yml`.
- Ops: new optional env var `PATCHPLANNER_SESSION_IDLE`. The nginx example
  already forwards `X-Real-IP`, which the sign-in limit trusts only from
  loopback.
