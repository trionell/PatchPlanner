## 1. Repository

- [x] 1.1 Untrack the committed database backup and ignore copies like it
- [x] 1.2 Purge both database files from the history and force-push, with the user's approval
- [x] 1.3 Dependabot's branches on the old history are gone from GitHub

## 2. Backend

- [x] 2.1 `internal/logscrub`: slog handler option that replaces emails and IPs; tests
- [x] 2.2 `middleware/observe.go`: request log, metrics, panic recovery; tests per spec scenario
- [x] 2.3 `/health` queries the database, 503 on failure; test
- [x] 2.4 `cmd/main.go`: wiring, `PATCHPLANNER_METRICS_ADDR` with the loopback check; test

## 3. Deploy files

- [x] 3.1 `backup.sh` and `restore.sh`, replacing `backup.sh.example`, with service and timer units
- [x] 3.2 Drill both locally with a real rclone crypt remote: success, damaged database, refused upload, retention, no overwrite
- [x] 3.3 `config.alloy`, checked with the real Alloy binary against the real app
- [x] 3.4 `alerts.yml` with `promtool` tests for each alert
- [x] 3.5 nginx log rotation that deletes within 14 days

## 4. Documents

- [x] 4.1 Privacy policy version 2 and its change note; `make sync-legal`
- [x] 4.2 `deploy/OPERATIONS.md`; point the README and the old quickstart at it

## 5. Verification

- [x] 5.1 All Gates and `golangci-lint`
- [x] 5.2 `reviewer` agent; fix what it finds
- [x] 5.3 ROADMAP.md

## 6. Operator, after the merge

- [ ] 6.1 R2 bucket, first real backup, and the restore drill written down
- [ ] 6.2 Grafana Cloud stack, Alloy, uptime check, and one test alert seen in Discord
- [ ] 6.3 Log rotation installed
- [ ] 6.4 Google OAuth client in Production
- [ ] 6.5 Sign-up opened
