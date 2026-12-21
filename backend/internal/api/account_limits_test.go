package api

import (
	"database/sql"
	"net/http"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/db"
)

func testOwnerID(t *testing.T, database *sql.DB) int64 {
	t.Helper()
	var id int64
	if err := database.QueryRow(`SELECT id FROM users WHERE google_sub = 'test-google-sub'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

// seedOwnedEvents inserts n events owned by ownerID straight into the
// database; going through the API would spend the write limit on setup.
func seedOwnedEvents(t *testing.T, database *sql.DB, ownerID int64, n int) []int64 {
	t.Helper()
	ids := make([]int64, 0, n)
	for range n {
		result, err := database.Exec(`INSERT INTO events (name, owner_user_id) VALUES ('Seeded', ?)`, ownerID)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := result.LastInsertId()
		ids = append(ids, id)
	}
	return ids
}

func TestEventCap(t *testing.T) {
	server, database := newTestServer(t)
	owner := testOwnerID(t, database)
	create := map[string]any{"name": "One more", "inventoryId": testOwnerInventoryID(t, server.URL)}

	seedOwnedEvents(t, database, owner, maxOwnedEvents-1)
	if status, raw := doJSON(t, http.MethodPost, server.URL+"/events", create); status != http.StatusCreated {
		t.Fatalf("event %d: status %d %s", maxOwnedEvents, status, raw)
	}

	before := countEvents(t, database)
	status, raw := doJSON(t, http.MethodPost, server.URL+"/events", create)
	if status != http.StatusForbidden {
		t.Fatalf("event %d: status %d, want 403", maxOwnedEvents+1, status)
	}
	if !strings.Contains(string(raw), "You can own at most 500 events.") {
		t.Errorf("body = %s, want the limit named", raw)
	}
	if after := countEvents(t, database); after != before {
		t.Errorf("a refused create wrote an event")
	}
}

func TestSharedEventsDoNotCountTowardsTheCap(t *testing.T) {
	server, database := newTestServer(t)
	member := testOwnerID(t, database)
	other, err := db.UpsertUserByGoogleSub(database, "other-sub", "other@example.com", "Other", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range seedOwnedEvents(t, database, other.ID, maxOwnedEvents+10) {
		if _, err := database.Exec(`INSERT INTO event_memberships (event_id, user_id, role) VALUES (?, ?, 'contributor')`, id, member); err != nil {
			t.Fatal(err)
		}
	}
	create := map[string]any{"name": "Mine", "inventoryId": testOwnerInventoryID(t, server.URL)}
	if status, raw := doJSON(t, http.MethodPost, server.URL+"/events", create); status != http.StatusCreated {
		t.Errorf("status %d %s, want 201", status, raw)
	}
}

func TestInventoryCap(t *testing.T) {
	server, database := newTestServer(t)
	owner := testOwnerID(t, database)
	// seedSession gave the test owner one already.
	for range maxOwnedInventories - 2 {
		if _, err := db.CreateInventory(database, owner, "Seeded"); err != nil {
			t.Fatal(err)
		}
	}
	if status, raw := doJSON(t, http.MethodPost, server.URL+"/inventories", map[string]any{"name": "Twenty-fifth"}); status != http.StatusCreated {
		t.Fatalf("inventory %d: status %d %s", maxOwnedInventories, status, raw)
	}

	inventoryID := testOwnerInventoryID(t, server.URL)
	for _, path := range []string{"/inventories", "/inventories/" + itoa(inventoryID) + "/duplicate"} {
		status, raw := doJSON(t, http.MethodPost, server.URL+path, map[string]any{"name": "Over"})
		if status != http.StatusForbidden {
			t.Errorf("POST %s at the cap: status %d, want 403", path, status)
		}
		if !strings.Contains(string(raw), "You can own at most 25 inventories.") {
			t.Errorf("POST %s: body = %s, want the limit named", path, raw)
		}
	}
	if n, _ := db.CountOwnedInventories(database, owner); n != maxOwnedInventories {
		t.Errorf("owned = %d after refusals, want %d", n, maxOwnedInventories)
	}
}
