## Purpose

What every HTTP request to PatchPlanner is held to before any handler sees it:
response headers, the refusal of cross-origin writes, body size, connection
timeouts and rate limits. Together they let the server face the open internet
without one client degrading it for everyone else.

## ADDED Requirements

### Requirement: Every response carries security headers

Every response the server sends SHALL carry these headers. That covers the
embedded frontend, API JSON, document downloads and error responses:

- `Content-Security-Policy` that permits scripts, styles, fonts and connections
  from the app's own origin only. Images may also come from `data:`, `blob:` and
  Google's profile-picture host. It sets `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'` and `frame-ancestors 'none'`.
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `X-Frame-Options: DENY`

A response to a request that arrived over HTTPS, directly or as reported by the
reverse proxy, SHALL also carry `Strict-Transport-Security` with a max-age of at
least one year. A response to a plain-HTTP request SHALL NOT carry it.

#### Scenario: The app shell

- **WHEN** a browser loads `/` from the production binary
- **THEN** the response carries the Content-Security-Policy, nosniff,
  Referrer-Policy and X-Frame-Options headers above
- **AND** the app renders and works with no CSP violation in the browser console

#### Scenario: A profile picture under the policy

- **WHEN** a signed-in user whose Google picture is on `lh3.googleusercontent.com`
  opens the app
- **THEN** the picture is shown

#### Scenario: HSTS only over HTTPS

- **WHEN** a request arrives with `X-Forwarded-Proto: https`
- **THEN** the response carries `Strict-Transport-Security`
- **WHEN** a request arrives over plain HTTP with no such header
- **THEN** the response does not carry it

### Requirement: Cross-origin writes are refused

A request with a method other than GET, HEAD or OPTIONS SHALL be refused with 403
when the browser reports it as cross-site or cross-origin. The browser reports
this through `Sec-Fetch-Site`, or through an `Origin` that does not match the
request's host. The configured development origin is the one exception.

A request that carries neither header SHALL be allowed, because it does not come
from a browser and so cannot carry another site's cookies.

#### Scenario: A forged form post from another site

- **WHEN** a page on another origin submits a POST to `/api/v1/events` with the
  victim's session cookie
- **THEN** the server answers 403 and creates nothing

#### Scenario: The app's own write

- **WHEN** the app, served from the same origin, saves a change
- **THEN** the write succeeds as before

#### Scenario: Development through the Vite proxy

- **WHEN** the frontend dev server on the configured CORS origin sends a write
- **THEN** the write succeeds

### Requirement: Request bodies are bounded

The server SHALL NOT read more than 1 MiB of any request body, except the
inventory spreadsheet upload, which SHALL NOT read more than 5 MiB. A request
that declares a larger `Content-Length` SHALL be answered 413 before its body is
read.

An uploaded spreadsheet whose contents unpack to more than 64 MiB SHALL be refused
with 400. It is refused before the server builds the workbook in memory, and the
error message says the file is too large.

#### Scenario: An oversized JSON body

- **WHEN** a client POSTs a 2 MiB JSON body to any API route
- **THEN** the server answers 413

#### Scenario: A normal price-list import

- **WHEN** a user imports a 100 KB `.xlsx` price list
- **THEN** the import succeeds as before

#### Scenario: A zip bomb disguised as a spreadsheet

- **WHEN** a user uploads a 1 MiB `.xlsx` that unpacks to 1 GiB
- **THEN** the server answers 400 saying the file is too large
- **AND** the process's memory does not grow by anything near the unpacked size

### Requirement: Connections cannot be held open indefinitely

The server SHALL close a connection that does not finish sending its request
headers within 10 seconds, or its whole request within 60 seconds. It SHALL close
an idle keep-alive connection after 120 seconds. A response, including a
generated PDF, SHALL have at least 120 seconds to be written.

#### Scenario: A slow-header client

- **WHEN** a client opens a connection and sends one header byte every few
  seconds
- **THEN** the server closes the connection within 10 seconds

### Requirement: Sign-in, writes and exports are rate-limited

The server SHALL limit request rates with a token bucket per key, as follows:

| What | Keyed by | Burst | Sustained |
|---|---|---|---|
| Google sign-in start and callback | client IP | 20 | 10 per minute |
| Any non-GET request under the authenticated API | user | 100 | 10 per second |
| Document exports: rental, audio and stage plot PDFs; rental XLSX and spreadsheet; the rental price-list report; console file | user | 20 | 10 per minute |

A request over its limit SHALL be answered 429, with a `Retry-After` header in
whole seconds and a JSON `error` that tells the user to wait and try again. A
refused request has no effect.

The client IP SHALL be the connection's address. The `X-Real-IP` header SHALL be
used only when the connection comes from the loopback interface, where the
reverse proxy runs.

#### Scenario: Ordinary heavy editing is never limited

- **WHEN** a user patches a block in the Matrix, drags nodes, and edits a dozen
  sheet rows in a minute
- **THEN** no request is answered 429

#### Scenario: A write flood

- **WHEN** one user's client sends 500 writes in one second
- **THEN** at most about 110 of them take effect and the rest are answered 429
  with `Retry-After`

#### Scenario: Another user is unaffected

- **WHEN** one user is being answered 429 for writes
- **THEN** a different user's writes succeed

#### Scenario: Export loop

- **WHEN** a user requests the audio PDF 30 times in ten seconds
- **THEN** the first 20 are generated and the rest are answered 429

#### Scenario: A spoofed IP header from outside

- **WHEN** a client connecting from a non-loopback address sends a different
  `X-Real-IP` on each sign-in request
- **THEN** all of its requests share one bucket, keyed by its connection address
