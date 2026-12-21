package api

import (
	"database/sql"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	neturl "net/url"
	"strings"
	"testing"
	"time"

	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
	"github.com/trionell/patchplanner/internal/service"
)

// shareAnotherEvent puts memberID on a fresh event ownerID owns, as a viewer,
// so the two share an event without touching the one a test is about.
func shareAnotherEvent(t *testing.T, database *sql.DB, ownerID, memberID int64) int64 {
	t.Helper()
	result, err := database.Exec(`INSERT INTO events (name, owner_user_id) VALUES ('Another event', ?)`, ownerID)
	if err != nil {
		t.Fatalf("seed another event: %v", err)
	}
	eventID, _ := result.LastInsertId()
	if err := db.UpsertEventMembership(database, eventID, memberID, "viewer", ownerID); err != nil {
		t.Fatalf("share another event: %v", err)
	}
	return eventID
}

// testOwner is the seeded signed-in user every newTestServer request runs as.
func testOwner(t *testing.T, database *sql.DB) domain.User {
	t.Helper()
	owner, err := db.GetUserByGoogleSub(database, "test-google-sub")
	if err != nil {
		t.Fatalf("look up seeded owner: %v", err)
	}
	return owner
}

// inviteClock is the time every invite test server runs at; a test moves it.
type inviteClock struct{ now time.Time }

func (c *inviteClock) Now() time.Time { return c.now }

// newInviteTestServer is newTestServer with a clock the test controls.
func newInviteTestServer(t *testing.T) (*httptest.Server, *sql.DB, *inviteClock) {
	t.Helper()
	clock := &inviteClock{now: time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)}
	config := testAuthConfig()
	config.Now = clock.Now
	server, database := newTestServerWithConfig(t, config, unlimited())
	return server, database, clock
}

// seedPerson creates an account and returns it with a client signed in as it.
func seedPerson(t *testing.T, database *sql.DB, serverURL, sub, email, name string) (domain.User, *http.Client) {
	t.Helper()
	user, err := db.UpsertUserByGoogleSub(database, sub, email, name, "")
	if err != nil {
		t.Fatalf("seed %s: %v", email, err)
	}
	token, err := db.CreateSession(database, user.ID, time.Hour)
	if err != nil {
		t.Fatalf("session for %s: %v", email, err)
	}
	return user, clientForSession(t, serverURL, token)
}

// call sends a JSON request with client and returns the status and body.
func call(t *testing.T, client *http.Client, method, url string, payload any) (int, []byte) {
	t.Helper()
	var body io.Reader
	if payload != nil {
		body = jsonBody(t, payload)
	}
	req, err := http.NewRequest(method, url, body)
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	return resp.StatusCode, raw
}

func makeInvite(t *testing.T, serverURL string, eventID int64, body map[string]any) domain.InviteCreated {
	t.Helper()
	status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/invites", serverURL, eventID), body)
	if status != http.StatusCreated {
		t.Fatalf("make invite: status %d body %s", status, raw)
	}
	return decodeJSON[domain.InviteCreated](t, raw)
}

func tokenOf(t *testing.T, created domain.InviteCreated) string {
	t.Helper()
	i := strings.LastIndex(created.URL, "/invite/")
	if i < 0 {
		t.Fatalf("url %q has no /invite/", created.URL)
	}
	token := created.URL[i+len("/invite/"):]
	if !db.ValidInviteToken(token) {
		t.Fatalf("token %q has the wrong shape", token)
	}
	return token
}

func preview(t *testing.T, client *http.Client, serverURL, token string) domain.InvitePreview {
	t.Helper()
	status, raw := call(t, client, http.MethodGet, serverURL+"/invites/"+token, nil)
	if status != http.StatusOK {
		t.Fatalf("preview: status %d body %s", status, raw)
	}
	return decodeJSON[domain.InvitePreview](t, raw)
}

func TestInviteOnceLink(t *testing.T) {
	server, database, _ := newInviteTestServer(t)
	eventID := seedEvent(t, server.URL)
	created := makeInvite(t, server.URL, eventID, map[string]any{"role": "contributor", "expiresDays": 7, "singleUse": true})
	token := tokenOf(t, created)
	if !strings.HasPrefix(created.URL, "http://localhost:5173/invite/") {
		t.Errorf("url = %q, want the frontend's /invite/", created.URL)
	}
	if created.ExpiresAt != "2026-12-28 12:00:00" {
		t.Errorf("expiresAt = %q, want seven days on", created.ExpiresAt)
	}

	// The list never carries the token again.
	status, raw := doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/invites", server.URL, eventID), nil)
	if status != http.StatusOK || strings.Contains(string(raw), token) {
		t.Fatalf("list: status %d, carries token = %v", status, strings.Contains(string(raw), token))
	}
	if list := decodeJSON[[]domain.Invite](t, raw); len(list) != 1 || list[0].CreatedByName != "Test User" {
		t.Fatalf("list = %+v", list)
	}

	// Signed out, the landing names the event and the inviter.
	p := preview(t, http.DefaultClient, server.URL, token)
	if p.State != domain.InviteStateLive || p.Event == nil || p.Event.Name != "API Test Event" || p.InviterName != "Test User" || p.Role != "contributor" {
		t.Fatalf("signed-out preview = %+v", p)
	}

	jonas, jonasClient := seedPerson(t, database, server.URL, "jonas", "jonas@example.com", "Jonas")
	status, raw = call(t, jonasClient, http.MethodPost, server.URL+"/invites/"+token+"/join", nil)
	if status != http.StatusOK || decodeJSON[joinResponse](t, raw).EventID != eventID {
		t.Fatalf("join: status %d body %s", status, raw)
	}
	if role, _, _ := db.GetEventRole(database, eventID, jonas.ID); role != "contributor" {
		t.Errorf("jonas role = %q, want contributor", role)
	}

	// Used once: the next person is turned away, and told nothing about the event.
	_, sofiaClient := seedPerson(t, database, server.URL, "sofia", "sofia@example.com", "Sofia")
	if p := preview(t, sofiaClient, server.URL, token); p.State != domain.InviteStateUsed || p.Event != nil || p.InviterName != "" {
		t.Errorf("preview after use = %+v, want used with no event", p)
	}
	if status, raw := call(t, sofiaClient, http.MethodPost, server.URL+"/invites/"+token+"/join", nil); status != http.StatusConflict || decodeJSON[joinResponse](t, raw).State != domain.InviteStateUsed {
		t.Errorf("second join: status %d body %s", status, raw)
	}
	// A member opening it is told so, and the list no longer holds it.
	if p := preview(t, jonasClient, server.URL, token); p.State != domain.InviteStateMember || p.MemberRole != "contributor" {
		t.Errorf("member preview = %+v", p)
	}
	_, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/invites", server.URL, eventID), nil)
	if list := decodeJSON[[]domain.Invite](t, raw); len(list) != 0 {
		t.Errorf("list after use = %+v, want empty", list)
	}
}

func TestInviteUntilExpiryLink(t *testing.T) {
	server, database, clock := newInviteTestServer(t)
	eventID := seedEvent(t, server.URL)
	token := tokenOf(t, makeInvite(t, server.URL, eventID, map[string]any{"role": "viewer", "expiresDays": 1, "singleUse": false}))

	for _, who := range []string{"a", "b"} {
		_, client := seedPerson(t, database, server.URL, who, who+"@example.com", who)
		if status, raw := call(t, client, http.MethodPost, server.URL+"/invites/"+token+"/join", nil); status != http.StatusOK {
			t.Fatalf("join %s: status %d body %s", who, status, raw)
		}
	}
	_, raw := doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/invites", server.URL, eventID), nil)
	if list := decodeJSON[[]domain.Invite](t, raw); len(list) != 1 || list[0].UseCount != 2 {
		t.Fatalf("list = %+v, want one link used by 2", list)
	}

	// A member opening it keeps their role and uses nothing.
	_, ownerRaw := doJSON(t, http.MethodPost, server.URL+"/invites/"+token+"/join", nil)
	if s := decodeJSON[joinResponse](t, ownerRaw).State; s != domain.InviteStateMember {
		t.Errorf("owner join state = %q, want member", s)
	}

	clock.now = clock.now.Add(25 * time.Hour)
	_, late := seedPerson(t, database, server.URL, "c", "c@example.com", "c")
	if p := preview(t, late, server.URL, token); p.State != domain.InviteStateExpired || p.Event != nil || p.ExpiresAt == "" {
		t.Errorf("expired preview = %+v", p)
	}
	if status, _ := call(t, late, http.MethodPost, server.URL+"/invites/"+token+"/join", nil); status != http.StatusConflict {
		t.Errorf("join expired: status %d, want 409", status)
	}
}

func TestInviteRevokeUnknownAndLock(t *testing.T) {
	server, database, _ := newInviteTestServer(t)
	eventID := seedEvent(t, server.URL)
	owner := testOwner(t, database)
	created := makeInvite(t, server.URL, eventID, map[string]any{"role": "viewer", "expiresDays": 30, "singleUse": true, "lockedEmail": "Tomas@NybergSound.com"})
	token := tokenOf(t, created)

	if p := preview(t, http.DefaultClient, server.URL, token); p.State != domain.InviteStateLive || p.LockedEmailMasked != "to•••@nybergsound.com" {
		t.Errorf("locked preview = %+v", p)
	}
	_, lina := seedPerson(t, database, server.URL, "lina", "lina@example.com", "Lina")
	if p := preview(t, lina, server.URL, token); p.State != domain.InviteStateWrongAccount || p.Event != nil || p.SignedInEmail != "lina@example.com" {
		t.Errorf("wrong-account preview = %+v", p)
	}
	if status, raw := call(t, lina, http.MethodPost, server.URL+"/invites/"+token+"/join", nil); status != http.StatusConflict || decodeJSON[joinResponse](t, raw).State != domain.InviteStateWrongAccount {
		t.Errorf("wrong-account join: status %d body %s", status, raw)
	}
	tomas, tomasClient := seedPerson(t, database, server.URL, "tomas", "tomas@nybergsound.com", "Tomas")
	// An email Google has not vouched for could be anyone's: it does not
	// satisfy the lock until a sign-in records it verified.
	if p := preview(t, tomasClient, server.URL, token); p.State != domain.InviteStateWrongAccount {
		t.Errorf("unverified preview = %+v, want wrong account", p)
	}
	if status, _ := call(t, tomasClient, http.MethodPost, server.URL+"/invites/"+token+"/join", nil); status != http.StatusConflict {
		t.Errorf("unverified join: status %d, want 409", status)
	}
	if err := db.SetEmailVerified(database, tomas.ID, true); err != nil {
		t.Fatal(err)
	}
	if status, raw := call(t, tomasClient, http.MethodPost, server.URL+"/invites/"+token+"/join", nil); status != http.StatusOK {
		t.Fatalf("matching join (case ignored): status %d body %s", status, raw)
	}

	// A contributor revokes a link the owner made; it then reads as revoked.
	second := makeInvite(t, server.URL, eventID, map[string]any{"role": "viewer", "expiresDays": 7, "singleUse": true})
	contributor, contributorClient := seedPerson(t, database, server.URL, "jonas", "jonas@example.com", "Jonas")
	if err := db.UpsertEventMembership(database, eventID, contributor.ID, "contributor", owner.ID); err != nil {
		t.Fatal(err)
	}
	if status, raw := call(t, contributorClient, http.MethodDelete, fmt.Sprintf("%s/events/%d/invites/%d", server.URL, eventID, second.ID), nil); status != http.StatusNoContent {
		t.Fatalf("revoke: status %d body %s", status, raw)
	}
	if p := preview(t, http.DefaultClient, server.URL, tokenOf(t, second)); p.State != domain.InviteStateRevoked || p.Event != nil {
		t.Errorf("revoked preview = %+v", p)
	}

	for _, bad := range []string{"AAAAAAAAAAAAAAAAAAAAAA", "short", "not%20a%20token"} {
		if p := preview(t, http.DefaultClient, server.URL, bad); p.State != domain.InviteStateUnknown {
			t.Errorf("preview %q = %+v, want unknown", bad, p)
		}
	}
}

func TestInviteRefusals(t *testing.T) {
	server, database, _ := newInviteTestServer(t)
	eventID := seedEvent(t, server.URL)
	owner := testOwner(t, database)
	url := fmt.Sprintf("%s/events/%d/invites", server.URL, eventID)

	for _, body := range []map[string]any{
		{"role": "owner", "expiresDays": 7, "singleUse": true},
		{"role": "viewer", "expiresDays": 3, "singleUse": true},
		{"role": "viewer", "expiresDays": 7, "singleUse": true, "lockedEmail": "not an email"},
		{"role": "viewer", "expiresDays": 7, "singleUse": true, "lockedEmail": "Tomas <t@example.com>"},
	} {
		if status, raw := doJSON(t, http.MethodPost, url, body); status != http.StatusBadRequest {
			t.Errorf("create %v: status %d body %s, want 400", body, status, raw)
		}
	}

	viewer, viewerClient := seedPerson(t, database, server.URL, "sofia", "sofia@example.com", "Sofia")
	if err := db.UpsertEventMembership(database, eventID, viewer.ID, "viewer", owner.ID); err != nil {
		t.Fatal(err)
	}
	if status, _ := call(t, viewerClient, http.MethodGet, url, nil); status != http.StatusForbidden {
		t.Errorf("viewer list: status %d, want 403", status)
	}
	if status, _ := call(t, viewerClient, http.MethodPost, url, map[string]any{"role": "viewer", "expiresDays": 7, "singleUse": true}); status != http.StatusForbidden {
		t.Errorf("viewer create: status %d, want 403", status)
	}

	for i := 0; i < db.MaxLiveInvites; i++ {
		makeInvite(t, server.URL, eventID, map[string]any{"role": "viewer", "expiresDays": 7, "singleUse": true})
	}
	if status, raw := doJSON(t, http.MethodPost, url, map[string]any{"role": "viewer", "expiresDays": 7, "singleUse": true}); status != http.StatusForbidden {
		t.Errorf("21st link: status %d body %s, want 403", status, raw)
	}
}

func TestInviteJoinNeedsAcceptance(t *testing.T) {
	clock := &inviteClock{now: time.Now()}
	config := testAuthConfig()
	docs := testLegal(1, 1, time.Now().AddDate(0, 0, -1))
	config.Legal = &docs
	config.Now = clock.Now
	server, database := newTestServerWithConfig(t, config, unlimited())
	owner := testOwner(t, database)
	if err := db.AcceptTerms(database, owner.ID, 1, 1); err != nil {
		t.Fatal(err)
	}
	eventID := seedEvent(t, server.URL)
	token := tokenOf(t, makeInvite(t, server.URL, eventID, map[string]any{"role": "viewer", "expiresDays": 7, "singleUse": true}))

	fresh, freshClient := seedPerson(t, database, server.URL, "fresh", "fresh@example.com", "Fresh")
	// The landing reads before acceptance; the join does not.
	if p := preview(t, freshClient, server.URL, token); p.State != domain.InviteStateLive {
		t.Errorf("preview before acceptance = %+v", p)
	}
	status, raw := call(t, freshClient, http.MethodPost, server.URL+"/invites/"+token+"/join", nil)
	if status != http.StatusForbidden || !strings.Contains(string(raw), "terms_not_accepted") {
		t.Fatalf("join before acceptance: status %d body %s", status, raw)
	}
	if err := db.AcceptTerms(database, fresh.ID, 1, 1); err != nil {
		t.Fatal(err)
	}
	if status, raw := call(t, freshClient, http.MethodPost, server.URL+"/invites/"+token+"/join", nil); status != http.StatusOK {
		t.Fatalf("join after acceptance: status %d body %s", status, raw)
	}
}

func TestLeaveEvent(t *testing.T) {
	server, database, _ := newInviteTestServer(t)
	eventID := seedEvent(t, server.URL)
	owner := testOwner(t, database)
	viewer, viewerClient := seedPerson(t, database, server.URL, "sofia", "sofia@example.com", "Sofia")
	if err := db.UpsertEventMembership(database, eventID, viewer.ID, "viewer", owner.ID); err != nil {
		t.Fatal(err)
	}
	leave := fmt.Sprintf("%s/events/%d/leave", server.URL, eventID)

	if status, raw := doJSON(t, http.MethodPost, leave, nil); status != http.StatusBadRequest {
		t.Errorf("owner leave: status %d body %s, want 400", status, raw)
	}
	if status, raw := call(t, viewerClient, http.MethodPost, leave, nil); status != http.StatusNoContent {
		t.Fatalf("viewer leave: status %d body %s", status, raw)
	}
	if status, _ := call(t, viewerClient, http.MethodGet, fmt.Sprintf("%s/events/%d", server.URL, eventID), nil); status != http.StatusNotFound {
		t.Errorf("event after leaving: status %d, want 404", status)
	}
	if status, _ := call(t, viewerClient, http.MethodPost, leave, nil); status != http.StatusNotFound {
		t.Errorf("leave again: status %d, want 404", status)
	}
}

func TestTransferOwnership(t *testing.T) {
	server, database, _ := newInviteTestServer(t)
	eventID := seedEvent(t, server.URL)
	owner := testOwner(t, database)
	itemID := seedItem(t, database, "SM58", 10, 100)
	oldInventory := testOwnerInventoryIDFromDB(t, database)
	if _, err := database.Exec(`INSERT INTO event_rentals (event_id, inventory_item_id, quantity_audio) VALUES (?, ?, 2)`, eventID, itemID); err != nil {
		t.Fatalf("seed rental line: %v", err)
	}
	if _, err := database.Exec(`INSERT INTO inventory_rent_factors (inventory_id, days, factor) VALUES (?, 3, 2.5)`, oldInventory); err != nil {
		t.Fatalf("seed rent factor: %v", err)
	}
	// A truss piece is two tables from the event, so the remap has to follow
	// the walk; a second event on the same catalog must not move.
	seedTrussPiece := func(event int64) int64 {
		t.Helper()
		res, err := database.Exec(`INSERT INTO stage_plot_trusses (event_id, name) VALUES (?, 'T1')`, event)
		if err != nil {
			t.Fatal(err)
		}
		trussID, _ := res.LastInsertId()
		res, err = database.Exec(`INSERT INTO stage_plot_truss_pieces (truss_id, inventory_item_id, length_cm) VALUES (?, ?, 200)`, trussID, itemID)
		if err != nil {
			t.Fatal(err)
		}
		id, _ := res.LastInsertId()
		return id
	}
	piece := seedTrussPiece(eventID)
	otherEvent := seedEvent(t, server.URL)
	otherPiece := seedTrussPiece(otherEvent)
	pieceInventory := func(id int64) int64 {
		t.Helper()
		var inv int64
		if err := database.QueryRow(`SELECT i.inventory_id FROM stage_plot_truss_pieces p JOIN inventory_items i ON i.id = p.inventory_item_id WHERE p.id = ?`, id).Scan(&inv); err != nil {
			t.Fatal(err)
		}
		return inv
	}
	jonas, jonasClient := seedPerson(t, database, server.URL, "jonas", "jonas@example.com", "Jonas Berg")
	stranger, _ := seedPerson(t, database, server.URL, "x", "x@example.com", "X")
	transfer := fmt.Sprintf("%s/events/%d/transfer", server.URL, eventID)

	if status, _ := doJSON(t, http.MethodPost, transfer, map[string]any{"userId": stranger.ID}); status != http.StatusBadRequest {
		t.Errorf("transfer to a non-member: status %d, want 400", status)
	}
	if err := db.UpsertEventMembership(database, eventID, jonas.ID, "contributor", owner.ID); err != nil {
		t.Fatal(err)
	}
	if status, _ := call(t, jonasClient, http.MethodPost, transfer, map[string]any{"userId": jonas.ID}); status != http.StatusForbidden {
		t.Errorf("contributor transfer: status %d, want 403", status)
	}

	// At the inventory cap: refused, nothing changes.
	for i := 0; i < db.MaxOwnedInventories; i++ {
		if _, err := db.CreateInventory(database, jonas.ID, fmt.Sprintf("Jonas %d", i)); err != nil {
			t.Fatal(err)
		}
	}
	if status, raw := doJSON(t, http.MethodPost, transfer, map[string]any{"userId": jonas.ID}); status != http.StatusForbidden || !strings.Contains(string(raw), "25 inventories") {
		t.Errorf("transfer at the cap: status %d body %s", status, raw)
	}
	if role, _, _ := db.GetEventRole(database, eventID, owner.ID); role != "owner" {
		t.Fatalf("owner after refused transfer = %q", role)
	}
	if _, err := database.Exec(`DELETE FROM inventories WHERE owner_user_id = ?`, jonas.ID); err != nil {
		t.Fatal(err)
	}

	if status, raw := doJSON(t, http.MethodPost, transfer, map[string]any{"userId": jonas.ID}); status != http.StatusNoContent {
		t.Fatalf("transfer: status %d body %s", status, raw)
	}
	if role, _, _ := db.GetEventRole(database, eventID, jonas.ID); role != "owner" {
		t.Errorf("jonas = %q, want owner", role)
	}
	if role, _, _ := db.GetEventRole(database, eventID, owner.ID); role != "contributor" {
		t.Errorf("old owner = %q, want contributor", role)
	}

	var newInventory, copyOwner int64
	var copyName string
	if err := database.QueryRow(`SELECT e.inventory_id, i.owner_user_id, i.name FROM events e JOIN inventories i ON i.id = e.inventory_id WHERE e.id = ?`, eventID).Scan(&newInventory, &copyOwner, &copyName); err != nil {
		t.Fatal(err)
	}
	if newInventory == oldInventory || copyOwner != jonas.ID || copyName != "Test Inventory" {
		t.Errorf("event catalog = %d owned by %d named %q; want a copy owned by jonas with the same name", newInventory, copyOwner, copyName)
	}
	var lineInventory int64
	if err := database.QueryRow(`SELECT i.inventory_id FROM event_rentals r JOIN inventory_items i ON i.id = r.inventory_item_id WHERE r.event_id = ?`, eventID).Scan(&lineInventory); err != nil {
		t.Fatal(err)
	}
	if lineInventory != newInventory {
		t.Errorf("rental line names an item of inventory %d, want the copy %d", lineInventory, newInventory)
	}
	if got := pieceInventory(piece); got != newInventory {
		t.Errorf("truss piece names inventory %d, want the copy %d", got, newInventory)
	}
	if got := pieceInventory(otherPiece); got != oldInventory {
		t.Errorf("the other event's truss piece moved to inventory %d, want %d", got, oldInventory)
	}
	var factor float64
	if err := database.QueryRow(`SELECT factor FROM inventory_rent_factors WHERE inventory_id = ? AND days = 3`, newInventory).Scan(&factor); err != nil || factor != 2.5 {
		t.Errorf("copied rate card factor = %v (%v), want 2.5", factor, err)
	}

	// The old owner's catalog is untouched, and deleting the old owner's
	// account leaves the event whole.
	var oldItems int
	_ = database.QueryRow(`SELECT COUNT(*) FROM inventory_items WHERE inventory_id = ?`, oldInventory).Scan(&oldItems)
	if oldItems != 1 {
		t.Errorf("old catalog items = %d, want 1", oldItems)
	}
	if err := db.DeleteAccount(database, owner.ID, owner.Email, db.AuditRecord{Kind: domain.AuditDeletedOwnAccount}); err != nil {
		t.Fatalf("delete old owner: %v", err)
	}
	var lines int
	if err := database.QueryRow(`SELECT COUNT(*) FROM event_rentals r JOIN inventory_items i ON i.id = r.inventory_item_id WHERE r.event_id = ?`, eventID).Scan(&lines); err != nil || lines != 1 {
		t.Errorf("rental lines after the old owner left = %d (%v), want 1", lines, err)
	}
}

// signInFromInvite runs the Google round trip from a link's landing for
// profile, and returns where the callback sends the browser.
func signInFromInvite(t *testing.T, profile service.Profile, legalInForce bool, setup func(*sql.DB) string) (string, *sql.DB) {
	t.Helper()
	return signInFromInviteVia(t, profile, legalInForce, "same-origin", setup)
}

// signInFromInviteVia is signInFromInvite with the Sec-Fetch-Site the browser
// sends on the sign-in request: same-origin from the landing's own button.
func signInFromInviteVia(t *testing.T, profile service.Profile, legalInForce bool, fetchSite string, setup func(*sql.DB) string) (string, *sql.DB) {
	t.Helper()
	database := openMigratedTestDB(t)
	effective := time.Now().AddDate(1, 0, 0)
	if legalInForce {
		effective = time.Now().AddDate(0, 0, -1)
	}
	docs := testLegal(1, 1, effective)
	config := AuthConfig{
		Provider:    fakeIdentityProvider{profile: profile},
		FrontendURL: "http://localhost:5173",
		SessionTTL:  time.Hour,
		SessionIdle: 2 * time.Hour,
		Legal:       &docs,
	}
	server := httptest.NewServer(NewRouter(database, config, unlimited()))
	t.Cleanup(server.Close)
	token := setup(database)

	client := noRedirectClient(t)
	loginReq, err := http.NewRequest(http.MethodGet, server.URL+"/auth/google/login?invite="+token, nil)
	if err != nil {
		t.Fatal(err)
	}
	if fetchSite != "" {
		loginReq.Header.Set("Sec-Fetch-Site", fetchSite)
	}
	loginResp, err := client.Do(loginReq)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	_ = loginResp.Body.Close()
	location, err := neturl.Parse(loginResp.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	callbackResp, err := client.Get(server.URL + "/auth/google/callback?code=c&state=" + location.Query().Get("state"))
	if err != nil {
		t.Fatalf("callback: %v", err)
	}
	_ = callbackResp.Body.Close()
	return callbackResp.Header.Get("Location"), database
}

// seedInviteEvent makes an owner, an event and a link to it, returning the
// token and the event.
func seedInviteEvent(t *testing.T, database *sql.DB, lockedEmail string) (string, int64) {
	t.Helper()
	owner, err := db.UpsertUserByGoogleSub(database, "owner", "maja@example.com", "Maja", "")
	if err != nil {
		t.Fatal(err)
	}
	res, err := database.Exec(`INSERT INTO events (name, owner_user_id) VALUES ('Midsommar', ?)`, owner.ID)
	if err != nil {
		t.Fatal(err)
	}
	eventID, _ := res.LastInsertId()
	_, token, err := db.CreateInvite(database, db.NewInvite{EventID: eventID, Role: "viewer", LockedEmail: lockedEmail, SingleUse: true,
		ExpiresAt: time.Now().AddDate(0, 0, 7), CreatedBy: owner.ID}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return token, eventID
}

func TestInviteSignInJoinsAnExistingAccount(t *testing.T) {
	var eventID int64
	var token string
	profile := service.Profile{Sub: "ida", Email: "ida@example.com", Name: "Ida"}
	location, database := signInFromInvite(t, profile, false, func(database *sql.DB) string {
		if _, err := db.UpsertUserByGoogleSub(database, "ida", "ida@example.com", "Ida", ""); err != nil {
			t.Fatal(err)
		}
		token, eventID = seedInviteEvent(t, database, "")
		return token
	})
	if want := fmt.Sprintf("http://localhost:5173/events/%d", eventID); location != want {
		t.Fatalf("callback location = %q, want %q", location, want)
	}
	ida, _ := db.GetUserByGoogleSub(database, "ida")
	if role, _, _ := db.GetEventRole(database, eventID, ida.ID); role != "viewer" {
		t.Errorf("ida role = %q, want viewer", role)
	}
}

func TestInviteSignInNewAccountLandsOnTheAcceptStep(t *testing.T) {
	var eventID int64
	var token string
	profile := service.Profile{Sub: "tomas", Email: "tomas@example.com", Name: "Tomas"}
	location, database := signInFromInvite(t, profile, true, func(database *sql.DB) string {
		if err := db.SetSignupMode(database, domain.SignupOpen); err != nil {
			t.Fatal(err)
		}
		token, eventID = seedInviteEvent(t, database, "")
		return token
	})
	if want := "http://localhost:5173/invite/" + token; location != want {
		t.Fatalf("callback location = %q, want %q", location, want)
	}
	tomas, err := db.GetUserByGoogleSub(database, "tomas")
	if err != nil {
		t.Fatalf("account not created: %v", err)
	}
	if _, found, _ := db.GetEventRole(database, eventID, tomas.ID); found {
		t.Error("joined before accepting the terms")
	}
}

func TestInviteSignInLockedToAnotherEmail(t *testing.T) {
	var token string
	profile := service.Profile{Sub: "lina", Email: "lina@example.com", Name: "Lina"}
	location, database := signInFromInvite(t, profile, false, func(database *sql.DB) string {
		if err := db.SetSignupMode(database, domain.SignupOpen); err != nil {
			t.Fatal(err)
		}
		token, _ = seedInviteEvent(t, database, "tomas@example.com")
		return token
	})
	if want := "http://localhost:5173/invite/" + token + "?error=wrong_account&email=lina%40example.com"; location != want {
		t.Fatalf("callback location = %q, want %q", location, want)
	}
	if n := countUsersWithEmail(t, database, "lina@example.com"); n != 0 {
		t.Errorf("accounts for lina = %d, want none", n)
	}
}

func TestInviteSignInWhileSignUpIsClosed(t *testing.T) {
	var token string
	profile := service.Profile{Sub: "marcus", Email: "marcus@example.com", Name: "Marcus"}
	location, database := signInFromInvite(t, profile, false, func(database *sql.DB) string {
		token, _ = seedInviteEvent(t, database, "")
		return token
	})
	if want := "http://localhost:5173/invite/" + token + "?error=not_allowed&email=marcus%40example.com"; location != want {
		t.Fatalf("callback location = %q, want %q", location, want)
	}
	if n := countUsersWithEmail(t, database, "marcus@example.com"); n != 0 {
		t.Errorf("accounts for marcus = %d, want none", n)
	}
}

// A link to the sign-in route on another site must not join a signed-in
// visitor with no press: Google reuses its session silently (Slice 62 review).
func TestInviteSignInFromAnotherSiteDoesNotJoin(t *testing.T) {
	for _, site := range []string{"cross-site", ""} {
		var eventID int64
		var token string
		profile := service.Profile{Sub: "bob", Email: "bob@example.com", Name: "Bob"}
		location, database := signInFromInviteVia(t, profile, false, site, func(database *sql.DB) string {
			if _, err := db.UpsertUserByGoogleSub(database, "bob", "bob@example.com", "Bob", ""); err != nil {
				t.Fatal(err)
			}
			token, eventID = seedInviteEvent(t, database, "")
			return token
		})
		if want := "http://localhost:5173/invite/" + token; location != want {
			t.Errorf("Sec-Fetch-Site %q: location = %q, want the landing %q", site, location, want)
		}
		bob, _ := db.GetUserByGoogleSub(database, "bob")
		if _, found, _ := db.GetEventRole(database, eventID, bob.ID); found {
			t.Errorf("Sec-Fetch-Site %q: joined with no press", site)
		}
	}
}

// A locked link refuses a new account whose email Google did not verify, even
// when the address matches.
func TestInviteSignInLockedUnverified(t *testing.T) {
	var token string
	profile := service.Profile{Sub: "tomas", Email: "tomas@example.com", Name: "Tomas", EmailUnverified: true}
	location, database := signInFromInvite(t, profile, false, func(database *sql.DB) string {
		if err := db.SetSignupMode(database, domain.SignupOpen); err != nil {
			t.Fatal(err)
		}
		token, _ = seedInviteEvent(t, database, "tomas@example.com")
		return token
	})
	if !strings.HasPrefix(location, "http://localhost:5173/invite/"+token+"?error=wrong_account") {
		t.Fatalf("callback location = %q, want the wrong-account landing", location)
	}
	if n := countUsersWithEmail(t, database, "tomas@example.com"); n != 0 {
		t.Errorf("accounts = %d, want none", n)
	}
}

// Two joins racing on a once link admit exactly one, and the other is told the
// link was used rather than getting a server error.
func TestInviteOnceLinkRace(t *testing.T) {
	server, database, _ := newInviteTestServer(t)
	eventID := seedEvent(t, server.URL)
	token := tokenOf(t, makeInvite(t, server.URL, eventID, map[string]any{"role": "viewer", "expiresDays": 7, "singleUse": true}))

	const n = 6
	clients := make([]*http.Client, n)
	for i := range clients {
		_, clients[i] = seedPerson(t, database, server.URL, fmt.Sprintf("r%d", i), fmt.Sprintf("r%d@example.com", i), "R")
	}
	statuses := make(chan int, n)
	start := make(chan struct{})
	for _, c := range clients {
		go func(c *http.Client) {
			<-start
			req, _ := http.NewRequest(http.MethodPost, server.URL+"/invites/"+token+"/join", nil)
			resp, err := c.Do(req)
			if err != nil {
				statuses <- 0
				return
			}
			_ = resp.Body.Close()
			statuses <- resp.StatusCode
		}(c)
	}
	close(start)
	counts := map[int]int{}
	for range clients {
		counts[<-statuses]++
	}
	if counts[http.StatusOK] != 1 || counts[http.StatusConflict] != n-1 {
		t.Fatalf("statuses = %v, want one 200 and %d 409", counts, n-1)
	}
	var members int
	_ = database.QueryRow(`SELECT COUNT(*) FROM event_memberships WHERE event_id = ?`, eventID).Scan(&members)
	if members != 1 {
		t.Errorf("members = %d, want 1", members)
	}
}
