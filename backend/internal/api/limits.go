package api

import (
	"fmt"
	"net/http"

	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
)

// Limits are the rate limiters the router applies. Each is one map for the
// whole process (see middleware.Limiter).
type Limits struct {
	SignIn  *middleware.Limiter // per client IP, on the Google sign-in round trip
	Writes  *middleware.Limiter // per user, on every non-GET request
	Exports *middleware.Limiter // per user, on the generated documents
}

// DefaultLimits are set an order of magnitude above heavy real use: the Matrix
// and Desk Routing save through batch endpoints, so no client flow comes near
// a hundred writes at once.
func DefaultLimits() Limits {
	return Limits{
		SignIn:  middleware.NewLimiter(20, 10),
		Writes:  middleware.NewLimiter(100, 600),
		Exports: middleware.NewLimiter(20, 10),
	}
}

// exportLimit is the middleware an export route is registered with. A handler
// built without one, as in tests of the handler alone, is not limited.
func exportLimit(l *middleware.Limiter) func(http.Handler) http.Handler {
	if l == nil {
		return func(next http.Handler) http.Handler { return next }
	}
	return middleware.LimitByUser(l)
}

// How much one account may own, so that open sign-up cannot fill the disk
// from a single account. Set far above real use: on 2026-12-21 the busiest
// account owned 4 of each. Constants until an admin needs to raise them for
// someone. The numbers live in db, because the ownership handover counts
// them inside its own transaction.
const (
	maxOwnedEvents      = db.MaxOwnedEvents
	maxOwnedInventories = db.MaxOwnedInventories
)

// underCap answers 403 and returns false when count has reached limit. A
// failed count is a 500, never a pass: the cap must not open on an error.
func underCap(w http.ResponseWriter, count int, err error, limit int, noun string) bool {
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	if count >= limit {
		writeError(w, http.StatusForbidden, fmt.Sprintf("You can own at most %d %s.", limit, noun))
		return false
	}
	return true
}
