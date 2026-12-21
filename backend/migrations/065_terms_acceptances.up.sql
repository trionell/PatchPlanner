-- Slice 61: which versions of the terms and the privacy policy an account
-- accepted, and when. Every acceptance is kept; the latest decides whether the
-- accept step stands in front of the app. Deleted with the account.
CREATE TABLE terms_acceptances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  terms_version INTEGER NOT NULL,
  privacy_version INTEGER NOT NULL,
  accepted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX idx_terms_acceptances_user ON terms_acceptances(user_id, id);
