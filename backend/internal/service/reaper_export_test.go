package service

import (
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
	"github.com/trionell/patchplanner/internal/service/consolefile"
)

func reaperFixture(routes ...domain.DeskRoute) ([]reaperTrack, []consolefile.Notice) {
	channel := func(id int64) recorderEnd { return recorderEnd{kind: domain.PortChannel, id: id} }
	used, _ := recorderTracksOf(fillDesk, 32, routes)
	return reaperTracks(used, map[recorderEnd]recorderSource{
		channel(1):                    {"Kick", "#ef4444", false},
		channel(2):                    {"OH", "", true},
		channel(3):                    {"Walk-in", "", true},
		{kind: domain.PortMix, id: 9}: {"LR", "", true},
	})
}

func TestReaperProjectLines(t *testing.T) {
	routes := append(both(1, 1, 0), both(2, 2, 0)...)
	routes = append(routes, both(3, 2, 1)...)
	routes = append(routes, play(5, 3, 0, domain.PlaySource), play(6, 3, 1, domain.PlaySource), rec(31, domain.PortMix, 9, 0), rec(32, domain.PortMix, 9, 1))
	tracks, notices := reaperFixture(routes...)
	if len(notices) != 0 {
		t.Errorf("notices %+v", notices)
	}
	project := string(writeReaper(tracks))
	blocks := strings.Split(project, "<TRACK\n")[1:]
	if len(blocks) != 4 {
		t.Fatalf("%d tracks, want 4:\n%s", len(blocks), project)
	}
	for i, want := range [][]string{
		// Mono on 1: input 0, output 0 marked mono from the track's first channel, no master send.
		{`NAME "Kick"`, "PEAKCOL 21251311\n", "REC 1 0 0 ", "MAINSEND 0 0", "HWOUT 1024 0 1 0 0 0 1024 "},
		// A pair that starts on an even track.
		{`NAME "OH"`, "REC 1 1025 0 ", "MAINSEND 0 0", "HWOUT 1 0 1 0 0 0 0 "},
		{`NAME "Walk-in"`, "REC 0 -1 0 ", "MAINSEND 0 0", "HWOUT 4 0 1 0 0 0 0 "},
		{`NAME "LR"`, "REC 1 1054 0 ", "MAINSEND 1 0"},
	} {
		for _, line := range want {
			if !strings.Contains(blocks[i], line) {
				t.Errorf("track %d has no %q:\n%s", i+1, line, blocks[i])
			}
		}
	}
	if strings.Contains(blocks[3], "HWOUT") {
		t.Error("a recorded mix that plays into nothing has an output")
	}
	if strings.Contains(project, "MASTERHWOUT") || strings.Contains(project, "SAMPLERATE") {
		t.Error("the project sets the master's output or the sample rate")
	}
	if strings.Count(project, "<") != strings.Count(project, "\n  >")+1 {
		t.Errorf("unbalanced blocks:\n%s", project)
	}
}

func TestReaperPairs(t *testing.T) {
	for _, tc := range []struct {
		name   string
		routes []domain.DeskRoute
		tracks string
		word   string
		item   string
	}{
		{"apart", append(both(6, 2, 0), both(20, 2, 1)...), "OH L, OH R", "Changed", "OH on 6 and 20"},
		{"R before L", append(both(6, 2, 1), both(7, 2, 0)...), "OH R, OH L", "Changed", "OH on 7 and 6"},
		{"only L plays back", append(both(6, 2, 0), rec(7, domain.PortChannel, 2, 1)), "OH L, OH R", "Changed", "OH on 6 and 7"},
		{"recorded apart, played side by side", []domain.DeskRoute{rec(5, domain.PortChannel, 2, 0), rec(9, domain.PortChannel, 2, 1), play(29, 2, 0, domain.PlaySource), play(30, 2, 1, domain.PlaySource)}, "OH L, OH R, OH", "Changed", "OH on 5 and 9"},
		{"only L recorded", both(6, 2, 0), "OH L", "One side", "OH L"},
		{"only R recorded", both(6, 2, 1), "OH R", "One side", "OH R"},
		{"a mix on one side is the planner's choice", []domain.DeskRoute{rec(6, domain.PortMix, 9, 0)}, "LR L", "", ""},
		{"two different channels", append(both(1, 1, 0), both(2, 1, 0)...), "Kick, Kick", "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tracks, notices := reaperFixture(tc.routes...)
			var names []string
			for _, track := range tracks {
				names = append(names, track.Name)
			}
			if got := strings.Join(names, ", "); got != tc.tracks {
				t.Errorf("tracks %q, want %q", got, tc.tracks)
			}
			if tc.word == "" {
				if len(notices) != 0 {
					t.Errorf("notices %+v", notices)
				}
				return
			}
			if len(notices) != 1 || notices[0].Word != tc.word || notices[0].Items[0] != tc.item {
				t.Errorf("notices %+v, want %s · %s", notices, tc.word, tc.item)
			}
		})
	}
}

func TestReaperQuote(t *testing.T) {
	for name, want := range map[string]string{
		`Sång`:           `"Sång"`,
		`12" Tom`:        `'12" Tom'`,
		`Bo's 12"`:       "`Bo's 12\"`",
		"a\"b'c`d":       "`a\"b'c'd`",
		"two\nlines > <": `"two lines > <"`,
	} {
		if got := reaperQuote(name); got != want {
			t.Errorf("%q → %s, want %s", name, got, want)
		}
	}
}
