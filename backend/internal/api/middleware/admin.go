package middleware

import (
	"encoding/json"
	"net/http"
)

// RequireAdmin answers 404 to anyone but an admin. Not 403: to a member the
// admin area does not exist, and a 403 would say that it does (Slice 60,
// "hide, don't just block"). It runs inside RequireAuth, so a request with
// no session has already been answered 401.
func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, ok := UserFromContext(r.Context())
		if !ok || !user.IsAdmin {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "not found"})
			return
		}
		next.ServeHTTP(w, r)
	})
}
