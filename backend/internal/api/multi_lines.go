package api

import (
	"fmt"

	dbstore "github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// A stage multi line takes the width of its cables (stage-multi-stereo-lines,
// domain.MultiLineWidth). Its end is resolved here, after the generic ends,
// because it depends on the other rows on the line and on the legs of the
// cable being checked: inputEnd and outputEnd see one port at a time.

// groupKey identifies the stereo cable or Y a row belongs to, or 0 for a
// plain cable. A leg not written yet has a negative id, -1 and -2 for one
// cable's two legs, and the same key for both.
func groupKey(c dbstore.Cable) int64 {
	if c.PairID != nil {
		return *c.PairID
	}
	if c.ID < 0 && c.Shape != "" {
		return -((-c.ID + 1) / 2)
	}
	return 0
}

// sharesMultiPort reports whether cable may sit on the same multi port as
// existing at one end: both legs of one stereo cable, or of one Y at the
// end it leaves from.
func sharesMultiPort(cable, existing dbstore.Cable, from bool) bool {
	kind := cable.ToKind
	if from {
		kind = cable.FromKind
	}
	key := groupKey(cable)
	return kind == "stage_multi" && key != 0 && key == groupKey(existing) && domain.SharesMultiLine(cable.Shape, from)
}

// multiLineEnds rewrites from and to where a leg ends on a stage multi line.
// legs are the rows of one cable, others the rest of the patch it joins.
//
// The source decides a line's width: the cable into it. Into the line, the
// cable sets the width, and is refused when the cable already out of the line
// cannot carry it. Out of the line, the cable follows the width: a stereo line
// is a jack, so a plain cable is refused as one side alone; a mono line is
// mono; a line with nothing in it sends on as mono until it is fed.
func (h AudioPatchHandler) multiLineEnds(graph string, legs, others []dbstore.Cable, from, to []cableEndInfo) error {
	names := map[int64]string{}
	resolve := func(i int, out bool) error {
		leg := legs[i]
		kind, id, port := leg.ToKind, leg.ToID, leg.ToPort
		if out {
			kind, id, port = leg.FromKind, leg.FromID, leg.FromPort
		}
		if kind != "stage_multi" {
			return nil
		}
		name, ok := names[id]
		if !ok {
			sm, err := dbstore.GetStageMulti(h.DB, id)
			if err != nil {
				return err
			}
			name, names[id] = sm.Name, sm.Name
		}
		label := fmt.Sprintf("%s In %d", name, port+1)
		if graph == domain.GraphOutput {
			label = fmt.Sprintf("%s Ret %d", name, port+1)
		}
		shared := leg.Shape != "" && domain.SharesMultiLine(leg.Shape, out)
		for _, l := range legs {
			lk, lid, lport := l.ToKind, l.ToID, l.ToPort
			if out {
				lk, lid, lport = l.FromKind, l.FromID, l.FromPort
			}
			if lk != kind || lid != id || lport != port {
				shared = false
			}
		}
		role := "L"
		if i == 1 {
			role = "R"
		}
		jack := cableEndInfo{class: endJack, role: role, group: fmt.Sprintf("stage_multi:%d:%d", id, port), label: label, line: true}
		end := monoEnd(label)
		end.line = true
		if out {
			switch width := domain.MultiLineWidth(asOutput(others), id, port); {
			case width == domain.LineStereo && shared:
				end = jack
			case width == domain.LineStereo:
				jack.role = "L"
				end = jack
			case width == domain.LineUnset && shared:
				end.refused = fmt.Sprintf("Nothing is cabled into %s yet. A line takes its width from the source that feeds it: cable the source into %s first.", label, label)
			}
			from[i] = end
			return nil
		}
		if shared {
			end = jack
		}
		if msg, err := h.farSideRefusal(graph, others, id, port, label, shared); err != nil {
			return err
		} else if msg != "" {
			end.refused = msg
		}
		to[i] = end
		return nil
	}
	for i := range legs {
		if err := resolve(i, true); err != nil {
			return err
		}
		if err := resolve(i, false); err != nil {
			return err
		}
	}
	return nil
}

// farSideRefusal says why a cable into a line cannot set its width: the cable
// already out of it carries the other width. A stereo cable or a Y leaving
// the line needs a stereo source; a plain cable leaving it a mono one.
func (h AudioPatchHandler) farSideRefusal(graph string, others []dbstore.Cable, id int64, port int, label string, stereo bool) (string, error) {
	for _, c := range others {
		if c.FromKind != "stage_multi" || c.FromID != id || c.FromPort != port {
			continue
		}
		carriesBoth := domain.SharesMultiLine(c.Shape, true)
		if carriesBoth == stereo {
			return "", nil
		}
		end, err := h.outputEnd(c.ToKind, c.ToID, c.ToPort, false)
		if graph == domain.GraphInput {
			end, err = h.inputEnd(c.ToKind, c.ToID, c.ToPort, false)
		}
		if err != nil {
			return "", err
		}
		if stereo {
			return fmt.Sprintf("%s already sends on as mono to %s. Remove that cable first; once the stereo source is in, %s sends on with a stereo cable or a Y.", label, end.label, label), nil
		}
		return fmt.Sprintf("%s sends on in stereo to %s, so it needs a stereo source: a stereo cable from a stereo jack. Or remove that cable first.", label, end.label), nil
	}
	return "", nil
}

func asOutput(in []dbstore.Cable) []domain.OutputCable {
	out := make([]domain.OutputCable, len(in))
	for i, c := range in {
		out[i] = domain.OutputCable(c)
	}
	return out
}

// othersThan is the patch without the given legs.
func othersThan(patch, legs []dbstore.Cable) []dbstore.Cable {
	out := make([]dbstore.Cable, 0, len(patch))
	for _, c := range patch {
		mine := false
		for _, l := range legs {
			if l.ID != 0 && c.ID == l.ID {
				mine = true
			}
		}
		if !mine {
			out = append(out, c)
		}
	}
	return out
}

func asCables(in []domain.InputCable) []dbstore.Cable {
	out := make([]dbstore.Cable, len(in))
	for i, c := range in {
		out[i] = dbstore.Cable(c)
	}
	return out
}
