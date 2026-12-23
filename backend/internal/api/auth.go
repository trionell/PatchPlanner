package api

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
	"github.com/trionell/patchplanner/internal/legal"
	"github.com/trionell/patchplanner/internal/service"
)

// AuthConfig holds the OAuth/session configuration built from environment
// variables in cmd/main.go.
type AuthConfig struct {
	Provider service.IdentityProvider
	// AdminEmails, from PATCHPLANNER_ADMIN_EMAILS, makes an account admin at
	// sign-in and lets it create an account while sign-up is closed. Who
	// else may sign up is the DB's sign-up list and switch.
	AdminEmails []string
	FrontendURL string
	SessionTTL  time.Duration
	// SessionIdle ends a session that has not been used for this long.
	SessionIdle time.Duration
	// Legal is the terms and privacy texts; nil loads the embedded ones.
	// Now is the clock that decides which version is in force; nil is
	// time.Now. Both are for tests.
	Legal *legal.Set
	Now   func() time.Time
}

type AuthHandler struct {
	DB     *sql.DB
	Config AuthConfig
	Terms  Terms
}

const oauthStateCookieName = "pp_oauth_state"

// inviteCookieName carries an invite link's token through Google's round
// trip, beside the state cookie and for as long (Slice 62).
const inviteCookieName = "pp_invite"

// inviteJoinPrefix marks a carried link whose sign-in the landing's own button
// started, so the callback may join without a second press.
const inviteJoinPrefix = "join."

// Register wires the unauthenticated auth routes: signing in, completing
// the OAuth round trip, and signing out are all reachable without an
// existing session.
// signIn limits the Google round trip per client IP; logout is not a sign-in
// and is not limited.
func (h AuthHandler) Register(r chi.Router, signIn func(http.Handler) http.Handler) {
	r.With(signIn).Get("/auth/google/login", h.login)
	r.With(signIn).Get("/auth/google/callback", h.callback)
	r.Post("/auth/logout", h.logout)
}

// RegisterMe registers /auth/me inside the authenticated route group —
// RequireAuth's own 401 already means "not logged in," so the handler
// itself only ever runs once a user is resolved.
func (h AuthHandler) RegisterMe(r chi.Router) {
	r.Get("/auth/me", h.me)
}

func (h AuthHandler) login(w http.ResponseWriter, r *http.Request) {
	state, err := randomToken(16)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "generate state: "+err.Error())
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     oauthStateCookieName,
		Value:    state,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   middleware.RequestIsSecure(r),
		MaxAge:   600,
	})
	// A sign-in from a link's landing carries the link, so the callback can
	// bring the person back to it. Only a token of the right shape is kept:
	// it is written into a redirect on the way back.
	//
	// The join on the way back is only for a sign-in the landing's own button
	// started. Anything else — a link to this route on another site — would let
	// a page join a signed-in visitor to an event with no press, since Google
	// reuses its session silently (Slice 62 review). Such a link still brings
	// the person back to the landing, which asks.
	if token := r.URL.Query().Get("invite"); db.ValidInviteToken(token) {
		value := token
		if r.Header.Get("Sec-Fetch-Site") == "same-origin" {
			value = inviteJoinPrefix + token
		}
		http.SetCookie(w, &http.Cookie{
			Name:     inviteCookieName,
			Value:    value,
			Path:     "/",
			HttpOnly: true,
			SameSite: http.SameSiteLaxMode,
			Secure:   middleware.RequestIsSecure(r),
			MaxAge:   600,
		})
	} else {
		http.SetCookie(w, &http.Cookie{Name: inviteCookieName, Value: "", Path: "/", MaxAge: -1})
	}
	target := h.Config.Provider.AuthCodeURL(state)
	// After a refusal the login page asks for Google's account chooser, or
	// Google would silently reuse the account that was just refused.
	if r.URL.Query().Get("prompt") == "select_account" {
		target += "&prompt=select_account"
	}
	http.Redirect(w, r, target, http.StatusFound)
}

func (h AuthHandler) callback(w http.ResponseWriter, r *http.Request) {
	// The state cookie is single-use; clear it on the way out regardless
	// of outcome.
	http.SetCookie(w, &http.Cookie{Name: oauthStateCookieName, Value: "", Path: "/", MaxAge: -1})
	invite, joinOnReturn := "", false
	if c, err := r.Cookie(inviteCookieName); err == nil {
		token, pressed := strings.CutPrefix(c.Value, inviteJoinPrefix)
		if db.ValidInviteToken(token) {
			invite, joinOnReturn = token, pressed
		}
		http.SetCookie(w, &http.Cookie{Name: inviteCookieName, Value: "", Path: "/", MaxAge: -1})
	}

	stateCookie, err := r.Cookie(oauthStateCookieName)
	if err != nil || stateCookie.Value == "" || r.URL.Query().Get("state") != stateCookie.Value {
		h.redirectToLogin(w, r, "state_mismatch", "")
		return
	}

	profile, err := h.Config.Provider.Exchange(r.Context(), r.URL.Query().Get("code"))
	if err != nil {
		h.redirectToLogin(w, r, "exchange_failed", "")
		return
	}

	// The gate runs before any users write, so a refusal changes no account;
	// it leaves only its audit row.
	ip := middleware.ClientIP(r)
	// An email Google has not verified could be anyone's, so it neither names
	// an admin nor matches the sign-up list. An existing account still signs
	// in by google_sub, and open sign-up still lets it make one.
	isAdminEmail := !profile.EmailUnverified && service.IsAllowedEmail(profile.Email, h.Config.AdminEmails)
	existing, err := db.GetUserByGoogleSub(h.DB, profile.Sub)
	isNew := errors.Is(err, sql.ErrNoRows)
	if err != nil && !isNew {
		writeError(w, http.StatusInternalServerError, "look up user: "+err.Error())
		return
	}
	if !isNew && existing.Status == domain.StatusSuspended {
		h.audit(db.AuditRecord{ActorUserID: existing.ID, ActorEmail: profile.Email, Kind: domain.AuditRefusedSuspended, IP: ip})
		h.redirectToLogin(w, r, "suspended", profile.Email)
		return
	}
	// The list gates new accounts only: an existing account signs in
	// whatever the switch says (Slice 60 ruling), and suspension is how
	// someone is kept out.
	// A link locked to one email never makes an account for another, whatever
	// the switch says (Slice 62). Recorded as the not-on-the-list refusal it
	// amounts to.
	if isNew && invite != "" {
		mismatch, err := db.InviteLockMismatch(h.DB, invite, profile.Email, !profile.EmailUnverified, h.now())
		if err != nil {
			writeError(w, http.StatusInternalServerError, "check invite: "+err.Error())
			return
		}
		if mismatch {
			h.audit(db.AuditRecord{ActorEmail: profile.Email, Kind: domain.AuditRefusedNotListed, IP: ip})
			h.redirectToInvite(w, r, invite, "wrong_account", profile.Email)
			return
		}
	}
	if isNew && !isAdminEmail {
		allowed, err := h.mayCreateAccount(profile.Email, !profile.EmailUnverified)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "check sign-up: "+err.Error())
			return
		}
		if !allowed {
			h.audit(db.AuditRecord{ActorEmail: profile.Email, Kind: domain.AuditRefusedNotListed, IP: ip})
			// With a link, the refusal lands on the link's page, so the
			// link is not lost: it works once sign-up opens.
			if invite != "" {
				h.redirectToInvite(w, r, invite, "not_allowed", profile.Email)
				return
			}
			h.redirectToLogin(w, r, "not_allowed", profile.Email)
			return
		}
	}

	user, err := db.UpsertUserByGoogleSub(h.DB, profile.Sub, profile.Email, profile.Name, profile.PictureURL)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "create user: "+err.Error())
		return
	}
	if err := db.SetEmailVerified(h.DB, user.ID, !profile.EmailUnverified); err != nil {
		writeError(w, http.StatusInternalServerError, "record email verified: "+err.Error())
		return
	}
	// Set, never cleared: the env var names admins, the DB keeps them.
	if isAdminEmail && !user.IsAdmin {
		if err := db.MarkAdmin(h.DB, user.ID); err != nil {
			writeError(w, http.StatusInternalServerError, "mark admin: "+err.Error())
			return
		}
	}
	kind := domain.AuditSignedIn
	if isNew {
		kind = domain.AuditSignedUp
	}
	h.audit(db.AuditRecord{ActorUserID: user.ID, ActorEmail: user.Email, Kind: kind, IP: ip})

	// A sign-in starts a fresh session rather than leaving the browser's
	// previous one alive beside it, and is the moment expired rows are
	// cleared: rare enough to need no scheduler.
	if previous, err := r.Cookie(middleware.SessionCookieName); err == nil {
		if err := db.DeleteSession(h.DB, previous.Value); err != nil {
			writeError(w, http.StatusInternalServerError, "replace session: "+err.Error())
			return
		}
	}
	// Housekeeping: a failed purge is retried by the next sign-in and has no
	// reason to refuse this one.
	if err := db.DeleteExpiredSessions(h.DB); err != nil {
		slog.Warn("could not purge expired sessions", slog.Any("error", err))
	}
	if err := db.PurgeOldAudit(h.DB); err != nil {
		slog.Warn("could not purge old audit rows", slog.Any("error", err))
	}

	token, err := db.CreateSession(h.DB, user.ID, h.Config.SessionTTL)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "create session: "+err.Error())
		return
	}

	// Claim any event that predates Slice 15 (owner_user_id still NULL).
	// The WHERE clause is the atomic guard (research.md R3): whoever logs
	// in first after this ships claims every such event, and this call is
	// a no-op for everyone after that — no separate "am I first" check.
	if _, err := db.ClaimOwnerlessEvents(h.DB, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "claim ownerless events: "+err.Error())
		return
	}

	// The catalog follows the events just claimed above: an ownerless
	// inventory that one of this user's own events is bound to is adopted, and
	// nothing else is. A login provisions no inventory — a new user owns none
	// until they create or import one, or reach one through a shared event
	// (2026-07-30 decision; ROADMAP.md D1 for what the old rule cost).
	if _, err := db.ClaimInventoriesForOwnedEvents(h.DB, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "claim inventories for owned events: "+err.Error())
		return
	}
	// Idempotent copy-from-seed, not a claim — every user gets their own
	// personal vocabulary template (Slice 17 research.md R5).
	if err := db.EnsureUserHasReferenceTemplate(h.DB, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "ensure user reference template: "+err.Error())
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name:     middleware.SessionCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   middleware.RequestIsSecure(r),
		MaxAge:   int(h.Config.SessionTTL.Seconds()),
	})
	if invite != "" {
		landing := "/invite/" + invite
		if joinOnReturn {
			landing = h.afterInviteSignIn(user, invite)
		}
		http.Redirect(w, r, h.Config.FrontendURL+landing, http.StatusFound)
		return
	}
	http.Redirect(w, r, h.Config.FrontendURL+"/", http.StatusFound)
}

// afterInviteSignIn joins through the carried link when it can, so the
// person presses nothing after Google, and returns where to land: the event
// when they joined or were already on it, otherwise the link's page, which
// shows the accept step or what stopped the join. The join happens here
// rather than on a "just signed in" flag in the page's address, which would
// be a URL that joins on load.
func (h AuthHandler) afterInviteSignIn(user domain.User, invite string) string {
	landing := "/invite/" + invite
	acceptance, err := db.LatestAcceptance(h.DB, user.ID)
	if err != nil {
		slog.Warn("could not read acceptance after an invite sign-in", slog.Any("error", err))
		return landing
	}
	terms, privacy := h.Terms.InForce()
	if db.NeedsAcceptance(acceptance, terms, privacy) {
		return landing
	}
	result, err := db.JoinInvite(h.DB, invite, user, h.now())
	if err != nil {
		slog.Warn("could not join after an invite sign-in", slog.Any("error", err))
		return landing
	}
	if result.State == domain.InviteStateLive || result.State == domain.InviteStateMember {
		return fmt.Sprintf("/events/%d", result.EventID)
	}
	return landing
}

func (h AuthHandler) now() time.Time {
	if h.Config.Now != nil {
		return h.Config.Now()
	}
	return time.Now()
}

func (h AuthHandler) redirectToInvite(w http.ResponseWriter, r *http.Request, invite, errCode, email string) {
	target := h.Config.FrontendURL + "/invite/" + invite + "?error=" + url.QueryEscape(errCode)
	if email != "" {
		target += "&email=" + url.QueryEscape(email)
	}
	http.Redirect(w, r, target, http.StatusFound)
}

// meResponse is the user plus where they stand with the terms, which is
// what decides whether the client shows the app or the accept step.
type meResponse struct {
	domain.User
	Acceptance      *domain.Acceptance `json:"acceptance"`
	NeedsAcceptance bool               `json:"needsAcceptance"`
}

func (h AuthHandler) me(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "not authenticated")
		return
	}
	acceptance, err := db.LatestAcceptance(h.DB, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "read acceptance: "+err.Error())
		return
	}
	terms, privacy := h.Terms.InForce()
	writeJSON(w, http.StatusOK, meResponse{User: user, Acceptance: acceptance, NeedsAcceptance: db.NeedsAcceptance(acceptance, terms, privacy)})
}

// logout is intentionally idempotent: a repeat call, or one with no
// session at all, is not an error.
func (h AuthHandler) logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(middleware.SessionCookieName); err == nil {
		_ = db.DeleteSession(h.DB, cookie.Value)
	}
	http.SetCookie(w, &http.Cookie{Name: middleware.SessionCookieName, Value: "", Path: "/", MaxAge: -1})
	w.WriteHeader(http.StatusNoContent)
}

// mayCreateAccount answers for a Google account with no account here: open
// sign-up lets anyone in, closed lets in only the sign-up list.
func (h AuthHandler) mayCreateAccount(email string, verified bool) (bool, error) {
	mode, err := db.GetSignupMode(h.DB)
	if err != nil {
		return false, err
	}
	if mode == domain.SignupOpen {
		return true, nil
	}
	if !verified {
		return false, nil
	}
	return db.IsOnSignupList(h.DB, email)
}

// audit records a sign-in outcome. A failed write is logged and the sign-in
// goes on: the record is for the operator, and refusing someone because it
// could not be written would turn a busy database into a lockout.
func (h AuthHandler) audit(rec db.AuditRecord) {
	if err := db.InsertAudit(h.DB, rec); err != nil {
		slog.Warn("could not write audit row", slog.String("kind", rec.Kind), slog.Any("error", err))
	}
}

func (h AuthHandler) redirectToLogin(w http.ResponseWriter, r *http.Request, errCode, email string) {
	target := h.Config.FrontendURL + "/login?error=" + url.QueryEscape(errCode)
	if email != "" {
		target += "&email=" + url.QueryEscape(email)
	}
	http.Redirect(w, r, target, http.StatusFound)
}

func randomToken(numBytes int) (string, error) {
	raw := make([]byte, numBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}
