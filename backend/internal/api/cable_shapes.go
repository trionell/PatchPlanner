package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// Stereo cables and Y cables (device-jacks). Ports stay one signal each; a
// stereo jack groups two of them, and a channel pair (a desk's stereo
// output, a stereo input channel) is two ports that are one channel. A
// plain cable joins mono to mono. A stereo cable joins a stereo jack to a
// stereo jack or a channel pair, L to L and R to R. A Y joins a stereo jack
// or a channel pair to two mono jacks, one leg at a time.

const (
	shapeStereo = "stereo"
	shapeY      = "y"

	endMono = "mono"
	endJack = "jack" // one side of a stereo jack
	endPair = "pair" // one side of a channel pair
)

// cableEndInfo is what one end of a cable lands on.
type cableEndInfo struct {
	class string // endMono, endJack or endPair
	role  string // "L" or "R" for a jack or a pair
	group string // identifies the jack or pair, so L and R can be matched
	label string // for refusal sentences: "Gtr phones In", "Click"
	line  bool   // a stage multi line, whose width is its cables'
	// refused is the stage multi line rule's own refusal, which outranks
	// the shape checks: the line cannot take this cable at all.
	refused string
}

func monoEnd(label string) cableEndInfo { return cableEndInfo{class: endMono, label: label} }

// profileEnd resolves a port on a box with a profile.
func profileEnd(name string, id int64, p *domain.ConnectorProfile, side string, port int) cableEndInfo {
	if p == nil {
		return monoEnd(name)
	}
	j, ok := p.JackForPort(side, port)
	if !ok {
		return monoEnd(name)
	}
	label := name + " " + j.Label()
	if j.Width != "stereo" {
		return monoEnd(label)
	}
	role := "L"
	if port == j.Ports[1] {
		role = "R"
	}
	return cableEndInfo{class: endJack, role: role, group: fmt.Sprintf("%d:%s:%d", id, side, j.Index), label: label}
}

func pairEnd(name, kind string, id int64, port int) cableEndInfo {
	role := "L"
	if port == 1 {
		role = "R"
	}
	return cableEndInfo{class: endPair, role: role, group: fmt.Sprintf("%s:%d", kind, id), label: name}
}

// outputEnd resolves one end of an output-graph cable. out is true for the
// from end.
func (h AudioPatchHandler) outputEnd(kind string, id int64, port int, out bool) (cableEndInfo, error) {
	switch kind {
	case "mixer":
		o, err := dbstore.GetAudioPatchOutput(h.DB, id)
		if err != nil {
			return cableEndInfo{}, err
		}
		name := o.OutputName
		if name == "" {
			name = "Out " + strconv.Itoa(o.OutputNumber)
		}
		if o.Width == "stereo" {
			return pairEnd(name, kind, id, port), nil
		}
		return monoEnd(name), nil
	case "stagebox":
		sb, err := dbstore.GetStagebox(h.DB, id)
		if err != nil {
			return cableEndInfo{}, err
		}
		if !out {
			// The in side is the desk's sends: one mono slot per port, even
			// where the jack it feeds is stereo.
			return monoEnd(fmt.Sprintf("%s ch %d", sb.Name, port+1)), nil
		}
		return profileEnd(sb.Name, id, sb.Profile, domain.SideOut, port), nil
	case "device", "device_link":
		d, err := dbstore.GetOutputDevice(h.DB, id)
		if err != nil {
			return cableEndInfo{}, err
		}
		side := domain.SideIn
		if kind == "device_link" {
			side = domain.SideLink
		} else if out {
			side = domain.SideOut
		}
		return profileEnd(d.Name, id, d.Profile, side, port), nil
	}
	return monoEnd(kind), nil
}

// inputEnd resolves one end of an input-graph cable.
func (h AudioPatchHandler) inputEnd(kind string, id int64, port int, out bool) (cableEndInfo, error) {
	switch kind {
	case "source":
		s, err := dbstore.GetInputSource(h.DB, id)
		if err != nil {
			return cableEndInfo{}, err
		}
		if s.Width == "stereo" && s.Jacks == 1 {
			role := "L"
			if port == 1 {
				role = "R"
			}
			return cableEndInfo{class: endJack, role: role, group: fmt.Sprintf("source:%d", id), label: s.Name}, nil
		}
		return monoEnd(s.Name), nil
	case "channel":
		c, err := dbstore.GetInputChannel(h.DB, id)
		if err != nil {
			return cableEndInfo{}, err
		}
		name := c.ChannelName
		if name == "" {
			name = "Ch " + strconv.Itoa(c.ChannelNumber)
		}
		if c.Width == "stereo" {
			return pairEnd(name, kind, id, port), nil
		}
		return monoEnd(name), nil
	case "stagebox":
		sb, err := dbstore.GetStagebox(h.DB, id)
		if err != nil {
			return cableEndInfo{}, err
		}
		if out {
			// The out side is the desk's channels: one mono slot per port.
			return monoEnd(fmt.Sprintf("%s ch %d", sb.Name, port+1)), nil
		}
		return profileEnd(sb.Name, id, sb.Profile, domain.SideIn, port), nil
	case "device", "device_link":
		d, err := dbstore.GetInputDevice(h.DB, id)
		if err != nil {
			return cableEndInfo{}, err
		}
		side := domain.SideIn
		if kind == "device_link" {
			side = domain.SideLink
		} else if out {
			side = domain.SideOut
		}
		return profileEnd(d.Name, id, d.Profile, side, port), nil
	}
	return monoEnd(kind), nil
}

// singleCableRefusal is the sentence that refuses a plain cable touching a
// stereo jack or a channel pair, or "" when the cable is mono to mono.
func singleCableRefusal(from, to cableEndInfo) string {
	switch {
	case from.refused != "":
		return from.refused
	case to.refused != "":
		return to.refused
	case from.class == endMono && to.class == endJack && to.line:
		return fmt.Sprintf("%s is mono and %s carries L+R. A line carrying L+R takes a stereo cable from a stereo jack.", from.label, to.label)
	case from.class == endJack && from.line && to.class == endMono:
		return fmt.Sprintf("%s carries L+R and %s is mono. Split it onto mono jacks with a Y cable, or run a stereo cable to a stereo jack.", from.label, to.label)
	case from.class == endMono && to.class == endJack:
		return fmt.Sprintf("%s is mono and %s is a stereo jack. A stereo jack takes a stereo cable from a stereo jack or a desk's stereo output; to feed it from mono, put a device between them.", from.label, to.label)
	case from.class == endJack && to.class == endMono:
		return fmt.Sprintf("%s is a stereo jack and %s is mono. A stereo jack takes a stereo cable; to split it onto mono jacks, use a Y cable or put a device between them.", from.label, to.label)
	case from.class != endMono || to.class != endMono:
		return "A stereo jack or a stereo channel is cabled as one stereo cable or as a Y cable, never one side alone."
	}
	return ""
}

// groupRefusal checks a stereo cable's or a Y's legs, already resolved to
// their ends. legs[0] is L and legs[1], when present, R. Returns "" when
// the shape fits.
func groupRefusal(shape string, from, to []cableEndInfo) string {
	for i := range from {
		if msg := from[i].refused + to[i].refused; msg != "" {
			return msg
		}
	}
	n := len(from)
	switch shape {
	case shapeStereo:
		if n != 2 {
			return "a stereo cable has two sides"
		}
		// Every end of both legs: a stereo cable has no mono side.
		for i := range from {
			if from[i].class == endMono || to[i].class == endMono {
				if msg := singleCableRefusal(from[i], to[i]); msg != "" {
					return msg
				}
				return "a stereo cable runs between stereo jacks or a stereo channel, never a mono jack"
			}
		}
		if from[0].class == endPair && to[0].class == endPair {
			return "a stereo cable needs a stereo jack at one end"
		}
		if from[0].role != "L" || from[1].role != "R" || to[0].role != "L" || to[1].role != "R" ||
			from[0].group != from[1].group || to[0].group != to[1].group {
			return "a stereo cable joins L to L and R to R of one jack at each end"
		}
		return ""
	case shapeY:
		if n < 1 || n > 2 {
			return "a Y cable has one or two legs"
		}
		// The stereo end is whichever side is a jack or a pair; the legs land
		// on mono jacks at the other.
		stereo, legs := from, to
		if from[0].class == endMono {
			stereo, legs = to, from
		}
		if stereo[0].class == endMono {
			return "a Y cable needs a stereo jack or a stereo channel at one end"
		}
		// A mono output never feeds a receiving stereo jack, Y or not; a
		// stereo input channel may take a Y's two mono legs.
		receiving := from[0].class == endMono
		if receiving && stereo[0].class == endJack {
			return singleCableRefusal(legs[0], stereo[0])
		}
		if stereo[0].role != "L" || (n == 2 && (stereo[1].role != "R" || stereo[1].group != stereo[0].group)) {
			return "a Y cable's L leg is landed first, then its R leg, from one stereo jack"
		}
		for _, leg := range legs {
			if leg.class != endMono {
				return fmt.Sprintf("A Y cable's legs are mono, and %s is a stereo jack.", leg.label)
			}
		}
		return ""
	}
	return "shape must be stereo or y"
}

// mixedYRefusal: one Y is either a physical cable or desk/network routing,
// never half of each, so it is billed once whichever leg is L.
const mixedYRefusal = "A Y cable's two legs are both a cable or both routing; one into a stagebox send and one into a jack is two separate runs."

type cableLeg struct {
	FromKind string `json:"from_kind"`
	FromID   int64  `json:"from_id"`
	FromPort int    `json:"from_port"`
	ToKind   string `json:"to_kind"`
	ToID     int64  `json:"to_id"`
	ToPort   int    `json:"to_port"`
}

type cableGroupRequest struct {
	Shape       string     `json:"shape"`
	Legs        []cableLeg `json:"legs"`
	CableItemID *int64     `json:"cable_item_id"`
}

// createOutputCableGroup is POST /output-cables/group.
func (h AudioPatchHandler) createOutputCableGroup(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok || !h.requireEvent(w, eventID) {
		return
	}
	var req cableGroupRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	legs := make([]domain.OutputCable, 0, len(req.Legs))
	var from, to []cableEndInfo
	for _, l := range req.Legs {
		// A negative id and the shape mark the legs as one cable until written.
		c := domain.OutputCable{ID: -int64(len(legs) + 1), EventID: eventID, FromKind: l.FromKind, FromID: l.FromID, FromPort: l.FromPort, ToKind: l.ToKind, ToID: l.ToID, ToPort: l.ToPort, CableItemID: req.CableItemID, Shape: req.Shape}
		if isCablelessToKind(c.ToKind) {
			c.CableItemID = nil
		}
		if !h.checkOutputCable(w, eventID, c, legs) {
			return
		}
		f, err := h.outputEnd(c.FromKind, c.FromID, c.FromPort, true)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		t, err := h.outputEnd(c.ToKind, c.ToID, c.ToPort, false)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		from, to = append(from, f), append(to, t)
		legs = append(legs, c)
	}
	if len(legs) == 0 {
		writeError(w, http.StatusBadRequest, "a cable needs a leg")
		return
	}
	existing, err := dbstore.ListOutputCables(h.DB, eventID)
	if err == nil {
		err = h.multiLineEnds(domain.GraphOutput, legs, existing, from, to)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if msg := groupRefusal(req.Shape, from, to); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return
	}
	if len(legs) == 2 && isCablelessToKind(legs[0].ToKind) != isCablelessToKind(legs[1].ToKind) {
		writeError(w, http.StatusConflict, mixedYRefusal)
		return
	}
	created, err := dbstore.CreateOutputCableGroup(h.DB, req.Shape, legs)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// createInputCableGroup is POST /input-cables/group.
func (h AudioPatchHandler) createInputCableGroup(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok || !h.requireEvent(w, eventID) {
		return
	}
	var req cableGroupRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	legs := make([]domain.InputCable, 0, len(req.Legs))
	var from, to []cableEndInfo
	for _, l := range req.Legs {
		// A negative id and the shape mark the legs as one cable until written.
		c := domain.InputCable{ID: -int64(len(legs) + 1), EventID: eventID, FromKind: l.FromKind, FromID: l.FromID, FromPort: l.FromPort, ToKind: l.ToKind, ToID: l.ToID, ToPort: l.ToPort, CableItemID: req.CableItemID, Shape: req.Shape}
		if isCablelessInputEdge(c.FromKind, c.ToKind) {
			c.CableItemID = nil
		}
		if !h.checkInputCable(w, eventID, c, legs) {
			return
		}
		f, err := h.inputEnd(c.FromKind, c.FromID, c.FromPort, true)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		t, err := h.inputEnd(c.ToKind, c.ToID, c.ToPort, false)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		from, to = append(from, f), append(to, t)
		legs = append(legs, c)
	}
	if len(legs) == 0 {
		writeError(w, http.StatusBadRequest, "a cable needs a leg")
		return
	}
	existing, err := dbstore.ListInputCables(h.DB, eventID)
	if err == nil {
		err = h.multiLineEnds(domain.GraphInput, asCables(legs), asCables(existing), from, to)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if msg := groupRefusal(req.Shape, from, to); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return
	}
	if len(legs) == 2 && isCablelessInputEdge(legs[0].FromKind, legs[0].ToKind) != isCablelessInputEdge(legs[1].FromKind, legs[1].ToKind) {
		writeError(w, http.StatusConflict, mixedYRefusal)
		return
	}
	created, err := dbstore.CreateInputCableGroup(h.DB, req.Shape, legs)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// landOutputCableLeg is POST /output-cables/{cableID}/land: the R leg of a
// Y that was saved with R not landed.
func (h AudioPatchHandler) landOutputCableLeg(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	cableID, ok := parseID(w, chi.URLParam(r, "cableID"))
	if !ok {
		return
	}
	first, err := dbstore.GetOutputCable(h.DB, cableID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err != nil || first.EventID != eventID {
		writeError(w, http.StatusNotFound, "output cable not found")
		return
	}
	cables, err := dbstore.ListOutputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if first.Shape != shapeY || first.PairID == nil || countGroup(cables, *first.PairID, outputCablePair) != 1 {
		writeError(w, http.StatusConflict, "only a Y cable with its R leg not landed takes another leg")
		return
	}
	var l cableLeg
	if err := json.NewDecoder(r.Body).Decode(&l); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	leg := domain.OutputCable{EventID: eventID, FromKind: l.FromKind, FromID: l.FromID, FromPort: l.FromPort, ToKind: l.ToKind, ToID: l.ToID, ToPort: l.ToPort, CableItemID: first.CableItemID}
	if isCablelessToKind(leg.ToKind) != isCablelessToKind(first.ToKind) {
		writeError(w, http.StatusConflict, mixedYRefusal)
		return
	}
	leg.PairID, leg.Shape = first.PairID, first.Shape
	if !h.checkOutputCable(w, eventID, leg, nil) {
		return
	}
	var from, to []cableEndInfo
	for _, c := range []domain.OutputCable{first, leg} {
		f, err := h.outputEnd(c.FromKind, c.FromID, c.FromPort, true)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		t, err := h.outputEnd(c.ToKind, c.ToID, c.ToPort, false)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		from, to = append(from, f), append(to, t)
	}
	group := []dbstore.Cable{first, leg}
	if err := h.multiLineEnds(domain.GraphOutput, group, othersThan(cables, group), from, to); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if msg := groupRefusal(shapeY, from, to); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return
	}
	created, err := dbstore.AddOutputCableLeg(h.DB, *first.PairID, leg)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// landInputCableLeg is POST /input-cables/{cableID}/land.
func (h AudioPatchHandler) landInputCableLeg(w http.ResponseWriter, r *http.Request) {
	eventID, ok := parseID(w, chi.URLParam(r, "eventID"))
	if !ok {
		return
	}
	cableID, ok := parseID(w, chi.URLParam(r, "cableID"))
	if !ok {
		return
	}
	first, err := dbstore.GetInputCable(h.DB, cableID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err != nil || first.EventID != eventID {
		writeError(w, http.StatusNotFound, "input cable not found")
		return
	}
	cables, err := dbstore.ListInputCables(h.DB, eventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if first.Shape != shapeY || first.PairID == nil || countGroup(cables, *first.PairID, inputCablePair) != 1 {
		writeError(w, http.StatusConflict, "only a Y cable with its R leg not landed takes another leg")
		return
	}
	var l cableLeg
	if err := json.NewDecoder(r.Body).Decode(&l); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	leg := domain.InputCable{EventID: eventID, FromKind: l.FromKind, FromID: l.FromID, FromPort: l.FromPort, ToKind: l.ToKind, ToID: l.ToID, ToPort: l.ToPort, CableItemID: first.CableItemID}
	if isCablelessInputEdge(leg.FromKind, leg.ToKind) != isCablelessInputEdge(first.FromKind, first.ToKind) {
		writeError(w, http.StatusConflict, mixedYRefusal)
		return
	}
	leg.PairID, leg.Shape = first.PairID, first.Shape
	if !h.checkInputCable(w, eventID, leg, nil) {
		return
	}
	var from, to []cableEndInfo
	for _, c := range []domain.InputCable{first, leg} {
		f, err := h.inputEnd(c.FromKind, c.FromID, c.FromPort, true)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		t, err := h.inputEnd(c.ToKind, c.ToID, c.ToPort, false)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		from, to = append(from, f), append(to, t)
	}
	group := []dbstore.Cable{dbstore.Cable(first), dbstore.Cable(leg)}
	if err := h.multiLineEnds(domain.GraphInput, group, othersThan(asCables(cables), group), from, to); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if msg := groupRefusal(shapeY, from, to); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return
	}
	created, err := dbstore.AddInputCableLeg(h.DB, *first.PairID, leg)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func countGroup[C any](cables []C, pairID int64, pair func(C) *int64) int {
	n := 0
	for _, c := range cables {
		if p := pair(c); p != nil && *p == pairID {
			n++
		}
	}
	return n
}

// refuseStereoSingle answers a plain cable on a stereo jack or channel
// pair. Returns false when it wrote a refusal.
func refuseStereoSingle(w http.ResponseWriter, from, to cableEndInfo, err error) bool {
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return true // the range checks already answered for a missing node
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	if msg := singleCableRefusal(from, to); msg != "" {
		writeError(w, http.StatusConflict, msg)
		return false
	}
	return true
}
