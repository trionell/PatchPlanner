package domain

import (
	"errors"
	"fmt"
	"sort"
	"strconv"
)

// Connector profiles (OpenSpec change device-jacks). A port is one signal;
// a jack is one physical connector holding one port (mono) or two (stereo,
// L then R). A side of a box is a list of runs, and the box's port counts
// follow from them. frontend/src/lib/jacks.ts is the same model in
// TypeScript; the two are held together by the same fixtures in both test
// suites (frontend/src/lib/jackProfiles.fixture.json).

const (
	ProfileKindDevice   = "device"
	ProfileKindStagebox = "stagebox"
	// ProfileKindYCable marks a catalog cable as a Y cable for the Y picker.
	// It has no runs and no routes.
	ProfileKindYCable = "ycable"

	SideIn   = "in"
	SideOut  = "out"
	SideLink = "link"

	// maxRunCount bounds one run so a typo cannot make a 10,000-port box.
	maxRunCount = 256
)

// JackRun is a count of identical jacks on one side.
type JackRun struct {
	Count     int    `json:"count"`
	Connector string `json:"connector"`
	Width     string `json:"width"`
	Name      string `json:"name"`
}

// Route says that input port From feeds port Port on side To ("out" or
// "link"). An output or link port has at most one feeder.
type Route struct {
	To   string `json:"to"`
	Port int    `json:"port"`
	From int    `json:"from"`
}

// ConnectorProfile is the whole description of a box. A stagebox has no
// links and no routes: its send N is port N on both sides.
type ConnectorProfile struct {
	Kind    string    `json:"kind"`
	Inputs  []JackRun `json:"inputs"`
	Outputs []JackRun `json:"outputs"`
	Links   []JackRun `json:"links"`
	Routes  []Route   `json:"routes"`
}

// Jack is one derived connector.
type Jack struct {
	Side      string
	Index     int // jack index within the side, from 0
	Name      string
	Number    int // 0 when the name is used by this jack alone
	Connector string
	Width     string
	Ports     []int // port indices within the side: one, or L then R
}

// Label is the jack as printed: "Out 3", "In", "HP 1".
func (j Jack) Label() string {
	if j.Number == 0 {
		return j.Name
	}
	return j.Name + " " + strconv.Itoa(j.Number)
}

// PortLabel names one port of the jack: "Out 1 L" on a stereo jack, the
// jack's label on a mono one.
func (j Jack) PortLabel(port int) string {
	if j.Width != "stereo" {
		return j.Label()
	}
	if len(j.Ports) == 2 && port == j.Ports[1] {
		return j.Label() + " R"
	}
	return j.Label() + " L"
}

func (p ConnectorProfile) runs(side string) []JackRun {
	switch side {
	case SideIn:
		return p.Inputs
	case SideOut:
		return p.Outputs
	case SideLink:
		return p.Links
	}
	return nil
}

// Jacks derives a side's jacks in order. Runs sharing a name continue one
// numbering; a name used by a single jack carries no number.
func (p ConnectorProfile) Jacks(side string) []Jack {
	runs := p.runs(side)
	totals := map[string]int{}
	for _, r := range runs {
		totals[r.Name] += r.Count
	}
	seen := map[string]int{}
	var jacks []Jack
	port := 0
	for _, r := range runs {
		for i := 0; i < r.Count; i++ {
			seen[r.Name]++
			number := seen[r.Name]
			if totals[r.Name] == 1 {
				number = 0
			}
			ports := []int{port}
			if r.Width == "stereo" {
				ports = append(ports, port+1)
			}
			port += len(ports)
			jacks = append(jacks, Jack{Side: side, Index: len(jacks), Name: r.Name, Number: number, Connector: r.Connector, Width: r.Width, Ports: ports})
		}
	}
	return jacks
}

// PortCount is a side's number of signals.
func (p ConnectorProfile) PortCount(side string) int {
	n := 0
	for _, r := range p.runs(side) {
		if r.Width == "stereo" {
			n += 2 * r.Count
		} else {
			n += r.Count
		}
	}
	return n
}

// JackForPort finds the jack holding a port, or false.
func (p ConnectorProfile) JackForPort(side string, port int) (Jack, bool) {
	for _, j := range p.Jacks(side) {
		for _, q := range j.Ports {
			if q == port {
				return j, true
			}
		}
	}
	return Jack{}, false
}

// IsStereoPort reports whether a port belongs to a stereo jack.
func (p ConnectorProfile) IsStereoPort(side string, port int) bool {
	j, ok := p.JackForPort(side, port)
	return ok && j.Width == "stereo"
}

// FirstConnector is the connector of a side's first run, for the legacy
// per-side connector column.
func (p ConnectorProfile) FirstConnector(side string) string {
	runs := p.runs(side)
	if len(runs) == 0 {
		return ""
	}
	return runs[0].Connector
}

// Feeder is the input port feeding an output or link port, or false.
func (p ConnectorProfile) Feeder(to string, port int) (int, bool) {
	for _, r := range p.Routes {
		if r.To == to && r.Port == port {
			return r.From, true
		}
	}
	return 0, false
}

// FedBy lists the output and link ports one input port feeds, outputs
// first, each in port order.
func (p ConnectorProfile) FedBy(in int) []Route {
	var out []Route
	for _, r := range p.Routes {
		if r.From == in {
			out = append(out, r)
		}
	}
	sort.SliceStable(out, func(a, b int) bool {
		if out[a].To != out[b].To {
			return out[a].To == SideOut
		}
		return out[a].Port < out[b].Port
	})
	return out
}

// Validate checks a profile before it is stored.
func (p ConnectorProfile) Validate() error {
	switch p.Kind {
	case ProfileKindDevice, ProfileKindStagebox:
	case ProfileKindYCable:
		if len(p.Inputs)+len(p.Outputs)+len(p.Links)+len(p.Routes) > 0 {
			return errors.New("a Y cable profile has no jacks and no routing")
		}
		return nil
	default:
		return errors.New("profile kind must be device, stagebox or ycable")
	}
	for _, side := range []string{SideIn, SideOut, SideLink} {
		for _, r := range p.runs(side) {
			if r.Count < 1 || r.Count > maxRunCount {
				return fmt.Errorf("a run's count must be 1 to %d", maxRunCount)
			}
			if r.Width != "mono" && r.Width != "stereo" {
				return errors.New("a run's width must be mono or stereo")
			}
			if r.Connector == "" {
				return errors.New("a run needs a connector")
			}
			if r.Name == "" {
				return errors.New("a run needs a name")
			}
		}
	}
	if p.Kind == ProfileKindStagebox {
		if len(p.Links) > 0 || len(p.Routes) > 0 {
			return errors.New("a stagebox has no links and no routing")
		}
		return nil
	}
	in := p.PortCount(SideIn)
	fed := map[[2]int]bool{}
	for _, r := range p.Routes {
		var side int
		switch r.To {
		case SideOut:
			side = 0
		case SideLink:
			side = 1
		default:
			return errors.New("a route goes to out or link")
		}
		if r.Port < 0 || r.Port >= p.PortCount(r.To) {
			return fmt.Errorf("a route names %s port %d, which the device does not have", r.To, r.Port+1)
		}
		if r.From < 0 || r.From >= in {
			return fmt.Errorf("a route names input port %d, which the device does not have", r.From+1)
		}
		key := [2]int{side, r.Port}
		if fed[key] {
			return fmt.Errorf("%s port %d has two feeders", r.To, r.Port+1)
		}
		fed[key] = true
	}
	return nil
}

// SynthesizeProfile describes a box that predates profiles, from its
// stored counts: one mono run per side named In, Out or Link, and the
// routing the signal walks used to guess. Channel per channel when input
// and output counts match, otherwise input 1 to every output; link N fed by
// input N, or by input 1 when there is no input N.
func SynthesizeProfile(kind string, inCount int, inConn string, outCount int, outConn string, linkCount int, linkConn string) ConnectorProfile {
	p := ConnectorProfile{Kind: kind, Inputs: []JackRun{}, Outputs: []JackRun{}, Links: []JackRun{}, Routes: []Route{}}
	run := func(count int, conn, name string) []JackRun {
		if count <= 0 {
			return []JackRun{}
		}
		if conn == "" {
			conn = "xlr"
		}
		return []JackRun{{Count: count, Connector: conn, Width: "mono", Name: name}}
	}
	p.Inputs = run(inCount, inConn, "In")
	p.Outputs = run(outCount, outConn, "Out")
	if kind == ProfileKindStagebox {
		return p
	}
	p.Links = run(linkCount, linkConn, "Link")
	if inCount == 0 {
		return p
	}
	for o := 0; o < outCount; o++ {
		from := 0
		if inCount == outCount {
			from = o
		}
		p.Routes = append(p.Routes, Route{To: SideOut, Port: o, From: from})
	}
	for l := 0; l < linkCount; l++ {
		from := 0
		if l < inCount {
			from = l
		}
		p.Routes = append(p.Routes, Route{To: SideLink, Port: l, From: from})
	}
	return p
}
