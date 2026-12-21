package api

import (
	"database/sql"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

type UsersHandler struct {
	DB *sql.DB
}

// Register wires GET /users — not event-scoped: the Sharing drawer's picker
// of the people the caller already shares an event with (Slice 62).
func (h UsersHandler) Register(r chi.Router) {
	r.Get("/users", h.list)
}

func (h UsersHandler) list(w http.ResponseWriter, r *http.Request) {
	caller, _ := middleware.UserFromContext(r.Context())
	users, err := dbstore.ListCoMembers(h.DB, caller.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if users == nil {
		users = []domain.User{}
	}
	// The invite picker is not the admin console: who is an admin or
	// suspended is not every signed-in user's to read.
	for i := range users {
		users[i].IsAdmin = false
		users[i].Status = ""
	}
	writeJSON(w, http.StatusOK, users)
}
