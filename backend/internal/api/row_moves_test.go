package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

type move struct {
	ID     int64 `json:"id"`
	From   int   `json:"from"`
	Number int   `json:"number"`
}

// withMoves is a row's whole state plus the rows that make room for it.
func withMoves(t *testing.T, row any, moves ...move) map[string]any {
	t.Helper()
	raw, err := json.Marshal(row)
	if err != nil {
		t.Fatal(err)
	}
	body := map[string]any{}
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatal(err)
	}
	body["moves"] = moves
	return body
}

func (f *deskFixture) numbers() map[string]int {
	out := map[string]int{}
	for _, channel := range f.channelList() {
		out[channel.ChannelName] = channel.ChannelNumber
	}
	return out
}

func (f *deskFixture) patchChannel(id int64, body any) (int, string) {
	status, raw := doJSON(f.t, http.MethodPatch, fmt.Sprintf("%s/%d", f.channels, id), body)
	return status, string(raw)
}

func TestChannelSavedWithItsMoves(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.switchTo(desk, "m32", true)
	a := f.mustAddChannel(map[string]any{"channel_number": 1, "channel_name": "A"})
	b := f.mustAddChannel(map[string]any{"channel_number": 2, "channel_name": "B", "notes": "keep", "color": "#ef4444"})
	c := f.mustAddChannel(map[string]any{"channel_number": 3, "channel_name": "C"})
	want := func(why string, n map[string]int) {
		t.Helper()
		if got := f.numbers(); fmt.Sprint(got) != fmt.Sprint(n) {
			t.Errorf("%s: numbers %v, want %v", why, got, n)
		}
	}
	start := map[string]int{"A": 1, "B": 2, "C": 3}

	a.ChannelNumber = 3
	if status, raw := f.patchChannel(a.ID, a); status != http.StatusConflict || !strings.Contains(raw, "Ch 3 is C's.") || strings.Contains(raw, "stale") {
		t.Errorf("taken, no moves: %d %s", status, raw)
	}
	for why, moves := range map[string][]move{
		"a row that has moved since": {{b.ID, 5, 1}, {c.ID, 3, 2}},
		"a collision left behind":    {{b.ID, 2, 1}},
		"two rows onto one strip":    {{b.ID, 2, 1}, {c.ID, 3, 1}},
		"below 1":                    {{c.ID, 3, 0}},
		"past the end":               {{c.ID, 3, 33}},
		"one row twice":              {{c.ID, 3, 4}, {c.ID, 3, 5}},
		"the saved row itself":       {{a.ID, 1, 3}},
		"a row that does not exist":  {{9999, 3, 4}},
	} {
		if status, raw := f.patchChannel(a.ID, withMoves(t, a, moves...)); status != http.StatusConflict || !strings.Contains(raw, `"stale":true`) {
			t.Errorf("%s: %d %s, want a stale 409", why, status, raw)
		}
		want(why, start)
	}

	a.ChannelName = "A2"
	if status, raw := f.patchChannel(a.ID, withMoves(t, a, move{b.ID, 2, 1}, move{c.ID, 3, 2})); status != http.StatusOK {
		t.Fatalf("with its moves: %d %s", status, raw)
	}
	want("applied", map[string]int{"A2": 3, "B": 1, "C": 2})
	for _, channel := range f.channelList() {
		if channel.ID != b.ID {
			continue
		}
		if channel.Notes != "keep" || channel.Color != "#ef4444" || len(channel.MixIDs) != len(b.MixIDs) {
			t.Errorf("a moved row lost something: %+v, was %+v", channel, b)
		}
	}
}

func TestMovesKeepPairsOdd(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.switchTo(desk, "m32", true)
	a := f.mustAddChannel(map[string]any{"channel_number": 1, "channel_name": "A"})
	pair := f.mustAddChannel(map[string]any{"channel_number": 3, "channel_name": "Keys", "width": "stereo"})
	aux := f.mustAddChannel(map[string]any{"channel_number": 4, "channel_name": "Aux", "strip_pool": "aux"})
	a.ChannelNumber = 3
	if status, raw := f.patchChannel(a.ID, withMoves(t, a, move{pair.ID, 3, 4})); status != http.StatusConflict {
		t.Errorf("a pair on an even start: %d %s", status, raw)
	}
	if status, raw := f.patchChannel(a.ID, withMoves(t, a, move{pair.ID, 3, 5}, move{aux.ID, 4, 6})); status != http.StatusConflict {
		t.Errorf("a row of the other pool: %d %s", status, raw)
	}
	if status, raw := f.patchChannel(a.ID, withMoves(t, a, move{pair.ID, 3, 5})); status != http.StatusOK {
		t.Errorf("a pair on 5–6: %d %s", status, raw)
	}
}

func TestMovesStayOnTheRowsDesk(t *testing.T) {
	f, first := newDeskFixture(t)
	status, raw := doJSON(t, http.MethodPost, f.consoles, map[string]any{"name": "Mon", "role": "monitor", "desk_model": "lv1_64"})
	if status != http.StatusCreated {
		t.Fatalf("POST console: %d %s", status, raw)
	}
	monitor := decodeJSON[domain.Console](t, raw)
	kick := f.mustAddChannel(map[string]any{"channel_number": 1, "channel_name": "Kick", "console_id": first.ID})
	snare := f.mustAddChannel(map[string]any{"channel_number": 2, "channel_name": "Snare", "console_id": first.ID})
	vox := f.mustAddChannel(map[string]any{"channel_number": 1, "channel_name": "Vox", "console_id": monitor.ID})
	kick.ConsoleID = &monitor.ID
	if status, raw := f.patchChannel(kick.ID, withMoves(t, kick, move{vox.ID, 1, 2}, move{snare.ID, 2, 3})); status != http.StatusConflict {
		t.Errorf("moving a row of the desk left behind: %d %s", status, raw)
	}
	if status, raw := f.patchChannel(kick.ID, withMoves(t, kick, move{vox.ID, 1, 2})); status != http.StatusOK {
		t.Errorf("making room on the other desk: %d %s", status, raw)
	}
}

func TestGenericRefusesANewDuplicate(t *testing.T) {
	f, _ := newDeskFixture(t)
	a := f.mustAddChannel(map[string]any{"channel_number": 3, "channel_name": "A"})
	b := f.mustAddChannel(map[string]any{"channel_number": 3, "channel_name": "B"})
	c := f.mustAddChannel(map[string]any{"channel_number": 4, "channel_name": "C"})
	b.ChannelName = "B2"
	if status, raw := f.patchChannel(b.ID, b); status != http.StatusOK {
		t.Errorf("renaming a stored duplicate: %d %s", status, raw)
	}
	c.ChannelNumber = 3
	if status, raw := f.patchChannel(c.ID, c); status != http.StatusConflict {
		t.Errorf("a new duplicate: %d %s", status, raw)
	}
	if status, raw := f.patchChannel(c.ID, withMoves(t, c, move{a.ID, 3, 4}, move{b.ID, 3, 4})); status != http.StatusOK {
		t.Errorf("a stored duplicate moves together: %d %s", status, raw)
	}
}

func TestOutputsMakeRoom(t *testing.T) {
	f, _ := newDeskFixture(t)
	url := fmt.Sprintf("%s/events/%d/audio-outputs", f.base, f.eventID)
	add := func(n int, name string) domain.AudioPatchOutput {
		status, raw := doJSON(t, http.MethodPost, url, map[string]any{"output_number": n, "output_name": name, "output_type": "foh", "width": "stereo"})
		if status != http.StatusCreated {
			t.Fatalf("POST output: %d %s", status, raw)
		}
		return decodeJSON[domain.AudioPatchOutput](t, raw)
	}
	patch := func(id int64, body any) (int, string) {
		status, raw := doJSON(t, http.MethodPatch, fmt.Sprintf("%s/%d", url, id), body)
		return status, string(raw)
	}
	left, right, subs := add(1, "Main L"), add(2, "Main R"), add(3, "Subs")
	subs.OutputNumber = 1
	if status, raw := patch(subs.ID, subs); status != http.StatusConflict || !strings.Contains(raw, "Out 1 is Main L's.") {
		t.Errorf("taken output: %d %s", status, raw)
	}
	if status, raw := patch(subs.ID, withMoves(t, subs, move{left.ID, 1, 2}, move{right.ID, 9, 3})); status != http.StatusConflict || !strings.Contains(raw, `"stale":true`) {
		t.Errorf("stale output move: %d %s", status, raw)
	}
	if status, raw := patch(subs.ID, withMoves(t, subs, move{left.ID, 1, 2}, move{right.ID, 2, 3})); status != http.StatusOK {
		t.Errorf("outputs make room: %d %s", status, raw)
	}
}
