package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// Desk Routing's Matrix changes many routes into mixes in one save
// (desk-routing-matrix D6). Like the cable batch it is checked as the routes it
// leaves behind, so moving a block one mix over is never refused for a state it
// only passes through.

type routeBatchRequest struct {
	Seen   []domain.DeskRoute `json:"seen"`
	Remove []int64            `json:"remove"`
	Set    []domain.DeskRoute `json:"set"`
	Add    []domain.DeskRoute `json:"add"`
}

// mixRoutes is the part of a desk's routes the Matrix edits: everything into a mix.
func mixRoutes(routes []domain.DeskRoute) []domain.DeskRoute {
	out := make([]domain.DeskRoute, 0, len(routes))
	for _, route := range routes {
		if route.DstKind == domain.PortMix {
			out = append(out, route)
		}
	}
	return out
}

// applyRouteBatch is POST /consoles/{consoleID}/routes/batch.
func (h AudioPatchHandler) applyRouteBatch(w http.ResponseWriter, r *http.Request) {
	console, ok := h.eventConsole(w, r)
	if !ok {
		return
	}
	var req routeBatchRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	all, err := consoleRoutes(h.DB, console)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	current := mixRoutes(all)
	if !dbstore.SameRoutes(current, req.Seen) {
		writeStale(w)
		return
	}
	mixes, err := dbstore.ConsoleMixes(h.DB, console.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	channels, err := dbstore.DeskStripRows(h.DB, console.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	byID := make(map[int64]int, len(current))
	for i, route := range current {
		byID[route.ID] = i
	}
	dropped := map[int64]bool{}
	for _, id := range req.Remove {
		if _, ok := byID[id]; !ok || dropped[id] {
			writeError(w, http.StatusBadRequest, "remove names a route this desk does not have, or one route twice")
			return
		}
		dropped[id] = true
	}
	reset := map[int64]bool{}
	touched := make([]domain.DeskRoute, 0, len(req.Set)+len(req.Add))
	for _, next := range req.Set {
		i, ok := byID[next.ID]
		if !ok || dropped[next.ID] || reset[next.ID] {
			writeError(w, http.StatusBadRequest, "set names a route this desk does not have, or one route twice")
			return
		}
		reset[next.ID] = true
		next.ConsoleID, next.Mode = console.ID, current[i].Mode
		current[i] = next
		touched = append(touched, next)
	}
	for _, add := range req.Add {
		add.ID, add.ConsoleID, add.Mode = 0, console.ID, ""
		touched = append(touched, add)
	}

	model := deskModelOf(console)
	mixByID := make(map[int64]domain.DeskMix, len(mixes))
	for _, mix := range mixes {
		mixByID[mix.ID] = mix
	}
	onDesk := make(map[int64]bool, len(channels))
	for _, row := range channels {
		onDesk[row.ID] = true
	}
	for _, route := range touched {
		if why := routeRefusal(model, route, mixByID, onDesk); why != "" {
			writeError(w, http.StatusBadRequest, why)
			return
		}
	}

	final := make([]domain.DeskRoute, 0, len(current)+len(req.Add))
	for _, route := range current {
		if !dropped[route.ID] {
			final = append(final, route)
		}
	}
	final = append(final, touched[len(req.Set):]...)
	seen := map[string]bool{}
	sources := map[int64]int{}
	for _, route := range final {
		key := routeKey(route)
		if seen[key] {
			writeError(w, http.StatusBadRequest, "two routes would join the same source to the same mix")
			return
		}
		seen[key] = true
		sources[route.DstID]++
	}
	// Only a matrix the batch gives more sources is refused: one a model switch left over
	// the limit must stay editable, and be emptied a route at a time.
	before := map[int64]int{}
	for _, route := range mixRoutes(all) {
		before[route.DstID]++
	}
	if limit := model.MatrixSourceLimit(); limit > 0 {
		for id, n := range sources {
			if mix := mixByID[id]; mix.Kind == domain.MixMatrix && n > limit && n > before[id] {
				writeError(w, http.StatusConflict, fmt.Sprintf("An %s matrix takes %d sources; %s would have %d.", model.Label, limit, mix.Name, n))
				return
			}
		}
	}

	batch := dbstore.RouteBatch{Seen: req.Seen, Remove: req.Remove, Set: touched[:len(req.Set)], Add: touched[len(req.Set):]}
	if err := dbstore.ApplyRouteBatch(h.DB, console, batch); err != nil {
		if errors.Is(err, dbstore.ErrPatchChanged) {
			writeStale(w)
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	after, err := consoleRoutes(h.DB, console)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, mixRoutes(after))
}

// routeRefusal says why a route into a mix cannot be on this desk, or "" when it can.
func routeRefusal(model domain.DeskModel, route domain.DeskRoute, mixes map[int64]domain.DeskMix, channels map[int64]bool) string {
	dst, ok := mixes[route.DstID]
	if route.DstKind != domain.PortMix || !ok || route.DstPort != 0 {
		return "a route ends on a mix of this desk, port 0"
	}
	srcKind, srcSlot := domain.RouteFromChannel, 0
	switch route.SrcKind {
	case domain.PortChannel:
		if !channels[route.SrcID] {
			return "a source channel is not on this desk"
		}
		if route.SrcPort != 0 {
			return "a channel source has port 0"
		}
	case domain.PortMix:
		src, ok := mixes[route.SrcID]
		if !ok {
			return "a source mix is not on this desk"
		}
		if src.ID == dst.ID {
			return "a mix cannot feed itself"
		}
		if route.SrcPort != 0 && (route.SrcPort != 1 || src.Width != "stereo") {
			return "a mix source's port is its side: 0, or 1 on a stereo mix"
		}
		srcKind, srcSlot = src.Kind, src.Slot
	default:
		return "a source is a channel or a mix"
	}
	if err := model.RouteAllowed(srcKind, srcSlot, dst.Kind, dst.Slot); err != nil {
		return err.Error()
	}
	return ""
}
