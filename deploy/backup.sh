#!/usr/bin/env bash
# Nightly off-site backup of the PatchPlanner database. Run by
# patchplanner-backup.timer; set up in deploy/OPERATIONS.md.
#
# Copies the live database, checks the copy, uploads it encrypted, compares the
# upload with the original, and only then deletes old copies and records the
# success. Any failure stops the run before that, so the last success keeps its
# time and the backup alert fires once it is too old.
set -euo pipefail

DB_PATH="${DB_PATH:-/var/lib/patchplanner/patchplanner.db}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/patchplanner}"
# An rclone "crypt" remote: names and contents are encrypted before they leave.
REMOTE="${REMOTE:-patchplanner-backup:}"
METRICS_DIR="${METRICS_DIR:-/var/lib/patchplanner-metrics}"
export RCLONE_CONFIG="${RCLONE_CONFIG:-/etc/patchplanner/rclone.conf}"

# The privacy policy promises 30 days. 28 leaves room for a missed night.
KEEP_REMOTE_DAYS=28
KEEP_LOCAL_DAYS=7

umask 077
mkdir -p "$BACKUP_DIR"
# A run that was killed cannot clean up, and what it leaves is a whole database.
find "$BACKUP_DIR" -maxdepth 1 -type d -name '.work.*' -mmin +120 -exec rm -rf {} +
work="$(mktemp -d "$BACKUP_DIR/.work.XXXXXX")"
trap 'rm -rf "$work"' EXIT

name="patchplanner-$(date -u +%Y-%m-%dT%H%M%SZ).db"

# .backup is safe against a live database; cp could catch it halfway through a write.
# -readonly also stops sqlite3 from creating an empty database at a wrong path.
sqlite3 -readonly -cmd ".timeout 10000" "$DB_PATH" ".backup '$work/$name'"
check="$(sqlite3 -readonly "$work/$name" "PRAGMA integrity_check;")"
if [ "$check" != "ok" ]; then
  echo "error: the copy failed its integrity check: $check" >&2
  exit 1
fi
# A file with no accounts is not our database, however sound it is.
users="$(sqlite3 -readonly "$work/$name" "SELECT COUNT(*) FROM users;")"
if [ "$users" -eq 0 ]; then
  echo "error: the copy holds no accounts" >&2
  exit 1
fi

gzip "$work/$name"
name="$name.gz"
rclone copyto "$work/$name" "$REMOTE$name"
rclone cryptcheck "$work" "$REMOTE" --include "/$name" --one-way
mv "$work/$name" "$BACKUP_DIR/$name"

# Age comes from the name: `find -mtime +30` rounds down and keeps 31-day-old files.
older_than() {
  local cutoff copy day
  cutoff="$(date -u -d "$1 days ago" +%Y-%m-%d)"
  while read -r copy; do
    [[ "$copy" =~ ^patchplanner-([0-9]{4}-[0-9]{2}-[0-9]{2})T[0-9]{6}Z\.db\.gz$ ]] || continue
    day="${BASH_REMATCH[1]}"
    if [[ "$day" < "$cutoff" ]]; then echo "$copy"; fi
  done
}
stored="$(rclone lsf --files-only "$REMOTE")"
for old in $(older_than "$KEEP_REMOTE_DAYS" <<<"$stored"); do
  rclone deletefile "$REMOTE$old"
done
for old in $(ls -1 "$BACKUP_DIR" | older_than "$KEEP_LOCAL_DAYS"); do
  rm -f -- "$BACKUP_DIR/$old"
done

# Alloy reads this file. Written aside and moved, so it never reads half of it.
mkdir -p -m 755 "$METRICS_DIR"
metric="$(mktemp "$METRICS_DIR/.backup.XXXXXX")"
cat >"$metric" <<EOF
# HELP patchplanner_backup_last_success_timestamp_seconds When the last verified off-site backup finished.
# TYPE patchplanner_backup_last_success_timestamp_seconds gauge
patchplanner_backup_last_success_timestamp_seconds $(date +%s)
EOF
chmod 644 "$metric"
mv "$metric" "$METRICS_DIR/backup.prom"

echo "backed up $name"
