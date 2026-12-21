package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// AdminHandler serves /admin: account data, the sign-up switch and list, and
// the audit log. Nothing here reads an event's or inventory's name or
// content; counts are the most an admin learns about what an account holds.
type AdminHandler struct {
	DB *sql.DB
	// SessionIdle is the auth config's, so "sessions open" counts what would
	// actually still sign a request in.
	SessionIdle time.Duration
}

// auditPageSize caps one read of the log.
const auditPageSize = 500

func (h AdminHandler) Register(r chi.Router) {
	r.Route("/admin", func(ar chi.Router) {
		ar.Use(middleware.RequireAdmin)
		ar.Get("/users", h.listUsers)
		ar.Post("/users/{userID}/suspend", h.suspend)
		ar.Post("/users/{userID}/reactivate", h.reactivate)
		ar.Delete("/users/{userID}", h.deleteUser)
		ar.Get("/signup", h.getSignup)
		ar.Put("/signup/mode", h.setSignupMode)
		ar.Post("/signup/emails", h.addSignupEmails)
		ar.Delete("/signup/emails/{email}", h.removeSignupEmail)
		ar.Get("/audit", h.listAudit)
	})
}

func (h AdminHandler) listUsers(w http.ResponseWriter, _ *http.Request) {
	users, err := db.ListAdminUsers(h.DB, h.SessionIdle)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, users)
}

// target loads the account an action names and refuses an admin, the
// acting admin's own account included (Slice 60 ruling: no admin acts on
// an admin). It writes the error response itself when it returns false.
func (h AdminHandler) target(w http.ResponseWriter, r *http.Request) (domain.User, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "userID"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return domain.User{}, false
	}
	user, err := db.GetUserByID(h.DB, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "account not found")
		} else {
			writeError(w, http.StatusInternalServerError, err.Error())
		}
		return domain.User{}, false
	}
	if user.IsAdmin {
		writeError(w, http.StatusForbidden, "an admin account cannot be changed here")
		return domain.User{}, false
	}
	return user, true
}

func (h AdminHandler) record(r *http.Request, kind string, subject domain.User) db.AuditRecord {
	actor, _ := middleware.UserFromContext(r.Context())
	return db.AuditRecord{
		ActorUserID: actor.ID, ActorEmail: actor.Email, Kind: kind,
		SubjectUserID: subject.ID, SubjectEmail: subject.Email, IP: middleware.ClientIP(r),
	}
}

func (h AdminHandler) suspend(w http.ResponseWriter, r *http.Request) {
	h.setStatus(w, r, domain.StatusActive, domain.StatusSuspended, domain.AuditSuspended)
}

func (h AdminHandler) reactivate(w http.ResponseWriter, r *http.Request) {
	h.setStatus(w, r, domain.StatusSuspended, domain.StatusActive, domain.AuditReactivated)
}

func (h AdminHandler) setStatus(w http.ResponseWriter, r *http.Request, from, to, kind string) {
	user, ok := h.target(w, r)
	if !ok {
		return
	}
	if user.Status != from {
		writeError(w, http.StatusConflict, "the account is already "+user.Status)
		return
	}
	if err := db.SetUserStatus(h.DB, user.ID, to, h.record(r, kind, user)); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// deleteUser is offered only on a suspended account: suspending first is
// the step that can be undone, and the console's chance to change one's
// mind before the events go.
func (h AdminHandler) deleteUser(w http.ResponseWriter, r *http.Request) {
	user, ok := h.target(w, r)
	if !ok {
		return
	}
	if user.Status != domain.StatusSuspended {
		writeError(w, http.StatusConflict, "suspend the account before deleting it")
		return
	}
	rec := h.record(r, domain.AuditDeletedAccount, user)
	rec.SubjectEmail = ""
	if err := db.DeleteAccount(h.DB, user.ID, user.Email, rec); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type signupState struct {
	Mode   string               `json:"mode"`
	Emails []domain.SignupEmail `json:"emails"`
}

func (h AdminHandler) getSignup(w http.ResponseWriter, _ *http.Request) {
	mode, err := db.GetSignupMode(h.DB)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	emails, err := db.ListSignupEmails(h.DB)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, signupState{Mode: mode, Emails: emails})
}

func (h AdminHandler) setSignupMode(w http.ResponseWriter, r *http.Request) {
	var payload struct {
		Mode string `json:"mode"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if payload.Mode != domain.SignupOpen && payload.Mode != domain.SignupClosed {
		writeError(w, http.StatusUnprocessableEntity, "mode must be open or closed")
		return
	}
	current, err := db.GetSignupMode(h.DB)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	// Setting what is already set records nothing.
	if current != payload.Mode {
		if err := db.SetSignupMode(h.DB, payload.Mode); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		kind := domain.AuditClosedSignup
		if payload.Mode == domain.SignupOpen {
			kind = domain.AuditOpenedSignup
		}
		h.auditAction(r, kind, "")
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h AdminHandler) auditAction(r *http.Request, kind, subjectEmail string) {
	rec := h.record(r, kind, domain.User{})
	rec.SubjectEmail = subjectEmail
	// The action has already happened; failing the request now would tell
	// the admin it had not.
	if err := db.InsertAudit(h.DB, rec); err != nil {
		slog.Warn("could not write audit row", slog.String("kind", kind), slog.Any("error", err))
	}
}

// addRefusal names every entry that blocked a batch add.
type addRefusal struct {
	Error     string   `json:"error"`
	Invalid   []string `json:"invalid"`
	Duplicate []string `json:"duplicate"`
}

// addSignupEmails adds the whole batch or none of it. An invalid entry, one
// repeated in the batch, or one already listed is named and blocks the add,
// so the admin fixes the paste rather than wondering which half went in.
func (h AdminHandler) addSignupEmails(w http.ResponseWriter, r *http.Request) {
	var payload struct {
		Emails []string `json:"emails"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	refusal := addRefusal{Invalid: []string{}, Duplicate: []string{}}
	seen := map[string]bool{}
	emails := make([]string, 0, len(payload.Emails))
	for _, raw := range payload.Emails {
		email := db.NormalizeEmail(raw)
		if email == "" {
			continue
		}
		if !validEmail(email) {
			refusal.Invalid = append(refusal.Invalid, raw)
			continue
		}
		listed, err := db.IsOnSignupList(h.DB, email)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if seen[email] || listed {
			refusal.Duplicate = append(refusal.Duplicate, email)
			continue
		}
		seen[email] = true
		emails = append(emails, email)
	}
	if len(refusal.Invalid) > 0 || len(refusal.Duplicate) > 0 {
		refusal.Error = "nothing was added"
		writeJSON(w, http.StatusUnprocessableEntity, refusal)
		return
	}
	if len(emails) == 0 {
		writeError(w, http.StatusUnprocessableEntity, "no email given")
		return
	}
	actor, _ := middleware.UserFromContext(r.Context())
	if err := db.AddSignupEmails(h.DB, emails, actor.ID, actor.Email, middleware.ClientIP(r)); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h AdminHandler) removeSignupEmail(w http.ResponseWriter, r *http.Request) {
	email := db.NormalizeEmail(chi.URLParam(r, "email"))
	removed, err := db.RemoveSignupEmail(h.DB, email)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !removed {
		writeError(w, http.StatusNotFound, "not on the list")
		return
	}
	h.auditAction(r, domain.AuditListRemoved, email)
	w.WriteHeader(http.StatusNoContent)
}

func (h AdminHandler) listAudit(w http.ResponseWriter, r *http.Request) {
	kind := r.URL.Query().Get("kind")
	switch kind {
	case "", "all", "admin", "signin":
	default:
		writeError(w, http.StatusBadRequest, "kind must be all, admin or signin")
		return
	}
	entries, err := db.ListAudit(h.DB, kind, strings.TrimSpace(r.URL.Query().Get("email")), auditPageSize)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, entries)
}

// validEmail accepts a bare address, and nothing mail.ParseAddress would
// have to rewrite (a display name, angle brackets) or that has no dot in
// its domain.
func validEmail(email string) bool {
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email {
		return false
	}
	at := strings.LastIndex(email, "@")
	return at > 0 && strings.Contains(email[at+1:], ".")
}
