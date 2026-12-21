-- Slice 62: invite links. Only a hash of the token is stored, so the address is
-- shown once and a leaked database lets nobody join. A revoked or used-up link
-- keeps its row: the landing tells "turned off" and "already used" apart from a
-- link that never existed. A link outlives its maker's account (SET NULL).
CREATE TABLE event_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('contributor', 'viewer')),
  locked_email TEXT COLLATE NOCASE,
  single_use INTEGER NOT NULL,
  use_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_event_invites_event ON event_invites(event_id);
