package api

import (
	"encoding/json"
	"net/http"
	"slices"

	"github.com/go-chi/chi/v5"

	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// maxHiddenPort bounds a port index. Not the box's own count: a mark outlives a
// lowered count, and a desk's panel draws past its count while cables do.
const maxHiddenPort = 1024

// setHiddenPorts hides or shows jacks of one box on one flow graph (Slice 52).
// The body is a change rather than the whole set, so two planners hiding
// different jacks both keep theirs.
func (h AudioPatchHandler) setHiddenPorts(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	var payload struct {
		Graph string `json:"graph"`
		Kind  string `json:"kind"`
		RefID int64  `json:"ref_id"`
		Ports []struct {
			Side string `json:"side"`
			Port int    `json:"port"`
		} `json:"ports"`
		Hidden *bool `json:"hidden"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if payload.Graph != domain.GraphInput && payload.Graph != domain.GraphOutput {
		writeError(w, http.StatusBadRequest, "graph must be one of: input, output")
		return
	}
	if payload.Hidden == nil {
		writeError(w, http.StatusBadRequest, "hidden is required")
		return
	}
	sides := domain.HideableSides(payload.Graph, payload.Kind)
	if sides == nil {
		writeError(w, http.StatusBadRequest, "this box has no jacks to hide on this graph")
		return
	}
	ports := make([]domain.HiddenPort, 0, len(payload.Ports))
	for _, port := range payload.Ports {
		if !slices.Contains(sides, port.Side) || port.Port < 0 || port.Port >= maxHiddenPort {
			writeError(w, http.StatusBadRequest, "a port has a side or a number this box cannot have")
			return
		}
		ports = append(ports, domain.HiddenPort{Graph: payload.Graph, Kind: payload.Kind, RefID: payload.RefID, Side: port.Side, Port: port.Port})
	}
	if !h.itemBelongsToEvent(hideableTable(payload.Graph, payload.Kind), eventID, payload.RefID) {
		writeError(w, http.StatusNotFound, "box not found")
		return
	}
	if err := dbstore.SetPortsHidden(h.DB, eventID, ports, *payload.Hidden); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func hideableTable(graph, kind string) string {
	switch kind {
	case "stagebox":
		return "stageboxes"
	case "stage_multi":
		return "stage_multis"
	case "device":
		if graph == domain.GraphOutput {
			return "output_devices"
		}
		return "input_devices"
	default:
		return "event_consoles"
	}
}
