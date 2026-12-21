package api

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
	"github.com/trionell/patchplanner/internal/service"
)

// swapProvider returns whichever profile the test last set, so one server
// can see several people sign in.
type swapProvider struct{ profile *service.Profile }

func (p swapProvider) AuthCodeURL(state string) string {
	return "https://accounts.google.test/o/oauth2/auth?state=" + state
}

func (p swapProvider) Exchange(context.Context, string) (service.Profile, error) {
	return *p.profile, nil
}

func newGateServer(t *testing.T, listed, admins []string) (string, *sql.DB, *service.Profile) {
	t.Helper()
	database := openMigratedTestDB(t)
	if _, err := db.SeedSignupList(database, listed); err != nil {
		t.Fatalf("seed: %v", err)
	}
	profile := &service.Profile{}
	server := newServerWithConfig(t, database, AuthConfig{
		Provider: swapProvider{profile: profile}, AdminEmails: admins,
		FrontendURL: "http://localhost:5173", SessionTTL: time.Hour, SessionIdle: 2 * time.Hour,
	})
	return server, database, profile
}

func newServerWithConfig(t *testing.T, database *sql.DB, config AuthConfig) string {
	t.Helper()
	server := httptest.NewServer(NewRouter(database, config, unlimited()))
	t.Cleanup(server.Close)
	return server.URL
}

// signInAs runs the OAuth round trip for profile and returns the callback's
// redirect target and whether a session cookie was set.
func signInAs(t *testing.T, base string, slot *service.Profile, profile service.Profile, query string) (string, bool) {
	t.Helper()
	*slot = profile
	client := noRedirectClient(t)
	loginResp, err := client.Get(base + "/auth/google/login" + query)
	if err != nil {
		t.Fatalf("login: %v", err)
	}
	_ = loginResp.Body.Close()
	location, _ := url.Parse(loginResp.Header.Get("Location"))
	resp, err := client.Get(base + "/auth/google/callback?code=c&state=" + location.Query().Get("state"))
	if err != nil {
		t.Fatalf("callback: %v", err)
	}
	_ = resp.Body.Close()
	gotSession := false
	for _, c := range resp.Cookies() {
		if c.Name == middleware.SessionCookieName && c.Value != "" {
			gotSession = true
		}
	}
	return resp.Header.Get("Location"), gotSession
}

func auditKinds(t *testing.T, database *sql.DB, email string) []string {
	t.Helper()
	entries, err := db.ListAudit(database, "all", email, 100)
	if err != nil {
		t.Fatalf("list audit: %v", err)
	}
	kinds := []string{}
	for _, e := range entries {
		kinds = append(kinds, e.Kind)
	}
	return kinds
}

func TestGateClosedRefusesStrangerAndLogsIt(t *testing.T) {
	base, database, slot := newGateServer(t, []string{"listed@example.com"}, nil)
	target, session := signInAs(t, base, slot, service.Profile{Sub: "s1", Email: "new@example.com"}, "")
	if session || !strings.Contains(target, "error=not_allowed") {
		t.Fatalf("target %q session %v, want a not_allowed refusal", target, session)
	}
	if n := countUsersWithEmail(t, database, "new@example.com"); n != 0 {
		t.Errorf("refusal created %d users", n)
	}
	if kinds := auditKinds(t, database, "new@example.com"); len(kinds) != 1 || kinds[0] != domain.AuditRefusedNotListed {
		t.Errorf("audit = %v, want one refused_not_listed", kinds)
	}
}

func TestGateOpenLetsStrangerIn(t *testing.T) {
	base, database, slot := newGateServer(t, nil, nil)
	if err := db.SetSignupMode(database, domain.SignupOpen); err != nil {
		t.Fatal(err)
	}
	if _, session := signInAs(t, base, slot, service.Profile{Sub: "s1", Email: "new@example.com"}, ""); !session {
		t.Fatal("open sign-up refused a stranger")
	}
	if kinds := auditKinds(t, database, "new@example.com"); len(kinds) != 1 || kinds[0] != domain.AuditSignedUp {
		t.Errorf("audit = %v, want one signed_up", kinds)
	}
}

func TestGateListGatesNewAccountsOnly(t *testing.T) {
	base, database, slot := newGateServer(t, []string{"a@example.com"}, nil)
	profile := service.Profile{Sub: "s1", Email: "a@example.com"}
	if _, session := signInAs(t, base, slot, profile, ""); !session {
		t.Fatal("listed email refused")
	}
	if _, err := db.RemoveSignupEmail(database, "a@example.com"); err != nil {
		t.Fatal(err)
	}
	if _, session := signInAs(t, base, slot, profile, ""); !session {
		t.Fatal("an existing account off the list was refused")
	}
}

func TestGateRefusesSuspendedAccount(t *testing.T) {
	base, database, slot := newGateServer(t, []string{"a@example.com"}, nil)
	profile := service.Profile{Sub: "s1", Email: "a@example.com", Name: "Before"}
	signInAs(t, base, slot, profile, "")
	user, _ := db.GetUserByGoogleSub(database, "s1")
	if err := db.SetUserStatus(database, user.ID, domain.StatusSuspended, db.AuditRecord{Kind: domain.AuditSuspended}); err != nil {
		t.Fatal(err)
	}
	profile.Name = "After"
	target, session := signInAs(t, base, slot, profile, "")
	if session || !strings.Contains(target, "error=suspended") || !strings.Contains(target, url.QueryEscape("a@example.com")) {
		t.Fatalf("target %q session %v, want a suspended refusal naming the email", target, session)
	}
	if again, _ := db.GetUserByID(database, user.ID); again.Name != "Before" {
		t.Errorf("a refused sign-in updated the profile to %q", again.Name)
	}
}

func TestGateAdminEmailSignsUpWhileClosedAndBecomesAdmin(t *testing.T) {
	base, database, slot := newGateServer(t, nil, []string{"ops@example.com"})
	if _, session := signInAs(t, base, slot, service.Profile{Sub: "s1", Email: "OPS@example.com"}, ""); !session {
		t.Fatal("admin email refused while closed")
	}
	user, _ := db.GetUserByGoogleSub(database, "s1")
	if !user.IsAdmin {
		t.Error("admin email did not make an admin")
	}
}

func TestLoginForwardsAccountChooser(t *testing.T) {
	base, _, _ := newGateServer(t, nil, nil)
	resp, err := noRedirectClient(t).Get(base + "/auth/google/login?prompt=select_account")
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if !strings.Contains(resp.Header.Get("Location"), "prompt=select_account") {
		t.Errorf("location %q lacks prompt=select_account", resp.Header.Get("Location"))
	}
}

// adminServer is newTestServer with its signed-in test user made admin.
func adminServer(t *testing.T) (string, *sql.DB, domain.User) {
	t.Helper()
	server, database := newTestServer(t)
	me, err := db.GetUserByGoogleSub(database, "test-google-sub")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.MarkAdmin(database, me.ID); err != nil {
		t.Fatal(err)
	}
	me.IsAdmin = true
	return server.URL, database, me
}

// seedAccount makes a member who owns one event named "Secret Gig", shared
// with one other person, and one inventory.
func seedAccount(t *testing.T, database *sql.DB, email string) domain.User {
	t.Helper()
	user, err := db.UpsertUserByGoogleSub(database, "sub-"+email, email, "Member", "")
	if err != nil {
		t.Fatal(err)
	}
	inventory, err := db.CreateInventory(database, user.ID, "Secret Catalog")
	if err != nil {
		t.Fatal(err)
	}
	// A catalog with something in it: its categories and items reference it
	// with no ON DELETE action, which is what an empty one never exercises.
	category, err := db.CreateInventoryCategory(database, inventory.ID, "Mics", "audio", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.CreateInventoryItem(database, inventory.ID, domain.InventoryItemRequest{CategoryID: category.ID, Name: "SM58", QuantityAvailable: 4}); err != nil {
		t.Fatal(err)
	}
	event, err := db.CreateEvent(database, domain.Event{Name: "Secret Gig"}, user.ID, inventory.ID)
	if err != nil {
		t.Fatal(err)
	}
	friend, err := db.UpsertUserByGoogleSub(database, "sub-friend-"+email, "friend-"+email, "Friend", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.UpsertEventMembership(database, event.ID, friend.ID, "viewer", user.ID); err != nil {
		t.Fatal(err)
	}
	return user
}

func TestAdminRoutesAre404ForMembers(t *testing.T) {
	server, _ := newTestServer(t)
	for _, path := range []string{"/admin/users", "/admin/signup", "/admin/audit"} {
		if status, _ := doJSON(t, http.MethodGet, server.URL+path, nil); status != http.StatusNotFound {
			t.Errorf("GET %s = %d, want 404", path, status)
		}
	}
}

func TestAdminUsersCarryCountsAndNoContent(t *testing.T) {
	base, database, _ := adminServer(t)
	seedAccount(t, database, "member@example.com")
	status, body := doJSON(t, http.MethodGet, base+"/admin/users", nil)
	if status != http.StatusOK {
		t.Fatalf("status %d", status)
	}
	if strings.Contains(string(body), "Secret") {
		t.Fatal("an admin response carried an event or inventory name")
	}
	users := decodeJSON[[]domain.AdminUser](t, body)
	var member *domain.AdminUser
	for i := range users {
		if users[i].Email == "member@example.com" {
			member = &users[i]
		}
	}
	if member == nil || member.Events != 1 || member.Inventories != 1 || member.SharedEvents != 1 || member.SharedWith != 1 {
		t.Errorf("member counts = %+v", member)
	}
}

func TestAdminSuspendEndsSessionsAndDeleteRemovesSharedEvents(t *testing.T) {
	base, database, _ := adminServer(t)
	member := seedAccount(t, database, "member@example.com")
	token, err := db.CreateSession(database, member.ID, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	id := base + "/admin/users/" + strconv.FormatInt(member.ID, 10)

	if status, _ := doJSON(t, http.MethodDelete, id, nil); status != http.StatusConflict {
		t.Errorf("delete of an active account = %d, want 409", status)
	}
	if status, _ := doJSON(t, http.MethodPost, id+"/suspend", nil); status != http.StatusNoContent {
		t.Fatalf("suspend = %d", status)
	}
	if _, err := db.GetSessionUser(database, token, time.Hour); err == nil {
		t.Error("a suspended account's session still resolves")
	}
	if status, _ := doJSON(t, http.MethodDelete, id, nil); status != http.StatusNoContent {
		t.Fatalf("delete = %d", status)
	}
	var events, inventories int
	_ = database.QueryRow(`SELECT COUNT(*) FROM events WHERE name = 'Secret Gig'`).Scan(&events)
	_ = database.QueryRow(`SELECT COUNT(*) FROM inventories WHERE name = 'Secret Catalog'`).Scan(&inventories)
	if events != 0 || inventories != 0 {
		t.Errorf("after delete: %d events, %d inventories left", events, inventories)
	}
	var withEmail int
	_ = database.QueryRow(`SELECT COUNT(*) FROM audit_log WHERE actor_email = 'member@example.com' OR subject_email = 'member@example.com'`).Scan(&withEmail)
	if withEmail != 0 {
		t.Errorf("%d audit rows still carry the deleted email", withEmail)
	}
	var withID int
	_ = database.QueryRow(`SELECT COUNT(*) FROM audit_log WHERE subject_user_id = ?`, member.ID).Scan(&withID)
	if withID < 2 {
		t.Errorf("audit rows for the deleted account = %d, want its suspend and delete", withID)
	}
}

func TestAdminCannotActOnAnAdmin(t *testing.T) {
	base, _, me := adminServer(t)
	if status, _ := doJSON(t, http.MethodPost, base+"/admin/users/"+strconv.FormatInt(me.ID, 10)+"/suspend", nil); status != http.StatusForbidden {
		t.Errorf("suspend self = %d, want 403", status)
	}
}

func TestAdminSignupBatchIsAllOrNone(t *testing.T) {
	base, database, _ := adminServer(t)
	status, body := doJSON(t, http.MethodPost, base+"/admin/signup/emails", map[string]any{
		"emails": []string{"a@x.se", "b@x.se", "B@x.se", "not-an-email"},
	})
	if status != http.StatusUnprocessableEntity {
		t.Fatalf("status %d, want 422", status)
	}
	refusal := decodeJSON[addRefusal](t, body)
	if len(refusal.Duplicate) != 1 || refusal.Duplicate[0] != "b@x.se" || len(refusal.Invalid) != 1 {
		t.Errorf("refusal = %+v", refusal)
	}
	if listed, _ := db.IsOnSignupList(database, "a@x.se"); listed {
		t.Error("a refused batch added an email")
	}
	if status, _ := doJSON(t, http.MethodPost, base+"/admin/signup/emails", map[string]any{"emails": []string{"a@x.se", "b@x.se"}}); status != http.StatusNoContent {
		t.Fatalf("clean batch = %d", status)
	}
	if status, _ := doJSON(t, http.MethodDelete, base+"/admin/signup/emails/A@x.se", nil); status != http.StatusNoContent {
		t.Errorf("remove = %d", status)
	}
	if status, _ := doJSON(t, http.MethodPut, base+"/admin/signup/mode", map[string]string{"mode": "open"}); status != http.StatusNoContent {
		t.Errorf("open = %d", status)
	}
	status, body = doJSON(t, http.MethodGet, base+"/admin/audit?kind=admin", nil)
	entries := decodeJSON[[]domain.AuditEntry](t, body)
	if status != http.StatusOK || len(entries) != 4 || entries[0].Kind != domain.AuditOpenedSignup {
		t.Errorf("admin audit = %d %+v, want opened, removed, added, added", status, entries)
	}
}

func TestSeedSignupListRunsOnce(t *testing.T) {
	database := openMigratedTestDB(t)
	if n, err := db.SeedSignupList(database, []string{"a@x.se", "b@x.se"}); err != nil || n != 2 {
		t.Fatalf("first seed = %d, %v", n, err)
	}
	if _, err := db.RemoveSignupEmail(database, "a@x.se"); err != nil {
		t.Fatal(err)
	}
	if n, err := db.SeedSignupList(database, []string{"a@x.se", "c@x.se"}); err != nil || n != 0 {
		t.Fatalf("second seed = %d, %v", n, err)
	}
	if listed, _ := db.IsOnSignupList(database, "a@x.se"); listed {
		t.Error("a restart undid the admin's removal")
	}
}

func TestGateDistrustsUnverifiedEmail(t *testing.T) {
	base, database, slot := newGateServer(t, []string{"listed@example.com"}, []string{"ops@example.com"})
	if _, session := signInAs(t, base, slot, service.Profile{Sub: "s1", Email: "ops@example.com", EmailUnverified: true}, ""); session {
		t.Fatal("an unverified admin email signed up while closed")
	}
	if _, session := signInAs(t, base, slot, service.Profile{Sub: "s2", Email: "listed@example.com", EmailUnverified: true}, ""); session {
		t.Fatal("an unverified listed email signed up")
	}
	if err := db.SetSignupMode(database, domain.SignupOpen); err != nil {
		t.Fatal(err)
	}
	if _, session := signInAs(t, base, slot, service.Profile{Sub: "s1", Email: "ops@example.com", EmailUnverified: true}, ""); !session {
		t.Fatal("open sign-up refused an unverified email")
	}
	if user, _ := db.GetUserByGoogleSub(database, "s1"); user.IsAdmin {
		t.Error("an unverified email was made admin")
	}
}

func TestAdminCannotReactivateOrDeleteAnAdmin(t *testing.T) {
	base, _, me := adminServer(t)
	id := base + "/admin/users/" + strconv.FormatInt(me.ID, 10)
	if status, _ := doJSON(t, http.MethodPost, id+"/reactivate", nil); status != http.StatusForbidden {
		t.Errorf("reactivate admin = %d, want 403", status)
	}
	if status, _ := doJSON(t, http.MethodDelete, id, nil); status != http.StatusForbidden {
		t.Errorf("delete admin = %d, want 403", status)
	}
}

func TestAdminReactivateAndSigninFilter(t *testing.T) {
	base, database, _ := adminServer(t)
	member := seedAccount(t, database, "member@example.com")
	id := base + "/admin/users/" + strconv.FormatInt(member.ID, 10)
	if status, _ := doJSON(t, http.MethodPost, id+"/reactivate", nil); status != http.StatusConflict {
		t.Errorf("reactivate active = %d, want 409", status)
	}
	doJSON(t, http.MethodPost, id+"/suspend", nil)
	if status, _ := doJSON(t, http.MethodPost, id+"/reactivate", nil); status != http.StatusNoContent {
		t.Fatalf("reactivate = %d", status)
	}
	if again, _ := db.GetUserByID(database, member.ID); again.Status != domain.StatusActive {
		t.Errorf("status = %q after reactivate", again.Status)
	}
	if err := db.InsertAudit(database, db.AuditRecord{ActorEmail: "x@example.com", Kind: domain.AuditSignedIn}); err != nil {
		t.Fatal(err)
	}
	_, body := doJSON(t, http.MethodGet, base+"/admin/audit?kind=signin", nil)
	entries := decodeJSON[[]domain.AuditEntry](t, body)
	if len(entries) != 1 || entries[0].Kind != domain.AuditSignedIn {
		t.Errorf("signin filter = %+v", entries)
	}
}

func TestPurgeOldAudit(t *testing.T) {
	database := openMigratedTestDB(t)
	if _, err := database.Exec(`INSERT INTO audit_log (at, kind) VALUES ('2020-01-01T00:00:00Z', 'signed_in')`); err != nil {
		t.Fatal(err)
	}
	if err := db.InsertAudit(database, db.AuditRecord{Kind: domain.AuditSignedIn}); err != nil {
		t.Fatal(err)
	}
	if err := db.PurgeOldAudit(database); err != nil {
		t.Fatal(err)
	}
	var n int
	_ = database.QueryRow(`SELECT COUNT(*) FROM audit_log`).Scan(&n)
	if n != 1 {
		t.Errorf("rows after purge = %d, want 1", n)
	}
}
