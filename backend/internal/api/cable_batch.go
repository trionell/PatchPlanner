package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// The matrix changes many cables in one save (matrix-view D1). The batch is
// checked as the patch it leaves behind, by the checks one cable takes, so a
// shift by one jack is never refused for a state it only passes through.

type cableBatchRequest struct {
	Seen   []dbstore.Cable     `json:"seen"`
	Remove []int64             `json:"remove"`
	Set    []dbstore.Cable     `json:"set"`
	Add    []cableGroupRequest `json:"add"`
}

const patchChanged = "The patch changed while this was open, so nothing was saved."

// cableGraph is what differs between the two graphs for a batch.
type cableGraph struct {
	name      string
	list      func() ([]dbstore.Cable, error)
	check     func(w http.ResponseWriter, eventID int64, c dbstore.Cable, others []dbstore.Cable) bool
	end       func(kind string, id int64, port int, out bool) (cableEndInfo, error)
	cableless func(c dbstore.Cable) bool
	lines     func(legs, others []dbstore.Cable, from, to []cableEndInfo) error
}

func (h AudioPatchHandler) inputCableGraph(eventID int64) cableGraph {
	list := func() ([]dbstore.Cable, error) {
		cables, err := dbstore.ListInputCables(h.DB, eventID)
		out := make([]dbstore.Cable, len(cables))
		for i, c := range cables {
			out[i] = dbstore.Cable(c)
		}
		return out, err
	}
	check := func(w http.ResponseWriter, eventID int64, c dbstore.Cable, others []dbstore.Cable) bool {
		in := make([]domain.InputCable, len(others))
		for i, o := range others {
			in[i] = domain.InputCable(o)
		}
		return h.checkInputCableAmong(w, eventID, domain.InputCable(c), in)
	}
	lines := func(legs, others []dbstore.Cable, from, to []cableEndInfo) error {
		return h.multiLineEnds(domain.GraphInput, legs, others, from, to)
	}
	return cableGraph{domain.GraphInput, list, check, h.inputEnd, func(c dbstore.Cable) bool { return isCablelessInputEdge(c.FromKind, c.ToKind) }, lines}
}

func (h AudioPatchHandler) outputCableGraph(eventID int64) cableGraph {
	list := func() ([]dbstore.Cable, error) { return dbstore.ListOutputCables(h.DB, eventID) }
	lines := func(legs, others []dbstore.Cable, from, to []cableEndInfo) error {
		return h.multiLineEnds(domain.GraphOutput, legs, others, from, to)
	}
	return cableGraph{domain.GraphOutput, list, h.checkOutputCableAmong, h.outputEnd, func(c dbstore.Cable) bool { return isCablelessToKind(c.ToKind) }, lines}
}

// applyInputCableBatch is POST /input-cables/batch.
func (h AudioPatchHandler) applyInputCableBatch(w http.ResponseWriter, r *http.Request) {
	h.applyCableBatch(w, r, h.inputCableGraph)
}

// applyOutputCableBatch is POST /output-cables/batch.
func (h AudioPatchHandler) applyOutputCableBatch(w http.ResponseWriter, r *http.Request) {
	h.applyCableBatch(w, r, h.outputCableGraph)
}

func (h AudioPatchHandler) applyCableBatch(w http.ResponseWriter, r *http.Request, graphOf func(int64) cableGraph) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok || !h.requireEvent(w, eventID) {
		return
	}
	var req cableBatchRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	graph := graphOf(eventID)
	current, err := graph.list()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !dbstore.SamePatch(current, req.Seen) {
		writeStale(w)
		return
	}

	batch := dbstore.CableBatch{Seen: req.Seen, Remove: req.Remove}
	byID := make(map[int64]int, len(current))
	for i, c := range current {
		byID[c.ID] = i
	}
	/* The patch the batch leaves, as whole cables: a plain row alone, or the rows
	   of one stereo cable or Y together. Only the touched ones are checked. */
	touched := map[int64]bool{}
	dropped := map[int64]bool{}
	mark := func(c dbstore.Cable) {
		touched[c.ID] = true
		if c.PairID != nil {
			touched[*c.PairID] = true
		}
	}
	for _, id := range req.Remove {
		i, ok := byID[id]
		if ok && dropped[id] {
			writeError(w, http.StatusBadRequest, "remove names one cable twice")
			return
		}
		if !ok {
			writeError(w, http.StatusBadRequest, "remove names a cable this event does not have")
			return
		}
		mark(current[i])
		dropped[id] = true
	}
	reset := map[int64]bool{}
	for _, next := range req.Set {
		i, ok := byID[next.ID]
		if !ok || dropped[next.ID] {
			writeError(w, http.StatusBadRequest, "set names a cable this event does not have")
			return
		}
		// Twice in set would delete and insert one row twice: refuse it here, not as a 500.
		if reset[next.ID] {
			writeError(w, http.StatusBadRequest, "set names one cable twice")
			return
		}
		reset[next.ID] = true
		was := current[i]
		mark(was)
		next.EventID, next.PairID, next.Shape = eventID, was.PairID, was.Shape
		current[i] = next
		batch.Set = append(batch.Set, next)
	}
	final := make([]dbstore.Cable, 0, len(current))
	groups := map[int64][]dbstore.Cable{}
	for _, c := range current {
		if dropped[c.ID] {
			continue
		}
		final = append(final, c)
		key := c.ID
		if c.PairID != nil {
			key = *c.PairID
		}
		if touched[key] {
			groups[key] = append(groups[key], c)
		}
	}
	checks := make([][]dbstore.Cable, 0, len(groups)+len(req.Add))
	for _, legs := range groups {
		checks = append(checks, legs)
	}
	for n, add := range req.Add {
		if len(add.Legs) == 0 || len(add.Legs) > 2 || (add.Shape == "" && len(add.Legs) != 1) {
			writeError(w, http.StatusBadRequest, "a plain cable has one leg, a stereo cable or a Y up to two")
			return
		}
		legs := make([]dbstore.Cable, len(add.Legs))
		for i, l := range add.Legs {
			// A negative id stands for the row until it is written.
			legs[i] = dbstore.Cable{ID: -int64(n*2 + i + 1), EventID: eventID, FromKind: l.FromKind, FromID: l.FromID, FromPort: l.FromPort, ToKind: l.ToKind, ToID: l.ToID, ToPort: l.ToPort, CableItemID: add.CableItemID, Shape: add.Shape}
			if graph.cableless(legs[i]) {
				legs[i].CableItemID = nil
			}
		}
		final = append(final, legs...)
		checks = append(checks, legs)
		batch.Add = append(batch.Add, legs)
	}
	for _, legs := range checks {
		if !checkCableInPatch(w, eventID, graph, legs, final) {
			return
		}
	}

	if err := dbstore.ApplyCableBatch(h.DB, graph.name, eventID, batch); err != nil {
		if errors.Is(err, dbstore.ErrPatchChanged) {
			writeStale(w)
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	cables, err := graph.list()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cables)
}

func writeStale(w http.ResponseWriter) {
	writeJSON(w, http.StatusConflict, map[string]any{"error": patchChanged, "stale": true})
}

// checkCableInPatch checks one whole cable, plain or grouped, against the
// other cables of the patch it will be part of.
func checkCableInPatch(w http.ResponseWriter, eventID int64, graph cableGraph, legs, patch []dbstore.Cable) bool {
	from := make([]cableEndInfo, len(legs))
	to := make([]cableEndInfo, len(legs))
	for i, leg := range legs {
		others := make([]dbstore.Cable, 0, len(patch))
		for _, c := range patch {
			if c.ID != leg.ID {
				others = append(others, c)
			}
		}
		if !graph.check(w, eventID, leg, others) {
			return false
		}
		var err error
		if from[i], err = graph.end(leg.FromKind, leg.FromID, leg.FromPort, true); err == nil {
			to[i], err = graph.end(leg.ToKind, leg.ToID, leg.ToPort, false)
		}
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusInternalServerError, err.Error())
			return false
		}
	}
	if err := graph.lines(legs, othersThan(patch, legs), from, to); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	if legs[0].Shape == "" {
		return refuseStereoSingle(w, from[0], to[0], nil)
	}
	if msg := groupRefusal(legs[0].Shape, from, to); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return false
	}
	if len(legs) == 2 {
		if graph.cableless(legs[0]) != graph.cableless(legs[1]) {
			writeError(w, http.StatusConflict, mixedYRefusal)
			return false
		}
		a, b := legs[0].CableItemID, legs[1].CableItemID
		if (a == nil) != (b == nil) || (a != nil && *a != *b) {
			writeError(w, http.StatusBadRequest, "both sides of one cable carry the same item")
			return false
		}
	}
	return true
}
