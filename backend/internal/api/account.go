package api

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
	"github.com/trionell/patchplanner/internal/service"
)

// AccountHandler is a person's own account: the accept step's answers, the
// summary the account page and the delete confirm show, the export and the
// delete. Every route here works before the terms are accepted, so a person
// who will not accept a new version can still take their data and leave.
type AccountHandler struct {
	DB      *sql.DB
	Terms   Terms
	Exports *middleware.Limiter
	// WriteExport builds the ZIP; nil is service.WriteAccountExport. Tests
	// replace it to fail partway.
	WriteExport func(database *sql.DB, userID int64, now time.Time, w io.Writer) error
}

func (h AccountHandler) Register(r chi.Router) {
	r.Get("/account", h.summary)
	r.Post("/account/acceptance", h.accept)
	r.Post("/account/decline", h.decline)
	r.With(exportLimit(h.Exports)).Get("/account/export", h.export)
	r.Delete("/account", h.deleteAccount)
}

func (h AccountHandler) summary(w http.ResponseWriter, r *http.Request) {
	user, _ := middleware.UserFromContext(r.Context())
	s, err := db.GetAccountSummary(h.DB, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "read account")
		return
	}
	writeJSON(w, http.StatusOK, s)
}

type acceptRequest struct {
	TermsVersion   int `json:"termsVersion"`
	PrivacyVersion int `json:"privacyVersion"`
}

// accept stores the versions the person was shown. They must be the ones
// served now: a page left open across a deploy names an older text, and
// accepting it would record agreement to something nobody showed them.
func (h AccountHandler) accept(w http.ResponseWriter, r *http.Request) {
	user, _ := middleware.UserFromContext(r.Context())
	var req acceptRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	terms, privacy := h.Terms.Current()
	if req.TermsVersion != terms || req.PrivacyVersion != privacy {
		writeError(w, http.StatusConflict, "The terms changed while this page was open. Reload to read the current version.")
		return
	}
	if err := db.AcceptTerms(h.DB, user.ID, terms, privacy); err != nil {
		writeError(w, http.StatusInternalServerError, "accept terms")
		return
	}
	acceptance, err := db.LatestAcceptance(h.DB, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "read acceptance")
		return
	}
	writeJSON(w, http.StatusOK, acceptance)
}

type declineResponse struct {
	Deleted bool `json:"deleted"`
}

// decline signs out. An account that never accepted and holds nothing is
// deleted with it: it was made by the sign-in a moment ago, or it is an
// empty one from before Slice 61, and keeping it would list a person who
// agreed to nothing.
func (h AccountHandler) decline(w http.ResponseWriter, r *http.Request) {
	user, _ := middleware.UserFromContext(r.Context())
	deletable, err := db.DeletedOnDecline(h.DB, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "check account")
		return
	}
	if deletable {
		if err := db.DeleteAccount(h.DB, user.ID, user.Email, h.ownDeleteRecord(r, user)); err != nil {
			writeError(w, http.StatusInternalServerError, "delete account")
			return
		}
	} else if cookie, err := r.Cookie(middleware.SessionCookieName); err == nil {
		if err := db.DeleteSession(h.DB, cookie.Value); err != nil {
			writeError(w, http.StatusInternalServerError, "sign out")
			return
		}
	}
	clearSessionCookie(w)
	writeJSON(w, http.StatusOK, declineResponse{Deleted: deletable})
}

// export builds the whole ZIP before sending a byte. Streaming it would mean a
// failure halfway reached the browser as a complete, empty or truncated
// download, and the person could go on to delete their account believing they
// had a copy. The largest real account exports 180 KB.
func (h AccountHandler) export(w http.ResponseWriter, r *http.Request) {
	user, _ := middleware.UserFromContext(r.Context())
	now := h.Terms.now()
	write := h.WriteExport
	if write == nil {
		write = service.WriteAccountExport
	}
	var buf bytes.Buffer
	if err := write(h.DB, user.ID, now, &buf); err != nil {
		slog.Error("account export failed", slog.Int64("user", user.ID), slog.Any("error", err))
		writeError(w, http.StatusInternalServerError, "The export could not be built. Nothing was downloaded; try again.")
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", contentDisposition(service.ExportFileName(now)))
	w.Header().Set("Content-Length", strconv.Itoa(buf.Len()))
	_, _ = buf.WriteTo(w)
}

type deleteAccountResponse struct {
	Events      int `json:"events"`
	Inventories int `json:"inventories"`
}

// deleteAccount is Slice 60's delete, asked by the account itself. No admin
// acts on an admin, self included: the next sign-in with an email still in
// PATCHPLANNER_ADMIN_EMAILS would make a fresh admin anyway.
func (h AccountHandler) deleteAccount(w http.ResponseWriter, r *http.Request) {
	user, _ := middleware.UserFromContext(r.Context())
	if user.IsAdmin {
		writeError(w, http.StatusForbidden, "An admin account cannot be deleted here. Revoke admin first.")
		return
	}
	s, err := db.GetAccountSummary(h.DB, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "read account")
		return
	}
	// Sessions and acceptances go with the user row by cascade.
	if err := db.DeleteAccount(h.DB, user.ID, user.Email, h.ownDeleteRecord(r, user)); err != nil {
		writeError(w, http.StatusInternalServerError, "delete account")
		return
	}
	clearSessionCookie(w)
	writeJSON(w, http.StatusOK, deleteAccountResponse{Events: s.Events, Inventories: s.Inventories})
}

// ownDeleteRecord names the account by id only: DeleteAccount blanks the
// email from every row, and this one is written after.
func (h AccountHandler) ownDeleteRecord(r *http.Request, user domain.User) db.AuditRecord {
	return db.AuditRecord{ActorUserID: user.ID, Kind: domain.AuditDeletedOwnAccount, SubjectUserID: user.ID, IP: middleware.ClientIP(r)}
}

func clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: middleware.SessionCookieName, Value: "", Path: "/", MaxAge: -1})
}
