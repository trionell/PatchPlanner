package api

import (
	"database/sql"
	"net/http"
	"testing"
	"time"

	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
)

// burstOnly has DefaultLimits' bursts with a refill of one token a minute, so
// a test's assertion about the burst cannot be undone by the time a slow CI
// runner takes to send it. The refill itself is the middleware tests' job.
func burstOnly() Limits {
	return Limits{
		SignIn:  middleware.NewLimiter(20, 1),
		Writes:  middleware.NewLimiter(100, 1),
		Exports: middleware.NewLimiter(20, 1),
	}
}

func countEvents(t *testing.T, database *sql.DB) int {
	t.Helper()
	var n int
	if err := database.QueryRow(`SELECT COUNT(*) FROM events`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestWriteFloodIsLimitedPerUser(t *testing.T) {
	server, database := newTestServerWithLimits(t, burstOnly())
	inventoryID := testOwnerInventoryID(t, server.URL)
	create := map[string]any{"name": "Flood", "inventoryId": inventoryID}

	for i := range 100 {
		if status, raw := doJSON(t, http.MethodPost, server.URL+"/events", create); status != http.StatusCreated {
			t.Fatalf("write %d of the burst: status %d %s", i+1, status, raw)
		}
	}
	before := countEvents(t, database)

	request, _ := http.NewRequest(http.MethodPost, server.URL+"/events", jsonBody(t, create))
	request.Header.Set("Content-Type", "application/json")
	response, err := httpClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("write 101: status %d, want 429", response.StatusCode)
	}
	if response.Header.Get("Retry-After") == "" {
		t.Error("a 429 must say when to retry")
	}
	if after := countEvents(t, database); after != before {
		t.Errorf("a refused write took effect: %d events, was %d", after, before)
	}

	// Reads are never limited, even for a user whose writes are.
	for range 50 {
		if status, _ := doJSON(t, http.MethodGet, server.URL+"/events", nil); status != http.StatusOK {
			t.Fatalf("a read was refused: %d", status)
		}
	}

	// Another user has a bucket of their own.
	other, err := db.UpsertUserByGoogleSub(database, "other-sub", "other@example.com", "Other", "")
	if err != nil {
		t.Fatal(err)
	}
	token, err := db.CreateSession(database, other.ID, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	client := clientForSession(t, server.URL, token)
	response, err = client.Post(server.URL+"/inventories", "application/json", jsonBody(t, map[string]any{"name": "Theirs"}))
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusCreated {
		t.Errorf("another user's write: status %d, want 201", response.StatusCode)
	}
}

func TestExportsAreLimitedPerUser(t *testing.T) {
	server, _ := newTestServerWithLimits(t, burstOnly())
	eventID := seedEvent(t, server.URL)
	url := server.URL + "/events/" + itoa(eventID) + "/rental-export/pdf"

	for i := range 20 {
		if status, raw := doJSON(t, http.MethodGet, url, nil); status != http.StatusOK {
			t.Fatalf("export %d: status %d %s", i+1, status, raw)
		}
	}
	if status, _ := doJSON(t, http.MethodGet, url, nil); status != http.StatusTooManyRequests {
		t.Errorf("export 21: status %d, want 429", status)
	}
}

func TestRentalReportSharesTheExportLimit(t *testing.T) {
	server, _ := newTestServerWithLimits(t, burstOnly())
	eventID := seedEvent(t, server.URL)
	report := server.URL + "/events/" + itoa(eventID) + "/rental-export/report"
	pdf := server.URL + "/events/" + itoa(eventID) + "/rental-export/pdf"

	for range 10 {
		doJSON(t, http.MethodGet, report, nil)
	}
	for i := range 10 {
		if status, _ := doJSON(t, http.MethodGet, pdf, nil); status == http.StatusTooManyRequests {
			t.Fatalf("export %d after 10 reports was limited early", i+11)
		}
	}
	if status, _ := doJSON(t, http.MethodGet, report, nil); status != http.StatusTooManyRequests {
		t.Errorf("report 21 of the shared bucket: status %d, want 429", status)
	}
}
