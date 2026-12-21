package db

import (
	"database/sql"
	"errors"
	"testing"
	"time"
)

func TestSessionCreateLookupDelete(t *testing.T) {
	database := openTestDB(t)
	user, err := UpsertUserByGoogleSub(database, "sub-1", "person@example.com", "Person", "")
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}

	token, err := CreateSession(database, user.ID, time.Hour)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	if token == "" {
		t.Fatal("expected a non-empty token")
	}

	found, err := GetSessionUser(database, token, time.Hour)
	if err != nil {
		t.Fatalf("lookup session: %v", err)
	}
	if found.ID != user.ID {
		t.Errorf("lookup returned wrong user: %+v", found)
	}

	if err := DeleteSession(database, token); err != nil {
		t.Fatalf("delete session: %v", err)
	}
	if _, err := GetSessionUser(database, token, time.Hour); err == nil {
		t.Fatal("expected an error looking up a deleted session")
	}

	// Deleting again (or a token that never existed) is not an error —
	// logout is idempotent.
	if err := DeleteSession(database, token); err != nil {
		t.Errorf("repeat delete: %v", err)
	}
	if err := DeleteSession(database, "never-existed"); err != nil {
		t.Errorf("delete unknown token: %v", err)
	}
}

func TestSessionExpired(t *testing.T) {
	database := openTestDB(t)
	user, err := UpsertUserByGoogleSub(database, "sub-1", "person@example.com", "Person", "")
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}

	token, err := CreateSession(database, user.ID, -time.Minute)
	if err != nil {
		t.Fatalf("create expired session: %v", err)
	}

	if _, err := GetSessionUser(database, token, time.Hour); !errors.Is(err, sql.ErrNoRows) {
		t.Errorf("expected sql.ErrNoRows for an expired session, got: %v", err)
	}
}

func TestSessionIdle(t *testing.T) {
	database := openTestDB(t)
	user, err := UpsertUserByGoogleSub(database, "sub-1", "person@example.com", "Person", "")
	if err != nil {
		t.Fatal(err)
	}
	token, err := CreateSession(database, user.ID, 720*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	setLastSeen := func(ago time.Duration) {
		t.Helper()
		if _, err := database.Exec(`UPDATE sessions SET last_seen_at = ?`, time.Now().UTC().Add(-ago).Format(time.RFC3339)); err != nil {
			t.Fatal(err)
		}
	}

	setLastSeen(15 * 24 * time.Hour)
	if _, err := GetSessionUser(database, token, 14*24*time.Hour); !errors.Is(err, sql.ErrNoRows) {
		t.Errorf("a session unused for 15 days: err = %v, want sql.ErrNoRows", err)
	}

	setLastSeen(3 * 24 * time.Hour)
	if _, err := GetSessionUser(database, token, 14*24*time.Hour); err != nil {
		t.Errorf("a session used 3 days ago: %v", err)
	}
}

func lastSeen(t *testing.T, database *sql.DB) string {
	t.Helper()
	var v string
	if err := database.QueryRow(`SELECT last_seen_at FROM sessions`).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestTouchSessionAtMostHourly(t *testing.T) {
	database := openTestDB(t)
	user, _ := UpsertUserByGoogleSub(database, "sub-1", "person@example.com", "Person", "")
	token, _ := CreateSession(database, user.ID, time.Hour)

	recent := time.Now().UTC().Add(-30 * time.Minute).Format(time.RFC3339)
	if _, err := database.Exec(`UPDATE sessions SET last_seen_at = ?`, recent); err != nil {
		t.Fatal(err)
	}
	if err := TouchSession(database, token); err != nil {
		t.Fatal(err)
	}
	if got := lastSeen(t, database); got != recent {
		t.Errorf("touched within the hour: last_seen_at = %s, want it left at %s", got, recent)
	}

	stale := time.Now().UTC().Add(-2 * time.Hour).Format(time.RFC3339)
	if _, err := database.Exec(`UPDATE sessions SET last_seen_at = ?`, stale); err != nil {
		t.Fatal(err)
	}
	if err := TouchSession(database, token); err != nil {
		t.Fatal(err)
	}
	if got := lastSeen(t, database); got == stale {
		t.Error("a session last seen two hours ago was not touched")
	}
}

func TestDeleteExpiredSessions(t *testing.T) {
	database := openTestDB(t)
	user, _ := UpsertUserByGoogleSub(database, "sub-1", "person@example.com", "Person", "")
	if _, err := CreateSession(database, user.ID, -time.Minute); err != nil {
		t.Fatal(err)
	}
	live, _ := CreateSession(database, user.ID, time.Hour)
	if err := DeleteExpiredSessions(database); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := database.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Errorf("sessions left = %d, want only the live one", n)
	}
	if _, err := GetSessionUser(database, live, time.Hour); err != nil {
		t.Errorf("the live session stopped working: %v", err)
	}
}

// Migration 063: a session that existed before it counts as used at the
// moment of migration, so a deploy signs nobody out.
func TestSessionLastSeenMigrationKeepsSessionsWorking(t *testing.T) {
	database := openTestDB(t)
	user, _ := UpsertUserByGoogleSub(database, "sub-1", "person@example.com", "Person", "")
	execMigrationFile(t, database, "063_session_last_seen.down.sql")

	// A session as the code before 063 wrote it: no last_seen_at column.
	token := "pre-063-token"
	if _, err := database.Exec(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`,
		hashToken(token), user.ID, time.Now().UTC().Add(240*time.Hour).Format(time.RFC3339)); err != nil {
		t.Fatal(err)
	}

	execMigrationFile(t, database, "063_session_last_seen.up.sql")
	if _, err := GetSessionUser(database, token, 14*24*time.Hour); err != nil {
		t.Errorf("a session from before the migration stopped working: %v", err)
	}
}
