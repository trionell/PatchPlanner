package api

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"

	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// Helpers for connector profiles on placed boxes (device-jacks).

// decodeWithProfileKey decodes a body into v and reports whether it named a
// "profile" key at all. A client that leaves the key out (an older screen,
// or a counts-only form) keeps the stored profile unless its counts moved.
func decodeWithProfileKey(r *http.Request, v any) (bool, error) {
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		return false, err
	}
	if err := json.NewDecoder(bytes.NewReader(raw)).Decode(v); err != nil {
		return false, err
	}
	var keys map[string]json.RawMessage
	if err := json.Unmarshal(raw, &keys); err != nil {
		return false, err
	}
	_, ok := keys["profile"]
	return ok, nil
}

// profileError checks a placed box's profile: valid, and of the kind the box
// is. Returns "" when it is fine.
func profileError(p *domain.ConnectorProfile, kind string) string {
	if p == nil {
		return ""
	}
	if p.Kind != kind {
		return "profile kind must be " + kind
	}
	if err := p.Validate(); err != nil {
		return err.Error()
	}
	return ""
}

// deviceCounts are the per-side count and connector columns a profile
// implies, so the existing count checks run on the profile's numbers.
type deviceCounts struct {
	in, out, link             int
	inConn, outConn, linkConn string
}

func countsOf(p *domain.ConnectorProfile) deviceCounts {
	return deviceCounts{
		in: p.PortCount(domain.SideIn), out: p.PortCount(domain.SideOut), link: p.PortCount(domain.SideLink),
		inConn: p.FirstConnector(domain.SideIn), outConn: p.FirstConnector(domain.SideOut), linkConn: p.FirstConnector(domain.SideLink),
	}
}

// portRole is what a port is within its jack: mono, or one side of a
// stereo jack. A cable on a port keeps its meaning only while this holds.
func portRole(p *domain.ConnectorProfile, side string, port int) (string, bool) {
	j, ok := p.JackForPort(side, port)
	if !ok {
		return "", false
	}
	if j.Width != "stereo" {
		return "mono", true
	}
	if port == j.Ports[0] {
		return "L", true
	}
	return "R", true
}

// portStranded reports whether a cable end on (side, port) no longer has
// the same port to land on after the profile changes from before to after.
func portStranded(before, after *domain.ConnectorProfile, side string, port int) bool {
	was, _ := portRole(before, side, port)
	is, ok := portRole(after, side, port)
	return !ok || was != is
}

// cableEnd is one end of a cable on the box being edited.
type cableEnd struct {
	side string
	port int
}

// strandedGroups collects the ids of every cable row to remove when a box's
// profile changes: each row with a stranded end, plus the rest of its
// stereo cable or Y, since a group is one cable.
func strandedGroups[C any](cables []C, ends func(C) []cableEnd, id func(C) int64, pair func(C) *int64, before, after *domain.ConnectorProfile) []C {
	hit := map[int64]bool{}
	pairs := map[int64]bool{}
	for _, c := range cables {
		for _, e := range ends(c) {
			if portStranded(before, after, e.side, e.port) {
				hit[id(c)] = true
				if p := pair(c); p != nil {
					pairs[*p] = true
				}
			}
		}
	}
	var out []C
	for _, c := range cables {
		p := pair(c)
		if hit[id(c)] || (p != nil && pairs[*p]) {
			out = append(out, c)
		}
	}
	return out
}

// confirmed is the ?confirm=1 a client sends after showing the cables an
// edit will remove.
func confirmed(r *http.Request) bool {
	return r.URL.Query().Get("confirm") == "1"
}

// writeStranded answers an unconfirmed edit that would remove cables.
func writeStranded(w http.ResponseWriter, cables any) {
	writeJSON(w, http.StatusConflict, map[string]any{
		"error":  "this change would remove cables; confirm to remove them",
		"cables": cables,
	})
}

func outputCableID(c domain.OutputCable) int64    { return c.ID }
func outputCablePair(c domain.OutputCable) *int64 { return c.PairID }
func inputCableID(c domain.InputCable) int64      { return c.ID }
func inputCablePair(c domain.InputCable) *int64   { return c.PairID }

// applyOutputDeviceCounts sets a device's count columns from its profile,
// when it has one, before the count checks run.
func applyOutputDeviceCounts(d *domain.OutputDevice) {
	if d.Profile == nil {
		return
	}
	c := countsOf(d.Profile)
	d.InputPortCount, d.OutputPortCount, d.LinkPortCount = c.in, c.out, c.link
	d.InputConnectorType, d.OutputConnectorType, d.LinkConnectorType = c.inConn, c.outConn, c.linkConn
}

func applyInputDeviceCounts(d *domain.InputDevice) {
	if d.Profile == nil {
		return
	}
	c := countsOf(d.Profile)
	d.InputPortCount, d.OutputPortCount, d.LinkPortCount = c.in, c.out, c.link
	d.InputConnectorType, d.OutputConnectorType, d.LinkConnectorType = c.inConn, c.outConn, c.linkConn
}

// removeStrandedStageboxCables refuses, or with ?confirm=1 removes, the
// cables a stagebox edit leaves without a port. A stagebox's output-graph
// ports are its outputs on both sides and its input-graph ports its
// inputs, since a stagebox is a same-number pass-through.
func (h AudioPatchHandler) removeStrandedStageboxCables(w http.ResponseWriter, r *http.Request, existing, next domain.Stagebox) bool {
	after := next.Profile
	if after == nil {
		synth := domain.SynthesizeProfile(domain.ProfileKindStagebox, next.InputCount, "xlr", next.OutputCount, "xlr", 0, "")
		after = &synth
	}
	outCables, err := dbstore.ListOutputCables(h.DB, existing.EventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	inCables, err := dbstore.ListInputCables(h.DB, existing.EventID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return false
	}
	outStranded := strandedGroups(outCables, func(c domain.OutputCable) []cableEnd {
		var ends []cableEnd
		if c.FromKind == "stagebox" && c.FromID == existing.ID {
			ends = append(ends, cableEnd{domain.SideOut, c.FromPort})
		}
		if c.ToKind == "stagebox" && c.ToID == existing.ID {
			ends = append(ends, cableEnd{domain.SideOut, c.ToPort})
		}
		return ends
	}, outputCableID, outputCablePair, existing.Profile, after)
	inStranded := strandedGroups(inCables, func(c domain.InputCable) []cableEnd {
		var ends []cableEnd
		if c.FromKind == "stagebox" && c.FromID == existing.ID {
			ends = append(ends, cableEnd{domain.SideIn, c.FromPort})
		}
		if c.ToKind == "stagebox" && c.ToID == existing.ID {
			ends = append(ends, cableEnd{domain.SideIn, c.ToPort})
		}
		return ends
	}, inputCableID, inputCablePair, existing.Profile, after)
	if len(outStranded)+len(inStranded) == 0 {
		return true
	}
	if !confirmed(r) {
		cables := make([]any, 0, len(outStranded)+len(inStranded))
		for _, c := range outStranded {
			cables = append(cables, c)
		}
		for _, c := range inStranded {
			cables = append(cables, c)
		}
		writeStranded(w, cables)
		return false
	}
	for _, c := range outStranded {
		if err := dbstore.DeleteOutputCable(h.DB, c.ID); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return false
		}
	}
	for _, c := range inStranded {
		if err := dbstore.DeleteInputCable(h.DB, c.ID); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return false
		}
	}
	return true
}
