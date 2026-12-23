package db

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"time"

	"github.com/trionell/patchplanner/internal/domain"
)

// CreateSession issues a new opaque session token for userID, valid for ttl.
// Only the SHA-256 hash of the token is stored — a DB file leak/backup
// can't be replayed as a live cookie — so the raw token is returned once
// and never persisted.
func CreateSession(database *sql.DB, userID int64, ttl time.Duration) (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate session token: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(raw)

	now := time.Now().UTC()
	_, err := database.Exec(`INSERT INTO sessions (token_hash, user_id, expires_at, last_seen_at) VALUES (?, ?, ?, ?)`,
		hashToken(token), userID, now.Add(ttl).Format(time.RFC3339), now.Format(time.RFC3339))
	if err != nil {
		return "", fmt.Errorf("create session: %w", err)
	}
	return token, nil
}

// GetSessionUser resolves a raw session token to its user, rejecting
// unknown sessions, expired ones, ones unused for longer than idle, and any
// session of a suspended account with sql.ErrNoRows. Suspending deletes the
// sessions; the status test is the second lock on the same door.
func GetSessionUser(database *sql.DB, token string, idle time.Duration) (domain.User, error) {
	now := time.Now().UTC()
	row := database.QueryRow(`
		SELECT `+userColumnsPrefixed("u")+`
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = ? AND s.expires_at > ? AND s.last_seen_at > ? AND u.status = 'active'`,
		hashToken(token), now.Format(time.RFC3339), now.Add(-idle).Format(time.RFC3339))
	return scanUser(row)
}

// SessionTouchInterval is how stale last_seen_at may get before a request
// rewrites it. An hour of slack on a 14-day idle limit costs nothing, and it
// keeps ordinary use from turning every read into a write.
const SessionTouchInterval = time.Hour

// TouchSession records that the session was used, at most once per
// SessionTouchInterval.
func TouchSession(database *sql.DB, token string) error {
	now := time.Now().UTC()
	hash, staleBefore := hashToken(token), now.Add(-SessionTouchInterval).Format(time.RFC3339)
	// Asked first, because an UPDATE takes the write lock even when it matches
	// no row, and this runs on every request (D15).
	var stale bool
	if err := database.QueryRow(`SELECT EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND last_seen_at < ?)`, hash, staleBefore).Scan(&stale); err != nil {
		return fmt.Errorf("check session use: %w", err)
	}
	if !stale {
		return nil
	}
	if _, err := database.Exec(`UPDATE sessions SET last_seen_at = ? WHERE token_hash = ? AND last_seen_at < ?`,
		now.Format(time.RFC3339), hash, staleBefore); err != nil {
		return fmt.Errorf("touch session: %w", err)
	}
	return nil
}

// DeleteExpiredSessions removes every session past its absolute expiry. It
// runs on sign-in, which is rare enough to need no scheduler.
func DeleteExpiredSessions(database *sql.DB) error {
	if _, err := database.Exec(`DELETE FROM sessions WHERE expires_at <= ?`, time.Now().UTC().Format(time.RFC3339)); err != nil {
		return fmt.Errorf("delete expired sessions: %w", err)
	}
	return nil
}

// DeleteSession removes the session for token, if any. Deleting an
// unknown token is not an error (logout is idempotent).
func DeleteSession(database *sql.DB, token string) error {
	if _, err := database.Exec(`DELETE FROM sessions WHERE token_hash = ?`, hashToken(token)); err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func userColumnsPrefixed(alias string) string {
	return alias + ".id, " + alias + ".google_sub, " + alias + ".email, " + alias + ".name, " +
		"COALESCE(" + alias + ".picture_url, ''), " + alias + ".created_at, " + alias + ".last_login_at, " +
		alias + ".is_admin, " + alias + ".status"
}
