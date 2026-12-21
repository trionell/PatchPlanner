package api

import (
	"database/sql"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
)

func NewRouter(db *sql.DB, auth AuthConfig, limits Limits) http.Handler {
	r := chi.NewRouter()
	authHandler := AuthHandler{DB: db, Config: auth}
	authHandler.Register(r, middleware.LimitByIP(limits.SignIn))
	r.Group(func(r chi.Router) {
		r.Use(middleware.RequireAuth(db, auth.SessionIdle))
		r.Use(middleware.LimitWritesByUser(limits.Writes))
		authHandler.RegisterMe(r)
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

		r.Route("/events/{eventID}", func(er chi.Router) {
			er.Use(middleware.RequireEventAccess(db))
			EventsHandler{DB: db}.RegisterEvent(er)
			PricingHandler{DB: db}.RegisterEvent(er)
			EventMembersHandler{DB: db}.Register(er)
			EventInventoryHandler{DB: db}.Register(er)
			ReferenceHandler{DB: db}.Register(er)
			AudioPatchHandler{DB: db}.Register(er)
			LightingHandler{DB: db}.Register(er)
			RentalHandler{DB: db, Exports: limits.Exports}.Register(er)
			OwnedHandler{DB: db}.RegisterEventEquipment(er)
			StagePlotsHandler{DB: db, Exports: limits.Exports}.Register(er)
		})
	})
	return r
}
