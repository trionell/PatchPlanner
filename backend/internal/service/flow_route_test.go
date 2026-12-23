package service

import (
	"fmt"
	"math"
	"math/rand"
	"testing"
	"time"

	"github.com/go-pdf/fpdf"
)

// box builds a node with n jacks on each side at a canvas position.
func testNode(key string, x, y float64, in, out int) FlowNode {
	node := FlowNode{Key: key, Title: key, X: x, Y: y, Footer: "footer"}
	for i := 0; i < in; i++ {
		node.Inputs = append(node.Inputs, FlowPort{Label: fmt.Sprintf("In %d", i+1)})
	}
	for i := 0; i < out; i++ {
		node.Outputs = append(node.Outputs, FlowPort{Label: fmt.Sprintf("Out %d", i+1)})
	}
	return node
}

func edge(fromKey string, fromPort int, toKey string, toPort int) FlowEdge {
	return FlowEdge{
		From: FlowEndpoint{NodeKey: fromKey, Side: SideOut, Port: fromPort},
		To:   FlowEndpoint{NodeKey: toKey, Side: SideIn, Port: toPort},
	}
}

// drawGraph is the path the document takes, with the document's own margins.
func drawGraph(graph FlowGraph) FlowDrawing {
	return DrawFlow(graph, audioMarginLeft+audioMarginRight,
		audioMarginTop+flowHeadMM+flowKeyMM+audioMarginBottom)
}

// stretch is one straight run of a drawn cable, in millimetres.
type stretch struct {
	cable          int
	x1, y1, x2, y2 float64
}

func (s stretch) level() bool { return s.y1 == s.y2 }

// checkDrawing holds a finished drawing to the rules, from its lines alone. It
// asks the router nothing: a check that shares the router's bookkeeping would
// share its mistakes.
func checkDrawing(t *testing.T, graph FlowGraph, drawing FlowDrawing) {
	t.Helper()
	if len(drawing.Cables) != len(graph.Edges) {
		t.Fatalf("drew %d of %d cables", len(drawing.Cables), len(graph.Edges))
	}

	var runs []stretch
	corners := make([][][2]float64, len(drawing.Cables))
	for i, cable := range drawing.Cables {
		for _, p := range cable.Corners() {
			corners[i] = append(corners[i], [2]float64{float64(p.X) * drawing.Pitch, float64(p.Y) * drawing.Pitch})
		}
		for j := 1; j < len(corners[i]); j++ {
			a, b := corners[i][j-1], corners[i][j]
			if a[0] != b[0] && a[1] != b[1] {
				t.Errorf("cable %d has a diagonal run %v-%v", i, a, b)
			}
			runs = append(runs, stretch{i, math.Min(a[0], b[0]), math.Min(a[1], b[1]), math.Max(a[0], b[0]), math.Max(a[1], b[1])})
		}
		// It starts and ends on its own two jacks.
		from, _ := drawing.Box(cable.Edge.From.NodeKey)
		to, _ := drawing.Box(cable.Edge.To.NodeKey)
		first, last := corners[i][0], corners[i][len(corners[i])-1]
		if math.Hypot(first[0]-from.X-from.W, first[1]-from.PortY(SideOut, cable.Edge.From.Port)) > 0.01 {
			t.Errorf("cable %d leaves %v, not its jack", i, first)
		}
		if math.Hypot(last[0]-to.X, last[1]-to.PortY(SideIn, cable.Edge.To.Port)) > 0.01 {
			t.Errorf("cable %d arrives at %v, not its jack", i, last)
		}
	}

	oneJack := func(a, b int) bool { return drawing.Cables[a].SharesJack(drawing.Cables[b]) }
	least := 2 * minPortLabelPt / portLabelPt // half a row at the floor
	for i, a := range runs {
		for _, b := range runs[i+1:] {
			if a.cable == b.cable || a.level() != b.level() || oneJack(a.cable, b.cable) {
				continue
			}
			apart, along := math.Abs(a.y1-b.y1), math.Min(a.x2, b.x2)-math.Max(a.x1, b.x1)
			if !a.level() {
				apart, along = math.Abs(a.x1-b.x1), math.Min(a.y2, b.y2)-math.Max(a.y1, b.y1)
			}
			if along > 0.01 && apart < least-0.01 {
				t.Errorf("cables %d and %d run %.2f mm apart over %.1f mm", a.cable, b.cable, apart, along)
			}
		}
	}
	for i := range corners {
		for j := 1; j+1 < len(corners[i]); j++ {
			p := corners[i][j]
			for _, run := range runs {
				if run.cable == i || oneJack(run.cable, i) {
					continue
				}
				if p[0] > run.x1-0.01 && p[0] < run.x2+0.01 && p[1] > run.y1-0.01 && p[1] < run.y2+0.01 {
					t.Errorf("cable %d turns on cable %d at %v", i, run.cable, p)
				}
			}
		}
	}

	width := drawing.Sheet.W - audioMarginLeft - audioMarginRight
	height := drawing.Sheet.H - audioMarginTop - flowHeadMM - flowKeyMM - audioMarginBottom
	for i, box := range drawing.Boxes {
		if box.X < 0 || box.Y < 0 || box.X+box.W > width || box.Y+box.H > height {
			t.Errorf("%s runs off the sheet", box.Node.Key)
		}
		for _, other := range drawing.Boxes[i+1:] {
			if box.X < other.X+other.W && other.X < box.X+box.W && box.Y < other.Y+other.H && other.Y < box.Y+box.H {
				t.Errorf("%s and %s overlap", box.Node.Key, other.Node.Key)
			}
		}
		for _, run := range runs {
			if run.x1 < box.X+box.W-0.01 && run.x2 > box.X+0.01 && run.y1 < box.Y+box.H-0.01 && run.y2 > box.Y+0.01 {
				t.Errorf("cable %d runs under %s", run.cable, box.Node.Key)
			}
		}
	}
	for _, run := range runs {
		if run.x1 < 0 || run.y1 < 0 || run.x2 > width || run.y2 > height {
			t.Errorf("cable %d runs off the sheet", run.cable)
		}
	}
}

// The checker itself has to be right, or every test here is worthless.
func TestTheCheckerCatchesASharedLineAndASharedTurn(t *testing.T) {
	path := func(points ...GridPoint) []GridPoint { return points }
	graph := FlowGraph{Edges: []FlowEdge{edge("a", 0, "b", 0), edge("a", 1, "b", 1)}}
	for name, second := range map[string][]GridPoint{
		"shared line": path(GridPoint{1, 0}, GridPoint{2, 0}, GridPoint{3, 0}),
		"shared turn": path(GridPoint{2, 4}, GridPoint{2, 3}, GridPoint{2, 2}, GridPoint{3, 2}),
	} {
		drawing := FlowDrawing{Sheet: flowSheets[0], Pitch: 2, Cables: []RoutedCable{
			{graph.Edges[0], path(GridPoint{0, 0}, GridPoint{1, 0}, GridPoint{2, 0}, GridPoint{2, 1}, GridPoint{2, 2}, GridPoint{1, 2})},
			{graph.Edges[1], second},
		}}
		inner := &testing.T{}
		done := make(chan bool)
		go func() { defer close(done); checkDrawing(inner, graph, drawing) }()
		<-done
		if !inner.Failed() {
			t.Errorf("%s was not caught", name)
		}
	}
}

func TestOneCableTurnsTwice(t *testing.T) {
	graph := FlowGraph{
		Nodes: []FlowNode{testNode("a", 0, 0, 0, 4), testNode("b", 600, 100, 4, 0)},
		Edges: []FlowEdge{edge("a", 0, "b", 2)},
	}
	drawing := drawGraph(graph)
	checkDrawing(t, graph, drawing)
	if got := len(drawing.Cables[0].Corners()); got != 4 {
		t.Errorf("corners = %d, want 4 (two jacks and two turns)", got)
	}
}

// One jack feeding two places: the lines may run together, and a dot marks
// where they part.
func TestOneJackFeedingTwoPlacesHasADotWhereItSplits(t *testing.T) {
	graph := FlowGraph{
		Nodes: []FlowNode{testNode("src", 0, 200, 0, 1), testNode("up", 700, 0, 1, 0), testNode("down", 700, 500, 1, 0)},
		Edges: []FlowEdge{edge("src", 0, "up", 0), edge("src", 0, "down", 0)},
	}
	drawing := drawGraph(graph)
	checkDrawing(t, graph, drawing)
	if got := len(drawing.forks()); got != 1 {
		t.Errorf("dots = %d, want 1", got)
	}
}

func TestACableRoutesAroundABoxInTheWay(t *testing.T) {
	graph := FlowGraph{
		Nodes: []FlowNode{testNode("left", 0, 200, 0, 1), testNode("middle", 500, 150, 4, 4), testNode("right", 1000, 200, 1, 0)},
		Edges: []FlowEdge{edge("left", 0, "right", 0)},
	}
	checkDrawing(t, graph, drawGraph(graph))
}

// A swap: the two cables have to cross, and neither may turn where they do.
func TestSwappedCablesCrossCleanly(t *testing.T) {
	graph := FlowGraph{
		Nodes: []FlowNode{testNode("a", 0, 0, 0, 2), testNode("b", 700, 0, 2, 0)},
		Edges: []FlowEdge{edge("a", 0, "b", 1), edge("a", 1, "b", 0)},
	}
	checkDrawing(t, graph, drawGraph(graph))
}

// Thirty cables reversed between two boxes that stand close together: the gap
// opens to hold them, and none goes round the outside.
func TestADenseGapOpens(t *testing.T) {
	graph := FlowGraph{Nodes: []FlowNode{testNode("a", 0, 0, 0, 30), testNode("b", 210, 0, 30, 0)}}
	for i := 0; i < 30; i++ {
		graph.Edges = append(graph.Edges, edge("a", i, "b", 29-i))
	}
	drawing := drawGraph(graph)
	checkDrawing(t, graph, drawing)
	a, _ := drawing.Box("a")
	b, _ := drawing.Box("b")
	for i, cable := range drawing.Cables {
		for _, p := range cable.Points {
			if x := float64(p.X) * drawing.Pitch; x < a.X+a.W-0.01 || x > b.X+0.01 {
				t.Fatalf("cable %d leaves the gap", i)
			}
		}
	}
}

// A sweep over randomly arranged graphs: whatever a planner drags onto the
// canvas, boxes on top of each other and cables running backwards included.
func TestRandomGraphsHoldTheRules(t *testing.T) {
	for seed := int64(1); seed <= 8; seed++ {
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			random := rand.New(rand.NewSource(seed))
			for trial := 0; trial < 25; trial++ {
				count := 2 + random.Intn(9)
				graph := FlowGraph{}
				for i := 0; i < count; i++ {
					graph.Nodes = append(graph.Nodes, testNode(fmt.Sprintf("n%d", i),
						float64(random.Intn(2200)), float64(random.Intn(1200)), 1+random.Intn(14), 1+random.Intn(14)))
				}
				for i := random.Intn(40); i > 0; i-- {
					from, to := graph.Nodes[random.Intn(count)], graph.Nodes[random.Intn(count)]
					graph.Edges = append(graph.Edges, edge(from.Key, random.Intn(len(from.Outputs)), to.Key, random.Intn(len(to.Inputs))))
				}
				checkDrawing(t, graph, drawGraph(graph))
				if t.Failed() {
					t.Fatalf("seed %d trial %d", seed, trial)
				}
			}
		})
	}
}

// campGraph is the shape of the event that brought this drawing about: a wide
// sources rail, a snake and DIs in between, a 32-way box and a desk of 42 rows.
func campGraph() FlowGraph {
	graph := FlowGraph{Nodes: []FlowNode{
		testNode("sources", 0, 910, 0, 39),
		testNode("drums", 628, 163, 9, 9),
		testNode("big", 1317, 345, 30, 30),
		testNode("bass", 627, 960, 1, 1),
		testNode("synth", 627, 1023, 2, 2),
		testNode("di", 390, 1115, 1, 1),
		testNode("snake", 625, 1115, 8, 8),
		testNode("radio", 624, 1335, 4, 4),
		testNode("small", 995, 1453, 6, 6),
		testNode("pc", 788, 1588, 2, 2),
		testNode("desk", 1700, 910, 42, 0),
		testNode("local", 1337, 1581, 5, 5),
	}}
	add := func(from string, first int, to string, at, count int) {
		for i := 0; i < count; i++ {
			graph.Edges = append(graph.Edges, edge(from, first+i, to, at+i))
		}
	}
	add("sources", 0, "drums", 0, 9)
	add("drums", 0, "big", 0, 9)
	add("sources", 9, "bass", 0, 1)
	add("bass", 0, "big", 9, 1)
	add("sources", 10, "synth", 0, 2)
	add("synth", 0, "big", 10, 2)
	add("sources", 12, "di", 0, 1)
	add("di", 0, "snake", 0, 1)
	add("sources", 13, "snake", 1, 5)
	add("sources", 27, "snake", 6, 1)
	add("sources", 33, "snake", 7, 1)
	add("snake", 0, "big", 12, 6)
	add("sources", 18, "big", 18, 5)
	add("sources", 23, "radio", 0, 4)
	add("radio", 0, "big", 23, 4)
	add("snake", 6, "big", 27, 1)
	add("sources", 32, "big", 28, 1)
	add("snake", 7, "big", 29, 1)
	add("sources", 28, "small", 0, 4)
	add("sources", 34, "small", 4, 2)
	add("sources", 36, "pc", 0, 1)
	add("sources", 36, "pc", 1, 1)
	add("pc", 0, "local", 0, 2)
	add("sources", 37, "local", 2, 1)
	add("sources", 37, "local", 3, 1)
	add("sources", 38, "local", 4, 1)
	add("big", 0, "desk", 0, 10)
	add("big", 9, "desk", 10, 1)
	add("big", 10, "desk", 11, 18)
	add("small", 0, "desk", 29, 6)
	add("local", 0, "desk", 35, 4)
	add("big", 28, "desk", 39, 2)
	add("local", 4, "desk", 41, 1)
	return graph
}

func TestAFullEventFitsOneSheet(t *testing.T) {
	graph := campGraph()
	start := time.Now()
	drawing := drawGraph(graph)
	took := time.Since(start)
	checkDrawing(t, graph, drawing)
	if drawing.Sheet.W > 594 {
		t.Errorf("drawn on %s, want A2 or smaller", drawing.Sheet.Name)
	}
	// Generous: it takes about a second, and the export waits for it.
	if took > 15*time.Second {
		t.Errorf("took %v", took)
	}
	t.Logf("%s at %.2f in %v", drawing.Sheet.Name, drawing.Shrink, took)
}

// The drawing never starts a page of its own accord. A label past the page's
// bottom margin once did, and a box printed on a sheet away from its cables.
func TestADrawingStaysOnItsPage(t *testing.T) {
	pdf := fpdf.New("P", "mm", "A4", "")
	tr := pdf.UnicodeTranslatorFromDescriptor("cp1252")
	doc := &audioDoc{pdf: pdf, tr: tr, paper: paperDoc{pdf: pdf, tr: tr, width: 210}}
	doc.writeFlowSection(4, "Signal flow - inputs", campGraph())
	if got := pdf.PageCount(); got != 1 {
		t.Errorf("pages = %d, want 1", got)
	}
}
