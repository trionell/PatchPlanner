package api

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/legal"
)

// Terms is what the API needs to know about the legal texts: the documents
// and the clock that decides which version is in force. Tests replace both.
type Terms struct {
	Docs legal.Set
	Now  func() time.Time
}

func (t Terms) now() time.Time {
	if t.Now == nil {
		return time.Now()
	}
	return t.Now()
}

// InForce returns the versions an account must have accepted now.
func (t Terms) InForce() (terms, privacy int) {
	return t.Docs.InForce(t.now())
}

// Current returns the versions served, which is what an acceptance names.
func (t Terms) Current() (terms, privacy int) {
	return t.Docs.Terms.Version, t.Docs.Privacy.Version
}

type legalResponse struct {
	Title     string   `json:"title"`
	Version   int      `json:"version"`
	Effective string   `json:"effective"`
	InForce   int      `json:"inForce"`
	Body      string   `json:"body"`
	Changes   []string `json:"changes"`
}

// registerLegal serves both texts to anyone: Google's reviewer opens the
// privacy policy signed out.
func (t Terms) registerLegal(r chi.Router) {
	r.Get("/legal/{doc}", func(w http.ResponseWriter, r *http.Request) {
		doc, ok := t.Docs.Get(chi.URLParam(r, "doc"))
		if !ok {
			writeError(w, http.StatusNotFound, "no such document")
			return
		}
		changes := doc.Changes
		if changes == nil {
			changes = []string{}
		}
		writeJSON(w, http.StatusOK, legalResponse{
			Title:     doc.Title,
			Version:   doc.Version,
			Effective: doc.Effective.Format("2006-01-02"),
			InForce:   doc.InForce(t.now()),
			Body:      doc.Body,
			Changes:   changes,
		})
	})
}
