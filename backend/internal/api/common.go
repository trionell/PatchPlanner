package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/trionell/patchplanner/internal/api/middleware"
)

type errorResponse struct {
	Error string `json:"error"`
}

// Content types for the file downloads this API serves.
const (
	xlsxContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	pdfContentType  = "application/pdf"
)

// contentDisposition builds an attachment header carrying filename twice:
// a sanitized ASCII form for old clients, and an RFC 5987 UTF-8 form for
// everything else. Event names routinely contain å/ä/ö, which the plain
// filename parameter cannot represent.
func contentDisposition(filename string) string {
	ascii := strings.Map(func(r rune) rune {
		if r < 0x20 || r > 0x7e || r == '"' {
			return '_'
		}
		return r
	}, filename)
	return fmt.Sprintf(`attachment; filename="%s"; filename*=UTF-8''%s`, ascii, url.PathEscape(filename))
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// writeError answers with message. For a 5xx the message is the cause: it goes
// to the log, and the client gets a general sentence. writeFailure is for a
// failure that has a sentence of its own.
func writeError(w http.ResponseWriter, status int, message string) {
	if status >= http.StatusInternalServerError {
		middleware.WriteServerError(w, status, message)
		return
	}
	writeJSON(w, status, errorResponse{Error: message})
}

// writeFailure answers 500 with a sentence written for the user, and logs err.
func writeFailure(w http.ResponseWriter, message string, err error) {
	middleware.SetErrorCause(w, err.Error())
	writeJSON(w, http.StatusInternalServerError, errorResponse{Error: message})
}
