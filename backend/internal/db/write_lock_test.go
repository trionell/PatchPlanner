package db

import (
	"database/sql"
	"testing"
	"time"
)

// holdWriteLock takes the write lock on a connection of its own and returns
// what lets it go.
func holdWriteLock(t *testing.T, database *sql.DB) (release func()) {
	t.Helper()
	tx, err := database.Begin()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback() })
	if _, err := tx.Exec(`UPDATE events SET notes = 'held'`); err != nil {
		t.Fatal(err)
	}
	return func() { _ = tx.Rollback() }
}

// TestReadFirstTransactionWaitsForTheWriteLock: a transaction that reads before
// it writes waits its turn behind another writer instead of failing (D15).
func TestReadFirstTransactionWaitsForTheWriteLock(t *testing.T) {
	database := openTestDB(t)
	eventID := createTestEvent(t, database)

	release := holdWriteLock(t, database)
	timer := time.AfterFunc(200*time.Millisecond, release)
	defer timer.Stop()
	if _, err := CreateStagePlot(database, eventID, "Main stage"); err != nil {
		t.Fatalf("create stage plot behind another writer: %v", err)
	}
}

// TestTouchSessionWithinTheHourTakesNoLock: an UPDATE takes the write lock even
// when it matches no row, so a fresh session must not reach one (D15).
func TestTouchSessionWithinTheHourTakesNoLock(t *testing.T) {
	database := openTestDB(t)
	createTestEvent(t, database)
	user, err := UpsertUserByGoogleSub(database, "sub-1", "person@example.com", "Person", "")
	if err != nil {
		t.Fatal(err)
	}
	token, err := CreateSession(database, user.ID, time.Hour)
	if err != nil {
		t.Fatal(err)
	}

	holdWriteLock(t, database)
	if err := TouchSession(database, token); err != nil {
		t.Errorf("touch a fresh session behind another writer: %v", err)
	}
}
