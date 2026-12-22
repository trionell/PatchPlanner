## Context

One Go process behind nginx on an Ubuntu VPS; SQLite on local disk; deploys by
GitHub Actions. 332 handler sites answer 500, nearly all with `err.Error()` in the
body, and none of them logs it.

## Goals / Non-Goals

**Goals:** the binary can be observed without editing those 332 sites; every
script and config is tested off the VPS.

**Non-Goals:** managing the VPS from this repository. The operator installs the
files in `deploy/`, as before.

## Decisions

**D1. One outermost middleware does log, metrics and panics.** Its response writer
keeps up to 1 KiB of the body once the status is 5xx, so the logged cause is the
message the handler already sent. The alternative, a log call in `writeError`,
misses the middleware's own refusals and has no request.

**D2. Route pattern, never path.** chi fills the pattern in while routing, and the
middleware reads it afterwards. An unmatched path is labelled `static` and an
unknown method `other`, so clients cannot create series. Durations are a histogram
by method only; per-route durations are in the log.

**D3. Scrubbing sits in the log handler**, on every string and error value, so a
later log call cannot forget it. Alloy repeats it for lines that do not pass the
handler, such as a runtime crash.

**D4. Metrics on a second listener.** nginx proxies the whole public port, so a
`/metrics` route there would be public the day a config line is forgotten. A
non-loopback address stops the start.

**D5. rclone with a `crypt` remote over R2.** It encrypts names and content, talks
to any S3 store, and is one package. The password lives in
`/etc/patchplanner/rclone.conf` and in the operator's password manager: without it
the backups are unreadable. `rclone cryptcheck` compares the upload.

**D6. Age is read from the file name's date**, not the modification time, which
`-mtime +30` rounds down to keep 31-day-old files. The job keeps 28 days, so a
nightly run, or one missed night, stays inside 30. On the server it keeps 7.

A server that stops backing up for good would leave copies past 30 days. The R2
bucket's lifecycle rule cannot cover that without also emptying the store when
backups fail, which is worse. The alert covers it.

**D7. The backup reports by a metric file** that Alloy's textfile collector reads.
The alert is on the age of the last success, so a run that never happened alerts
too. A failed run writes nothing.

**D8. Alerts are Prometheus rules**, imported into Grafana Cloud. `promtool` tests
them against made-up series, which a hand-clicked rule would never get.

**D9. A systemd timer replaces cron**, for `Persistent=true` and the journal.

## Risks / Trade-offs

- [The VPS holds a key that can delete the backups] → the key is limited to the one
  bucket. An intruder with root could still delete them. Accepted at this size.
- [Free-tier overage drops data] → one app is a few hundred series and far below
  50 GB of logs. The no-data alert shows a cut-off.
- [Grafana's DPA may not cover free accounts] → no personal data is sent; the
  policy names them anyway. The runbook has the operator ask.
- [A 503 from `/health` rolls a deploy back] → wanted: a binary that cannot read
  its database is not healthy.

## Migration Plan

1. Merge and deploy. Nothing new runs until the operator sets it up.
2. Operator follows `deploy/OPERATIONS.md` in order: storage, backup, restore
   drill, Grafana, logs, then Google, then the switch.

The policy names Cloudflare and Grafana before either is in use, which is the safe
order. Roll back by unsetting the metrics address and disabling the timer.
