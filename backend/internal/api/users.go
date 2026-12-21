package api

import (
	"database/sql"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	dbstore "github.com/trionell/patchplanner/internal/db"
)

type UsersHandler struct {
	DB *sql.DB
}

// Register wires GET /users — not event-scoped: the Sharing drawer's picker
// of the people the caller already shares an event with (Slice 62).
func (h UsersHandler) Register(r chi.Router) {
	r.Get("/users", h.list)
}

// coMember is everything the picker shows of someone, and no more: since a
// link makes a stranger a co-member, their sign-up and last sign-in times are
// not the picker's to hand out.
type coMember struct {
	ID         int64  `json:"id"`
	Email      string `json:"email"`
	Name       string `json:"name"`
	PictureURL string `json:"pictureUrl,omitempty"`
}

func (h UsersHandler) list(w http.ResponseWriter, r *http.Request) {
	caller, _ := middleware.UserFromContext(r.Context())
	users, err := dbstore.ListCoMembers(h.DB, caller.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	out := make([]coMember, 0, len(users))
	for _, u := range users {
		out = append(out, coMember{ID: u.ID, Email: u.Email, Name: u.Name, PictureURL: u.PictureURL})
	}
	writeJSON(w, http.StatusOK, out)
}
