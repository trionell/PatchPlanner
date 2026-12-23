package service

import (
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// device-jacks in the audio document: routing in the sheet walks, stereo
// jacks as one row, a stereo cable as one line, and a Y's open leg.

func ptr(v int64) *int64 { return &v }

func hpAmp(id int64) domain.OutputDevice {
	p := domain.ConnectorProfile{
		Kind:    domain.ProfileKindDevice,
		Inputs:  []domain.JackRun{{Count: 4, Connector: "xlr", Width: "mono", Name: "In"}},
		Outputs: []domain.JackRun{{Count: 2, Connector: "trs", Width: "stereo", Name: "Out"}},
		Routes:  []domain.Route{{To: "out", Port: 0, From: 0}, {To: "out", Port: 1, From: 1}, {To: "out", Port: 2, From: 2}, {To: "out", Port: 3, From: 3}},
	}
	return domain.OutputDevice{ID: id, Name: "HP amp", Profile: &p, InputPortCount: 4, InputConnectorType: "xlr", OutputPortCount: 4, OutputConnectorType: "trs"}
}

func phones(id int64) domain.OutputDevice {
	p := domain.ConnectorProfile{Kind: domain.ProfileKindDevice, Inputs: []domain.JackRun{{Count: 1, Connector: "trs", Width: "stereo", Name: "In"}}}
	return domain.OutputDevice{ID: id, Name: "Drum phones", Profile: &p, InputPortCount: 2, InputConnectorType: "trs"}
}

func TestOutputGraphDrawsAStereoJackAsOneRow(t *testing.T) {
	data := audioGraphData{
		outDevices: []domain.OutputDevice{hpAmp(1), phones(2)},
		outCables: []domain.OutputCable{
			{ID: 10, FromKind: "device", FromID: 1, FromPort: 0, ToKind: "device", ToID: 2, ToPort: 0, PairID: ptr(10), Shape: "stereo"},
			{ID: 11, FromKind: "device", FromID: 1, FromPort: 1, ToKind: "device", ToID: 2, ToPort: 1, PairID: ptr(10), Shape: "stereo"},
		},
	}
	graph := buildOutputGraph(data)
	amp, ok := graph.Node("device:1")
	if !ok {
		t.Fatal("no HP amp box")
	}
	if len(amp.Inputs) != 4 || len(amp.Outputs) != 2 {
		t.Fatalf("HP amp rows = %d in / %d out, want 4 mono in and 2 stereo out", len(amp.Inputs), len(amp.Outputs))
	}
	if !amp.Outputs[0].Stereo || amp.Outputs[0].Label != "Out 1" || !amp.Outputs[0].Patched {
		t.Errorf("Out 1 row = %+v, want one patched stereo row", amp.Outputs[0])
	}
	if len(graph.Edges) != 1 {
		t.Fatalf("%d lines for one stereo cable, want 1", len(graph.Edges))
	}
	if e := graph.Edges[0]; e.From.Port != 0 || e.To.Port != 0 {
		t.Errorf("stereo line ends at rows %d -> %d, want 0 -> 0", e.From.Port, e.To.Port)
	}
}

func TestHalfLandedYMarksItsOpenLeg(t *testing.T) {
	sb := domain.ConnectorProfile{
		Kind:    domain.ProfileKindStagebox,
		Inputs:  []domain.JackRun{{Count: 8, Connector: "xlr", Width: "mono", Name: "In"}},
		Outputs: []domain.JackRun{{Count: 4, Connector: "xlr", Width: "mono", Name: "Out"}, {Count: 2, Connector: "trs", Width: "stereo", Name: "HP"}},
	}
	data := audioGraphData{
		stageboxes: []domain.Stagebox{{ID: 3, Name: "SB Stage L", InputCount: 8, OutputCount: 8, Profile: &sb}},
		outDevices: []domain.OutputDevice{hpAmp(1)},
		outCables: []domain.OutputCable{
			{ID: 20, FromKind: "stagebox", FromID: 3, FromPort: 4, ToKind: "device", ToID: 1, ToPort: 2, PairID: ptr(20), Shape: "y"},
		},
	}
	graph := buildOutputGraph(data)
	box, _ := graph.Node("stagebox:3")
	if len(box.Outputs) != 6 {
		t.Fatalf("StageGrid rows = %d, want 4 XLR + 2 HP", len(box.Outputs))
	}
	hp := box.Outputs[4]
	if !hp.Stereo || hp.Label != "HP 1" || !hp.OpenLeg {
		t.Errorf("HP 1 row = %+v, want a stereo row with its R leg open", hp)
	}
	// The desk side is routing: every port keeps its row, and the jack stands
	// between its two.
	if len(box.Inputs) != 8 || box.Inputs[4].Stereo || box.Inputs[5].Label != "In 6" {
		t.Errorf("desk side = %+v, want eight mono rows", box.Inputs)
	}
	if hp.Row != 4.5 || box.Outputs[5].Row != 6.5 || box.drawnRows() != 8 {
		t.Errorf("HP 1 at row %v and HP 2 at %v of %d, want 4.5 and 6.5 of 8", hp.Row, box.Outputs[5].Row, box.drawnRows())
	}
	if box.Outputs[0].Label != "Out 1" {
		t.Errorf("plain out reads %q, want Out 1 as before", box.Outputs[0].Label)
	}
}

func TestOutputDestinationNamesTheStereoJack(t *testing.T) {
	sb := domain.ConnectorProfile{
		Kind:    domain.ProfileKindStagebox,
		Inputs:  []domain.JackRun{{Count: 8, Connector: "xlr", Width: "mono", Name: "In"}},
		Outputs: []domain.JackRun{{Count: 4, Connector: "xlr", Width: "mono", Name: "Out"}, {Count: 2, Connector: "trs", Width: "stereo", Name: "HP"}},
	}
	data := audioGraphData{
		outputs:    []domain.AudioPatchOutput{{ID: 5, OutputNumber: 2, Width: "stereo"}},
		stageboxes: []domain.Stagebox{{ID: 3, Name: "SB Stage L", InputCount: 8, OutputCount: 8, Profile: &sb}},
		outDevices: []domain.OutputDevice{phones(2)},
		outCables: []domain.OutputCable{
			{ID: 1, FromKind: "mixer", FromID: 5, FromPort: 0, ToKind: "stagebox", ToID: 3, ToPort: 4, PairID: ptr(1), Shape: "stereo"},
			{ID: 2, FromKind: "mixer", FromID: 5, FromPort: 1, ToKind: "stagebox", ToID: 3, ToPort: 5, PairID: ptr(1), Shape: "stereo"},
			{ID: 3, FromKind: "stagebox", FromID: 3, FromPort: 4, ToKind: "device", ToID: 2, ToPort: 0, PairID: ptr(3), Shape: "stereo"},
			{ID: 4, FromKind: "stagebox", FromID: 3, FromPort: 5, ToKind: "device", ToID: 2, ToPort: 1, PairID: ptr(3), Shape: "stereo"},
		},
	}
	end := outputDestinations(data)[5]
	if end.via != "SB Stage L, HP 1 L" {
		t.Errorf("via = %q, want SB Stage L, HP 1 L", end.via)
	}
	if end.destination != "Drum phones In L" || end.connector != "trs" {
		t.Errorf("destination = %q (%s), want Drum phones In L on trs", end.destination, end.connector)
	}
}

func TestInputFeedFollowsDeviceRouting(t *testing.T) {
	// A stereo-in DI: one stereo input split onto two mono outputs, Out 2
	// fed by the R side. A second DI's Out 1 is fed by nothing.
	split := domain.ConnectorProfile{
		Kind:    domain.ProfileKindDevice,
		Inputs:  []domain.JackRun{{Count: 1, Connector: "trs", Width: "stereo", Name: "In"}},
		Outputs: []domain.JackRun{{Count: 2, Connector: "xlr", Width: "mono", Name: "Out"}},
		Routes:  []domain.Route{{To: "out", Port: 0, From: 0}, {To: "out", Port: 1, From: 1}},
	}
	unrouted := domain.ConnectorProfile{
		Kind:    domain.ProfileKindDevice,
		Inputs:  []domain.JackRun{{Count: 1, Connector: "xlr", Width: "mono", Name: "In"}},
		Outputs: []domain.JackRun{{Count: 1, Connector: "xlr", Width: "mono", Name: "Out"}},
	}
	data := audioGraphData{
		sources: []domain.InputSource{
			{ID: 1, Name: "Tablet", Width: "stereo", Jacks: 1},
			{ID: 2, Name: "Spare", Width: "mono"},
		},
		channels: []domain.InputChannel{{ID: 7, ChannelNumber: 7, Width: "mono"}, {ID: 8, ChannelNumber: 8, Width: "mono"}},
		inDevices: []domain.InputDevice{
			{ID: 4, Name: "Tablet DI", Profile: &split, InputPortCount: 2, OutputPortCount: 2},
			{ID: 6, Name: "Dead DI", Profile: &unrouted, InputPortCount: 1, OutputPortCount: 1},
		},
		inCables: []domain.InputCable{
			{ID: 1, FromKind: "source", FromID: 1, FromPort: 0, ToKind: "device", ToID: 4, ToPort: 0, PairID: ptr(1), Shape: "stereo"},
			{ID: 2, FromKind: "source", FromID: 1, FromPort: 1, ToKind: "device", ToID: 4, ToPort: 1, PairID: ptr(1), Shape: "stereo"},
			{ID: 3, FromKind: "device", FromID: 4, FromPort: 1, ToKind: "channel", ToID: 7, ToPort: 0},
			{ID: 4, FromKind: "source", FromID: 2, FromPort: 0, ToKind: "device", ToID: 6, ToPort: 0},
			{ID: 5, FromKind: "device", FromID: 6, FromPort: 0, ToKind: "channel", ToID: 8, ToPort: 0},
		},
	}
	feeds := inputSourcesByChannel(data)
	if !feeds[7].found || feeds[7].name != "Tablet" {
		t.Errorf("channel 7 feed = %+v, want Tablet through the DI's R side", feeds[7])
	}
	if feeds[8].found {
		t.Errorf("channel 8 feed = %+v, want none: the DI routes nothing to Out", feeds[8])
	}

	graph := buildInputGraph(data)
	rail, _ := graph.Node("source:0")
	if len(rail.Outputs) != 2 || !rail.Outputs[0].Stereo || rail.Outputs[0].Label != "Tablet" {
		t.Errorf("sources rail = %+v, want the tablet as one stereo row", rail.Outputs)
	}
}

// device-jacks 8.6: a stereo mix into a stagebox's HP jack is two lines onto two
// rows, and hiding takes the jack and both its slots.
func TestADeskFeedsAStereoJackThroughTwoSlots(t *testing.T) {
	sb := domain.ConnectorProfile{
		Kind:    domain.ProfileKindStagebox,
		Inputs:  []domain.JackRun{{Count: 8, Connector: "xlr", Width: "mono", Name: "In"}},
		Outputs: []domain.JackRun{{Count: 4, Connector: "xlr", Width: "mono", Name: "Out"}, {Count: 2, Connector: "trs", Width: "stereo", Name: "HP"}},
	}
	data := audioGraphData{
		consoles:   []domain.Console{{ID: 1, Name: "Desk"}},
		outputs:    []domain.AudioPatchOutput{{ID: 5, OutputNumber: 1, OutputName: "Drums", Width: "stereo", ConsoleID: ptr(1), Color: "#ef4444"}},
		stageboxes: []domain.Stagebox{{ID: 3, Name: "SB", InputCount: 8, OutputCount: 8, Profile: &sb}},
		outCables: []domain.OutputCable{
			{ID: 1, FromKind: "mixer", FromID: 5, FromPort: 0, ToKind: "stagebox", ToID: 3, ToPort: 4, PairID: ptr(1), Shape: "stereo"},
			{ID: 2, FromKind: "mixer", FromID: 5, FromPort: 1, ToKind: "stagebox", ToID: 3, ToPort: 5, PairID: ptr(1), Shape: "stereo"},
		},
		hidden: []domain.HiddenPort{
			{Graph: domain.GraphOutput, Kind: "stagebox", RefID: 3, Side: domain.PortBoth, Port: 6},
			{Graph: domain.GraphOutput, Kind: "stagebox", RefID: 3, Side: domain.PortBoth, Port: 7},
		},
	}
	graph := buildOutputGraph(data)
	if len(graph.Edges) != 2 {
		t.Fatalf("%d lines from the desk, want 2", len(graph.Edges))
	}
	for i, cable := range graph.Edges {
		if cable.To.Port != 4+i {
			t.Errorf("line %d lands on row %d, want %d", i, cable.To.Port, 4+i)
		}
		if cable.Color != "#ef4444" {
			t.Errorf("line %d is %q, want the mix's strip colour", i, cable.Color)
		}
	}
	box, _ := graph.Node("stagebox:3")
	if len(box.Inputs) != 6 || len(box.Outputs) != 5 || box.drawnRows() != 6 {
		t.Errorf("rows = %d in, %d out, %d high; want HP 2 gone with both its slots", len(box.Inputs), len(box.Outputs), box.drawnRows())
	}
	checkDrawing(t, graph, drawGraph(graph))
}
