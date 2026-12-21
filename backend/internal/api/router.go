package api

import (
	"database/sql"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/legal"
)

func NewRouter(db *sql.DB, auth AuthConfig, limits Limits) http.Handler {
	r := chi.NewRouter()
	if auth.Legal == nil {
		docs := legal.MustLoad()
		auth.Legal = &docs
	}
	terms := Terms{Docs: *auth.Legal, Now: auth.Now}
	authHandler := AuthHandler{DB: db, Config: auth, Terms: terms}
	authHandler.Register(r, middleware.LimitByIP(limits.SignIn))
	terms.registerLegal(r)
	invites := InvitesHandler{DB: db, FrontendURL: auth.FrontendURL, SessionIdle: auth.SessionIdle, Now: auth.Now}
	// The landing answers signed out, and before the terms are accepted.
	invites.RegisterPublic(r, middleware.LimitByIP(limits.SignIn))
	r.Group(func(r chi.Router) {
		r.Use(middleware.RequireAuth(db, auth.SessionIdle))
		r.Use(middleware.LimitWritesByUser(limits.Writes))
		// What the accept step needs answers before the terms are accepted;
		// everything after the gate below does not.
		authHandler.RegisterMe(r)
		AccountHandler{DB: db, Terms: terms, Exports: limits.Exports}.Register(r)
		r.Group(func(r chi.Router) {
			r.Use(middleware.RequireAcceptance(db, terms.InForce))
			registerAccepted(r, db, auth, limits)
			invites.RegisterJoin(r)
		})
	})
	return r
}

// registerAccepted is the app itself, behind the accept step.
func registerAccepted(r chi.Router, db *sql.DB, auth AuthConfig, limits Limits) {
	UsersHandler{DB: db}.Register(r)
	AdminHandler{DB: db, SessionIdle: auth.SessionIdle}.Register(r)
	EventsHandler{DB: db}.Register(r)
	OwnedHandler{DB: db}.Register(r)
	InventoriesHandler{DB: db}.Register(r)
	ReferenceTemplateHandler{DB: db}.Register(r)
	PricingHandler{DB: db}.Register(r)
	r.Get("/desk-models", listDeskModels)

	r.Route("/inventories/{inventoryID}", func(ir chi.Router) {
		ir.Use(middleware.RequireInventoryOwner(db))
		InventoriesHandler{DB: db}.RegisterOwned(ir)
		PricingHandler{DB: db}.RegisterOwned(ir)
	})

	EventMembersHandler{DB: db}.RegisterLeave(r)
	r.Route("/events/{eventID}", func(er chi.Router) {
		er.Use(middleware.RequireEventAccess(db))
		EventsHandler{DB: db}.RegisterEvent(er)
		PricingHandler{DB: db}.RegisterEvent(er)
		EventMembersHandler{DB: db}.Register(er)
		InvitesHandler{DB: db, FrontendURL: auth.FrontendURL, Now: auth.Now}.RegisterEvent(er)
		EventInventoryHandler{DB: db}.Register(er)
		ReferenceHandler{DB: db}.Register(er)
		AudioPatchHandler{DB: db}.Register(er)
		LightingHandler{DB: db}.Register(er)
		RentalHandler{DB: db, Exports: limits.Exports}.Register(er)
		OwnedHandler{DB: db}.RegisterEventEquipment(er)
		StagePlotsHandler{DB: db, Exports: limits.Exports}.Register(er)
	})
}
