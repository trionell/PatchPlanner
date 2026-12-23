package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// InvitesHandler serves invite links (Slice 62): making, listing and revoking
// them on an event, and the landing page and the join that a link opens.
type InvitesHandler struct {
	DB *sql.DB
	// FrontendURL is where a link points; the landing is a frontend page.
	FrontendURL string
	// SessionIdle is the idle limit RequireAuth applies, for the landing's own
	// optional session read.
	SessionIdle time.Duration
	// Now is the clock; nil is time.Now. For tests.
	Now func() time.Time
}

// The expiry choices the form offers. Anything else is refused, so the
// drawer's three answers are the only lifetimes a link can have.
var inviteLifetimes = map[int]bool{1: true, 7: true, 30: true}

func (h InvitesHandler) now() time.Time {
	if h.Now != nil {
		return h.Now()
	}
	return time.Now()
}

// RegisterEvent wires the event-scoped routes, behind RequireEventAccess:
// a viewer's writes are refused there, and a viewer's read of the list here.
func (h InvitesHandler) RegisterEvent(r chi.Router) {
	r.Get("/invites", h.list)
	r.Post("/invites", h.create)
	r.Delete("/invites/{inviteID}", h.revoke)
}

// RegisterPublic wires the landing's read, which a signed-out visitor makes.
// limit is the sign-in limiter: a token is a credential, and guessing at
// them is limited per address as sign-in is.
func (h InvitesHandler) RegisterPublic(r chi.Router, limit func(http.Handler) http.Handler) {
	r.With(limit).Get("/invites/{token}", h.preview)
}

// RegisterJoin wires the join, behind RequireAuth and RequireAcceptance: an
// account that has not accepted the terms cannot be put on an event.
func (h InvitesHandler) RegisterJoin(r chi.Router) {
	r.Post("/invites/{token}/join", h.join)
}

func (h InvitesHandler) list(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	// A link is a key to the event, and a viewer cannot add anyone, so a
	// viewer must not be able to copy one out and pass it on.
	if role, _ := middleware.EventRoleFromContext(r.Context()); role == "viewer" {
		writeError(w, http.StatusForbidden, "viewers cannot see invite links")
		return
	}
	invites, err := dbstore.ListLiveInvites(h.DB, eventID, h.now())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, invites)
}

type createInviteRequest struct {
	Role        string `json:"role"`
	ExpiresDays int    `json:"expiresDays"`
	SingleUse   bool   `json:"singleUse"`
	LockedEmail string `json:"lockedEmail"`
}

func (h InvitesHandler) create(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	var req createInviteRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if !validMemberRole(req.Role) {
		writeError(w, http.StatusBadRequest, "role must be contributor or viewer")
		return
	}
	if !inviteLifetimes[req.ExpiresDays] {
		writeError(w, http.StatusBadRequest, "a link expires in 1, 7 or 30 days")
		return
	}
	email := strings.TrimSpace(req.LockedEmail)
	if email != "" && !isEmailAddress(email) {
		writeError(w, http.StatusBadRequest, "That is not an email address. Leave it empty for anyone with the link.")
		return
	}
	user, _ := middleware.UserFromContext(r.Context())
	now := h.now()
	invite, token, err := dbstore.CreateInvite(h.DB, dbstore.NewInvite{
		EventID:     eventID,
		Role:        req.Role,
		LockedEmail: email,
		SingleUse:   req.SingleUse,
		ExpiresAt:   now.AddDate(0, 0, req.ExpiresDays),
		CreatedBy:   user.ID,
	}, now)
	if errors.Is(err, dbstore.ErrInviteCap) {
		writeError(w, http.StatusForbidden, "This event already has 20 live links, the most it can hold. Revoke one first.")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, domain.InviteCreated{Invite: invite, URL: h.FrontendURL + "/invite/" + token})
}

// isEmailAddress is a bare address with a dot in its domain: what the form's
// own check accepts, and nothing net/mail would read as a display name.
func isEmailAddress(s string) bool {
	addr, err := mail.ParseAddress(s)
	if err != nil || addr.Address != s {
		return false
	}
	at := strings.LastIndex(s, "@")
	return at > 0 && strings.Contains(s[at+1:], ".")
}

func (h InvitesHandler) revoke(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	inviteID, ok := parseID(w, chi.URLParam(r, "inviteID"))
	if !ok {
		return
	}
	err := dbstore.RevokeInvite(h.DB, eventID, inviteID, h.now())
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "invite not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// preview answers the landing. It reads the session itself rather than
// behind RequireAuth, because a signed-out visitor is the normal case and the
// client turns every 401 into a trip to /login, which would lose the link.
func (h InvitesHandler) preview(w http.ResponseWriter, r *http.Request) {
	var user *domain.User
	if cookie, err := r.Cookie(middleware.SessionCookieName); err == nil {
		found, err := dbstore.GetSessionUser(h.DB, cookie.Value, h.SessionIdle)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusInternalServerError, "read the session: "+err.Error())
			return
		}
		if err == nil {
			user = &found
		}
	}
	preview, err := dbstore.PreviewInvite(h.DB, chi.URLParam(r, "token"), user, h.now())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

type joinResponse struct {
	State   string `json:"state"`
	EventID int64  `json:"eventId,omitempty"`
}

// join answers 200 with the event when the account joined or was already on
// it, and 409 with the state the landing should show otherwise.
func (h InvitesHandler) join(w http.ResponseWriter, r *http.Request) {
	user, _ := middleware.UserFromContext(r.Context())
	result, err := dbstore.JoinInvite(h.DB, chi.URLParam(r, "token"), user, h.now())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	switch result.State {
	case domain.InviteStateLive, domain.InviteStateMember:
		writeJSON(w, http.StatusOK, joinResponse{State: result.State, EventID: result.EventID})
	default:
		writeJSON(w, http.StatusConflict, joinResponse{State: result.State})
	}
}
