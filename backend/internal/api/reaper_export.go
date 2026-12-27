package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/service"
)

// The REAPER project (Slice 67): one desk's recorder as a project to record
// with, and the preview of what it holds. Both read, so a viewer may export.
func (h RentalHandler) registerReaperExport(r chi.Router) {
	r.With(exportLimit(h.Exports)).Get("/reaper-export", h.exportReaper)
	r.Get("/reaper-export/preview", h.previewReaperExport)
}

func (h RentalHandler) reaperExport(w http.ResponseWriter, r *http.Request) (service.ReaperExport, bool) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return service.ReaperExport{}, false
	}
	consoleID, err := strconv.ParseInt(r.URL.Query().Get("console"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "console must be a desk id")
		return service.ReaperExport{}, false
	}
	export, err := service.ExportService{DB: h.DB}.BuildReaperExport(eventID, consoleID)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		writeError(w, http.StatusNotFound, "desk not found")
		return service.ReaperExport{}, false
	case errors.Is(err, service.ErrNothingRecorded):
		writeError(w, http.StatusConflict, "This desk's recorder has no tracks routed, so there is no project to write.")
		return service.ReaperExport{}, false
	case err != nil:
		writeError(w, http.StatusInternalServerError, err.Error())
		return service.ReaperExport{}, false
	}
	return export, true
}

func (h RentalHandler) exportReaper(w http.ResponseWriter, r *http.Request) {
	export, ok := h.reaperExport(w, r)
	if !ok {
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", contentDisposition(export.Filename))
	_, _ = w.Write(export.Bytes)
}

func (h RentalHandler) previewReaperExport(w http.ResponseWriter, r *http.Request) {
	if export, ok := h.reaperExport(w, r); ok {
		writeJSON(w, http.StatusOK, export)
	}
}
