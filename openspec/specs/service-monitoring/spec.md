# service-monitoring Specification

## Purpose
Lets the operator learn that the service is failing before a user reports it,
without personal data leaving the server to do so.
## Requirements
### Requirement: Each API request is logged without personal data

The server SHALL log one line per API request with its method, route pattern,
status and duration. The line SHALL NOT hold the request path, the query, the
client address or the user. Requests for the health check and for static files
SHALL be logged only when they fail with a 5xx.

#### Scenario: An invite link is opened

- **WHEN** someone requests an invite whose token is `s3cret`
- **THEN** the line names the route pattern and `s3cret` appears nowhere in it

### Requirement: Server errors are logged with their cause

A response with a 5xx status SHALL be logged as an error together with its cause.
The client SHALL receive a sentence written for the user, and nothing from the
cause. Every log line the server writes SHALL have email addresses
and IP addresses replaced before it is written.

#### Scenario: A database failure

- **WHEN** a request fails with 500 because of `database is locked`
- **THEN** an error line holds the route pattern, 500 and `database is locked`
- **AND** the response does not hold `database is locked`

#### Scenario: An address in an error

- **WHEN** an error message holds `anna@example.com` and `203.0.113.7`
- **THEN** the log line holds neither

### Requirement: A panic is a server error

A panic while handling a request SHALL be logged with its stack and counted as a
500. If nothing has been sent yet, the client SHALL receive a 500 with a JSON error
that reveals nothing about the panic.

#### Scenario: A handler panics

- **WHEN** a handler panics before it writes
- **THEN** the client receives 500 with a generic message, and the next request works

### Requirement: Metrics are served to the server itself only

When `PATCHPLANNER_METRICS_ADDR` is set, the server SHALL serve Prometheus metrics
at `/metrics` on that address, and SHALL refuse to start if the address is not a
loopback address. When it is empty no metrics are served. The public address SHALL
NOT serve metrics in either case.

Metrics SHALL count requests by method, route pattern and status, and record their
durations. A label SHALL NOT hold a value a client can choose freely.

#### Scenario: A public metrics address

- **WHEN** the server starts with `PATCHPLANNER_METRICS_ADDR=:9100`
- **THEN** it exits with an error that names the variable

#### Scenario: Made-up paths and methods

- **WHEN** a client requests many paths and methods that do not exist
- **THEN** the number of time series does not grow with them

### Requirement: The health check covers the database

`GET /health` SHALL answer 200 only when the database answers a query within two
seconds, and 503 otherwise.

#### Scenario: The database is gone

- **WHEN** the database cannot be queried
- **THEN** `/health` answers 503

### Requirement: The operator is alerted

An alert SHALL reach the operator's Discord channel when:

- the public site fails its outside check for 3 minutes;
- the server answers 5xx at least 3 times within 10 minutes;
- no backup has succeeded for 26 hours;
- the server's metrics stop arriving for 10 minutes.

An alert SHALL carry no user data.

#### Scenario: The backup never ran

- **WHEN** the backup job is disabled and 26 hours pass since the last success
- **THEN** the backup alert fires, although nothing failed

#### Scenario: The whole server is off

- **WHEN** the VPS stops sending metrics
- **THEN** the no-data alert fires

### Requirement: Web server logs are kept 14 days

Web server logs SHALL be deleted within 14 days and SHALL NOT be sent off the server.

#### Scenario: An old log

- **WHEN** a log line is 14 days old
- **THEN** the file that held it is gone from the server

