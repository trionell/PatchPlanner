package middleware

import "net/http"

// ServerErrorMessage is all a client learns about a failure on our side.
const ServerErrorMessage = "Something went wrong on the server. Try again."

// WriteServerError answers a failure on our side with ServerErrorMessage. The
// cause goes to the request log only: it names tables and constraints, which
// help nobody who reads them on a page (D13).
func WriteServerError(w http.ResponseWriter, status int, cause string) {
	SetErrorCause(w, cause)
	writeJSONError(w, status, ServerErrorMessage)
}

// SetErrorCause hands the request log the cause of a 5xx. A writer no Observer
// wraps has no request log, and then it does nothing.
func SetErrorCause(w http.ResponseWriter, cause string) {
	for {
		if rec, ok := w.(*recorder); ok {
			rec.reported = cause[:min(len(cause), maxLoggedError)]
			return
		}
		inner, ok := w.(interface{ Unwrap() http.ResponseWriter })
		if !ok {
			return
		}
		w = inner.Unwrap()
	}
}
