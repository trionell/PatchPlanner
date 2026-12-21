-- Slice 59: a session that goes unused for PATCHPLANNER_SESSION_IDLE stops
-- working. SQLite refuses ADD COLUMN with a non-constant default, so the
-- column is added bare and every existing session counts as used now — a
-- deploy signs nobody out. Same RFC 3339 text as expires_at.
ALTER TABLE sessions ADD COLUMN last_seen_at TEXT;
UPDATE sessions SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now');
