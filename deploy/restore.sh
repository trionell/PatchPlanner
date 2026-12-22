#!/usr/bin/env bash
# Fetches a PatchPlanner backup into a new file and checks it. It never touches
# the live database: deploy/OPERATIONS.md says how to put the file into use.
#
# Usage: restore.sh <target-file> [backup-name]     (newest when no name is given)
#        restore.sh --list
set -euo pipefail

REMOTE="${REMOTE:-patchplanner-backup:}"
export RCLONE_CONFIG="${RCLONE_CONFIG:-/etc/patchplanner/rclone.conf}"

list() { rclone lsf --files-only "$REMOTE" | grep -E '^patchplanner-.*\.db\.gz$' | sort; }

if [ "${1:-}" = "--list" ]; then
  list
  exit 0
fi

target="${1:-}"
if [ -z "$target" ]; then
  echo "usage: restore.sh <target-file> [backup-name] | --list" >&2
  exit 1
fi
if [ -e "$target" ]; then
  echo "error: '$target' already exists; nothing was changed" >&2
  exit 1
fi

# || true: an empty store must reach the message below.
name="${2:-$(list | tail -n1 || true)}"
if [ -z "$name" ]; then
  echo "error: no backup found in $REMOTE" >&2
  exit 1
fi

umask 077
work="$(mktemp -d "$(dirname "$target")/.restore.XXXXXX")"
trap 'rm -rf "$work"' EXIT
rclone copyto "$REMOTE$name" "$work/restored.db.gz"
gunzip "$work/restored.db.gz"
check="$(sqlite3 -readonly "$work/restored.db" "PRAGMA integrity_check;")"
if [ "$check" != "ok" ]; then
  echo "error: $name failed its integrity check: $check" >&2
  exit 1
fi
counts="$(sqlite3 -readonly "$work/restored.db" \
  "SELECT (SELECT COUNT(*) FROM users) || ' accounts, ' || (SELECT COUNT(*) FROM events) || ' events, schema ' || (SELECT version FROM schema_migrations);")"
# -n: a file that appeared at the target meanwhile is still not overwritten.
mv -n "$work/restored.db" "$target"
if [ -e "$work/restored.db" ]; then
  echo "error: '$target' appeared during the restore; nothing was changed" >&2
  exit 1
fi
echo "restored $name to $target: $counts"
