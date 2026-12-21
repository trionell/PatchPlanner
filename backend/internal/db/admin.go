package db

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/trionell/patchplanner/internal/domain"
)

// GetSignupMode reads the sign-up switch: domain.SignupOpen or SignupClosed.
func GetSignupMode(database *sql.DB) (string, error) {
	var mode string
	err := database.QueryRow(`SELECT value FROM app_settings WHERE key = 'signup'`).Scan(&mode)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.SignupClosed, nil
	}
	if err != nil {
		return "", fmt.Errorf("get sign-up mode: %w", err)
	}
	return mode, nil
}

func SetSignupMode(database *sql.DB, mode string) error {
	if _, err := database.Exec(`INSERT INTO app_settings (key, value) VALUES ('signup', ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value`, mode); err != nil {
		return fmt.Errorf("set sign-up mode: %w", err)
	}
	return nil
}

// SeedSignupList copies PATCHPLANNER_ALLOWED_EMAILS into the list the first
// time the server starts after Slice 60, and never again: from then on the
// list is the admin's to edit, and a stale env var must not undo a removal.
// It reports how many emails it added; zero on every start after the first.
func SeedSignupList(database *sql.DB, emails []string) (int, error) {
	tx, err := database.Begin()
	if err != nil {
		return 0, fmt.Errorf("begin seed: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	result, err := tx.Exec(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('signup_seeded', '1')`)
	if err != nil {
		return 0, fmt.Errorf("mark seeded: %w", err)
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return 0, nil
	}
	added := 0
	for _, email := range emails {
		r, err := tx.Exec(`INSERT OR IGNORE INTO signup_emails (email) VALUES (?)`, email)
		if err != nil {
			return 0, fmt.Errorf("seed %s: %w", email, err)
		}
		if n, _ := r.RowsAffected(); n == 0 {
			continue
		}
		added++
		if err := InsertAudit(tx, AuditRecord{Kind: domain.AuditListSeeded, SubjectEmail: email}); err != nil {
			return 0, err
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, fmt.Errorf("commit seed: %w", err)
	}
	return added, nil
}

func IsOnSignupList(database *sql.DB, email string) (bool, error) {
	var n int
	if err := database.QueryRow(`SELECT COUNT(*) FROM signup_emails WHERE email = ?`, email).Scan(&n); err != nil {
		return false, fmt.Errorf("check sign-up list: %w", err)
	}
	return n > 0, nil
}

// ListSignupEmails returns the list in the order it was added, newest first.
func ListSignupEmails(database *sql.DB) ([]domain.SignupEmail, error) {
	rows, err := database.Query(`
		SELECT s.email, s.added_at, COALESCE(u.email, '')
		FROM signup_emails s LEFT JOIN users u ON u.id = s.added_by_user_id
		ORDER BY s.added_at DESC, s.email ASC`)
	if err != nil {
		return nil, fmt.Errorf("list sign-up emails: %w", err)
	}
	defer rows.Close()
	list := make([]domain.SignupEmail, 0)
	for rows.Next() {
		var e domain.SignupEmail
		if err := rows.Scan(&e.Email, &e.AddedAt, &e.AddedBy); err != nil {
			return nil, fmt.Errorf("scan sign-up email: %w", err)
		}
		list = append(list, e)
	}
	return list, rows.Err()
}

// AddSignupEmails adds every email or none, and audits each one. The caller
// has already refused duplicates and invalid entries by name; the unique key
// is the backstop for a race between two admins.
func AddSignupEmails(database *sql.DB, emails []string, byUserID int64, byEmail, ip string) error {
	tx, err := database.Begin()
	if err != nil {
		return fmt.Errorf("begin add: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	for _, email := range emails {
		if _, err := tx.Exec(`INSERT INTO signup_emails (email, added_by_user_id) VALUES (?, ?)`, email, byUserID); err != nil {
			return fmt.Errorf("add %s: %w", email, err)
		}
		if err := InsertAudit(tx, AuditRecord{ActorUserID: byUserID, ActorEmail: byEmail, Kind: domain.AuditListAdded, SubjectEmail: email, IP: ip}); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// RemoveSignupEmail reports whether the email was on the list.
func RemoveSignupEmail(database *sql.DB, email string) (bool, error) {
	result, err := database.Exec(`DELETE FROM signup_emails WHERE email = ?`, email)
	if err != nil {
		return false, fmt.Errorf("remove sign-up email: %w", err)
	}
	n, _ := result.RowsAffected()
	return n > 0, nil
}

// MarkAdmin sets is_admin. Nothing in the app clears it (Slice 60 ruling).
func MarkAdmin(database *sql.DB, userID int64) error {
	if _, err := database.Exec(`UPDATE users SET is_admin = 1 WHERE id = ?`, userID); err != nil {
		return fmt.Errorf("mark admin: %w", err)
	}
	return nil
}

// ListAdminUsers returns every account with the counts the console shows,
// newest sign-up first. Counts only: no event or inventory name leaves here.
// A session counts as open by GetSessionUser's own test, idle limit included.
func ListAdminUsers(database *sql.DB, idle time.Duration) ([]domain.AdminUser, error) {
	now := time.Now().UTC()
	rows, err := database.Query(`
		SELECT u.id, u.email, u.name, u.created_at, u.last_login_at, u.is_admin, u.status,
			(SELECT COUNT(*) FROM events e WHERE e.owner_user_id = u.id),
			(SELECT COUNT(*) FROM inventories i WHERE i.owner_user_id = u.id),
			(SELECT COUNT(DISTINCT e.id) FROM events e JOIN event_memberships m ON m.event_id = e.id
				WHERE e.owner_user_id = u.id),
			(SELECT COUNT(DISTINCT m.user_id) FROM events e JOIN event_memberships m ON m.event_id = e.id
				WHERE e.owner_user_id = u.id),
			(SELECT COUNT(*) FROM event_memberships m WHERE m.user_id = u.id),
			(SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ? AND s.last_seen_at > ?)
		FROM users u
		ORDER BY u.created_at DESC, u.id DESC`, now.Format(time.RFC3339), now.Add(-idle).Format(time.RFC3339))
	if err != nil {
		return nil, fmt.Errorf("list admin users: %w", err)
	}
	defer rows.Close()
	users := make([]domain.AdminUser, 0)
	for rows.Next() {
		var u domain.AdminUser
		if err := rows.Scan(&u.ID, &u.Email, &u.Name, &u.CreatedAt, &u.LastLoginAt, &u.IsAdmin, &u.Status,
			&u.Events, &u.Inventories, &u.SharedEvents, &u.SharedWith, &u.MemberOf, &u.Sessions); err != nil {
			return nil, fmt.Errorf("scan admin user: %w", err)
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

// SetUserStatus moves an account between active and suspended, audited in
// the same transaction. Suspending deletes every session of the account,
// which is what makes the suspension take effect on the next request.
func SetUserStatus(database *sql.DB, userID int64, status string, audit AuditRecord) error {
	tx, err := database.Begin()
	if err != nil {
		return fmt.Errorf("begin status change: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.Exec(`UPDATE users SET status = ? WHERE id = ?`, status, userID); err != nil {
		return fmt.Errorf("set status: %w", err)
	}
	if status == domain.StatusSuspended {
		if _, err := tx.Exec(`DELETE FROM sessions WHERE user_id = ?`, userID); err != nil {
			return fmt.Errorf("end sessions: %w", err)
		}
	}
	if err := InsertAudit(tx, audit); err != nil {
		return err
	}
	return tx.Commit()
}

// DeleteAccount removes an account and everything it owns, in one
// transaction (Slice 61's rule, ruled 2026-12-21): every owned event,
// shared or not, and every owned inventory. Three references to users have
// no ON DELETE action, which is why the order below is not optional.
// Its audit rows keep their ids and lose the email.
func DeleteAccount(database *sql.DB, userID int64, email string, audit AuditRecord) error {
	tx, err := database.Begin()
	if err != nil {
		return fmt.Errorf("begin delete account: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	steps := []struct {
		what  string
		query string
		args  []any
	}{
		{"delete owned events", `DELETE FROM events WHERE owner_user_id = ?`, []any{userID}},
		// Events bind only to their owner's catalog, so after the line above
		// only legacy data can still bind one; the sign-in claim adopts it
		// for that event's owner.
		{"release bound inventories", `UPDATE inventories SET owner_user_id = NULL
			WHERE owner_user_id = ? AND EXISTS (SELECT 1 FROM events e WHERE e.inventory_id = inventories.id)`, []any{userID}},
		// Items and categories reference their inventory with no ON DELETE
		// action, so they go first; fixture modes and rent factors cascade.
		// Every event row that pointed at these items belonged to an owned
		// event, already deleted above.
		{"delete owned items", `DELETE FROM inventory_items
			WHERE inventory_id IN (SELECT id FROM inventories WHERE owner_user_id = ?)`, []any{userID}},
		{"delete owned categories", `DELETE FROM inventory_categories
			WHERE inventory_id IN (SELECT id FROM inventories WHERE owner_user_id = ?)`, []any{userID}},
		{"delete owned inventories", `DELETE FROM inventories WHERE owner_user_id = ?`, []any{userID}},
		{"clear invited_by", `UPDATE event_memberships SET invited_by_user_id = NULL WHERE invited_by_user_id = ?`, []any{userID}},
		{"remove from sign-up list", `DELETE FROM signup_emails WHERE email = ?`, []any{email}},
		// By email as well as id: a refusal before the account existed, or a
		// list entry, named the email with no id. Each gets the id so it still
		// reads "deleted account #N" rather than nothing.
		{"blank audit actor", `UPDATE audit_log SET actor_user_id = ?, actor_email = NULL
			WHERE actor_user_id = ? OR actor_email = ? COLLATE NOCASE`, []any{userID, userID, email}},
		{"blank audit subject", `UPDATE audit_log SET subject_user_id = ?, subject_email = NULL
			WHERE subject_user_id = ? OR subject_email = ? COLLATE NOCASE`, []any{userID, userID, email}},
		{"delete user", `DELETE FROM users WHERE id = ?`, []any{userID}},
	}
	for _, step := range steps {
		if _, err := tx.Exec(step.query, step.args...); err != nil {
			return fmt.Errorf("%s: %w", step.what, err)
		}
	}
	if err := InsertAudit(tx, audit); err != nil {
		return err
	}
	return tx.Commit()
}

// NormalizeEmail is the form the list stores and compares.
func NormalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}
