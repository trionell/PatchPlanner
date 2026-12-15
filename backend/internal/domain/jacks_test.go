package domain

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
)

type jackFixture struct {
	Name    string              `json:"name"`
	Profile ConnectorProfile    `json:"profile"`
	Ports   map[string]int      `json:"ports"`
	Jacks   map[string][]string `json:"jacks"`
	Feeders []string            `json:"feeders"`
}

func loadJackFixtures(t *testing.T) []jackFixture {
	t.Helper()
	raw, err := os.ReadFile("../../../frontend/src/lib/jackProfiles.fixture.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Cases []jackFixture `json:"cases"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	return doc.Cases
}

func TestJackFixtures(t *testing.T) {
	for _, c := range loadJackFixtures(t) {
		t.Run(c.Name, func(t *testing.T) {
			if err := c.Profile.Validate(); err != nil {
				t.Fatalf("Validate: %v", err)
			}
			for side, want := range c.Ports {
				if got := c.Profile.PortCount(side); got != want {
					t.Errorf("PortCount(%s) = %d, want %d", side, got, want)
				}
			}
			for side, want := range c.Jacks {
				var got []string
				for _, j := range c.Profile.Jacks(side) {
					var labels []string
					for _, p := range j.Ports {
						labels = append(labels, j.PortLabel(p))
					}
					got = append(got, strings.Join(labels, "/"))
				}
				if !reflect.DeepEqual(got, want) {
					t.Errorf("Jacks(%s) = %v, want %v", side, got, want)
				}
			}
			for _, f := range c.Feeders {
				var side string
				var port, from int
				if _, err := fmt.Sscanf(strings.Replace(strings.Replace(f, ":", " ", 1), "<-", " ", 1), "%s %d %d", &side, &port, &from); err != nil {
					t.Fatalf("bad fixture %q: %v", f, err)
				}
				got, ok := c.Profile.Feeder(side, port)
				if !ok || got != from {
					t.Errorf("Feeder(%s, %d) = %d, %v; want %d", side, port, got, ok, from)
				}
			}
		})
	}
}

func TestValidateRefuses(t *testing.T) {
	base := func() ConnectorProfile {
		return ConnectorProfile{
			Kind:    ProfileKindDevice,
			Inputs:  []JackRun{{Count: 2, Connector: "xlr", Width: "mono", Name: "In"}},
			Outputs: []JackRun{{Count: 1, Connector: "trs", Width: "stereo", Name: "Out"}},
		}
	}
	cases := map[string]func(p *ConnectorProfile){
		"bad kind":         func(p *ConnectorProfile) { p.Kind = "amp" },
		"zero count":       func(p *ConnectorProfile) { p.Inputs[0].Count = 0 },
		"bad width":        func(p *ConnectorProfile) { p.Inputs[0].Width = "quad" },
		"no connector":     func(p *ConnectorProfile) { p.Inputs[0].Connector = "" },
		"no name":          func(p *ConnectorProfile) { p.Inputs[0].Name = "" },
		"route off device": func(p *ConnectorProfile) { p.Routes = []Route{{To: SideOut, Port: 2, From: 0}} },
		"feeder off device": func(p *ConnectorProfile) {
			p.Routes = []Route{{To: SideOut, Port: 0, From: 2}}
		},
		"two feeders": func(p *ConnectorProfile) {
			p.Routes = []Route{{To: SideOut, Port: 0, From: 0}, {To: SideOut, Port: 0, From: 1}}
		},
		"stagebox with link": func(p *ConnectorProfile) {
			p.Kind = ProfileKindStagebox
			p.Links = []JackRun{{Count: 1, Connector: "xlr", Width: "mono", Name: "Link"}}
		},
		"y cable with jacks": func(p *ConnectorProfile) { p.Kind = ProfileKindYCable },
		"stagebox with routes": func(p *ConnectorProfile) {
			p.Kind = ProfileKindStagebox
			p.Routes = []Route{{To: SideOut, Port: 0, From: 0}}
		},
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			p := base()
			mutate(&p)
			if p.Validate() == nil {
				t.Fatal("Validate accepted it")
			}
		})
	}
}

func TestSynthesizeProfileMatchesTheOldGuess(t *testing.T) {
	// Equal counts: channel per channel.
	amp := SynthesizeProfile(ProfileKindDevice, 2, "xlr", 2, "speakon", 0, "")
	for o := 0; o < 2; o++ {
		if from, ok := amp.Feeder(SideOut, o); !ok || from != o {
			t.Errorf("amp out %d fed by %d, %v", o, from, ok)
		}
	}
	// A splitter: input 1 to every output.
	split := SynthesizeProfile(ProfileKindDevice, 1, "xlr", 4, "xlr", 0, "")
	if got := len(split.FedBy(0)); got != 4 {
		t.Errorf("splitter In 1 feeds %d outputs, want 4", got)
	}
	// More inputs than links: link N fed by In N, else In 1.
	sub := SynthesizeProfile(ProfileKindDevice, 2, "xlr", 2, "speakon", 3, "speakon")
	for l, want := range []int{0, 1, 0} {
		if from, ok := sub.Feeder(SideLink, l); !ok || from != want {
			t.Errorf("link %d fed by %d, %v; want %d", l, from, ok, want)
		}
	}
	// Stagebox: no routing.
	sb := SynthesizeProfile(ProfileKindStagebox, 16, "xlr", 8, "xlr", 0, "")
	if len(sb.Routes) != 0 || sb.PortCount(SideOut) != 8 {
		t.Errorf("stagebox synthesised as %+v", sb)
	}
	for _, p := range []ConnectorProfile{amp, split, sub, sb} {
		if err := p.Validate(); err != nil {
			t.Errorf("synthesised profile invalid: %v", err)
		}
	}
	// Labels read as today: one mono run named Out keeps plain numbers.
	if got := amp.Jacks(SideOut)[1].Label(); got != "Out 2" {
		t.Errorf("label %q", got)
	}
}
