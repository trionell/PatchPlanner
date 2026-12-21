package api

import (
	"net/http"
	"testing"

	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// GET /users lists only the people the caller already shares an event with,
// in either direction, and never the caller (Slice 62).
func TestListUsers(t *testing.T) {
	server, database := newTestServer(t)
	other, err := db.UpsertUserByGoogleSub(database, "other-sub", "other@example.com", "Other Person", "https://example.com/pic.jpg")
	if err != nil {
		t.Fatalf("seed second user: %v", err)
	}
	if _, err := db.UpsertUserByGoogleSub(database, "stranger-sub", "stranger@example.com", "Stranger", ""); err != nil {
		t.Fatalf("seed stranger: %v", err)
	}
	owner := testOwner(t, database)

	status, raw := doJSON(t, http.MethodGet, server.URL+"/users", nil)
	if status != http.StatusOK {
		t.Fatalf("list users: status %d", status)
	}
	if users := decodeJSON[[]domain.User](t, raw); len(users) != 0 {
		t.Fatalf("users before sharing = %+v, want none", users)
	}

	// The other person owns an event the caller is a viewer on: the
	// direction the caller did not choose still counts.
	shareAnotherEvent(t, database, other.ID, owner.ID)

	status, raw = doJSON(t, http.MethodGet, server.URL+"/users", nil)
	if status != http.StatusOK {
		t.Fatalf("list users: status %d", status)
	}
	users := decodeJSON[[]domain.User](t, raw)
	if len(users) != 1 {
		t.Fatalf("users = %+v, want only the co-member", users)
	}
	// Name, email and picture only: no sign-up or last sign-in time.
	shape := decodeJSON[[]map[string]any](t, raw)
	for key := range shape[0] {
		if key != "id" && key != "email" && key != "name" && key != "pictureUrl" {
			t.Errorf("GET /users carries %q", key)
		}
	}

	var found bool
	for _, u := range users {
		if u.Email == "other@example.com" {
			found = true
			if u.Name != "Other Person" || u.PictureURL != "https://example.com/pic.jpg" {
				t.Errorf("user shape: %+v", u)
			}
		}
	}
	if !found {
		t.Error("second user missing from the list")
	}
}
