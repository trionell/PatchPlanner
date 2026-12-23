package middleware

import (
	"database/sql"
	"encoding/json"
	"net/http"

	"github.com/trionell/patchplanner/internal/db"
)

// TermsNotAccepted is the code the client turns into the accept step.
const TermsNotAccepted = "terms_not_accepted"

// RequireAcceptance refuses every request from an account that has not
// accepted the terms and privacy versions in force (Slice 61). It runs after
// RequireAuth and only around the routes the accept step does not need, so
// the step's own calls, export and delete reach their handlers. inForce is
// asked per request, so a version that takes effect mid-session stops that
// session's next call.
func RequireAcceptance(database *sql.DB, inForce func() (terms, privacy int)) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user, ok := UserFromContext(r.Context())
			if !ok {
				writeUnauthorized(w)
				return
			}
			acceptance, err := db.LatestAcceptance(database, user.ID)
			if err != nil {
				WriteServerError(w, http.StatusInternalServerError, "read acceptance: "+err.Error())
				return
			}
			terms, privacy := inForce()
			if db.NeedsAcceptance(acceptance, terms, privacy) {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusForbidden)
				_ = json.NewEncoder(w).Encode(map[string]string{
					"error": "Accept the current terms and privacy policy to continue.",
					"code":  TermsNotAccepted,
				})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
