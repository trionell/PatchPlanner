package service

import (
	"bytes"
	"reflect"
	"testing"

	"github.com/go-pdf/fpdf"

	"github.com/trionell/patchplanner/internal/domain"
)

func marks(graph, kind string, id int64, side string, ports ...int) []domain.HiddenPort {
	var out []domain.HiddenPort
	for _, port := range ports {
		out = append(out, domain.HiddenPort{Graph: graph, Kind: kind, RefID: id, Side: side, Port: port})
	}
	return out
}

func labels(ports []FlowPort) []string {
	out := []string{}
	for _, port := range ports {
		label := port.Label
		if port.Gap {
			label = "| " + label
		}
		out = append(out, label)
	}
	return out
}

func TestHiddenJacksLeaveThePassThrough(t *testing.T) {
	data := audioGraphData{
		sources:    []domain.InputSource{{ID: 1, Name: "Kick", Width: "mono"}},
		channels:   []domain.InputChannel{{ID: 3, ChannelNumber: 3, Width: "mono"}},
		stageboxes: []domain.Stagebox{{ID: 1, Name: "SB", InputCount: 10, OutputCount: 4}},
		inCables: []domain.InputCable{
			{FromKind: "source", FromID: 1, ToKind: "stagebox", ToID: 1, ToPort: 8},
			{FromKind: "stagebox", FromID: 1, FromPort: 8, ToKind: "channel", ToID: 3},
		},
		// Jack 9 is patched, so its mark is stale; 11 is past the count; the
		// other graph's marks are its own.
		hidden: append(marks("input", "stagebox", 1, "both", 1, 2, 3, 4, 5, 6, 7, 8, 11), marks("output", "stagebox", 1, "both", 0)...),
	}
	graph := buildInputGraph(data)
	box, _ := graph.Node("stagebox:1")
	if got, want := labels(box.Inputs), []string{"In 1", "| In 9", "In 10"}; !reflect.DeepEqual(got, want) {
		t.Errorf("inputs = %v, want %v", got, want)
	}
	if got, want := labels(box.Outputs), []string{"Out 1", "| Out 9", "Out 10"}; !reflect.DeepEqual(got, want) {
		t.Errorf("outputs = %v, want %v", got, want)
	}
	if want := "10 in / 4 out - 1 used - 7 hidden"; box.Footer != want {
		t.Errorf("footer = %q, want %q", box.Footer, want)
	}
	if len(graph.Edges) != 2 {
		t.Fatalf("edges = %d, want 2", len(graph.Edges))
	}
	for _, end := range []FlowEndpoint{graph.Edges[0].To, graph.Edges[1].From} {
		if end.NodeKey != "stagebox:1" || end.Port != 1 {
			t.Errorf("cable ends at %+v, want row 1, the one labelled 9", end)
		}
	}
	out, _ := buildOutputGraph(data).Node("stagebox:1")
	if got, want := labels(out.Inputs), []string{"In 2", "In 3", "In 4"}; !reflect.DeepEqual(got, want) {
		t.Errorf("output graph = %v, want %v", got, want)
	}
}

func TestHiddenJacksOfADeviceGoSideBySide(t *testing.T) {
	data := audioGraphData{
		outDevices: []domain.OutputDevice{
			{ID: 1, Name: "Amp", InputPortCount: 3, OutputPortCount: 4, LinkPortCount: 2},
			{ID: 2, Name: "Sub", InputPortCount: 1},
		},
		outCables: []domain.OutputCable{{FromKind: "device_link", FromID: 1, FromPort: 1, ToKind: "device", ToID: 2}},
	}
	data.hidden = append(data.hidden, marks("output", "device", 1, "in", 1)...)
	// Out 5 is past the count and must not take Link 1 with it.
	data.hidden = append(data.hidden, marks("output", "device", 1, "out", 2, 3, 4)...)
	// Link 2 is patched.
	data.hidden = append(data.hidden, marks("output", "device", 1, "link", 1)...)
	graph := buildOutputGraph(data)
	amp, _ := graph.Node("device:1")
	if got, want := labels(amp.Inputs), []string{"In 1", "| In 3"}; !reflect.DeepEqual(got, want) {
		t.Errorf("inputs = %v, want %v", got, want)
	}
	if got, want := labels(amp.Outputs), []string{"Out 1", "Out 2", "Link 1", "Link 2"}; !reflect.DeepEqual(got, want) {
		t.Errorf("outputs = %v, want %v", got, want)
	}
	if amp.Hidden != 3 {
		t.Errorf("hidden = %d, want 3", amp.Hidden)
	}
	if from := graph.Edges[0].From; amp.Outputs[from.Port].Label != "Link 2" {
		t.Errorf("link cable leaves %q", amp.Outputs[from.Port].Label)
	}
}

func TestABoxWithEveryJackHiddenIsStillDrawn(t *testing.T) {
	data := audioGraphData{
		stageMultis: []domain.StageMulti{{ID: 1, Name: "Multi", Channels: 2}},
		hidden:      marks("input", "stage_multi", 1, "both", 0, 1),
	}
	graph := buildInputGraph(data)
	if graph.IsEmpty() {
		t.Error("the graph says it is empty")
	}
	layout, _ := LayoutAndRouteFlow(graph, 250, 150)
	if len(layout.Boxes) != 1 || layout.Boxes[0].H != nodeHeaderMM+nodeFooterMM {
		t.Errorf("boxes = %+v", layout.Boxes)
	}
}

func TestAGapIsRuledOnPaper(t *testing.T) {
	lines := func(gap bool) int {
		node := FlowNode{Key: "stagebox:1", Title: "SB", Inputs: []FlowPort{{Label: "In 1"}, {Label: "In 9", Gap: gap}}, Outputs: []FlowPort{{Label: "Out 1"}, {Label: "Out 9", Gap: gap}}}
		pdf := fpdf.New("P", "mm", "A4", "")
		pdf.SetCompression(false)
		pdf.AddPage()
		w, h := nodeSize(node, 1)
		drawFlowNode(pdf, func(s string) string { return s }, NodeBox{Node: node, X: 20, Y: 20, W: w, H: h}, 0, 0)
		var out bytes.Buffer
		if err := pdf.Output(&out); err != nil {
			t.Fatal(err)
		}
		return bytes.Count(out.Bytes(), []byte(" l S"))
	}
	if got := lines(true) - lines(false); got != 2 {
		t.Errorf("a gap adds %d lines, want one on each half", got)
	}
}

func TestAStereoJackIsHiddenWhole(t *testing.T) {
	grid := &domain.ConnectorProfile{
		Kind:   "stagebox",
		Inputs: []domain.JackRun{{Count: 8, Connector: "xlr", Width: "mono", Name: "In"}},
		Outputs: []domain.JackRun{
			{Count: 4, Connector: "xlr", Width: "mono", Name: "Out"},
			{Count: 2, Connector: "trs", Width: "stereo", Name: "HP"},
		},
	}
	data := audioGraphData{
		stageboxes: []domain.Stagebox{{ID: 1, Name: "SB", InputCount: 8, OutputCount: 8, Profile: grid}},
		// A Slice 52 mark on one side of HP 1, and both sides of HP 2.
		hidden: marks("output", "stagebox", 1, "both", 4, 6, 7),
	}
	box, _ := buildOutputGraph(data).Node("stagebox:1")
	got := labels(box.Outputs)
	if len(got) != 5 || got[4] != "HP 1" {
		t.Errorf("outputs = %v, want Out 1-4 and HP 1 whole, HP 2 hidden", got)
	}
	if box.Hidden != 2 {
		t.Errorf("hidden = %d, want 2, both sides of HP 2", box.Hidden)
	}
}
