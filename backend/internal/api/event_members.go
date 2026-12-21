package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	dbstore "github.com/trionell/patchplanner/internal/db"
)

type EventMembersHandler struct {
	DB *sql.DB
}

// Register wires the members-management routes inside the shared
// /events/{eventID} group, behind RequireEventAccess (GET needs viewer+,
// the rest need owner/contributor).
func (h EventMembersHandler) Register(r chi.Router) {
	r.Get("/members", h.list)
	r.Post("/members", h.invite)
	r.Patch("/members/{userID}", h.updateRole)
	r.Delete("/members/{userID}", h.remove)
	r.Post("/transfer", h.transfer)
}

// RegisterLeave wires POST /events/{eventID}/leave outside
// RequireEventAccess, which refuses every write by a viewer: leaving is the
// one write a viewer has. The handler does its own lookup.
func (h EventMembersHandler) RegisterLeave(r chi.Router) {
	r.Post("/events/{eventID}/leave", h.leave)
}

func (h EventMembersHandler) leave(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	user, _ := middleware.UserFromContext(r.Context())
	role, found, err := dbstore.GetEventRole(h.DB, eventID, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "event not found")
		return
	}
	if role == "owner" {
		writeError(w, http.StatusBadRequest, "the owner cannot leave; make someone else the owner first")
		return
	}
	if err := dbstore.LeaveEvent(h.DB, eventID, user.ID); err != nil && !errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// transfer hands the event to a member (Slice 62). Only the owner may: a
// contributor can otherwise do every write an owner can, and this is the
// one thing that decides who nobody can remove.
func (h EventMembersHandler) transfer(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	if role, _ := middleware.EventRoleFromContext(r.Context()); role != "owner" {
		writeError(w, http.StatusForbidden, "only the owner can hand the event on")
		return
	}
	var req struct {
		UserID int64 `json:"userId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	owner, _ := middleware.UserFromContext(r.Context())
	err := dbstore.TransferEventOwnership(h.DB, eventID, owner.ID, req.UserID)
	var capErr dbstore.CapError
	switch {
	case errors.Is(err, dbstore.ErrNotAMember):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.As(err, &capErr):
		writeError(w, http.StatusForbidden, capErr.Message)
	case err != nil:
		writeError(w, http.StatusInternalServerError, err.Error())
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func (h EventMembersHandler) list(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	members, err := dbstore.ListEventMembers(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, members)
}

type memberRoleRequest struct {
	UserID int64  `json:"userId"`
	Role   string `json:"role"`
}

func (h EventMembersHandler) invite(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	var req memberRoleRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if !validMemberRole(req.Role) {
		writeError(w, http.StatusBadRequest, "role must be contributor or viewer")
		return
	}
	// Only someone the caller already shares an event with is added
	// directly; everyone else gets a link (Slice 62). Unknown and stranger
	// answer the same, so the route does not tell which ids exist.
	invitedBy, _ := middleware.UserFromContext(r.Context())
	shares, err := dbstore.SharesAnEvent(h.DB, invitedBy.ID, req.UserID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !shares {
		writeError(w, http.StatusBadRequest, "you can add only people you already share an event with; make a link for anyone else")
		return
	}
	if h.targetIsOwner(w, eventID, req.UserID) {
		return
	}

	if err := dbstore.UpsertEventMembership(h.DB, eventID, req.UserID, req.Role, invitedBy.ID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.respondWithMember(w, http.StatusCreated, eventID, req.UserID)
}

func (h EventMembersHandler) updateRole(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	userID, ok := parseID(w, chi.URLParam(r, "userID"))
	if !ok {
		return
	}
	if h.targetIsOwner(w, eventID, userID) {
		return
	}
	var req struct {
		Role string `json:"role"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if !validMemberRole(req.Role) {
		writeError(w, http.StatusBadRequest, "role must be contributor or viewer")
		return
	}

	invitedBy, _ := middleware.UserFromContext(r.Context())
	if err := dbstore.UpsertEventMembership(h.DB, eventID, userID, req.Role, invitedBy.ID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.respondWithMember(w, http.StatusOK, eventID, userID)
}

func (h EventMembersHandler) remove(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	userID, ok := parseID(w, chi.URLParam(r, "userID"))
	if !ok {
		return
	}
	if h.targetIsOwner(w, eventID, userID) {
		return
	}
	if err := dbstore.RemoveEventMembership(h.DB, eventID, userID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// targetIsOwner writes the 400 response and returns true if userID is
// eventID's owner (FR-011 — the owner's access can't be changed here).
func (h EventMembersHandler) targetIsOwner(w http.ResponseWriter, eventID, userID int64) bool {
	role, found, err := dbstore.GetEventRole(h.DB, eventID, userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return true
	}
	if found && role == "owner" {
		writeError(w, http.StatusBadRequest, "cannot change or remove the event owner's access")
		return true
	}
	return false
}

func (h EventMembersHandler) respondWithMember(w http.ResponseWriter, status int, eventID, userID int64) {
	members, err := dbstore.ListEventMembers(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	for _, member := range members {
		if member.UserID == userID {
			writeJSON(w, status, member)
			return
		}
	}
	writeError(w, http.StatusInternalServerError, "member not found after upsert")
}

func validMemberRole(role string) bool {
	return role == "contributor" || role == "viewer"
}
