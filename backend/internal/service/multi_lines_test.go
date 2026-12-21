package service

import (
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// stage-multi-stereo-lines: a DI's stereo out rides one multi line, and each
// channel behind it reaches the source on its own side.
func TestInputWalkKeepsEachSideThroughAStereoLine(t *testing.T) {
	pair := func(id int64) *int64 { return &id }
	di := domain.InputDevice{ID: 7, Name: "Stereo DI", Profile: &domain.ConnectorProfile{
		Kind:    "device",
		Inputs:  []domain.JackRun{{Count: 2, Connector: "jack", Width: "mono", Name: "In"}},
		Outputs: []domain.JackRun{{Count: 1, Connector: "xlr", Width: "stereo", Name: "Out"}},
		Routes:  []domain.Route{{To: "out", Port: 0, From: 0}, {To: "out", Port: 1, From: 1}},
	}}
	data := audioGraphData{
		sources:   []domain.InputSource{{ID: 1, Name: "Keys L"}, {ID: 2, Name: "Keys R"}},
		channels:  []domain.InputChannel{{ID: 11, ChannelNumber: 1}, {ID: 12, ChannelNumber: 2}},
		inDevices: []domain.InputDevice{di},
		inCables: []domain.InputCable{
			{ID: 1, FromKind: "source", FromID: 1, ToKind: "device", ToID: 7, ToPort: 0},
			{ID: 2, FromKind: "source", FromID: 2, ToKind: "device", ToID: 7, ToPort: 1},
			// The DI's stereo out onto line 5, both sides on one port.
			{ID: 3, FromKind: "device", FromID: 7, FromPort: 0, ToKind: "stage_multi", ToID: 9, ToPort: 4, PairID: pair(3), Shape: "stereo"},
			{ID: 4, FromKind: "device", FromID: 7, FromPort: 1, ToKind: "stage_multi", ToID: 9, ToPort: 4, PairID: pair(3), Shape: "stereo"},
			// Line 5 splits onto two stagebox jacks with a Y.
			{ID: 5, FromKind: "stage_multi", FromID: 9, FromPort: 4, ToKind: "stagebox", ToID: 3, ToPort: 0, PairID: pair(5), Shape: "y"},
			{ID: 6, FromKind: "stage_multi", FromID: 9, FromPort: 4, ToKind: "stagebox", ToID: 3, ToPort: 1, PairID: pair(5), Shape: "y"},
			{ID: 7, FromKind: "stagebox", FromID: 3, FromPort: 0, ToKind: "channel", ToID: 11},
			{ID: 8, FromKind: "stagebox", FromID: 3, FromPort: 1, ToKind: "channel", ToID: 12},
		},
	}
	feeds := inputSourcesByChannel(data)
	if got := feeds[11].name; got != "Keys L" {
		t.Errorf("channel 1 reads %q, want Keys L", got)
	}
	if got := feeds[12].name; got != "Keys R" {
		t.Errorf("channel 2 reads %q, want Keys R", got)
	}
}

// An output carried over a stereo line reaches the device at its far end.
func TestOutputWalkCrossesAStereoLine(t *testing.T) {
	pair := func(id int64) *int64 { return &id }
	phones := domain.OutputDevice{ID: 5, Name: "IEM TX", InputConnectorType: "xlr"}
	data := audioGraphData{
		outputs:     []domain.AudioPatchOutput{{ID: 1, OutputNumber: 1}},
		outDevices:  []domain.OutputDevice{phones},
		stageboxes:  []domain.Stagebox{{ID: 3, Name: "SB"}},
		stageMultis: []domain.StageMulti{{ID: 9, Name: "Loom", Returns: 4}},
		outCables: []domain.OutputCable{
			{ID: 1, FromKind: "mixer", FromID: 1, ToKind: "stagebox", ToID: 3, ToPort: 0},
			{ID: 2, FromKind: "stagebox", FromID: 3, FromPort: 0, ToKind: "stage_multi", ToID: 9, ToPort: 2, PairID: pair(2), Shape: "stereo"},
			{ID: 3, FromKind: "stagebox", FromID: 3, FromPort: 1, ToKind: "stage_multi", ToID: 9, ToPort: 2, PairID: pair(2), Shape: "stereo"},
			{ID: 4, FromKind: "stage_multi", FromID: 9, FromPort: 2, ToKind: "device", ToID: 5, ToPort: 0, PairID: pair(4), Shape: "stereo"},
			{ID: 5, FromKind: "stage_multi", FromID: 9, FromPort: 2, ToKind: "device", ToID: 5, ToPort: 1, PairID: pair(4), Shape: "stereo"},
		},
	}
	end := outputDestinations(data)[1]
	if !end.found || end.destination != "IEM TX" || end.via != "SB, out 1" {
		t.Errorf("end = %+v, want IEM TX via SB, out 1", end)
	}
}

// The flow graph draws a stereo line as a stereo jack, its stereo cable as
// one line, and the rig counts it as one used return.
func TestStereoLineDrawsAsAJackAndCountsOnce(t *testing.T) {
	pair := func(id int64) *int64 { return &id }
	data := audioGraphData{
		outDevices: []domain.OutputDevice{
			{ID: 4, Name: "HP amp", OutputPortCount: 2, Profile: &domain.ConnectorProfile{Kind: "device",
				Outputs: []domain.JackRun{{Count: 1, Connector: "xlr", Width: "stereo", Name: "Out"}}}},
			{ID: 5, Name: "IEM TX", InputPortCount: 2, Profile: &domain.ConnectorProfile{Kind: "device",
				Inputs: []domain.JackRun{{Count: 1, Connector: "xlr", Width: "stereo", Name: "In"}}}},
		},
		stageMultis: []domain.StageMulti{{ID: 9, Name: "Loom", Channels: 8, Returns: 4}},
		outCables: []domain.OutputCable{
			{ID: 2, FromKind: "device", FromID: 4, FromPort: 0, ToKind: "stage_multi", ToID: 9, ToPort: 2, PairID: pair(2), Shape: "stereo"},
			{ID: 3, FromKind: "device", FromID: 4, FromPort: 1, ToKind: "stage_multi", ToID: 9, ToPort: 2, PairID: pair(2), Shape: "stereo"},
			{ID: 4, FromKind: "stage_multi", FromID: 9, FromPort: 2, ToKind: "device", ToID: 5, ToPort: 0, PairID: pair(4), Shape: "stereo"},
			{ID: 5, FromKind: "stage_multi", FromID: 9, FromPort: 2, ToKind: "device", ToID: 5, ToPort: 1, PairID: pair(4), Shape: "stereo"},
		},
	}
	graph := buildOutputGraph(data)
	multi, ok := graph.Node("stage_multi:9")
	if !ok {
		t.Fatal("the multi is not drawn")
	}
	if !multi.Inputs[2].Stereo || !multi.Outputs[2].Stereo || multi.Inputs[1].Stereo {
		t.Errorf("Ret 3 stereo = %v/%v, Ret 2 = %v; want only Ret 3 drawn as a stereo jack", multi.Inputs[2].Stereo, multi.Outputs[2].Stereo, multi.Inputs[1].Stereo)
	}
	if len(graph.Edges) != 2 {
		t.Errorf("edges = %d, want one line for each stereo cable", len(graph.Edges))
	}
	if !strings.Contains(multi.Footer, "1 used") {
		t.Errorf("footer = %q, want one used return", multi.Footer)
	}
	if got := multiPairsUsed(data, 9, false); got != 1 {
		t.Errorf("returns used = %d, want 1", got)
	}
}

// Arriving on R, a group row of the other side is never taken.
func TestSameSideEndsAMissingSide(t *testing.T) {
	pair := int64(4)
	ids := func(c domain.OutputCable) (int64, *int64) { return c.ID, c.PairID }
	left := domain.OutputCable{ID: 4, PairID: &pair, Shape: "y"}
	plain := domain.OutputCable{ID: 7}
	if got := sameSide([]domain.OutputCable{left}, "R", ids); len(got) != 0 {
		t.Errorf("R arriving where only L's row lands: %v, want none", got)
	}
	if got := sameSide([]domain.OutputCable{plain}, "R", ids); len(got) != 1 {
		t.Errorf("a plain row: %v, want it kept", got)
	}
}
