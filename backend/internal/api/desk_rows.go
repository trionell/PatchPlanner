package api

import (
	"errors"
	"net/http"
	"slices"
	"sync"

	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// placing holds a row's collision check and its write together, so two saves
// cannot both find the same number free. One process owns the database.
var placing sync.Mutex

const noDeskRefusal = "A channel is added to a desk, and this event has none yet. Add the desk in Rig first."

// resolveRowDesk is the rule that every channel and output is on a desk
// (Slice 47): an event with no desk refuses the row, one desk is the answer
// without asking, and several must be named. It returns the desk.
func (h AudioPatchHandler) resolveRowDesk(w http.ResponseWriter, eventID int64, sent *int64, noun string) (domain.Console, bool) {
	consoles, err := dbstore.ListConsoles(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return domain.Console{}, false
	}
	if len(consoles) == 0 {
		message := noDeskRefusal
		if noun == "output" {
			message = "An output comes off a desk, and this event has none yet. Add the desk in Rig first."
		}
		writeError(w, http.StatusConflict, message)
		return domain.Console{}, false
	}
	if sent == nil {
		if len(consoles) == 1 {
			return consoles[0], true
		}
		writeError(w, http.StatusBadRequest, "Pick the desk this "+noun+" is on.")
		return domain.Console{}, false
	}
	for _, console := range consoles {
		if console.ID == *sent {
			return console, true
		}
	}
	writeError(w, http.StatusBadRequest, "console_id references a console of another event")
	return domain.Console{}, false
}

// placeChannel applies the desk's model to a channel being created or saved:
// the desk, the pool, the stereo behaviour the model imposes, the suggested
// number when none was sent, and the strip check, made with the rows that make
// room already moved. existing is nil on create, and moves with it.
func (h AudioPatchHandler) placeChannel(w http.ResponseWriter, eventID int64, payload *domain.InputChannel, existing *domain.InputChannel, moves []domain.StripMove) bool {
	desk, ok := h.resolveRowDesk(w, eventID, payload.ConsoleID, "channel")
	if !ok {
		return false
	}
	payload.ConsoleID = &desk.ID
	// The row edits its own desk's mains, subgroups, DCAs and mute groups only.
	if payload.MixIDs != nil && (existing == nil || existing.ConsoleID != nil && *existing.ConsoleID == desk.ID) {
		mixes, err := dbstore.ConsoleMixes(h.DB, desk.ID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return false
		}
		for _, id := range payload.MixIDs {
			if !slices.ContainsFunc(mixes, func(mix domain.DeskMix) bool {
				return mix.ID == id && slices.Contains([]string{domain.MixMain, domain.MixSubgroup, domain.MixDCA, domain.MixMute}, mix.Kind)
			}) {
				writeError(w, http.StatusBadRequest, "mix_ids must be this desk's mains, groups, DCAs or mute groups")
				return false
			}
		}
	}
	if payload.StripPool == "" {
		payload.StripPool = domain.PoolChannel
	}
	if !slices.Contains(domain.ValidStripPools, payload.StripPool) {
		writeError(w, http.StatusBadRequest, "strip_pool must be channel or aux")
		return false
	}
	model, _ := domain.LookupDeskModel(desk.DeskModel)
	// Only X32 · M32 has aux; anywhere else a row sent to aux would be counted nowhere.
	if model.AuxIn == 0 {
		payload.StripPool = domain.PoolChannel
	}
	if forced := model.ForcedMixerBehavior(); forced != "" {
		payload.MixerBehavior = forced
	}

	others, err := dbstore.DeskStripRows(h.DB, desk.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	if existing == nil && payload.ChannelNumber == 0 {
		number, ok := domain.SuggestNumber(model, payload.StripPool, payload.Width, payload.MixerBehavior, others)
		if !ok {
			writeJSON(w, http.StatusConflict, domain.FullRefusal(desk.Name, model, payload.StripPool, others))
			return false
		}
		payload.ChannelNumber = number
	}
	// An over row keeps every other field editable: only a change to where it
	// sits is checked.
	if len(moves) == 0 && existing != nil && existing.ConsoleID != nil && *existing.ConsoleID == desk.ID &&
		existing.ChannelNumber == payload.ChannelNumber && existing.Width == payload.Width && existing.StripPool == payload.StripPool {
		return true
	}
	row := domain.StripRow{Number: payload.ChannelNumber, Width: payload.Width, MixerBehavior: payload.MixerBehavior, Pool: payload.StripPool, Name: payload.ChannelName}
	if existing != nil {
		row.ID = existing.ID
	}
	others, refusal := domain.ApplyMoves(model, row, others, moves)
	if refusal == nil {
		refusal = domain.CheckStrip(desk.Name, model, row, others)
	}
	// Generic still warns about everything but this: a save that changes the
	// number may not put two channels on one. A width change may, as before.
	if refusal == nil && model.Engine == domain.EngineGeneric && existing != nil &&
		(existing.ConsoleID == nil || *existing.ConsoleID != desk.ID || existing.ChannelNumber != payload.ChannelNumber) {
		refusal = domain.CheckTaken(model, "Ch", row, others)
	}
	if refusal != nil {
		// Moves were sent and the number is still taken: another row arrived.
		refusal.Stale = refusal.Stale || len(moves) > 0
		writeJSON(w, http.StatusConflict, refusal)
		return false
	}
	return true
}

// placeOutput checks an output whose number or desk changed. No model limits
// outputs, so they are checked as one-number rows on a Generic desk.
func (h AudioPatchHandler) placeOutput(w http.ResponseWriter, deskID int64, payload, existing domain.AudioPatchOutput, moves []domain.StripMove) bool {
	if len(moves) == 0 && existing.ConsoleID != nil && *existing.ConsoleID == deskID && existing.OutputNumber == payload.OutputNumber {
		return true
	}
	others, err := dbstore.DeskOutputRows(h.DB, deskID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	model := domain.DeskModel{Engine: domain.EngineGeneric}
	row := domain.StripRow{ID: existing.ID, Number: payload.OutputNumber, Width: "mono", Pool: domain.PoolChannel, Name: payload.OutputName}
	others, refusal := domain.ApplyMoves(model, row, others, moves)
	if refusal == nil {
		refusal = domain.CheckTaken(model, "Out", row, others)
	}
	if refusal != nil {
		refusal.Stale = refusal.Stale || len(moves) > 0
		writeJSON(w, http.StatusConflict, refusal)
		return false
	}
	return true
}

// writeUpdateError answers a failed row save: a move lost to another save is
// the same stale 409 the check gives, anything else is ours.
func writeUpdateError(w http.ResponseWriter, err error) {
	if errors.Is(err, dbstore.ErrStaleMove) {
		writeJSON(w, http.StatusConflict, domain.StaleRefusal())
		return
	}
	writeError(w, http.StatusInternalServerError, err.Error())
}
