-- Slice 60: an admin role, account status, the sign-up switch and list, and
-- an audit log. is_admin is set from PATCHPLANNER_ADMIN_EMAILS at sign-in and
-- never cleared by the app; the sign-up list is seeded once from
-- PATCHPLANNER_ALLOWED_EMAILS by cmd/main.go, which a migration cannot read.
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'suspended'));

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_settings (key, value) VALUES ('signup', 'closed');

-- added_by_user_id NULL means the server seeded it.
CREATE TABLE signup_emails (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- No foreign keys: a row outlives the account it names, which keeps its id
-- and loses its email when the account is deleted. A refused stranger has an
-- email and no id.
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  actor_user_id INTEGER,
  actor_email TEXT,
  kind TEXT NOT NULL,
  subject_user_id INTEGER,
  subject_email TEXT,
  ip TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_audit_log_at ON audit_log(at);
