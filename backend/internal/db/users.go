package db

import (
	"database/sql"
	"fmt"

	"github.com/trionell/patchplanner/internal/domain"
)

const userColumns = `id, google_sub, email, name, COALESCE(picture_url, ''), created_at, last_login_at, is_admin, status`

// UpsertUserByGoogleSub creates or updates the user identified by Google's
// stable, immutable account id. Email/name/picture refresh from the profile
// on every call (edge case: a person's name/picture changes on the Google
// side between visits), and last_login_at bumps to now.
func UpsertUserByGoogleSub(database *sql.DB, googleSub, email, name, pictureURL string) (domain.User, error) {
	_, err := database.Exec(`
		INSERT INTO users (google_sub, email, name, picture_url, last_login_at)
		VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(google_sub) DO UPDATE SET
			email = excluded.email,
			name = excluded.name,
			picture_url = excluded.picture_url,
			last_login_at = CURRENT_TIMESTAMP`,
		googleSub, email, name, nullString(pictureURL))
	if err != nil {
		return domain.User{}, fmt.Errorf("upsert user: %w", err)
	}
	return GetUserByGoogleSub(database, googleSub)
}

func GetUserByID(database *sql.DB, id int64) (domain.User, error) {
	row := database.QueryRow(`SELECT `+userColumns+` FROM users WHERE id = ?`, id)
	return scanUser(row)
}

// ListCoMembers returns the accounts that share at least one event with
// userID, in either direction and any role, ordered by name — the Sharing
// drawer's picker (Slice 62). Once sign-up is open, "every account" would hand
// every stranger's name and email to every other stranger.
func ListCoMembers(database *sql.DB, userID int64) ([]domain.User, error) {
	rows, err := database.Query(`
		WITH mine AS (
			SELECT id AS event_id FROM events WHERE owner_user_id = ?
			UNION SELECT event_id FROM event_memberships WHERE user_id = ?
		), people AS (
			SELECT owner_user_id AS user_id FROM events WHERE id IN (SELECT event_id FROM mine)
			UNION SELECT user_id FROM event_memberships WHERE event_id IN (SELECT event_id FROM mine)
		)
		SELECT `+userColumns+` FROM users
		WHERE id IN (SELECT user_id FROM people) AND id <> ?
		ORDER BY name ASC`, userID, userID, userID)
	if err != nil {
		return nil, fmt.Errorf("list co-members: %w", err)
	}
	defer rows.Close()

	users := make([]domain.User, 0)
	for rows.Next() {
		user, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, user)
	}
	return users, rows.Err()
}

func GetUserByGoogleSub(database *sql.DB, googleSub string) (domain.User, error) {
	row := database.QueryRow(`SELECT `+userColumns+` FROM users WHERE google_sub = ?`, googleSub)
	return scanUser(row)
}

func scanUser(row scanner) (domain.User, error) {
	var user domain.User
	if err := row.Scan(&user.ID, &user.GoogleSub, &user.Email, &user.Name, &user.PictureURL, &user.CreatedAt, &user.LastLoginAt, &user.IsAdmin, &user.Status); err != nil {
		return domain.User{}, fmt.Errorf("scan user: %w", err)
	}
	return user, nil
}

// SharesAnEvent reports whether a and b are both on at least one event, in
// any role — the rule the direct add enforces, so a guessed user id cannot
// put a stranger on an event and read their name and email off the members
// list.
func SharesAnEvent(database *sql.DB, a, b int64) (bool, error) {
	var found int
	err := database.QueryRow(`
		WITH people AS (
			SELECT id AS event_id, owner_user_id AS user_id FROM events
			UNION ALL SELECT event_id, user_id FROM event_memberships
		)
		SELECT 1 FROM people pa JOIN people pb ON pa.event_id = pb.event_id
		WHERE pa.user_id = ? AND pb.user_id = ? LIMIT 1`, a, b).Scan(&found)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("check shared event: %w", err)
	}
	return true, nil
}

// SetEmailVerified records whether Google vouched for the account's email at
// this sign-in. Only a verified email satisfies a link locked to it (Slice 62).
func SetEmailVerified(database *sql.DB, userID int64, verified bool) error {
	if _, err := database.Exec(`UPDATE users SET email_verified = ? WHERE id = ?`, boolInt(verified), userID); err != nil {
		return fmt.Errorf("set email verified: %w", err)
	}
	return nil
}
