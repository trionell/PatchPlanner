package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

type AudioPatchHandler struct {
	DB *sql.DB
}

type audioPatchResponse struct {
	Stageboxes    []domain.Stagebox         `json:"stageboxes"`
	StageMultis   []domain.StageMulti       `json:"stage_multis"`
	InputSources  []domain.InputSource      `json:"input_sources"`
	InputChannels []domain.InputChannel     `json:"input_channels"`
	InputDevices  []domain.InputDevice      `json:"input_devices"`
	InputCables   []domain.InputCable       `json:"input_cables"`
	Outputs       []domain.AudioPatchOutput `json:"outputs"`
	OutputDevices []domain.OutputDevice     `json:"output_devices"`
	OutputCables  []domain.OutputCable      `json:"output_cables"`
	// Consoles are the event's desks (Slice 23), each carrying its own canvas
	// position on both graphs — which is what replaced the single
	// events.output_mixer_position_y float the mixer node used to be.
	Consoles []domain.Console `json:"consoles"`
	// Mixes and Routes are every desk's insides (Slice 48): mains, subgroups,
	// monitors, FX, matrices, DCAs and mute groups, and every connection
	// between their ports — membership, Fed by, record and playback.
	Mixes  []domain.DeskMix   `json:"mixes"`
	Routes []domain.DeskRoute `json:"routes"`
	// HiddenPorts are the jacks hidden on the two flow graphs (Slice 52).
	HiddenPorts []domain.HiddenPort `json:"hidden_ports"`
}

func (h AudioPatchHandler) Register(r chi.Router) {
	r.Get("/audio-patch", h.getAudioPatch)
	// Stageboxes
	r.Post("/stageboxes", h.createStagebox)
	r.Patch("/stageboxes/{sbID}", h.updateStagebox)
	r.Delete("/stageboxes/{sbID}", h.deleteStagebox)
	// Stage multis
	r.Post("/stage-multis", h.createStageMulti)
	r.Patch("/stage-multis/{smID}", h.updateStageMulti)
	r.Delete("/stage-multis/{smID}", h.deleteStageMulti)
	// Input channels (console strip identity — Slice 12)
	r.Post("/input-channels", h.createInputChannel)
	r.Patch("/input-channels/{channelID}", h.updateInputChannel)
	r.Delete("/input-channels/{channelID}", h.deleteInputChannel)
	// Input sources (physical origin — Slice 12)
	r.Post("/input-sources", h.createInputSource)
	r.Patch("/input-sources/{sourceID}", h.updateInputSource)
	r.Delete("/input-sources/{sourceID}", h.deleteInputSource)
	r.Post("/input-sources/{sourceID}/move", h.moveInputSource)
	// Input devices (Processing zone gear, e.g. DI boxes — Slice 12)
	r.Post("/input-devices", h.createInputDevice)
	r.Patch("/input-devices/{deviceID}", h.updateInputDevice)
	r.Delete("/input-devices/{deviceID}", h.deleteInputDevice)
	// Input cables (the input signal-flow graph's edges — Slice 12)
	r.Post("/input-cables", h.createInputCable)
	r.Post("/input-cables/group", h.createInputCableGroup)
	r.Post("/input-cables/batch", h.applyInputCableBatch)
	r.Post("/input-cables/{cableID}/land", h.landInputCableLeg)
	r.Patch("/input-cables/{cableID}", h.updateInputCable)
	r.Delete("/input-cables/{cableID}", h.deleteInputCable)
	// Outputs
	r.Post("/audio-outputs", h.createOutput)
	r.Patch("/audio-outputs/{outputID}", h.updateOutput)
	r.Delete("/audio-outputs/{outputID}", h.deleteOutput)
	// Output devices (shared, per event)
	r.Post("/output-devices", h.createOutputDevice)
	r.Patch("/output-devices/{deviceID}", h.updateOutputDevice)
	r.Delete("/output-devices/{deviceID}", h.deleteOutputDevice)
	// Output cables (the signal-flow graph's edges)
	r.Post("/output-cables", h.createOutputCable)
	r.Post("/output-cables/group", h.createOutputCableGroup)
	r.Post("/output-cables/batch", h.applyOutputCableBatch)
	r.Post("/output-cables/{cableID}/land", h.landOutputCableLeg)
	r.Patch("/output-cables/{cableID}", h.updateOutputCable)
	r.Delete("/output-cables/{cableID}", h.deleteOutputCable)
	// Jacks hidden on a flow graph (Slice 52)
	r.Post("/hidden-ports", h.setHiddenPorts)
	// Consoles (the desks themselves — Slice 23; each carries its own canvas
	// position, replacing the old /output-mixer-position route)
	h.RegisterConsoles(r)
	h.RegisterDeskMixes(r)
}

func (h AudioPatchHandler) getAudioPatch(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	stageboxes, err := dbstore.ListStageboxes(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	stageMultis, err := dbstore.ListStageMultis(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	inputSources, err := dbstore.ListInputSources(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	inputChannels, err := dbstore.ListInputChannels(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	inputDevices, err := dbstore.ListInputDevices(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	inputCables, err := dbstore.ListInputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	outputs, err := dbstore.ListAudioPatchOutputs(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	outputDevices, err := dbstore.ListOutputDevices(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	outputCables, err := dbstore.ListOutputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	consoles, err := dbstore.ListConsoles(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if stageboxes == nil {
		stageboxes = []domain.Stagebox{}
	}
	if stageMultis == nil {
		stageMultis = []domain.StageMulti{}
	}
	if inputSources == nil {
		inputSources = []domain.InputSource{}
	}
	if inputChannels == nil {
		inputChannels = []domain.InputChannel{}
	}
	if inputDevices == nil {
		inputDevices = []domain.InputDevice{}
	}
	if inputCables == nil {
		inputCables = []domain.InputCable{}
	}
	if outputs == nil {
		outputs = []domain.AudioPatchOutput{}
	}
	if outputDevices == nil {
		outputDevices = []domain.OutputDevice{}
	}
	if outputCables == nil {
		outputCables = []domain.OutputCable{}
	}
	// Every desk has its mains, whatever created it (Slice 48 D3) — cheap and
	// idempotent, and it is what repairs a desk made before mains existed.
	for _, console := range consoles {
		if err := dbstore.EnsureDeskMains(h.DB, console); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	mixes, err := dbstore.ListDeskMixes(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	routes, err := dbstore.ListDeskRoutes(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	hiddenPorts, err := dbstore.ListHiddenPorts(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, audioPatchResponse{
		HiddenPorts: hiddenPorts,
		Stageboxes:  stageboxes, StageMultis: stageMultis, Mixes: mixes, Routes: routes,
		InputSources: inputSources, InputChannels: inputChannels, InputDevices: inputDevices, InputCables: inputCables,
		Outputs:       outputs,
		OutputDevices: outputDevices, OutputCables: outputCables, Consoles: consoles,
	})
}

// requireEvent writes a 404/500 and returns false when the event id does not
// resolve.
func (h AudioPatchHandler) requireEvent(w http.ResponseWriter, eventID int64) bool {
	if _, err := dbstore.GetEvent(h.DB, eventID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "event not found")
			return false
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	return true
}

func defaultInputChannelWidthFields(payload *domain.InputChannel) {
	if payload.Width == "" {
		payload.Width = "mono"
	}
	if payload.MixerBehavior == "" {
		payload.MixerBehavior = "stereo_channel"
	}
}

// validWidth writes a 400 and returns false when value is not a recognized
// width value (InputChannel/InputSource/AudioPatchOutput all share it).
func (h AudioPatchHandler) validWidth(w http.ResponseWriter, value string) bool {
	if !slices.Contains(domain.ValidWidths, value) {
		writeError(w, http.StatusBadRequest, "width must be one of: mono, stereo")
		return false
	}
	return true
}

// validStereoEnums writes a 400 and returns false when the channel's width
// or mixer behavior is not a recognized value. Checked unconditionally
// regardless of whether the field is currently meaningful (e.g.
// mixer_behavior on a mono row) — see research.md R7.
func (h AudioPatchHandler) validStereoEnums(w http.ResponseWriter, channel domain.InputChannel) bool {
	if !h.validWidth(w, channel.Width) {
		return false
	}
	if !slices.Contains(domain.ValidMixerBehaviors, channel.MixerBehavior) {
		writeError(w, http.StatusBadRequest, "mixer_behavior must be one of: stereo_channel, linked_channels")
		return false
	}
	return true
}

// itemBelongsToEvent reports whether the given row of the table (stageboxes
// or stage_multis) belongs to eventID. Errors are treated as "does not
// belong" — the caller already resolved existence via Get*, so this only
// ever narrows an already-successful lookup by event ownership.
func (h AudioPatchHandler) itemBelongsToEvent(table string, eventID, id int64) bool {
	var count int
	err := h.DB.QueryRow(`SELECT COUNT(*) FROM `+table+` WHERE id = ? AND event_id = ?`, id, eventID).Scan(&count)
	return err == nil && count == 1
}

func (h AudioPatchHandler) createStagebox(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, eventID)
	if !ok {
		return
	}
	var payload domain.Stagebox
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.EventID = eventID
	if payload.ConnectionType == "" {
		payload.ConnectionType = "analog"
	}
	if msg := profileError(payload.Profile, domain.ProfileKindStagebox); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	if !h.validItemRef(w, inventoryID, "inventory_item_id", payload.InventoryItemID) || !h.validOwnedItemRef(w, payload.OwnedItemID) {
		return
	}
	created, err := dbstore.CreateStagebox(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h AudioPatchHandler) updateStagebox(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	sbID, ok := parseID(w, chi.URLParam(r, "sbID"))
	if !ok {
		return
	}
	existing, err := dbstore.GetStagebox(h.DB, sbID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "stagebox not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing.EventID != eventID {
		writeError(w, http.StatusNotFound, "stagebox not found")
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, existing.EventID)
	if !ok {
		return
	}
	// Decoded onto the stored row, so a field the client leaves out keeps its
	// value. A whole-row replace let a stale or partial body zero a count (D8);
	// clearing the catalog item takes an explicit null.
	payload := existing
	// The profile is decoded fresh, never merged into the stored one: a
	// body without it keeps the stored profile only while the counts hold.
	payload.Profile = nil
	hasProfile, err := decodeWithProfileKey(r, &payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.ID, payload.EventID = existing.ID, existing.EventID
	if !hasProfile && payload.InputCount == existing.InputCount && payload.OutputCount == existing.OutputCount {
		payload.Profile = existing.Profile
	}
	if msg := profileError(payload.Profile, domain.ProfileKindStagebox); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	if payload.Profile != nil {
		payload.InputCount = payload.Profile.PortCount(domain.SideIn)
		payload.OutputCount = payload.Profile.PortCount(domain.SideOut)
	}
	if payload.InputCount < 0 || payload.OutputCount < 0 {
		writeError(w, http.StatusBadRequest, "input_count and output_count must be 0 or more")
		return
	}
	if !h.validItemRef(w, inventoryID, "inventory_item_id", payload.InventoryItemID) || !h.validOwnedItemRef(w, payload.OwnedItemID) {
		return
	}
	if !h.removeStrandedStageboxCables(w, r, existing, payload) {
		return
	}
	updated, err := dbstore.UpdateStagebox(h.DB, sbID, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h AudioPatchHandler) deleteStagebox(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	sbID, ok := parseID(w, chi.URLParam(r, "sbID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("stageboxes", eventID, sbID) {
		writeError(w, http.StatusNotFound, "stagebox not found")
		return
	}
	if err := dbstore.DeleteStagebox(h.DB, sbID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h AudioPatchHandler) createStageMulti(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, eventID)
	if !ok {
		return
	}
	var payload domain.StageMulti
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.EventID = eventID
	if payload.ConnectorType == "" {
		payload.ConnectorType = "xlr"
	}
	if payload.Channels == 0 {
		payload.Channels = 24
	}
	if payload.Returns < 0 {
		writeError(w, http.StatusBadRequest, "returns must be 0 or more")
		return
	}
	if !h.validItemRef(w, inventoryID, "inventory_item_id", payload.InventoryItemID) {
		return
	}
	created, err := dbstore.CreateStageMulti(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h AudioPatchHandler) updateStageMulti(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	smID, ok := parseID(w, chi.URLParam(r, "smID"))
	if !ok {
		return
	}
	existing, err := dbstore.GetStageMulti(h.DB, smID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "stage multi not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing.EventID != eventID {
		writeError(w, http.StatusNotFound, "stage multi not found")
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, existing.EventID)
	if !ok {
		return
	}
	var payload domain.StageMulti
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if payload.Returns < 0 {
		writeError(w, http.StatusBadRequest, "returns must be 0 or more")
		return
	}
	if !h.validItemRef(w, inventoryID, "inventory_item_id", payload.InventoryItemID) {
		return
	}
	// A multi with no returns leaves the output side, so lowering the count
	// under a patched return would strand that cable with no node to draw it
	// on. Refuse rather than delete it: the planner unpatches it first.
	if payload.Returns < existing.Returns {
		highest, err := dbstore.StageMultiHighestPatchedReturn(h.DB, smID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if highest >= payload.Returns {
			writeError(w, http.StatusConflict, fmt.Sprintf("Ret %d on %s is patched. Unpatch it before lowering the returns to %d.", highest+1, existing.Name, payload.Returns))
			return
		}
	}
	updated, err := dbstore.UpdateStageMulti(h.DB, smID, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h AudioPatchHandler) deleteStageMulti(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	smID, ok := parseID(w, chi.URLParam(r, "smID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("stage_multis", eventID, smID) {
		writeError(w, http.StatusNotFound, "stage multi not found")
		return
	}
	if err := dbstore.DeleteStageMulti(h.DB, smID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h AudioPatchHandler) createInputChannel(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	var payload domain.InputChannel
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.EventID = eventID
	defaultInputChannelWidthFields(&payload)
	placing.Lock()
	defer placing.Unlock()
	if !h.validStereoEnums(w, payload) || !h.placeChannel(w, eventID, &payload, nil, nil) {
		return
	}
	created, err := dbstore.CreateInputChannel(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h AudioPatchHandler) updateInputChannel(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	channelID, ok := parseID(w, chi.URLParam(r, "channelID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("input_channels", eventID, channelID) {
		writeError(w, http.StatusNotFound, "input channel not found")
		return
	}
	var body struct {
		domain.InputChannel
		// The rows that make room for this one, saved with it (Slice 50).
		Moves []domain.StripMove `json:"moves"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload := body.InputChannel
	defaultInputChannelWidthFields(&payload)
	if !h.validStereoEnums(w, payload) {
		return
	}
	placing.Lock()
	defer placing.Unlock()
	existing, err := dbstore.GetInputChannel(h.DB, channelID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !h.placeChannel(w, eventID, &payload, &existing, body.Moves) {
		return
	}
	updated, err := dbstore.UpdateInputChannel(h.DB, channelID, payload, body.Moves...)
	if err != nil {
		writeUpdateError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h AudioPatchHandler) deleteInputChannel(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	channelID, ok := parseID(w, chi.URLParam(r, "channelID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("input_channels", eventID, channelID) {
		writeError(w, http.StatusNotFound, "input channel not found")
		return
	}
	if err := dbstore.DeleteInputChannel(h.DB, channelID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// validInputSource writes a 400/500 response and returns false unless the
// source's kind-conditional fields are consistent (data-model.md): "mic"
// allows mic_item_id, stand_item_id, and phantom_power, all optional — a mic
// source may exist unassigned until the user picks an item; "line" forbids
// all three. connector_type and width are required/validated regardless of
// kind.
func (h AudioPatchHandler) validInputSource(w http.ResponseWriter, inventoryID int64, source domain.InputSource) bool {
	if !slices.Contains(domain.ValidInputSourceKinds, source.Kind) {
		writeError(w, http.StatusBadRequest, "kind must be one of: mic, line")
		return false
	}
	if source.Kind != "mic" && (source.MicItemID != nil || source.StandItemID != nil || source.PhantomPower) {
		writeError(w, http.StatusBadRequest, "mic_item_id, stand_item_id, and phantom_power must be unset when kind is line")
		return false
	}
	if strings.TrimSpace(source.ConnectorType) == "" {
		writeError(w, http.StatusBadRequest, "connector_type is required")
		return false
	}
	if !h.validWidth(w, source.Width) {
		return false
	}
	if !h.validItemRef(w, inventoryID, "mic_item_id", source.MicItemID) {
		return false
	}
	return h.validItemRef(w, inventoryID, "stand_item_id", source.StandItemID)
}

func (h AudioPatchHandler) createInputSource(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, eventID)
	if !ok {
		return
	}
	var payload domain.InputSource
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.EventID = eventID
	if payload.Width == "" {
		payload.Width = "mono"
	}
	if !h.validInputSource(w, inventoryID, payload) {
		return
	}
	created, err := dbstore.CreateInputSource(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h AudioPatchHandler) updateInputSource(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	sourceID, ok := parseID(w, chi.URLParam(r, "sourceID"))
	if !ok {
		return
	}
	existing, err := dbstore.GetInputSource(h.DB, sourceID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "input source not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing.EventID != eventID {
		writeError(w, http.StatusNotFound, "input source not found")
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, existing.EventID)
	if !ok {
		return
	}
	var payload domain.InputSource
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if payload.Width == "" {
		payload.Width = "mono"
	}
	if !h.validInputSource(w, inventoryID, payload) {
		return
	}
	updated, err := dbstore.UpdateInputSource(h.DB, sourceID, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// moveInputSource puts a source before the one named in before_id, or last
// without one. Naming the neighbour rather than sending the whole order keeps a
// stale screen from undoing another planner's move.
func (h AudioPatchHandler) moveInputSource(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	sourceID, ok := parseID(w, chi.URLParam(r, "sourceID"))
	if !ok {
		return
	}
	var payload struct {
		BeforeID *int64 `json:"before_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if payload.BeforeID != nil && *payload.BeforeID == sourceID {
		writeError(w, http.StatusBadRequest, "a source cannot be placed before itself")
		return
	}
	placing.Lock()
	defer placing.Unlock()
	if !h.itemBelongsToEvent("input_sources", eventID, sourceID) {
		writeError(w, http.StatusNotFound, "input source not found")
		return
	}
	err := dbstore.MoveInputSource(h.DB, eventID, sourceID, payload.BeforeID)
	if errors.Is(err, dbstore.ErrSourceGone) {
		writeError(w, http.StatusConflict, "The list of sources changed. Nothing was moved.")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h AudioPatchHandler) deleteInputSource(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	sourceID, ok := parseID(w, chi.URLParam(r, "sourceID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("input_sources", eventID, sourceID) {
		writeError(w, http.StatusNotFound, "input source not found")
		return
	}
	if err := dbstore.DeleteInputSource(h.DB, sourceID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// validInputDeviceItemRefs writes a 400 and returns false unless exactly
// one of InventoryItemID/OwnedItemID is set and it resolves to a real row
// (mirrors validOutputDeviceItemRefs).
func (h AudioPatchHandler) validInputDeviceItemRefs(w http.ResponseWriter, inventoryID int64, device domain.InputDevice) bool {
	set := 0
	if device.InventoryItemID != nil {
		set++
	}
	if device.OwnedItemID != nil {
		set++
	}
	if set != 1 {
		writeError(w, http.StatusBadRequest, "exactly one of inventory_item_id or owned_item_id must be set")
		return false
	}
	if !h.validItemRef(w, inventoryID, "inventory_item_id", device.InventoryItemID) {
		return false
	}
	return h.validOwnedItemRef(w, device.OwnedItemID)
}

// validInputDevicePorts mirrors validOutputDevicePorts. Links arrived on
// the input graph with device-jacks (a DI's thru).
func (h AudioPatchHandler) validInputDevicePorts(w http.ResponseWriter, device domain.InputDevice) bool {
	if device.InputPortCount < 0 || device.OutputPortCount < 0 || device.LinkPortCount < 0 {
		writeError(w, http.StatusBadRequest, "input_port_count, output_port_count, and link_port_count must be >= 0")
		return false
	}
	if device.InputPortCount == 0 && device.OutputPortCount == 0 {
		writeError(w, http.StatusBadRequest, "a device must have at least one input or output port")
		return false
	}
	if (device.InputPortCount > 0) != (strings.TrimSpace(device.InputConnectorType) != "") {
		writeError(w, http.StatusBadRequest, "input_connector_type must be set exactly when input_port_count > 0")
		return false
	}
	if (device.OutputPortCount > 0) != (strings.TrimSpace(device.OutputConnectorType) != "") {
		writeError(w, http.StatusBadRequest, "output_connector_type must be set exactly when output_port_count > 0")
		return false
	}
	if (device.LinkPortCount > 0) != (strings.TrimSpace(device.LinkConnectorType) != "") {
		writeError(w, http.StatusBadRequest, "link_connector_type must be set exactly when link_port_count > 0")
		return false
	}
	return true
}

func (h AudioPatchHandler) createInputDevice(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, eventID)
	if !ok {
		return
	}
	var payload domain.InputDevice
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.EventID = eventID
	payload.Name = strings.TrimSpace(payload.Name)
	if payload.Name == "" {
		writeError(w, http.StatusBadRequest, "name must not be empty")
		return
	}
	if msg := profileError(payload.Profile, domain.ProfileKindDevice); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	applyInputDeviceCounts(&payload)
	if !h.validInputDeviceItemRefs(w, inventoryID, payload) || !h.validInputDevicePorts(w, payload) {
		return
	}
	created, err := dbstore.CreateInputDevice(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h AudioPatchHandler) updateInputDevice(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	deviceID, ok := parseID(w, chi.URLParam(r, "deviceID"))
	if !ok {
		return
	}
	existing, err := dbstore.GetInputDevice(h.DB, deviceID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "input device not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing.EventID != eventID {
		writeError(w, http.StatusNotFound, "input device not found")
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, existing.EventID)
	if !ok {
		return
	}
	var payload domain.InputDevice
	hasProfile, err := decodeWithProfileKey(r, &payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.Name = strings.TrimSpace(payload.Name)
	if payload.Name == "" {
		writeError(w, http.StatusBadRequest, "name must not be empty")
		return
	}
	if !hasProfile && payload.InputPortCount == existing.InputPortCount && payload.OutputPortCount == existing.OutputPortCount && payload.LinkPortCount == existing.LinkPortCount {
		payload.Profile = existing.Profile
	}
	if msg := profileError(payload.Profile, domain.ProfileKindDevice); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	applyInputDeviceCounts(&payload)
	if !h.validInputDeviceItemRefs(w, inventoryID, payload) || !h.validInputDevicePorts(w, payload) {
		return
	}
	cables, err := dbstore.ListInputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	after := payload.Profile
	if after == nil {
		synth := domain.SynthesizeProfile(domain.ProfileKindDevice, payload.InputPortCount, payload.InputConnectorType, payload.OutputPortCount, payload.OutputConnectorType, payload.LinkPortCount, payload.LinkConnectorType)
		after = &synth
	}
	stranded := strandedGroups(cables, func(c domain.InputCable) []cableEnd {
		var ends []cableEnd
		if c.FromKind == "device" && c.FromID == deviceID {
			ends = append(ends, cableEnd{domain.SideOut, c.FromPort})
		}
		if c.FromKind == "device_link" && c.FromID == deviceID {
			ends = append(ends, cableEnd{domain.SideLink, c.FromPort})
		}
		if c.ToKind == "device" && c.ToID == deviceID {
			ends = append(ends, cableEnd{domain.SideIn, c.ToPort})
		}
		return ends
	}, inputCableID, inputCablePair, existing.Profile, after)
	if len(stranded) > 0 && !confirmed(r) {
		writeStranded(w, stranded)
		return
	}
	// The update first: if it fails, no confirmed cable has been removed yet.
	updated, err := dbstore.UpdateInputDevice(h.DB, deviceID, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	for _, c := range stranded {
		if err := dbstore.DeleteInputCable(h.DB, c.ID); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h AudioPatchHandler) deleteInputDevice(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	deviceID, ok := parseID(w, chi.URLParam(r, "deviceID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("input_devices", eventID, deviceID) {
		writeError(w, http.StatusNotFound, "input device not found")
		return
	}
	if err := dbstore.DeleteInputDevice(h.DB, deviceID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// createInputCable, updateInputCable, and deleteInputCable implement the
// input_cables CRUD surface (contracts/input-graph-api.md).
func (h AudioPatchHandler) createInputCable(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok || !h.requireEvent(w, eventID) {
		return
	}
	var payload domain.InputCable
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	// A plain cable is never part of a group: a sent id, pair_id or shape
	// would let it share a stage multi port it may not (stage-multi-stereo-lines).
	payload.EventID, payload.ID, payload.PairID, payload.Shape = eventID, 0, nil, ""
	if !h.validInputCable(w, eventID, payload) {
		return
	}
	created, err := dbstore.CreateInputCable(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// updateInputCable only ever changes cable_item_id — moving a cable to
// different ports is delete + create (contracts/input-graph-api.md), so
// port/endpoint validation does not apply here.
func (h AudioPatchHandler) updateInputCable(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	cableID, ok := parseID(w, chi.URLParam(r, "cableID"))
	if !ok {
		return
	}
	existing, err := dbstore.GetInputCable(h.DB, cableID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "input cable not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing.EventID != eventID {
		writeError(w, http.StatusNotFound, "input cable not found")
		return
	}
	var payload struct {
		CableItemID *int64 `json:"cable_item_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if isCablelessInputEdge(existing.FromKind, existing.ToKind) && payload.CableItemID != nil {
		writeError(w, http.StatusBadRequest, "cable_item_id must be null for a stage multi's output side or a stagebox's console-side hop into a channel (research.md R5)")
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, existing.EventID)
	if !ok {
		return
	}
	if !h.validItemRef(w, inventoryID, "cable_item_id", payload.CableItemID) {
		return
	}
	updated, err := dbstore.UpdateInputCable(h.DB, cableID, payload.CableItemID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h AudioPatchHandler) deleteInputCable(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	cableID, ok := parseID(w, chi.URLParam(r, "cableID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("input_cables", eventID, cableID) {
		writeError(w, http.StatusNotFound, "input cable not found")
		return
	}
	if err := dbstore.DeleteInputCable(h.DB, cableID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// isCablelessInputEdge reports whether an input_cables edge is never a
// separately rentable physical cable (research.md R5, revised): a Stage
// Multi's own body IS the cable for its entire run, so anything leaving
// its output side is always built-in regardless of destination. A
// Stagebox has no such integrated run — only its console-side hop into a
// Channel is a logical slot assignment rather than a physical cable.
func isCablelessInputEdge(fromKind, toKind string) bool {
	if fromKind == "stage_multi" {
		return true
	}
	// A console's local jack behaves exactly as a stagebox does here: the cable
	// into the jack is real and billable, the hop from that jack to a channel is
	// the desk's own routing (Slice 23, research.md R3).
	if (fromKind == "console_local" || fromKind == "console_aux") && toKind == "channel" {
		return true
	}
	return fromKind == "stagebox" && toKind == "channel"
}

// validInputCable writes a 400/409/500 response and returns false unless
// the cable's endpoints, ports, and cable pick are all valid
// (data-model.md's InputCable validation rules, research.md R2/R5).
// validInputCable checks a plain cable: the shared checks, then the rule
// that a plain cable never touches a stereo jack or a stereo channel.
func (h AudioPatchHandler) validInputCable(w http.ResponseWriter, eventID int64, cable domain.InputCable) bool {
	if !h.checkInputCable(w, eventID, cable, nil) {
		return false
	}
	from, err := h.inputEnd(cable.FromKind, cable.FromID, cable.FromPort, true)
	if err != nil {
		return refuseStereoSingle(w, cableEndInfo{}, cableEndInfo{}, err)
	}
	to, err := h.inputEnd(cable.ToKind, cable.ToID, cable.ToPort, false)
	if err != nil {
		return refuseStereoSingle(w, from, to, err)
	}
	existing, err := dbstore.ListInputCables(h.DB, eventID)
	if err == nil {
		ends := [][]cableEndInfo{{from}, {to}}
		err = h.multiLineEnds(domain.GraphInput, []dbstore.Cable{dbstore.Cable(cable)}, asCables(existing), ends[0], ends[1])
		from, to = ends[0][0], ends[1][0]
	}
	return refuseStereoSingle(w, from, to, err)
}

// checkInputCable is every check a cable row takes, alone or as a leg of a
// stereo cable or Y: kinds, port bounds, the cableless rule, the item, and
// one cable per port, counting the group's earlier legs as taken.
func (h AudioPatchHandler) checkInputCable(w http.ResponseWriter, eventID int64, cable domain.InputCable, pending []domain.InputCable) bool {
	existing, err := dbstore.ListInputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	return h.checkInputCableAmong(w, eventID, cable, append(existing, pending...))
}

// checkInputCableAmong is checkInputCable against a given set of other cables, so a batch can
// be checked as the patch it leaves behind.
func (h AudioPatchHandler) checkInputCableAmong(w http.ResponseWriter, eventID int64, cable domain.InputCable, others []domain.InputCable) bool {
	if !slices.Contains(domain.ValidInputCableFromKinds, cable.FromKind) {
		writeError(w, http.StatusBadRequest, "from_kind must be one of: source, stagebox, stage_multi, device, device_link, console_local, console_aux")
		return false
	}
	if !slices.Contains(domain.ValidInputCableToKinds, cable.ToKind) {
		writeError(w, http.StatusBadRequest, "to_kind must be one of: stagebox, stage_multi, device, channel, console_local, console_aux")
		return false
	}
	if msg := inputJoinRefusal(cable.FromKind, cable.ToKind); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return false
	}
	fromCount, ok := h.inputNodeOutputPortCount(w, eventID, cable.FromKind, cable.FromID)
	if !ok {
		return false
	}
	if cable.FromPort < 0 || cable.FromPort >= fromCount {
		writeError(w, http.StatusBadRequest, "from_port is out of bounds for the resolved node")
		return false
	}
	toCount, ok := h.inputNodeInputPortCount(w, eventID, cable.ToKind, cable.ToID)
	if !ok {
		return false
	}
	if cable.ToPort < 0 || cable.ToPort >= toCount {
		writeError(w, http.StatusBadRequest, "to_port is out of bounds for the resolved node")
		return false
	}
	if isCablelessInputEdge(cable.FromKind, cable.ToKind) && cable.CableItemID != nil {
		writeError(w, http.StatusBadRequest, "cable_item_id must be null for a stage multi's output side or a stagebox's console-side hop into a channel (research.md R5)")
		return false
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, eventID)
	if !ok {
		return false
	}
	if !h.validItemRef(w, inventoryID, "cable_item_id", cable.CableItemID) {
		return false
	}
	for _, existing := range others {
		// A Source's port is a physical origin that may feed more than one
		// destination at once (double-patching, FR-006), and a desk may route
		// one jack to several channels (matrix-view). Both are exempt from the
		// one-cable-per-port rule every other from_kind still has (mirrors the
		// output graph's mixer-port exemption).
		// A stage multi line takes one cable a side, the two legs of a stereo
		// cable (or of a Y at its stereo end) counting as one.
		if cable.FromKind != "source" && cable.ToKind != "channel" && existing.FromKind == cable.FromKind && existing.FromID == cable.FromID && existing.FromPort == cable.FromPort &&
			!sharesMultiPort(dbstore.Cable(cable), dbstore.Cable(existing), true) {
			writeError(w, http.StatusConflict, "from port is already in use by another cable")
			return false
		}
		if existing.ToKind == cable.ToKind && existing.ToID == cable.ToID && existing.ToPort == cable.ToPort &&
			!sharesMultiPort(dbstore.Cable(cable), dbstore.Cable(existing), false) {
			writeError(w, http.StatusConflict, "to port is already in use by another cable")
			return false
		}
	}
	return true
}

// inputNodeOutputPortCount resolves from_kind/from_id to that node's live
// output-side port count (research.md R2/R7 — no DB FK/CHECK can enforce
// a polymorphic port index).
func (h AudioPatchHandler) inputNodeOutputPortCount(w http.ResponseWriter, eventID int64, kind string, id int64) (int, bool) {
	switch kind {
	case "source":
		if !h.itemBelongsToEvent("input_sources", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a source of another event")
			return 0, false
		}
		width, err := dbstore.InputSourceWidth(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return dbstore.InputSourcePortCount(width), true
	case "stagebox":
		if !h.itemBelongsToEvent("stageboxes", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a stagebox of another event")
			return 0, false
		}
		count, err := dbstore.StageboxInputPortCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "stage_multi":
		if !h.itemBelongsToEvent("stage_multis", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a stage multi of another event")
			return 0, false
		}
		count, err := dbstore.StageMultiChannelCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "device":
		if !h.itemBelongsToEvent("input_devices", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a device of another event")
			return 0, false
		}
		_, outputCount, err := dbstore.InputDevicePortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return outputCount, true
	case "device_link":
		if !h.itemBelongsToEvent("input_devices", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a device of another event")
			return 0, false
		}
		count, err := dbstore.InputDeviceLinkPortCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "console_local":
		// On the input graph a local jack's *output* side is the hop into a
		// channel, so its size is the desk's local input count — the jacks
		// themselves, counted once, not a separate output side.
		if !h.itemBelongsToEvent("event_consoles", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a console of another event")
			return 0, false
		}
		inputs, _, err := dbstore.ConsoleLocalPortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return inputs, true
	case "console_aux":
		// An aux socket is sized by the desk's model alone, one port per
		// socket on both sides, as a local jack is (D9).
		if !h.itemBelongsToEvent("event_consoles", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a console of another event")
			return 0, false
		}
		count, err := dbstore.ConsoleAuxSocketCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	}
	writeError(w, http.StatusBadRequest, "unknown from_kind")
	return 0, false
}

// inputNodeInputPortCount is inputNodeOutputPortCount's counterpart for
// to_kind/to_id, resolving against whichever node's live input-side port
// count. A Channel contributes 1 port (mono) or 2 independent ports
// (stereo), mirroring the Output graph's Mixer.
func (h AudioPatchHandler) inputNodeInputPortCount(w http.ResponseWriter, eventID int64, kind string, id int64) (int, bool) {
	switch kind {
	case "channel":
		if !h.itemBelongsToEvent("input_channels", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a channel of another event")
			return 0, false
		}
		width, err := dbstore.InputChannelWidth(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return dbstore.InputSourcePortCount(width), true
	case "stage_multi":
		if !h.itemBelongsToEvent("stage_multis", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a stage multi of another event")
			return 0, false
		}
		count, err := dbstore.StageMultiChannelCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "stagebox":
		if !h.itemBelongsToEvent("stageboxes", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a stagebox of another event")
			return 0, false
		}
		count, err := dbstore.StageboxInputPortCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "device":
		if !h.itemBelongsToEvent("input_devices", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a device of another event")
			return 0, false
		}
		inputCount, _, err := dbstore.InputDevicePortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return inputCount, true
	case "console_local":
		if !h.itemBelongsToEvent("event_consoles", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a console of another event")
			return 0, false
		}
		inputs, _, err := dbstore.ConsoleLocalPortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return inputs, true
	case "console_aux":
		if !h.itemBelongsToEvent("event_consoles", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a console of another event")
			return 0, false
		}
		count, err := dbstore.ConsoleAuxSocketCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	}
	writeError(w, http.StatusBadRequest, "unknown to_kind")
	return 0, false
}

func (h AudioPatchHandler) createOutput(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	var payload domain.AudioPatchOutput
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.EventID = eventID
	if payload.Width == "" {
		payload.Width = "mono"
	}
	if !h.validWidth(w, payload.Width) {
		return
	}
	desk, ok := h.resolveRowDesk(w, eventID, payload.ConsoleID, "output")
	if !ok {
		return
	}
	payload.ConsoleID = &desk.ID
	placing.Lock()
	defer placing.Unlock()
	created, err := dbstore.CreateAudioPatchOutput(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h AudioPatchHandler) updateOutput(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	outputID, ok := parseID(w, chi.URLParam(r, "outputID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("audio_patch_outputs", eventID, outputID) {
		writeError(w, http.StatusNotFound, "output not found")
		return
	}
	var body struct {
		domain.AudioPatchOutput
		Moves []domain.StripMove `json:"moves"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload := body.AudioPatchOutput
	if payload.Width == "" {
		payload.Width = "mono"
	}
	if !h.validWidth(w, payload.Width) {
		return
	}
	desk, ok := h.resolveRowDesk(w, eventID, payload.ConsoleID, "output")
	if !ok {
		return
	}
	payload.ConsoleID = &desk.ID
	placing.Lock()
	defer placing.Unlock()
	existing, err := dbstore.GetAudioPatchOutput(h.DB, outputID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !h.placeOutput(w, desk.ID, payload, existing, body.Moves) {
		return
	}
	updated, err := dbstore.UpdateAudioPatchOutput(h.DB, outputID, payload, body.Moves...)
	if err != nil {
		writeUpdateError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// validOwnedItemRef writes a 400/500 response and returns false when a
// non-nil owned-gear reference does not resolve to a catalog row. Owned
// items are a global catalog (Slice 3), not event-scoped, same as
// inventory items.
func (h AudioPatchHandler) validOwnedItemRef(w http.ResponseWriter, itemID *int64) bool {
	if itemID == nil {
		return true
	}
	if _, err := dbstore.GetOwnedItem(h.DB, *itemID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusBadRequest, "owned_item_id references an unknown owned item")
			return false
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	return true
}

func (h AudioPatchHandler) createOutputDevice(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, eventID)
	if !ok {
		return
	}
	var payload domain.OutputDevice
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.EventID = eventID
	payload.Name = strings.TrimSpace(payload.Name)
	if payload.Name == "" {
		writeError(w, http.StatusBadRequest, "name must not be empty")
		return
	}
	if msg := profileError(payload.Profile, domain.ProfileKindDevice); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	applyOutputDeviceCounts(&payload)
	if !h.validOutputDeviceItemRefs(w, inventoryID, payload) || !h.validOutputDevicePorts(w, payload) {
		return
	}
	created, err := dbstore.CreateOutputDevice(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (h AudioPatchHandler) updateOutputDevice(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	deviceID, ok := parseID(w, chi.URLParam(r, "deviceID"))
	if !ok {
		return
	}
	existing, err := dbstore.GetOutputDevice(h.DB, deviceID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "output device not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing.EventID != eventID {
		writeError(w, http.StatusNotFound, "output device not found")
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, existing.EventID)
	if !ok {
		return
	}
	var payload domain.OutputDevice
	hasProfile, err := decodeWithProfileKey(r, &payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	payload.Name = strings.TrimSpace(payload.Name)
	if payload.Name == "" {
		writeError(w, http.StatusBadRequest, "name must not be empty")
		return
	}
	if !hasProfile && payload.InputPortCount == existing.InputPortCount && payload.OutputPortCount == existing.OutputPortCount && payload.LinkPortCount == existing.LinkPortCount {
		payload.Profile = existing.Profile
	}
	if msg := profileError(payload.Profile, domain.ProfileKindDevice); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	applyOutputDeviceCounts(&payload)
	if !h.validOutputDeviceItemRefs(w, inventoryID, payload) || !h.validOutputDevicePorts(w, payload) {
		return
	}
	cables, err := dbstore.ListOutputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	after := payload.Profile
	if after == nil {
		synth := domain.SynthesizeProfile(domain.ProfileKindDevice, payload.InputPortCount, payload.InputConnectorType, payload.OutputPortCount, payload.OutputConnectorType, payload.LinkPortCount, payload.LinkConnectorType)
		after = &synth
	}
	stranded := strandedGroups(cables, func(c domain.OutputCable) []cableEnd {
		var ends []cableEnd
		if c.FromKind == "device" && c.FromID == deviceID {
			ends = append(ends, cableEnd{domain.SideOut, c.FromPort})
		}
		if c.FromKind == "device_link" && c.FromID == deviceID {
			ends = append(ends, cableEnd{domain.SideLink, c.FromPort})
		}
		if c.ToKind == "device" && c.ToID == deviceID {
			ends = append(ends, cableEnd{domain.SideIn, c.ToPort})
		}
		return ends
	}, outputCableID, outputCablePair, existing.Profile, after)
	if len(stranded) > 0 && !confirmed(r) {
		writeStranded(w, stranded)
		return
	}
	// The update first: if it fails, no confirmed cable has been removed yet.
	updated, err := dbstore.UpdateOutputDevice(h.DB, deviceID, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	for _, c := range stranded {
		if err := dbstore.DeleteOutputCable(h.DB, c.ID); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h AudioPatchHandler) deleteOutputDevice(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	deviceID, ok := parseID(w, chi.URLParam(r, "deviceID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("output_devices", eventID, deviceID) {
		writeError(w, http.StatusNotFound, "output device not found")
		return
	}
	if err := dbstore.DeleteOutputDevice(h.DB, deviceID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// validOutputDeviceItemRefs writes a 400 and returns false unless exactly
// one of InventoryItemID/OwnedItemID is set and it resolves to a real row.
func (h AudioPatchHandler) validOutputDeviceItemRefs(w http.ResponseWriter, inventoryID int64, device domain.OutputDevice) bool {
	set := 0
	if device.InventoryItemID != nil {
		set++
	}
	if device.OwnedItemID != nil {
		set++
	}
	if set != 1 {
		writeError(w, http.StatusBadRequest, "exactly one of inventory_item_id or owned_item_id must be set")
		return false
	}
	if !h.validItemRef(w, inventoryID, "inventory_item_id", device.InventoryItemID) {
		return false
	}
	return h.validOwnedItemRef(w, device.OwnedItemID)
}

// validOutputDevicePorts writes a 400 response and returns false when a
// device's port-count/connector-type fields are inconsistent
// (data-model.md: a side's connector type is required exactly when that
// side's port count is > 0, and at least one side must be > 0). An update
// that would strand cables is handled by strandedOutputDeviceCables.
func (h AudioPatchHandler) validOutputDevicePorts(w http.ResponseWriter, device domain.OutputDevice) bool {
	if device.InputPortCount < 0 || device.OutputPortCount < 0 || device.LinkPortCount < 0 {
		writeError(w, http.StatusBadRequest, "input_port_count, output_port_count, and link_port_count must be >= 0")
		return false
	}
	if device.InputPortCount == 0 && device.OutputPortCount == 0 {
		writeError(w, http.StatusBadRequest, "a device must have at least one input or output port")
		return false
	}
	if (device.InputPortCount > 0) != (strings.TrimSpace(device.InputConnectorType) != "") {
		writeError(w, http.StatusBadRequest, "input_connector_type must be set exactly when input_port_count > 0")
		return false
	}
	if (device.OutputPortCount > 0) != (strings.TrimSpace(device.OutputConnectorType) != "") {
		writeError(w, http.StatusBadRequest, "output_connector_type must be set exactly when output_port_count > 0")
		return false
	}
	if (device.LinkPortCount > 0) != (strings.TrimSpace(device.LinkConnectorType) != "") {
		writeError(w, http.StatusBadRequest, "link_connector_type must be set exactly when link_port_count > 0")
		return false
	}
	return true
}

// createOutputCable, updateOutputCable, and deleteOutputCable implement
// the output_cables CRUD surface (contracts/output-graph-api.md).
func (h AudioPatchHandler) createOutputCable(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok || !h.requireEvent(w, eventID) {
		return
	}
	var payload domain.OutputCable
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	// A plain cable is never part of a group: a sent id, pair_id or shape
	// would let it share a stage multi port it may not (stage-multi-stereo-lines).
	payload.EventID, payload.ID, payload.PairID, payload.Shape = eventID, 0, nil, ""
	if !h.validOutputCable(w, eventID, payload) {
		return
	}
	created, err := dbstore.CreateOutputCable(h.DB, payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// updateOutputCable only ever changes cable_item_id — moving a cable to
// different ports is delete + create (contracts/output-graph-api.md), so
// port/endpoint validation does not apply here.
func (h AudioPatchHandler) updateOutputCable(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	cableID, ok := parseID(w, chi.URLParam(r, "cableID"))
	if !ok {
		return
	}
	existing, err := dbstore.GetOutputCable(h.DB, cableID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "output cable not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if existing.EventID != eventID {
		writeError(w, http.StatusNotFound, "output cable not found")
		return
	}
	var payload struct {
		CableItemID *int64 `json:"cable_item_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	if isCablelessToKind(existing.ToKind) && payload.CableItemID != nil {
		writeError(w, http.StatusBadRequest, "cable_item_id must be null for a cable into a stage multi or stagebox (FR-013)")
		return
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, existing.EventID)
	if !ok {
		return
	}
	if !h.validItemRef(w, inventoryID, "cable_item_id", payload.CableItemID) {
		return
	}
	updated, err := dbstore.UpdateOutputCable(h.DB, cableID, payload.CableItemID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (h AudioPatchHandler) deleteOutputCable(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	cableID, ok := parseID(w, chi.URLParam(r, "cableID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("output_cables", eventID, cableID) {
		writeError(w, http.StatusNotFound, "output cable not found")
		return
	}
	if err := dbstore.DeleteOutputCable(h.DB, cableID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// validOutputCable writes a 400/409/500 response and returns false unless
// the cable's endpoints, ports, and cable pick are all valid
// (data-model.md's OutputCable validation rules, research.md R2/R7).
// validOutputCable checks a plain cable: the shared checks, then the rule
// that a plain cable never touches a stereo jack or a stereo channel.
func (h AudioPatchHandler) validOutputCable(w http.ResponseWriter, eventID int64, cable domain.OutputCable) bool {
	if !h.checkOutputCable(w, eventID, cable, nil) {
		return false
	}
	from, err := h.outputEnd(cable.FromKind, cable.FromID, cable.FromPort, true)
	if err != nil {
		return refuseStereoSingle(w, cableEndInfo{}, cableEndInfo{}, err)
	}
	to, err := h.outputEnd(cable.ToKind, cable.ToID, cable.ToPort, false)
	if err != nil {
		return refuseStereoSingle(w, from, to, err)
	}
	existing, err := dbstore.ListOutputCables(h.DB, eventID)
	if err == nil {
		ends := [][]cableEndInfo{{from}, {to}}
		err = h.multiLineEnds(domain.GraphOutput, []dbstore.Cable{cable}, existing, ends[0], ends[1])
		from, to = ends[0][0], ends[1][0]
	}
	return refuseStereoSingle(w, from, to, err)
}

// checkOutputCable is every check a cable row takes, alone or as a leg of a
// stereo cable or Y: kinds, port bounds, the cableless rule, the item, and
// one cable per port, counting the group's earlier legs as taken.
func (h AudioPatchHandler) checkOutputCable(w http.ResponseWriter, eventID int64, cable domain.OutputCable, pending []domain.OutputCable) bool {
	existing, err := dbstore.ListOutputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	return h.checkOutputCableAmong(w, eventID, cable, append(existing, pending...))
}

// checkOutputCableAmong is checkOutputCable against a given set of other cables, so a batch can
// be checked as the patch it leaves behind.
func (h AudioPatchHandler) checkOutputCableAmong(w http.ResponseWriter, eventID int64, cable domain.OutputCable, others []domain.OutputCable) bool {
	if !slices.Contains(domain.ValidPortFromKinds, cable.FromKind) {
		writeError(w, http.StatusBadRequest, "from_kind must be one of: mixer, stagebox, stage_multi, device, device_link, console_local")
		return false
	}
	if !slices.Contains(domain.ValidPortToKinds, cable.ToKind) {
		writeError(w, http.StatusBadRequest, "to_kind must be one of: stagebox, stage_multi, device, console_local")
		return false
	}
	if msg := outputJoinRefusal(cable.FromKind, cable.ToKind); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return false
	}
	fromCount, ok := h.nodeOutputPortCount(w, eventID, cable.FromKind, cable.FromID)
	if !ok {
		return false
	}
	if cable.FromPort < 0 || cable.FromPort >= fromCount {
		writeError(w, http.StatusBadRequest, "from_port is out of bounds for the resolved node")
		return false
	}
	toCount, ok := h.nodeInputPortCount(w, eventID, cable.ToKind, cable.ToID)
	if !ok {
		return false
	}
	if cable.ToPort < 0 || cable.ToPort >= toCount {
		writeError(w, http.StatusBadRequest, "to_port is out of bounds for the resolved node")
		return false
	}
	if isCablelessToKind(cable.ToKind) && cable.CableItemID != nil {
		writeError(w, http.StatusBadRequest, "cable_item_id must be null for a cable into a stage multi, stagebox or console local jack (FR-013)")
		return false
	}
	inventoryID, ok := inventoryIDForEvent(h.DB, w, eventID)
	if !ok {
		return false
	}
	if !h.validItemRef(w, inventoryID, "cable_item_id", cable.CableItemID) {
		return false
	}
	for _, existing := range others {
		// A mixer port is a logical channel, not a physical jack — it can
		// fan out to more than one destination at once (its own local-out
		// AND one or more stagebox jacks), so it's exempt from the
		// one-cable-per-port rule every other from_kind still has
		// (research.md follow-up: real consoles route one channel to
		// several output jacks simultaneously).
		if cable.FromKind != "mixer" && existing.FromKind == cable.FromKind && existing.FromID == cable.FromID && existing.FromPort == cable.FromPort &&
			!sharesMultiPort(cable, existing, true) {
			writeError(w, http.StatusConflict, "from port is already in use by another cable")
			return false
		}
		if existing.ToKind == cable.ToKind && existing.ToID == cable.ToID && existing.ToPort == cable.ToPort &&
			!sharesMultiPort(cable, existing, false) {
			writeError(w, http.StatusConflict, "to port is already in use by another cable")
			return false
		}
	}
	return true
}

// isCablelessToKind reports whether a to_kind's input side is pure
// console/network routing rather than a real physical run — a stage
// multi's built-in wiring and a stagebox's mixer link are both never a
// separately rentable cable (FR-013).
func isCablelessToKind(toKind string) bool {
	// console_local joins the list for the same reason (Slice 23): routing an
	// output to one of the desk's own jacks is desk routing, not a cable. The
	// real cable is the one leaving that jack.
	return toKind == "stage_multi" || toKind == "stagebox" || toKind == "console_local"
}

// nodeOutputPortCount resolves from_kind/from_id to that node's live
// output-side port count, writing a 400/500 response and returning false
// when the reference is invalid (research.md R2/R7 — no DB FK/CHECK can
// enforce a polymorphic port index).
func (h AudioPatchHandler) nodeOutputPortCount(w http.ResponseWriter, eventID int64, kind string, id int64) (int, bool) {
	switch kind {
	case "mixer":
		if !h.itemBelongsToEvent("audio_patch_outputs", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references an output channel of another event")
			return 0, false
		}
		width, err := dbstore.MixerOutputWidth(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return dbstore.MixerPortCount(width), true
	case "stagebox":
		if !h.itemBelongsToEvent("stageboxes", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a stagebox of another event")
			return 0, false
		}
		count, err := dbstore.StageboxOutputPortCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "stage_multi":
		if !h.itemBelongsToEvent("stage_multis", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a stage multi of another event")
			return 0, false
		}
		count, err := dbstore.StageMultiReturnCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "device":
		if !h.itemBelongsToEvent("output_devices", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a device of another event")
			return 0, false
		}
		_, outputCount, err := dbstore.OutputDevicePortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return outputCount, true
	case "device_link":
		if !h.itemBelongsToEvent("output_devices", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a device of another event")
			return 0, false
		}
		count, err := dbstore.OutputDeviceLinkPortCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "console_local":
		if !h.itemBelongsToEvent("event_consoles", eventID, id) {
			writeError(w, http.StatusBadRequest, "from_id references a console of another event")
			return 0, false
		}
		_, outputs, err := dbstore.ConsoleLocalPortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return outputs, true
	}
	writeError(w, http.StatusBadRequest, "unknown from_kind")
	return 0, false
}

// nodeInputPortCount is nodeOutputPortCount's counterpart for to_kind/
// to_id, resolving against whichever node's live input-side port count.
func (h AudioPatchHandler) nodeInputPortCount(w http.ResponseWriter, eventID int64, kind string, id int64) (int, bool) {
	switch kind {
	case "stage_multi":
		if !h.itemBelongsToEvent("stage_multis", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a stage multi of another event")
			return 0, false
		}
		count, err := dbstore.StageMultiReturnCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "stagebox":
		if !h.itemBelongsToEvent("stageboxes", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a stagebox of another event")
			return 0, false
		}
		count, err := dbstore.StageboxOutputPortCount(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return count, true
	case "device":
		if !h.itemBelongsToEvent("output_devices", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a device of another event")
			return 0, false
		}
		inputCount, _, err := dbstore.OutputDevicePortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return inputCount, true
	case "console_local":
		if !h.itemBelongsToEvent("event_consoles", eventID, id) {
			writeError(w, http.StatusBadRequest, "to_id references a console of another event")
			return 0, false
		}
		_, outputs, err := dbstore.ConsoleLocalPortCounts(h.DB, id)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return 0, false
		}
		return outputs, true
	}
	writeError(w, http.StatusBadRequest, "unknown to_kind")
	return 0, false
}

// validItemRef writes a 400/500 response and returns false when a non-nil
// inventory item reference does not belong to inventoryID — either it
// doesn't exist at all, or it belongs to a different inventory
// (research.md R6).
func (h AudioPatchHandler) validItemRef(w http.ResponseWriter, inventoryID int64, field string, itemID *int64) bool {
	return validInventoryItemRef(h.DB, w, field, inventoryID, itemID)
}

func (h AudioPatchHandler) deleteOutput(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	outputID, ok := parseID(w, chi.URLParam(r, "outputID"))
	if !ok {
		return
	}
	if !h.itemBelongsToEvent("audio_patch_outputs", eventID, outputID) {
		writeError(w, http.StatusNotFound, "output not found")
		return
	}
	if err := dbstore.DeleteAudioPatchOutput(h.DB, outputID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
