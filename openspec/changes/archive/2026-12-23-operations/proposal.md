## Why

Sign-up is about to open to anyone, and today nobody would know if the site went
down, a request failed or a backup stopped. The backups sit on the same disk as
the database, so losing the VPS loses both.

## What Changes

- **Backups leave the VPS.** Each night an encrypted copy goes to Cloudflare R2
  (EU jurisdiction). A restore script fetches one back and checks it.
- **Monitoring in Grafana Cloud** (free tier, EU Sweden), sent by Grafana Alloy:
  - the binary serves Prometheus metrics on a separate loopback address;
  - the binary logs each API request by route pattern, never by path;
  - alerts go to Discord: site down, 5xx, no backup for 26 hours, no data.
- **A panic answers 500** and is logged and counted. Today it drops the connection.
- **`/health` checks the database**, so the uptime check sees more than a running
  process.
- **Web server logs are kept 14 days**, as the privacy policy promises, and stay
  on the VPS.
- **Privacy policy version 2** names Cloudflare and Grafana Labs. Everyone
  accepts it once.
- **A committed database backup** is untracked and purged from the history.
- **A runbook** for the steps only the operator can do: accounts, VPS setup, the
  restore drill, moving the Google OAuth client to Production, opening sign-up.

## Capabilities

### New Capabilities

- `service-monitoring`: request log, metrics, health and alerts, and what
  personal data must never leave the server in them.
- `data-backup`: off-site encrypted backups, their retention, and restoring.

### Modified Capabilities

None. The sign-up switch is used, not changed. The policy is new text under the
existing `legal-documents` rules.

## Non-goals

- Sending web server logs to Grafana. They hold IP addresses and invite links.
- Tracing, dashboards as code, and on-call rotation.
- D11 (SQLITE_BUSY on the audio patch load) and D7, which are their own work.

## Constitution Check

- **I, II, IV**: no domain, extensibility or rental change.
- **III**: still one binary. The metrics listener is a second port in it.
- **V, Pragmatic Simplicity**: one new Go module, `prometheus/client_golang`. It
  is the standard client, and it brings the runtime and process metrics that
  hand-written text output would not. Alerts are one rules file, not Terraform.

No deviations.

## Impact

- Backend: `cmd/main.go`; new `internal/api/middleware/observe.go`; new
  `internal/logscrub`.
- Env: new optional `PATCHPLANNER_METRICS_ADDR` (off when empty).
- `deploy/`: backup and restore scripts, systemd units, Alloy config, alert
  rules, log rotation, `OPERATIONS.md`.
- `legal/privacy-policy.md` and its change note. No migration, no UI change.
