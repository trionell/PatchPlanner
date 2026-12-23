package service

import (
	"fmt"
	"math"
	"testing"
)

func TestNodeSizeIsAFunctionOfItsJacks(t *testing.T) {
	cases := []struct {
		name   string
		rows   int
		footer string
		want   float64
	}{
		{"no jacks, no footer", 0, "", nodeHeaderMM},
		{"no jacks, footer", 0, "8 in / 8 out", nodeHeaderMM + nodeFooterMM},
		{"one jack", 1, "x", nodeHeaderMM + portRowMM + nodeFooterMM},
		{"a full stagebox", 32, "x", nodeHeaderMM + 32*portRowMM + nodeFooterMM},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			node := testNode("n", 0, 0, test.rows, 0)
			node.Footer = test.footer
			width, height := nodeSize(node, 1)
			if width != nodeWidthMM {
				t.Errorf("width = %v, want %v", width, nodeWidthMM)
			}
			if math.Abs(height-test.want) > 0.001 {
				t.Errorf("height = %v, want %v", height, test.want)
			}
		})
	}

	// A box is drawn from its two sides side by side, so its height comes from
	// the taller one and not from their sum.
	node := testNode("n", 0, 0, 3, 8)
	_, height := nodeSize(node, 1)
	if want := nodeHeaderMM + 8*portRowMM + nodeFooterMM; math.Abs(height-want) > 0.001 {
		t.Errorf("mixed-side height = %v, want %v (the taller side)", height, want)
	}
}

func TestPortYWalksDownTheBox(t *testing.T) {
	box := NodeBox{Node: testNode("n", 0, 0, 4, 0), X: 10, Y: 20, W: nodeWidthMM, H: 24}
	first := box.PortY(SideIn, 0)
	second := box.PortY(SideIn, 1)
	if got := second - first; math.Abs(got-portRowMM) > 0.001 {
		t.Errorf("jacks are %v apart, want the row height %v", got, portRowMM)
	}
	if first <= box.Y+nodeHeaderMM {
		t.Errorf("the first jack at %v is inside the header", first)
	}
}

func TestThePlacementKeepsTheArrangement(t *testing.T) {
	graph := FlowGraph{Nodes: []FlowNode{
		testNode("left", 100, 500, 0, 4),
		testNode("middle", 800, 100, 4, 4),
		testNode("right", 1500, 900, 4, 0),
	}}
	drawing := drawGraph(graph)

	left, _ := drawing.Box("left")
	middle, _ := drawing.Box("middle")
	right, _ := drawing.Box("right")
	if !(left.X < middle.X && middle.X < right.X) {
		t.Errorf("the left-to-right order changed: %v, %v, %v", left.X, middle.X, right.X)
	}
	if !(middle.Y < left.Y && left.Y < right.Y) {
		t.Errorf("the top-to-bottom order changed: %v, %v, %v", middle.Y, left.Y, right.Y)
	}
	if drawing.Sheet.Name != "A4" {
		t.Errorf("a three-box graph took %s", drawing.Sheet.Name)
	}
}

// A graph the planner pushed into negative coordinates is placed the same way
// as one that starts at the origin — the arrangement is what matters, not where
// its numbers happen to start.
func TestNegativeCanvasCoordinatesArePlacedTheSame(t *testing.T) {
	one := drawGraph(FlowGraph{Nodes: []FlowNode{
		testNode("a", 0, 0, 0, 3),
		testNode("b", 700, 200, 3, 0),
	}})
	two := drawGraph(FlowGraph{Nodes: []FlowNode{
		testNode("a", -900, -400, 0, 3),
		testNode("b", -200, -200, 3, 0),
	}})
	for _, key := range []string{"a", "b"} {
		first, _ := one.Box(key)
		second, _ := two.Box(key)
		if math.Abs(first.X-second.X) > 0.001 || math.Abs(first.Y-second.Y) > 0.001 {
			t.Errorf("%s placed at (%v,%v) and (%v,%v)", key, first.X, first.Y, second.X, second.Y)
		}
	}
}

// A graph too big for one size takes the next, whole, and its labels never go
// under the floor.
func TestALargeGraphTakesALargerSheet(t *testing.T) {
	last := 0.0
	for _, count := range []int{2, 6, 14, 60} {
		graph := FlowGraph{}
		for i := 0; i < count; i++ {
			graph.Nodes = append(graph.Nodes, testNode(
				fmt.Sprintf("n%d", i), float64((i%10)*450), float64((i/10)*800), 24, 24))
		}
		drawing := drawGraph(graph)
		if drawing.Sheet.W < last {
			t.Errorf("%d boxes took %s, smaller than fewer boxes did", count, drawing.Sheet.Name)
		}
		last = drawing.Sheet.W
		if got := portLabelPt * drawing.Shrink; got < minPortLabelPt-0.001 {
			t.Errorf("jack labels would print at %.2f pt, below the %v pt floor", got, minPortLabelPt)
		}
		if len(drawing.Boxes) != count {
			t.Errorf("%d of %d boxes placed", len(drawing.Boxes), count)
		}
		checkDrawing(t, graph, drawing)
	}
	if last <= 297 {
		t.Error("sixty full stageboxes stayed on A4")
	}
}

// The canvas lets a planner leave boxes on top of each other. On paper that
// would hide a box and lay cables over one another, so they are moved apart.
func TestStackedBoxesAreMovedApart(t *testing.T) {
	graph := FlowGraph{Nodes: []FlowNode{testNode("desk", 0, 100, 0, 4)}}
	for i := 0; i < 4; i++ {
		key := fmt.Sprintf("spk%d", i)
		graph.Nodes = append(graph.Nodes, testNode(key, 900, 150, 1, 0))
		graph.Edges = append(graph.Edges, edge("desk", i, key, 0))
	}
	drawing := drawGraph(graph)
	checkDrawing(t, graph, drawing)
	if drawing.Sheet.Name != "A4" {
		t.Errorf("five small boxes took %s", drawing.Sheet.Name)
	}
}
