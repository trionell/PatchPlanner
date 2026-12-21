package api

import (
	"archive/zip"
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// gatedServer is a test server whose texts are version 1, in force since
// yesterday, so the seeded user (who has accepted nothing) stands at the step.
func gatedServer(t *testing.T, termsVersion int) (string, *sql.DB) {
	t.Helper()
	config := testAuthConfig()
	docs := testLegal(termsVersion, 1, time.Now().AddDate(0, 0, -1))
	config.Legal = &docs
	server, database := newTestServerWithConfig(t, config, unlimited())
	return server.URL, database
}

func testUserID(t *testing.T, database *sql.DB) int64 {
	t.Helper()
	var id int64
	if err := database.QueryRow(`SELECT id FROM users WHERE email = 'test@example.com'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestGateRefusesUntilAccepted(t *testing.T) {
	url, _ := gatedServer(t, 1)

	status, body := doJSON(t, http.MethodGet, url+"/events", nil)
	if status != http.StatusForbidden || !strings.Contains(string(body), `"code":"terms_not_accepted"`) {
		t.Fatalf("GET /events before accepting = %d %s", status, body)
	}
	status, body = doJSON(t, http.MethodGet, url+"/auth/me", nil)
	if status != http.StatusOK || !strings.Contains(string(body), `"needsAcceptance":true`) {
		t.Fatalf("GET /auth/me = %d %s", status, body)
	}
	for _, path := range []string{"/account", "/account/export", "/legal/terms", "/legal/privacy"} {
		if status, body := doJSON(t, http.MethodGet, url+path, nil); status != http.StatusOK {
			t.Errorf("GET %s before accepting = %d %s, want 200", path, status, body)
		}
	}

	if status, body := doJSON(t, http.MethodPost, url+"/account/acceptance", acceptRequest{TermsVersion: 0, PrivacyVersion: 1}); status != http.StatusConflict {
		t.Fatalf("accepting a stale version = %d %s, want 409", status, body)
	}
	if status, body := doJSON(t, http.MethodPost, url+"/account/acceptance", acceptRequest{TermsVersion: 1, PrivacyVersion: 1}); status != http.StatusOK {
		t.Fatalf("accept = %d %s", status, body)
	}
	if status, body := doJSON(t, http.MethodGet, url+"/events", nil); status != http.StatusOK {
		t.Fatalf("GET /events after accepting = %d %s", status, body)
	}
	_, body = doJSON(t, http.MethodGet, url+"/auth/me", nil)
	if !strings.Contains(string(body), `"needsAcceptance":false`) || !strings.Contains(string(body), `"termsVersion":1`) {
		t.Fatalf("GET /auth/me after accepting = %s", body)
	}
}

func TestNewVersionStopsAnAcceptedAccount(t *testing.T) {
	url, database := gatedServer(t, 2)
	if err := db.AcceptTerms(database, testUserID(t, database), 1, 1); err != nil {
		t.Fatal(err)
	}
	if status, _ := doJSON(t, http.MethodGet, url+"/events", nil); status != http.StatusForbidden {
		t.Fatalf("GET /events with terms 1 accepted and 2 in force = %d, want 403", status)
	}
	_, body := doJSON(t, http.MethodGet, url+"/legal/terms", nil)
	var doc legalResponse
	if err := json.Unmarshal(body, &doc); err != nil {
		t.Fatal(err)
	}
	if doc.Version != 2 || doc.InForce != 2 || len(doc.Changes) != 1 {
		t.Fatalf("GET /legal/terms = %+v", doc)
	}
	if status, _ := doJSON(t, http.MethodPost, url+"/account/acceptance", acceptRequest{TermsVersion: 2, PrivacyVersion: 1}); status != http.StatusOK {
		t.Fatal("accept version 2")
	}
	var n int
	_ = database.QueryRow(`SELECT COUNT(*) FROM terms_acceptances`).Scan(&n)
	if n != 2 {
		t.Fatalf("acceptances kept = %d, want 2", n)
	}
}

func TestVersionAheadOfItsDateStopsNobody(t *testing.T) {
	config := testAuthConfig()
	docs := testLegal(2, 1, time.Now().AddDate(0, 0, 1))
	docs.Privacy = testLegal(2, 1, time.Now().AddDate(0, 0, -1)).Privacy
	config.Legal = &docs
	server, database := newTestServerWithConfig(t, config, unlimited())
	if err := db.AcceptTerms(database, testUserID(t, database), 1, 1); err != nil {
		t.Fatal(err)
	}
	if status, body := doJSON(t, http.MethodGet, server.URL+"/events", nil); status != http.StatusOK {
		t.Fatalf("GET /events before version 2's date = %d %s", status, body)
	}
}

func TestDeclineDeletesOnlyAnEmptyNewAccount(t *testing.T) {
	url, database := gatedServer(t, 1)
	id := testUserID(t, database)

	// The seeded user owns an inventory, so it is kept.
	status, body := doJSON(t, http.MethodPost, url+"/account/decline", nil)
	if status != http.StatusOK || !strings.Contains(string(body), `"deleted":false`) {
		t.Fatalf("decline with an inventory = %d %s", status, body)
	}
	if status, _ := doJSON(t, http.MethodGet, url+"/auth/me", nil); status != http.StatusUnauthorized {
		t.Fatalf("after decline, /auth/me = %d, want 401", status)
	}
	if _, err := db.GetUserByID(database, id); err != nil {
		t.Fatalf("kept account is gone: %v", err)
	}

	// Empty it, sign in again, and decline: now it goes.
	if _, err := database.Exec(`DELETE FROM inventories WHERE owner_user_id = ?`, id); err != nil {
		t.Fatal(err)
	}
	signInAgain(t, url, database, id)
	status, body = doJSON(t, http.MethodPost, url+"/account/decline", nil)
	if status != http.StatusOK || !strings.Contains(string(body), `"deleted":true`) {
		t.Fatalf("decline on an empty account = %d %s", status, body)
	}
	if _, err := db.GetUserByID(database, id); err == nil {
		t.Fatal("an empty account that declined still exists")
	}
	assertOwnDeleteAudited(t, database, id)
}

func signInAgain(t *testing.T, url string, database *sql.DB, userID int64) {
	t.Helper()
	token, err := db.CreateSession(database, userID, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	httpClient.Jar.SetCookies(req.URL, []*http.Cookie{{Name: "pp_session", Value: token}})
}

func assertOwnDeleteAudited(t *testing.T, database *sql.DB, userID int64) {
	t.Helper()
	var actor, subject sql.NullInt64
	var actorEmail, subjectEmail sql.NullString
	err := database.QueryRow(`SELECT actor_user_id, actor_email, subject_user_id, subject_email FROM audit_log WHERE kind = ?`,
		domain.AuditDeletedOwnAccount).Scan(&actor, &actorEmail, &subject, &subjectEmail)
	if err != nil {
		t.Fatalf("no deleted-own-account row: %v", err)
	}
	if actor.Int64 != userID || subject.Int64 != userID || actorEmail.Valid || subjectEmail.Valid {
		t.Fatalf("audit row = actor %v %v, subject %v %v", actor, actorEmail, subject, subjectEmail)
	}
}

// seedExportFixture gives the test user an event with a stage plot element
// and an input source, and makes them a contributor on another owner's event.
func seedExportFixture(t *testing.T, url string, database *sql.DB) (ownEvent int64) {
	t.Helper()
	ownEvent = seedEvent(t, url)
	exec := func(q string, args ...any) int64 {
		t.Helper()
		r, err := database.Exec(q, args...)
		if err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		id, _ := r.LastInsertId()
		return id
	}
	exec(`UPDATE events SET name = 'Vårkonsert' WHERE id = ?`, ownEvent)
	plot := exec(`INSERT INTO stage_plots (event_id, name) VALUES (?, 'Main')`, ownEvent)
	layer := exec(`INSERT INTO stage_plot_layers (plot_id, name) VALUES (?, 'Layer')`, plot)
	exec(`INSERT INTO stage_plot_elements (plot_id, layer_id, kind, shape_kind, name) VALUES (?, ?, 'shape', 'rect', 'Drum riser')`, plot, layer)
	exec(`INSERT INTO input_sources (event_id, name, kind, connector_type) VALUES (?, 'Kick In', 'mic', 'xlr')`, ownEvent)
	seedItem(t, database, "Shure SM58", 4, 150)

	other, err := db.UpsertUserByGoogleSub(database, "other-sub", "other@example.com", "Olga Other", "")
	if err != nil {
		t.Fatal(err)
	}
	otherEvent := exec(`INSERT INTO events (name, owner_user_id) VALUES ('Secret festival', ?)`, other.ID)
	exec(`INSERT INTO input_sources (event_id, name, kind, connector_type) VALUES (?, 'Secret vocal', 'mic', 'xlr')`, otherEvent)
	exec(`INSERT INTO event_memberships (event_id, user_id, role) VALUES (?, ?, 'contributor')`, otherEvent, testUserID(t, database))
	// And Olga is a viewer on the user's own event, so it is a shared one.
	exec(`INSERT INTO event_memberships (event_id, user_id, role) VALUES (?, ?, 'viewer')`, ownEvent, other.ID)
	return ownEvent
}

func TestExportZip(t *testing.T) {
	server, database := newTestServer(t)
	ownEvent := seedExportFixture(t, server.URL, database)

	response, err := httpClient.Get(server.URL + "/account/export")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK || response.Header.Get("Content-Type") != "application/zip" {
		t.Fatalf("export = %d %s", response.StatusCode, response.Header.Get("Content-Type"))
	}
	if cd := response.Header.Get("Content-Disposition"); !strings.Contains(cd, "patchplanner-export-") {
		t.Fatalf("Content-Disposition = %q", cd)
	}
	raw, _ := io.ReadAll(response.Body)
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	for _, f := range zr.File {
		rc, _ := f.Open()
		b, _ := io.ReadAll(rc)
		_ = rc.Close()
		files[f.Name] = string(b)
	}

	if !strings.HasPrefix(files["README.txt"], "This is a copy of your PatchPlanner data. It cannot be imported") {
		t.Errorf("README first line: %q", strings.SplitN(files["README.txt"], "\n", 2)[0])
	}
	eventFile := files[eventFileName(ownEvent)]
	for _, want := range []string{"Drum riser", "Kick In", `"stage_plot_layers"`, "Olga Other", `"role": "viewer"`} {
		if !strings.Contains(eventFile, want) {
			t.Errorf("event file lacks %s", want)
		}
	}
	var inventoryFile string
	for name, body := range files {
		if strings.HasPrefix(name, "inventories/") {
			inventoryFile = body
		}
	}
	if !strings.Contains(inventoryFile, "Shure SM58") || strings.Contains(inventoryFile, "input_sources") {
		t.Errorf("inventory file: holds the item %v, holds event tables %v",
			strings.Contains(inventoryFile, "Shure SM58"), strings.Contains(inventoryFile, "input_sources"))
	}
	if !strings.Contains(files["account.json"], "Secret festival") || !strings.Contains(files["account.json"], `"role": "contributor"`) {
		t.Errorf("account.json lacks the membership line")
	}
	for name, body := range files {
		if strings.Contains(body, "Secret vocal") {
			t.Errorf("%s holds content of an event the account does not own", name)
		}
	}
	if _, ok := files["sign-ins.json"]; !ok {
		t.Error("no sign-ins.json")
	}
}

func eventFileName(id int64) string {
	return fmt.Sprintf("events/%d-v-rkonsert.json", id)
}

func TestSelfDelete(t *testing.T) {
	server, database := newTestServer(t)
	seedExportFixture(t, server.URL, database)
	id := testUserID(t, database)

	status, body := doJSON(t, http.MethodGet, server.URL+"/account", nil)
	var summary domain.AccountSummary
	if err := json.Unmarshal(body, &summary); status != http.StatusOK || err != nil {
		t.Fatalf("GET /account = %d %s", status, body)
	}
	if summary.Events != 1 || len(summary.SharedEvents) != 1 || summary.SharedEvents[0].Members[0].Name != "Olga Other" || summary.MemberOf != 1 || !summary.CanDelete {
		t.Fatalf("summary = %+v", summary)
	}

	status, body = doJSON(t, http.MethodDelete, server.URL+"/account", nil)
	if status != http.StatusOK || !strings.Contains(string(body), `"events":1`) {
		t.Fatalf("DELETE /account = %d %s", status, body)
	}
	if _, err := db.GetUserByID(database, id); err == nil {
		t.Fatal("the account still exists")
	}
	var left int
	_ = database.QueryRow(`SELECT (SELECT COUNT(*) FROM sessions WHERE user_id = ?) + (SELECT COUNT(*) FROM events WHERE owner_user_id = ?) + (SELECT COUNT(*) FROM terms_acceptances WHERE user_id = ?)`, id, id, id).Scan(&left)
	if left != 0 {
		t.Fatalf("%d sessions, events or acceptances left", left)
	}
	if status, _ := doJSON(t, http.MethodGet, server.URL+"/auth/me", nil); status != http.StatusUnauthorized {
		t.Fatalf("after delete, /auth/me = %d", status)
	}
	var otherEvents int
	_ = database.QueryRow(`SELECT COUNT(*) FROM events WHERE name = 'Secret festival'`).Scan(&otherEvents)
	if otherEvents != 1 {
		t.Fatal("deleting a member removed the other owner's event")
	}
	assertOwnDeleteAudited(t, database, id)
}

func TestAdminCannotDeleteThemselves(t *testing.T) {
	server, database := newTestServer(t)
	id := testUserID(t, database)
	if err := db.MarkAdmin(database, id); err != nil {
		t.Fatal(err)
	}
	if status, _ := doJSON(t, http.MethodDelete, server.URL+"/account", nil); status != http.StatusForbidden {
		t.Fatalf("admin self-delete = %d, want 403", status)
	}
	if _, err := db.GetUserByID(database, id); err != nil {
		t.Fatal("the admin was deleted")
	}
	_, body := doJSON(t, http.MethodGet, server.URL+"/account", nil)
	if !strings.Contains(string(body), `"canDelete":false`) {
		t.Fatalf("admin summary = %s", body)
	}
}

// A failed export must answer as a failure, not as a download: the confirm
// offers "Download your data first" right before an irreversible delete.
func TestFailedExportIsNotADownload(t *testing.T) {
	database := openMigratedTestDB(t)
	token := seedSession(t, database)
	// Fails after writing part of a ZIP, as a database error halfway would.
	failing := func(_ *sql.DB, _ int64, _ time.Time, w io.Writer) error {
		_, _ = w.Write(bytes.Repeat([]byte("PK"), 4096))
		return errors.New("database is locked")
	}
	r := chi.NewRouter()
	r.Use(middleware.RequireAuth(database, time.Hour))
	AccountHandler{DB: database, WriteExport: failing}.Register(r)
	server := httptest.NewServer(r)
	t.Cleanup(server.Close)

	req, _ := http.NewRequest(http.MethodGet, server.URL+"/account/export", nil)
	req.AddCookie(&http.Cookie{Name: middleware.SessionCookieName, Value: token})
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = response.Body.Close() }()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusInternalServerError || response.Header.Get("Content-Type") == "application/zip" {
		t.Fatalf("failed export = %d %s %.60q", response.StatusCode, response.Header.Get("Content-Type"), body)
	}
}

func TestDeclineKeepsEveryAccountThatHoldsSomething(t *testing.T) {
	cases := map[string]func(t *testing.T, database *sql.DB, id int64){
		"an admin": func(t *testing.T, database *sql.DB, id int64) {
			if err := db.MarkAdmin(database, id); err != nil {
				t.Fatal(err)
			}
		},
		"one that accepted before": func(t *testing.T, database *sql.DB, id int64) {
			if err := db.AcceptTerms(database, id, 0, 0); err != nil {
				t.Fatal(err)
			}
		},
		"a member of someone else's event": func(t *testing.T, database *sql.DB, id int64) {
			other, err := db.UpsertUserByGoogleSub(database, "other-sub", "other@example.com", "Olga Other", "")
			if err != nil {
				t.Fatal(err)
			}
			r, err := database.Exec(`INSERT INTO events (name, owner_user_id) VALUES ('Theirs', ?)`, other.ID)
			if err != nil {
				t.Fatal(err)
			}
			eventID, _ := r.LastInsertId()
			if _, err := database.Exec(`INSERT INTO event_memberships (event_id, user_id, role) VALUES (?, ?, 'viewer')`, eventID, id); err != nil {
				t.Fatal(err)
			}
		},
	}
	for name, setup := range cases {
		t.Run(name, func(t *testing.T) {
			url, database := gatedServer(t, 1)
			id := testUserID(t, database)
			// Empty, apart from what the case adds.
			if _, err := database.Exec(`DELETE FROM inventories WHERE owner_user_id = ?`, id); err != nil {
				t.Fatal(err)
			}
			setup(t, database, id)
			status, body := doJSON(t, http.MethodPost, url+"/account/decline", nil)
			if status != http.StatusOK || !strings.Contains(string(body), `"deleted":false`) {
				t.Fatalf("decline = %d %s, want kept", status, body)
			}
			if _, err := db.GetUserByID(database, id); err != nil {
				t.Fatalf("the account was deleted: %v", err)
			}
		})
	}
}
