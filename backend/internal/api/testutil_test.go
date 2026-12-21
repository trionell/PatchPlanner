package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
	"github.com/trionell/patchplanner/internal/legal"
	"github.com/trionell/patchplanner/internal/service"
)

// httpClient is used by doJSON for every request. newTestServer points it
// at a client whose cookie jar is preloaded with an authenticated test
// session, so every existing test transparently becomes authenticated with
// no per-file changes; no test in this package uses t.Parallel today, so a
// single package-level variable reset per newTestServer call is safe.
var httpClient = http.DefaultClient

// stubIdentityProvider satisfies service.IdentityProvider for tests that
// don't exercise the OAuth flow itself; auth_test.go uses its own
// configurable fake for that.
type stubIdentityProvider struct{}

func (stubIdentityProvider) AuthCodeURL(state string) string {
	return "https://accounts.google.test/auth?state=" + state
}

func (stubIdentityProvider) Exchange(context.Context, string) (service.Profile, error) {
	return service.Profile{}, errors.New("stub identity provider: Exchange not implemented")
}

func testAuthConfig() AuthConfig {
	// Version 1 of both texts not yet in force, so nobody stands at the accept
	// step and the tests of everything else need not accept first.
	docs := testLegal(1, 1, time.Now().AddDate(1, 0, 0))
	return AuthConfig{
		Provider:    stubIdentityProvider{},
		FrontendURL: "http://localhost:5173",
		SessionTTL:  time.Hour,
		SessionIdle: 2 * time.Hour,
		Legal:       &docs,
	}
}

// testLegal builds a pair of texts at the given versions, both effective on
// the given day.
func testLegal(termsVersion, privacyVersion int, effective time.Time) legal.Set {
	parse := func(name, title string, version int, changes string) legal.Document {
		text := fmt.Sprintf("# %s\n\n**Version %d · Effective %s**\n\nBody.\n", title, version, effective.UTC().Format("2006-01-02"))
		doc, err := legal.Parse(name, text, changes)
		if err != nil {
			panic(err)
		}
		return doc
	}
	return legal.Set{
		Terms:   parse(legal.Terms, "Terms of Service", termsVersion, fmt.Sprintf("## Version %d\n\n- Something changed.\n", termsVersion)),
		Privacy: parse(legal.Privacy, "Privacy Policy", privacyVersion, ""),
	}
}

// openMigratedTestDB opens a fresh, fully-migrated SQLite database in a
// temp dir — the shared setup behind newTestServer, also used directly by
// auth_test.go to build its own router with a per-test AuthConfig.
func openMigratedTestDB(t *testing.T) *sql.DB {
	t.Helper()
	_, thisFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot resolve caller path")
	}
	migrations := filepath.Join(filepath.Dir(thisFile), "..", "..", "migrations")
	database, err := db.Open(filepath.Join(t.TempDir(), "test.db"), migrations, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	t.Cleanup(func() { _ = database.Close() })
	return database
}

// newTestServer boots the real router on a fresh migrated database,
// authenticated by default as a seeded test user.
func newTestServer(t *testing.T) (*httptest.Server, *sql.DB) {
	t.Helper()
	return newTestServerWithLimits(t, unlimited())
}

// newTestServerWithLimits is newTestServer with the rate limits given.
func newTestServerWithLimits(t *testing.T, limits Limits) (*httptest.Server, *sql.DB) {
	t.Helper()
	return newTestServerWithConfig(t, testAuthConfig(), limits)
}

// newTestServerWithConfig is newTestServer with its own AuthConfig.
func newTestServerWithConfig(t *testing.T, config AuthConfig, limits Limits) (*httptest.Server, *sql.DB) {
	t.Helper()
	database := openMigratedTestDB(t)
	server := httptest.NewServer(NewRouter(database, config, limits))
	t.Cleanup(server.Close)

	token := seedSession(t, database)
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatalf("create cookie jar: %v", err)
	}
	serverURL, err := url.Parse(server.URL)
	if err != nil {
		t.Fatalf("parse server url: %v", err)
	}
	jar.SetCookies(serverURL, []*http.Cookie{{Name: middleware.SessionCookieName, Value: token}})
	httpClient = &http.Client{Jar: jar}

	return server, database
}

// seedSession creates a signed-in test user and returns a valid session
// token for it.
func seedSession(t *testing.T, database *sql.DB) string {
	t.Helper()
	user, err := db.UpsertUserByGoogleSub(database, "test-google-sub", "test@example.com", "Test User", "")
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}
	// A login provisions no inventory (2026-07-30 decision), so this seeds
	// the one every test event created via seedEvent binds to — the same
	// thing a new user does by hand before their first event. The reference
	// template *is* what a real login does (auth.go's callback).
	if _, err := db.CreateInventory(database, user.ID, "Test Inventory"); err != nil {
		t.Fatalf("seed test owner inventory: %v", err)
	}
	if err := db.EnsureUserHasReferenceTemplate(database, user.ID); err != nil {
		t.Fatalf("seed test owner reference template: %v", err)
	}
	token, err := db.CreateSession(database, user.ID, time.Hour)
	if err != nil {
		t.Fatalf("seed session: %v", err)
	}
	return token
}

// doJSON sends a request with a JSON body (or none) and returns the status
// code and raw response body.
func doJSON(t *testing.T, method, url string, payload any) (int, []byte) {
	t.Helper()
	var body io.Reader
	if payload != nil {
		encoded, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal payload: %v", err)
		}
		body = bytes.NewReader(encoded)
	}
	request, err := http.NewRequest(method, url, body)
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := httpClient.Do(request)
	if err != nil {
		t.Fatalf("%s %s: %v", method, url, err)
	}
	defer func() { _ = response.Body.Close() }()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatalf("read response body: %v", err)
	}
	return response.StatusCode, raw
}

// jsonBody marshals payload for use directly with an http.Client call
// (e.g. client.Post(url, "application/json", jsonBody(t, payload))) —
// for requests made with a client other than the package-level
// httpClient, where doJSON isn't usable.
func jsonBody(t *testing.T, payload any) io.Reader {
	t.Helper()
	encoded, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	return bytes.NewReader(encoded)
}

// decodeBody reads and JSON-decodes an *http.Response directly, for
// responses obtained via a client other than the package-level httpClient.
func decodeBody(t *testing.T, response *http.Response, target any) error {
	t.Helper()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatalf("read response body: %v", err)
	}
	return json.Unmarshal(raw, target)
}

func decodeJSON[T any](t *testing.T, raw []byte) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(raw, &value); err != nil {
		t.Fatalf("decode response %s: %v", raw, err)
	}
	return value
}

// testOwnerInventoryIDFromDB looks up the seeded test owner's inventory
// directly against the database (no HTTP round-trip) — used by helpers
// that insert catalog rows straight into the database and need to attach
// them to the owner's real inventory, matching the inventory-scoped
// queries every read/write path now uses. seedSession (called from
// newTestServer) guarantees exactly one exists by the time any test
// reaches this point.
func testOwnerInventoryIDFromDB(t *testing.T, database *sql.DB) int64 {
	t.Helper()
	var inventoryID int64
	err := database.QueryRow(`
		SELECT i.id FROM inventories i
		JOIN users u ON u.id = i.owner_user_id
		WHERE u.google_sub = 'test-google-sub'`).Scan(&inventoryID)
	if err != nil {
		t.Fatalf("find test owner inventory: %v", err)
	}
	return inventoryID
}

func seedItem(t *testing.T, database *sql.DB, name string, quantity int, price float64) int64 {
	t.Helper()
	inventoryID := testOwnerInventoryIDFromDB(t, database)
	result, err := database.Exec(`INSERT INTO inventory_categories (inventory_id, name, category_type) VALUES (?, ?, 'audio')`, inventoryID, name+" kategori")
	if err != nil {
		t.Fatalf("insert category: %v", err)
	}
	categoryID, _ := result.LastInsertId()
	result, err = database.Exec(`INSERT INTO inventory_items (inventory_id, category_id, name, quantity_available, price_ex_vat) VALUES (?, ?, ?, ?, ?)`, inventoryID, categoryID, name, quantity, price)
	if err != nil {
		t.Fatalf("insert item: %v", err)
	}
	id, _ := result.LastInsertId()
	return id
}

// seedRoleItem inserts an item under a category carrying a picker_role
// ('cable', 'stand', 'truss', or 'mic'), reusing the category on repeated
// calls.
func seedRoleItem(t *testing.T, database *sql.DB, role, name, description string, quantity int, price float64) int64 {
	t.Helper()
	inventoryID := testOwnerInventoryIDFromDB(t, database)
	categoryName := role + " kategori"
	var categoryID int64
	err := database.QueryRow(`SELECT id FROM inventory_categories WHERE name = ? AND inventory_id = ?`, categoryName, inventoryID).Scan(&categoryID)
	if err == sql.ErrNoRows {
		result, insertErr := database.Exec(`INSERT INTO inventory_categories (inventory_id, name, category_type, picker_role) VALUES (?, ?, 'audio', ?)`, inventoryID, categoryName, role)
		if insertErr != nil {
			t.Fatalf("insert role category: %v", insertErr)
		}
		categoryID, _ = result.LastInsertId()
	} else if err != nil {
		t.Fatalf("find role category: %v", err)
	}
	result, err := database.Exec(`INSERT INTO inventory_items (inventory_id, category_id, name, description, quantity_available, price_ex_vat) VALUES (?, ?, ?, ?, ?, ?)`, inventoryID, categoryID, name, description, quantity, price)
	if err != nil {
		t.Fatalf("insert role item: %v", err)
	}
	id, _ := result.LastInsertId()
	return id
}

func seedEvent(t *testing.T, serverURL string) int64 {
	t.Helper()
	status, raw := doJSON(t, http.MethodPost, serverURL+"/events", map[string]any{"name": "API Test Event", "inventoryId": testOwnerInventoryID(t, serverURL)})
	if status != http.StatusCreated {
		t.Fatalf("create event: status %d body %s", status, raw)
	}
	return decodeJSON[struct {
		ID int64 `json:"id"`
	}](t, raw).ID
}

// testOwnerInventoryID returns the seeded test owner's (only) inventory —
// seedSession creates exactly one, so it exists by the time any test reaches
// this point.
func testOwnerInventoryID(t *testing.T, serverURL string) int64 {
	t.Helper()
	status, raw := doJSON(t, http.MethodGet, serverURL+"/inventories", nil)
	if status != http.StatusOK {
		t.Fatalf("list inventories: status %d body %s", status, raw)
	}
	inventories := decodeJSON[[]struct {
		ID int64 `json:"id"`
	}](t, raw)
	if len(inventories) == 0 {
		t.Fatal("test owner has no inventory")
	}
	return inventories[0].ID
}

// feedFromDesk reaches an output-graph jack the only way the desk can
// (device-jacks): a new stagebox, the desk output routed to its send 1, and a
// cable from its jack 1 to the target. It returns that cable.
func feedFromDesk(t *testing.T, serverURL string, eventID, outputID int64, toKind string, toID int64, toPort int, item *int64) domain.OutputCable {
	t.Helper()
	status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stageboxes", serverURL, eventID), map[string]any{"name": "Send", "output_count": 1})
	if status != http.StatusCreated {
		t.Fatalf("POST send stagebox: %d %s", status, raw)
	}
	box := decodeJSON[domain.Stagebox](t, raw)
	cables := fmt.Sprintf("%s/events/%d/output-cables", serverURL, eventID)
	if status, raw := doJSON(t, http.MethodPost, cables, map[string]any{"from_kind": "mixer", "from_id": outputID, "to_kind": "stagebox", "to_id": box.ID}); status != http.StatusCreated {
		t.Fatalf("POST mixer->send: %d %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, cables, map[string]any{"from_kind": "stagebox", "from_id": box.ID, "to_kind": toKind, "to_id": toID, "to_port": toPort, "cable_item_id": item})
	if status != http.StatusCreated {
		t.Fatalf("POST send->%s: %d %s", toKind, status, raw)
	}
	return decodeJSON[domain.OutputCable](t, raw)
}

// feedChannel reaches an input channel the only way a jack can (device-jacks):
// a new stagebox, a cable from the given out port into its jack 1, and its
// channel 1 routed to the channel. It returns the cable.
func feedChannel(t *testing.T, serverURL string, eventID int64, fromKind string, fromID int64, fromPort int, channelID int64, item *int64) domain.InputCable {
	t.Helper()
	status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stageboxes", serverURL, eventID), map[string]any{"name": "Box", "input_count": 1})
	if status != http.StatusCreated {
		t.Fatalf("POST stagebox: %d %s", status, raw)
	}
	box := decodeJSON[domain.Stagebox](t, raw)
	cables := fmt.Sprintf("%s/events/%d/input-cables", serverURL, eventID)
	status, raw = doJSON(t, http.MethodPost, cables, map[string]any{"from_kind": fromKind, "from_id": fromID, "from_port": fromPort, "to_kind": "stagebox", "to_id": box.ID, "cable_item_id": item})
	if status != http.StatusCreated {
		t.Fatalf("POST %s->stagebox: %d %s", fromKind, status, raw)
	}
	cable := decodeJSON[domain.InputCable](t, raw)
	if status, raw := doJSON(t, http.MethodPost, cables, map[string]any{"from_kind": "stagebox", "from_id": box.ID, "to_kind": "channel", "to_id": channelID}); status != http.StatusCreated {
		t.Fatalf("POST stagebox->channel: %d %s", status, raw)
	}
	return cable
}

// unlimited is a Limits whose buckets never run dry in a test, so that no
// existing test depends on how fast it sends requests.
func unlimited() Limits {
	return Limits{
		SignIn:  middleware.NewLimiter(1<<30, 1<<30),
		Writes:  middleware.NewLimiter(1<<30, 1<<30),
		Exports: middleware.NewLimiter(1<<30, 1<<30),
	}
}
