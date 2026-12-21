package main

import (
	"embed"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/cors"
	"github.com/trionell/patchplanner/internal/api"
	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/legal"
	"github.com/trionell/patchplanner/internal/service"
)

//go:embed dist
var frontendFS embed.FS

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, nil))

	addr := envOr("PATCHPLANNER_ADDR", ":7331")
	dbPath := envOr("PATCHPLANNER_DB", "./patchplanner.db")
	migrationsPath := envOr("PATCHPLANNER_MIGRATIONS", "./migrations")
	corsOrigin := envOr("PATCHPLANNER_CORS_ORIGIN", "http://localhost:5173")
	frontendURL := envOr("PATCHPLANNER_FRONTEND_URL", "http://localhost:5173")

	sessionTTL, err := time.ParseDuration(envOr("PATCHPLANNER_SESSION_TTL", "720h"))
	if err != nil {
		logger.Error("invalid PATCHPLANNER_SESSION_TTL", slog.Any("error", err))
		os.Exit(1)
	}

	sessionIdle, err := time.ParseDuration(envOr("PATCHPLANNER_SESSION_IDLE", "336h"))
	if err != nil {
		logger.Error("invalid PATCHPLANNER_SESSION_IDLE", slog.Any("error", err))
		os.Exit(1)
	}
	// A session's use is recorded at most once per touch interval, so an idle
	// limit that short would end every session however much it is used.
	if sessionIdle < 2*db.SessionTouchInterval {
		logger.Error("PATCHPLANNER_SESSION_IDLE must be at least twice the session touch interval",
			slog.Duration("idle", sessionIdle), slog.Duration("minimum", 2*db.SessionTouchInterval))
		os.Exit(1)
	}

	googleClientID := os.Getenv("PATCHPLANNER_GOOGLE_CLIENT_ID")
	googleClientSecret := os.Getenv("PATCHPLANNER_GOOGLE_CLIENT_SECRET")
	googleRedirectURL := os.Getenv("PATCHPLANNER_GOOGLE_REDIRECT_URL")

	// A legal text whose version line does not parse is a deploy error: refuse
	// to start rather than serve version 0 (legal/README.md).
	legalDocs, err := legal.Load()
	if err != nil {
		logger.Error("could not read the legal texts", slog.Any("error", err))
		os.Exit(1)
	}
	legalSet := legal.Set{Terms: legalDocs[legal.Terms], Privacy: legalDocs[legal.Privacy]}

	authConfig := api.AuthConfig{
		Legal:       &legalSet,
		Provider:    service.NewGoogleIdentityProvider(googleClientID, googleClientSecret, googleRedirectURL),
		AdminEmails: service.ParseAllowedEmails(os.Getenv("PATCHPLANNER_ADMIN_EMAILS")),
		FrontendURL: frontendURL,
		SessionTTL:  sessionTTL,
		SessionIdle: sessionIdle,
	}

	database, err := db.Open(dbPath, migrationsPath, logger)
	if err != nil {
		logger.Error("failed to initialize database", slog.Any("error", err))
		os.Exit(1)
	}
	defer func() { _ = database.Close() }()

	// PATCHPLANNER_ALLOWED_EMAILS seeds the sign-up list on the first start
	// after Slice 60 and is ignored from then on; the list is the admin's.
	seeded, err := db.SeedSignupList(database, service.ParseAllowedEmails(os.Getenv("PATCHPLANNER_ALLOWED_EMAILS")))
	if err != nil {
		logger.Error("failed to seed the sign-up list", slog.Any("error", err))
		os.Exit(1)
	}
	if seeded > 0 {
		logger.Info("seeded the sign-up list from PATCHPLANNER_ALLOWED_EMAILS", slog.Int("emails", seeded))
	}
	if len(authConfig.AdminEmails) == 0 {
		logger.Warn("PATCHPLANNER_ADMIN_EMAILS is empty: no account will become an admin")
	}

	crossOrigin, err := middleware.CrossOriginProtection(corsOrigin)
	if err != nil {
		logger.Error("invalid PATCHPLANNER_CORS_ORIGIN", slog.Any("error", err))
		os.Exit(1)
	}

	r := chi.NewRouter()
	// Outermost first: headers so every refusal carries them, then the
	// cross-origin check so a forged request is refused before its body is
	// looked at, then the body limit.
	r.Use(middleware.SecurityHeaders)
	r.Use(crossOrigin)
	r.Use(middleware.BodyLimit)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{corsOrigin},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: true,
	}))

	r.Get("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	r.Mount("/api/v1", api.NewRouter(database, authConfig, api.DefaultLimits()))

	staticFS, err := fs.Sub(frontendFS, "dist")
	if err != nil {
		logger.Error("failed to load embedded frontend", slog.Any("error", err))
		os.Exit(1)
	}
	r.NotFound(api.NewStaticHandler(staticFS).ServeHTTP)

	logger.Info("starting server", slog.String("addr", addr), slog.String("db", dbPath))
	server := &http.Server{
		Addr:    addr,
		Handler: r,
		// Against clients that hold a connection open by sending slowly.
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		// Room for the slowest generated PDF.
		WriteTimeout: 120 * time.Second,
		IdleTimeout:  120 * time.Second,
	}
	if err := server.ListenAndServe(); err != nil {
		logger.Error("server stopped", slog.Any("error", err))
		os.Exit(1)
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
