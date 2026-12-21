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
// A line that may carry the group's two sides is a jack, L for leg 0 and R
// for leg 1; a stereo line under a plain cable is a jack too, so the plain
// cable is refused as one side alone. Otherwise the line is mono.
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
		width := domain.MultiLineWidth(others, id, port)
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
		end := monoEnd(label)
		end.line = true
		switch {
		case shared && width != domain.LineMono:
			role := "L"
			if i == 1 {
				role = "R"
			}
			end = cableEndInfo{class: endJack, role: role, group: fmt.Sprintf("stage_multi:%d:%d", id, port), label: label, line: true}
		case width == domain.LineStereo:
			end = cableEndInfo{class: endJack, role: "L", group: fmt.Sprintf("stage_multi:%d:%d", id, port), label: label, line: true}
		}
		if out {
			from[i] = end
		} else {
			to[i] = end
		}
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
