package service

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

const fillDesk = 7

func rec(track int, kind string, id int64, side int) domain.DeskRoute {
	return domain.DeskRoute{SrcKind: kind, SrcID: id, SrcPort: side, DstKind: domain.PortRecorder, DstID: fillDesk, DstPort: track}
}

func play(track int, id int64, side int, mode string) domain.DeskRoute {
	return domain.DeskRoute{SrcKind: domain.PortRecorder, SrcID: fillDesk, SrcPort: track, DstKind: domain.PortChannel, DstID: id, DstPort: side, Mode: mode}
}

func both(track int, id int64, side int) []domain.DeskRoute {
	return []domain.DeskRoute{rec(track, domain.PortChannel, id, side), play(track, id, side, domain.PlaySoundcheck)}
}

// layout is a plan as "track: records>plays" lines, which a reader can check by eye.
func layout(routes []domain.DeskRoute) string {
	used, _ := recorderTracksOf(fillDesk, 999, routes)
	var out []string
	for _, track := range used {
		line := fmt.Sprintf("%d:", track.number)
		if track.record.kind != "" {
			line += fmt.Sprintf("%c%d%c", track.record.kind[0], track.record.id, "LR"[track.record.side])
		}
		if track.play.kind != "" {
			line += fmt.Sprintf(">%d%c", track.play.id, "LR"[track.play.side])
			if track.mode == domain.PlaySource {
				line += "s"
			}
		}
		out = append(out, line)
	}
	return strings.Join(out, " ")
}

func TestPlanRecorderFill(t *testing.T) {
	tom := RecorderChannel{ID: 1, Label: "Tom", Patched: true}
	oh := RecorderChannel{ID: 2, Label: "OH", Stereo: true, Patched: true}
	bass := RecorderChannel{ID: 3, Label: "Bass", Patched: true}
	spare := RecorderChannel{ID: 4, Label: "Spare"}
	desk := []RecorderChannel{tom, oh, bass, spare}
	join := func(parts ...[]domain.DeskRoute) []domain.DeskRoute {
		var out []domain.DeskRoute
		for _, part := range parts {
			out = append(out, part...)
		}
		return out
	}
	one := func(route domain.DeskRoute) []domain.DeskRoute { return []domain.DeskRoute{route} }

	for _, tc := range []struct {
		name     string
		size     int
		channels []RecorderChannel
		routes   []domain.DeskRoute
		want     string
		moved    []RecorderMove
		added    int
	}{
		{name: "an empty recorder", size: 8, channels: desk, want: "1:c1L>1L 2:c2L>2L 3:c2R>2R 4:c3L>3L", added: 4},
		{name: "nothing left to add", size: 8, channels: desk, routes: join(both(1, 1, 0), both(2, 2, 0), both(3, 2, 1), both(4, 3, 0)), want: "1:c1L>1L 2:c2L>2L 3:c2R>2R 4:c3L>3L"},
		{name: "R fits beside L", size: 8, channels: desk, routes: join(both(1, 1, 0), both(2, 2, 0), both(4, 3, 0)), want: "1:c1L>1L 2:c2L>2L 3:c2R>2R 4:c3L>3L", added: 1},
		{name: "a new channel does not take the track beside L", size: 8, channels: desk, routes: both(1, 2, 0), want: "1:c2L>2L 2:c2R>2R 3:c1L>1L 4:c3L>3L", added: 3},
		{name: "no room beside L", size: 8, channels: desk, routes: join(both(1, 1, 0), both(2, 2, 0), both(3, 3, 0)),
			want: "1:c1L>1L 2:c2L>2L 3:c2R>2R 4:c3L>3L", moved: []RecorderMove{{"Bass", 3, 4}}, added: 1},
		{name: "R alone, room before it", size: 8, channels: []RecorderChannel{oh}, routes: both(5, 2, 1), want: "4:c2L>2L 5:c2R>2R", added: 1},
		{name: "R alone on track 1", size: 8, channels: []RecorderChannel{oh}, routes: both(1, 2, 1), want: "1:c2L>2L 2:c2R>2R", moved: []RecorderMove{{"OH R", 1, 2}}, added: 1},
		{name: "a mix and a walk-in never move", size: 8, channels: desk,
			routes: join(both(1, 1, 0), both(2, 2, 0), one(rec(3, domain.PortMix, 9, 0)), one(play(4, 4, 0, domain.PlaySource)), both(5, 3, 0)),
			want:   "1:c1L>1L 2:c3L>3L 3:m9L 4:>4Ls 5:c2L>2L 6:c2R>2R", moved: []RecorderMove{{"OH L", 2, 5}, {"Bass", 5, 2}}, added: 1},
		{name: "a moved track keeps what it plays into", size: 8, channels: desk,
			routes: join(both(1, 1, 0), both(2, 2, 0), one(rec(3, domain.PortChannel, 3, 0)), one(play(3, 4, 0, domain.PlaySource))),
			want:   "1:c1L>1L 2:c2L>2L 3:c2R>2R 4:c3L>4Ls", moved: []RecorderMove{{"Bass", 3, 4}}, added: 1},
		{name: "an unpatched channel already recorded is kept", size: 8, channels: desk,
			routes: join(both(1, 1, 0), both(2, 2, 0), both(3, 4, 0)),
			want:   "1:c1L>1L 2:c2L>2L 3:c2R>2R 4:c3L>3L 5:c4L>4L", moved: []RecorderMove{{"Spare", 3, 5}}, added: 2},
		{name: "a second track of the same side stays", size: 8, channels: desk,
			routes: join(both(1, 1, 0), both(2, 2, 0), both(3, 3, 0), one(rec(6, domain.PortChannel, 1, 0))),
			want:   "1:c1L>1L 2:c2L>2L 3:c2R>2R 4:c3L>3L 6:c1L", moved: []RecorderMove{{"Bass", 3, 4}}, added: 1},
		{name: "L that does not play back gives R none", size: 8, channels: []RecorderChannel{oh}, routes: one(rec(1, domain.PortChannel, 2, 0)), want: "1:c2L 2:c2R", added: 1},
		{name: "R follows L's mode", size: 8, channels: []RecorderChannel{oh}, routes: join(one(rec(1, domain.PortChannel, 2, 0)), one(play(1, 2, 0, domain.PlaySource))), want: "1:c2L>2Ls 2:c2R>2Rs", added: 1},
		{name: "walk-in keeps its playback", size: 8, channels: []RecorderChannel{oh}, routes: join(one(play(7, 2, 0, domain.PlaySource)), one(play(8, 2, 1, domain.PlaySource))), want: "1:c2L 2:c2R 7:>2Ls 8:>2Rs", added: 2},
		{name: "one side walked in from elsewhere", size: 8, channels: []RecorderChannel{oh}, routes: one(play(7, 2, 0, domain.PlaySource)), want: "1:c2L 2:c2R 7:>2Ls", added: 2},
		{name: "free tracks but no neighbours", size: 5, channels: []RecorderChannel{oh},
			routes: join(one(rec(2, domain.PortMix, 9, 0)), one(rec(4, domain.PortMix, 9, 1))), want: "1:c2L>2L 2:m9L 3:c2R>2R 4:m9R", added: 2},
		{name: "past the count is ignored and kept", size: 4, channels: []RecorderChannel{oh}, routes: both(6, 2, 0), want: "1:c2L>2L 2:c2R>2R 6:c2L>2L", added: 2},
		{name: "L on the last track", size: 4, channels: []RecorderChannel{oh}, routes: both(4, 2, 0), want: "1:c2L>2L 2:c2R>2R", moved: []RecorderMove{{"OH L", 4, 1}}, added: 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fill, err := PlanRecorderFill(fillDesk, tc.size, tc.channels, tc.routes)
			if err != nil {
				t.Fatal(err)
			}
			if got := layout(fill.Routes); got != tc.want {
				t.Errorf("layout\n got %s\nwant %s", got, tc.want)
			}
			if len(fill.Moved) != len(tc.moved) || len(tc.moved) > 0 && !reflect.DeepEqual(fill.Moved, tc.moved) {
				t.Errorf("moved %v, want %v", fill.Moved, tc.moved)
			}
			if fill.Added != tc.added {
				t.Errorf("added %d, want %d", fill.Added, tc.added)
			}
		})
	}

	// Channel order alone would put mono M on 1, X on 4 and 5, and split Y over 2 and 6.
	crowded := []RecorderChannel{{ID: 1, Label: "M", Patched: true}, {ID: 2, Label: "X", Stereo: true, Patched: true}, {ID: 3, Label: "Y", Stereo: true, Patched: true}}
	fill, err := PlanRecorderFill(fillDesk, 6, crowded, join(both(1, 2, 0), both(2, 1, 0), one(rec(3, domain.PortMix, 9, 0)), both(4, 3, 0), both(5, 3, 1)))
	if got := layout(fill.Routes); err != nil || got != "1:c2L>2L 2:c2R>2R 3:m9L 4:c3L>3L 5:c3R>3R 6:c1L>1L" {
		t.Errorf("a crowded recorder splits a pair: %s %v", got, err)
	}

	if _, err := PlanRecorderFill(fillDesk, 3, desk, nil); !errors.Is(err, ErrRecorderFull) {
		t.Errorf("four sides on three tracks: %v", err)
	}
	if _, err := PlanRecorderFill(fillDesk, 4, desk, nil); err != nil {
		t.Errorf("four sides on four tracks: %v", err)
	}
}

func TestPlanRecordMain(t *testing.T) {
	lr := domain.DeskMix{ID: 9, Kind: domain.MixMain, Slot: 1, Width: "stereo"}
	mix := func(track, side int) domain.DeskRoute { return rec(track, domain.PortMix, 9, side) }
	for _, tc := range []struct {
		name   string
		width  string
		routes []domain.DeskRoute
		want   string // "" is refused
	}{
		{"the last two", "stereo", both(1, 1, 0), "1:c1L>1L 5:m9L 6:m9R"},
		{"below what is taken", "stereo", both(5, 1, 0), "3:m9L 4:m9R 5:c1L>1L"},
		{"no neighbours", "stereo", append(append(both(2, 1, 0), both(4, 2, 0)...), both(6, 3, 0)...), ""},
		{"R beside L", "stereo", []domain.DeskRoute{mix(2, 0)}, "2:m9L 3:m9R"},
		{"L beside R", "stereo", []domain.DeskRoute{mix(2, 1)}, "1:m9L 2:m9R"},
		{"the track beside L is taken", "stereo", append(both(3, 1, 0), mix(2, 0)), ""},
		{"L on the last track", "stereo", []domain.DeskRoute{mix(6, 0)}, ""},
		{"already recorded", "stereo", []domain.DeskRoute{mix(1, 0), mix(4, 1)}, "1:m9L 4:m9R"},
		{"mono", "mono", both(6, 1, 0), "5:m9L 6:c1L>1L"},
		{"past the count is kept", "stereo", both(8, 1, 0), "5:m9L 6:m9R 8:c1L>1L"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			lr.Width = tc.width
			routes, err := PlanRecordMain(fillDesk, 6, lr, tc.routes)
			if tc.want == "" {
				if !errors.Is(err, ErrNoRoomForMain) {
					t.Errorf("not refused: %s %v", layout(routes), err)
				}
				return
			}
			if got := layout(routes); err != nil || got != tc.want {
				t.Errorf("got %s (%v), want %s", got, err, tc.want)
			}
		})
	}
}
