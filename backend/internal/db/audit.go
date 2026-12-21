package db

import (
	"database/sql"
	"fmt"
	"time"

	"github.com/trionell/patchplanner/internal/domain"
)

// AuditRecord is what a caller hands InsertAudit. Zero ids and empty
// emails are stored as NULL.
type AuditRecord struct {
	ActorUserID   int64
	ActorEmail    string
	Kind          string
	SubjectUserID int64
	SubjectEmail  string
	IP            string
}

// InsertAudit takes an execer (pricing.go) so a row can be written inside
// the transaction that does what it records.
func InsertAudit(database execer, rec AuditRecord) error {
	_, err := database.Exec(`
		INSERT INTO audit_log (actor_user_id, actor_email, kind, subject_user_id, subject_email, ip)
		VALUES (?, ?, ?, ?, ?, ?)`,
		nullID(rec.ActorUserID), nullString(rec.ActorEmail), rec.Kind,
		nullID(rec.SubjectUserID), nullString(rec.SubjectEmail), rec.IP)
	if err != nil {
		return fmt.Errorf("insert audit row: %w", err)
	}
	return nil
}

// signInKinds are the rows the log's "Sign-ins" filter shows; every other
// kind is an admin action.
var signInKinds = []string{domain.AuditSignedIn, domain.AuditSignedUp, domain.AuditRefusedSuspended, domain.AuditRefusedNotListed}

// ListAudit returns the newest rows first, at most limit of them. kind is
// "all", "admin" or "signin"; email, when set, matches actor or subject
// case-insensitively.
func ListAudit(database *sql.DB, kind, email string, limit int) ([]domain.AuditEntry, error) {
	query := `SELECT id, at, actor_user_id, COALESCE(actor_email, ''), kind, subject_user_id, COALESCE(subject_email, ''), ip
		FROM audit_log WHERE 1 = 1`
	args := []any{}
	switch kind {
	case "signin":
		query += ` AND kind IN (?, ?, ?, ?)`
	case "admin":
		query += ` AND kind NOT IN (?, ?, ?, ?)`
	}
	if kind == "signin" || kind == "admin" {
		for _, k := range signInKinds {
			args = append(args, k)
		}
	}
	if email != "" {
		query += ` AND (actor_email = ? COLLATE NOCASE OR subject_email = ? COLLATE NOCASE)`
		args = append(args, email, email)
	}
	query += ` ORDER BY at DESC, id DESC LIMIT ?`
	args = append(args, limit)

	rows, err := database.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("list audit: %w", err)
	}
	defer rows.Close()
	entries := make([]domain.AuditEntry, 0)
	for rows.Next() {
		var e domain.AuditEntry
		var actor, subject sql.NullInt64
		if err := rows.Scan(&e.ID, &e.At, &actor, &e.ActorEmail, &e.Kind, &subject, &e.SubjectEmail, &e.IP); err != nil {
			return nil, fmt.Errorf("scan audit row: %w", err)
		}
		e.ActorUserID = int64PtrFromNull(actor)
		e.SubjectUserID = int64PtrFromNull(subject)
		entries = append(entries, e)
	}
	return entries, rows.Err()
}

// AuditRetention is how long the log keeps a row: the privacy policy's
// twelve months for security records.
const AuditRetention = 365 * 24 * time.Hour

// PurgeOldAudit removes rows older than AuditRetention. Like expired
// sessions it runs at sign-in, which is frequent enough to need no scheduler.
func PurgeOldAudit(database *sql.DB) error {
	cutoff := time.Now().UTC().Add(-AuditRetention).Format(time.RFC3339)
	if _, err := database.Exec(`DELETE FROM audit_log WHERE at < ?`, cutoff); err != nil {
		return fmt.Errorf("purge audit log: %w", err)
	}
	return nil
}

func nullID(id int64) sql.NullInt64 {
	return sql.NullInt64{Int64: id, Valid: id != 0}
}
