package api

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/service"
)

// signIn runs the whole Google round trip with client and returns the session
// token it was given.
func signIn(t *testing.T, client *http.Client, serverURL string) string {
	t.Helper()
	login, err := client.Get(serverURL + "/auth/google/login")
	if err != nil {
		t.Fatal(err)
	}
	_ = login.Body.Close()
	location, _ := url.Parse(login.Header.Get("Location"))
	callback, err := client.Get(serverURL + "/auth/google/callback?code=c&state=" + location.Query().Get("state"))
	if err != nil {
		t.Fatal(err)
	}
	_ = callback.Body.Close()
	for _, c := range callback.Cookies() {
		if c.Name == middleware.SessionCookieName {
			return c.Value
		}
	}
	t.Fatalf("callback status %d set no session cookie", callback.StatusCode)
	return ""
}

func meStatus(t *testing.T, serverURL, token string) int {
	t.Helper()
	response, err := clientForSession(t, serverURL, token).Get(serverURL + "/auth/me")
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	return response.StatusCode
}

func TestSignInReplacesThePreviousSession(t *testing.T) {
	profile := service.Profile{Sub: "sub-r", Email: "person@example.com", Name: "Person"}
	server, database := newAuthTestServer(t, fakeIdentityProvider{profile: profile}, []string{"person@example.com"})
	client := noRedirectClient(t)

	first := signIn(t, client, server.URL)
	// Someone else's long-expired session, to be purged by this sign-in.
	other, _ := db.UpsertUserByGoogleSub(database, "sub-o", "o@example.com", "O", "")
	if _, err := db.CreateSession(database, other.ID, -time.Minute); err != nil {
		t.Fatal(err)
	}

	second := signIn(t, client, server.URL)
	if first == second {
		t.Fatal("a second sign-in reused the token")
	}
	if got := meStatus(t, server.URL, first); got != http.StatusUnauthorized {
		t.Errorf("the replaced session: status %d, want 401", got)
	}
	if got := meStatus(t, server.URL, second); got != http.StatusOK {
		t.Errorf("the new session: status %d, want 200", got)
	}
	var n int
	if err := database.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Errorf("sessions = %d, want only the new one", n)
	}
}

func TestIdleSessionIsSignedOut(t *testing.T) {
	server, database := newTestServer(t)
	if status, _ := doJSON(t, http.MethodGet, server.URL+"/auth/me", nil); status != http.StatusOK {
		t.Fatalf("fresh session: status %d", status)
	}
	// testAuthConfig's idle limit is two hours.
	if _, err := database.Exec(`UPDATE sessions SET last_seen_at = ?`, time.Now().UTC().Add(-3*time.Hour).Format(time.RFC3339)); err != nil {
		t.Fatal(err)
	}
	if status, _ := doJSON(t, http.MethodGet, server.URL+"/auth/me", nil); status != http.StatusUnauthorized {
		t.Errorf("idle session: status %d, want 401", status)
	}
}

func TestSignInIsLimitedPerIPAndLogoutIsNot(t *testing.T) {
	profile := service.Profile{Sub: "sub-l", Email: "person@example.com", Name: "Person"}
	database := openMigratedTestDB(t)
	config := testAuthConfig()
	config.Provider = fakeIdentityProvider{profile: profile}
	limits := unlimited()
	limits.SignIn = DefaultLimits().SignIn
	server := httptest.NewServer(NewRouter(database, config, limits))
	t.Cleanup(server.Close)
	client := noRedirectClient(t)

	for i := range 20 {
		response, err := client.Get(server.URL + "/auth/google/login")
		if err != nil {
			t.Fatal(err)
		}
		_ = response.Body.Close()
		if response.StatusCode != http.StatusFound {
			t.Fatalf("sign-in %d: status %d, want 302", i+1, response.StatusCode)
		}
	}
	response, err := client.Get(server.URL + "/auth/google/login")
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusTooManyRequests {
		t.Errorf("sign-in 21: status %d, want 429", response.StatusCode)
	}

	response, err = client.Post(server.URL+"/auth/logout", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode == http.StatusTooManyRequests {
		t.Error("logout shares the sign-in limit")
	}
}
