package service

import (
	"fmt"
	"math"
	"sort"
)

// Paper geometry for a drawn signal-flow graph.
//
// These are paper numbers — not the canvas's 200 px box and 18 px row scaled by
// something. The canvas and the document are two renderings of one graph, and
// each has its own metrics; what they share is the *shape* of the arithmetic,
// which is that a box's height is a function of how many jacks it has.
const (
	nodeWidthMM  = 52.0
	nodeHeaderMM = 5.0
	portRowMM    = 4.0
	nodeFooterMM = 3.0

	// Type on a drawn box, in points, at full size.
	portLabelPt  = 6.0
	nodeTitlePt  = 6.4
	nodeFooterPt = 5.6

	// The legibility floor. Below this a port label stops being readable at
	// arm's length, so the drawing takes a larger sheet instead.
	minPortLabelPt = 5.0

	canvasNodePx = 200.0 // frontend NODE_WIDTH, for the natural-density scale
)

// NodeBox is one node placed on paper.
type NodeBox struct {
	Node FlowNode
	// X, Y is the box's top-left corner in millimetres from the drawing's
	// origin. W, H are its size.
	X, Y, W, H float64
}

// PortY is the centre height of one jack on this box, in millimetres.
func (b NodeBox) PortY(side FlowSide, index int) float64 {
	return b.Y + b.header() + b.Node.rowOf(side, index)*b.rowHeight() + b.rowHeight()/2
}

func (b NodeBox) shrink() float64    { return b.W / nodeWidthMM }
func (b NodeBox) header() float64    { return nodeHeaderMM * b.shrink() }
func (b NodeBox) rowHeight() float64 { return portRowMM * b.shrink() }

// FlowSheet is a page size, landscape.
type FlowSheet struct {
	Name string
	W, H float64
}

var flowSheets = []FlowSheet{
	{"A4", 297, 210}, {"A3", 420, 297}, {"A2", 594, 420}, {"A1", 841, 594}, {"A0", 1189, 841},
}

// FlowDrawing is one graph placed and routed, ready to draw.
type FlowDrawing struct {
	Sheet  FlowSheet
	Shrink float64
	// Pitch is the routing grid's step: the least two cables ever sit apart.
	Pitch  float64
	Boxes  []NodeBox
	Cables []RoutedCable
}

// Box returns the placed box with this key.
func (d FlowDrawing) Box(key string) (NodeBox, bool) {
	for _, box := range d.Boxes {
		if box.Node.Key == key {
			return box, true
		}
	}
	return NodeBox{}, false
}

// nodeSize is a box's paper size at a given shrink factor. A node with no
// footer text does not pay for one.
func nodeSize(node FlowNode, shrink float64) (float64, float64) {
	height := nodeHeaderMM + float64(node.drawnRows())*portRowMM
	if node.Footer != "" {
		height += nodeFooterMM
	}
	return nodeWidthMM * shrink, height * shrink
}

// flowPitch is half a jack row, so that every jack, and the middle of a stereo
// jack's two slots, sits on the routing grid.
func flowPitch(shrink float64) float64 { return portRowMM * shrink / 2 }

// maxExtraSheets is how far past A0 the search goes, each step a quarter larger.
const maxExtraSheets = 10

// DrawFlow places and routes a graph on the smallest sheet it reads on.
//
// Never divided: a cable that runs off one page and onto another cannot be
// followed, which is the one thing the drawing is for. Each sheet is tried at
// full size and at the legibility floor, with the gaps between boxes as wide as
// the cables need, a little tighter, and wider. A sheet is good when every cable
// has a line of its own and none had to go round the outside of a box.
//
// marginW and marginH are what the page keeps for itself around the drawing.
func DrawFlow(graph FlowGraph, marginW, marginH float64) FlowDrawing {
	floor := minPortLabelPt / portLabelPt
	var detoured, unrouted *FlowDrawing
	// How many more tries a drawing with a detour is worth. When they do not
	// straighten it, the long way round is the arrangement's own.
	patience := 2

	attempt := func(sheet FlowSheet, shrink, room float64) *FlowDrawing {
		availW, availH := sheet.W-marginW, sheet.H-marginH
		boxes, ok := placeBoxes(graph, availW, availH, shrink, room)
		if !ok {
			return nil
		}
		r := newRouter(graph, boxes, flowPitch(shrink), availW, availH)
		clean := r.run()
		if len(r.paths) != r.wanted {
			return nil
		}
		drawing := &FlowDrawing{Sheet: sheet, Shrink: shrink, Pitch: r.pitch, Boxes: boxes, Cables: r.cables()}
		switch {
		case !clean:
			unrouted = drawing
			return nil
		case r.detours() > 0:
			if detoured == nil {
				detoured = drawing
			}
			patience--
			return nil
		}
		return drawing
	}

	for _, sheet := range flowSheets {
		for _, shrink := range []float64{1, floor} {
			for _, room := range []float64{1, 0.8, 1.6} {
				if drawing := attempt(sheet, shrink, room); drawing != nil {
					return *drawing
				}
				if patience < 0 {
					return *detoured
				}
			}
		}
	}
	if detoured != nil {
		return *detoured
	}
	largest := flowSheets[len(flowSheets)-1]
	for step := 1; step <= maxExtraSheets; step++ {
		grow := math.Pow(1.25, float64(step))
		sheet := FlowSheet{W: math.Round(largest.W * grow), H: math.Round(largest.H * grow)}
		sheet.Name = fmt.Sprintf("%.0f x %.0f mm", sheet.W, sheet.H)
		if drawing := attempt(sheet, floor, 1+0.5*float64(step)); drawing != nil {
			return *drawing
		}
		if detoured != nil {
			return *detoured
		}
	}
	if unrouted != nil {
		return *unrouted
	}
	return FlowDrawing{Sheet: largest, Shrink: 1, Pitch: flowPitch(1)}
}

// edgePitches is the clear band around the drawing, for cables that must leave
// past the outermost box.
const edgePitches = 6

// placeBoxes puts every box on the sheet in the planner's arrangement. Heights
// follow the canvas, closed up when the sheet is short; widths between boxes
// follow the cables. ok is false when they do not fit.
func placeBoxes(graph FlowGraph, availW, availH, shrink, room float64) ([]NodeBox, bool) {
	pitch := flowPitch(shrink)
	margin := edgePitches * pitch
	natural := nodeWidthMM * shrink / canvasNodePx

	minY := math.Inf(1)
	for _, node := range graph.Nodes {
		minY = math.Min(minY, node.Y)
	}
	scaleY := natural * 1.25
	for _, node := range graph.Nodes {
		_, h := nodeSize(node, shrink)
		if dy := node.Y - minY; dy > 0 {
			scaleY = math.Min(scaleY, (availH-h-2*margin)/dy)
		}
	}
	if scaleY < 0 {
		return nil, false
	}

	xs := placeAcross(graph, availW-2*margin, shrink, room)
	boxes := make([]NodeBox, len(graph.Nodes))
	for i, node := range graph.Nodes {
		w, h := nodeSize(node, shrink)
		boxes[i] = NodeBox{
			Node: node,
			X:    math.Round((margin+xs[i])/pitch) * pitch,
			Y:    onGrid((margin+(node.Y-minY)*scaleY)/pitch, pitch, math.Round),
			W:    w,
			H:    h,
		}
	}
	separate(boxes, pitch, room)

	for _, box := range boxes {
		if box.X+box.W > availW-2*pitch || box.Y+box.H > availH-2*pitch {
			return nil, false
		}
	}
	return boxes, true
}

// onGrid is the top of a box whose jacks fall on the grid: the header and half a
// row above the first jack come to three and a half steps.
func onGrid(steps, pitch float64, round func(float64) float64) float64 {
	return (round(steps+0.5) - 0.5) * pitch
}

// separate moves a box down when it stands on, or against, one above it. The
// canvas lets a planner stack boxes; on paper that hides one of them.
func separate(boxes []NodeBox, pitch, room float64) {
	order := make([]int, len(boxes))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(a, b int) bool { return boxes[order[a]].Y < boxes[order[b]].Y })

	aside := 5 * pitch
	gap := math.Max(3, math.Round(3*room)) * pitch
	for position, index := range order {
		box := &boxes[index]
		for moved := true; moved; {
			moved = false
			for _, above := range order[:position] {
				other := boxes[above]
				if other.X < box.X+box.W+aside-epsilon && box.X < other.X+other.W+aside-epsilon &&
					other.Y < box.Y+box.H+gap-epsilon && box.Y < other.Y+other.H+gap-epsilon {
					box.Y = onGrid((other.Y+other.H+gap)/pitch, pitch, math.Ceil)
					moved = true
				}
			}
		}
	}
}

// placeAcross is every box's distance from the drawing's left edge.
//
// Boxes whose widths overlap form a band and keep their offsets inside it. The
// empty strip between two bands is as wide as the cables turning in it need,
// and the sheet's spare width goes to the strips that were wider on the canvas.
func placeAcross(graph FlowGraph, avail, shrink, room float64) []float64 {
	pitch := flowPitch(shrink)
	natural := nodeWidthMM * shrink / canvasNodePx
	width := nodeWidthMM * shrink
	nodes := graph.Nodes

	order := make([]int, len(nodes))
	index := map[string]int{}
	for i, node := range nodes {
		order[i] = i
		index[node.Key] = i
	}
	sort.SliceStable(order, func(a, b int) bool { return nodes[order[a]].X < nodes[order[b]].X })

	band := make([]int, len(nodes))
	offset := make([]float64, len(nodes))
	var widths, gaps []float64
	left, right := 0.0, math.Inf(-1)
	for _, i := range order {
		x := nodes[i].X * natural
		if x > right-pitch {
			if len(widths) > 0 {
				gaps = append(gaps, math.Max(0, x-right))
			}
			widths = append(widths, 0)
			left, right = x, x
		}
		band[i], offset[i] = len(widths)-1, x-left
		right = math.Max(right, x+width)
	}

	// Inside a band, two boxes side by side with a cable between them still
	// need room for it. Pushing one along pushes everything right of it, so the
	// order holds.
	shift, current := 0.0, -1
	for position, i := range order {
		if band[i] != current {
			current, shift = band[i], 0
		}
		between := map[int]int{}
		for _, edge := range graph.Edges {
			from, ok := index[edge.From.NodeKey]
			if ok && edge.To.NodeKey == nodes[i].Key && from != i && band[from] == band[i] {
				between[from]++
			}
		}
		for _, from := range order[:position] {
			if count := between[from]; count > 0 && (nodes[i].X-nodes[from].X)*natural > width*0.8 {
				need := offset[from] + width + (float64(count)*room+6)*pitch
				shift = math.Max(shift, need-offset[i])
			}
		}
		offset[i] += shift
		widths[band[i]] = math.Max(widths[band[i]], offset[i]+width)
	}

	need := make([]float64, len(gaps))
	spare := avail
	for _, w := range widths {
		spare -= w
	}
	want := 0.0
	for g := range gaps {
		need[g] = (float64(turnsInGap(graph, index, band, g, natural, shrink))*room + 8) * pitch
		spare -= need[g]
		want += math.Max(0, gaps[g]-need[g])
	}
	share := 0.0
	if want > 0 && spare > 0 {
		share = math.Min(1, spare/want)
	}

	starts := make([]float64, len(widths))
	for g := range gaps {
		starts[g+1] = starts[g] + widths[g] + need[g] + share*math.Max(0, gaps[g]-need[g])
	}
	xs := make([]float64, len(nodes))
	for i := range xs {
		xs[i] = starts[band[i]] + offset[i]
	}
	return xs
}

// turnsInGap is how many lanes the strip right of band g needs: the most cables
// changing height in it that pass any one height.
func turnsInGap(graph FlowGraph, index map[string]int, band []int, g int, natural, shrink float64) int {
	type end struct {
		y     float64
		delta int
	}
	var ends []end
	var heights [][2]float64
	height := func(e FlowEndpoint) float64 {
		node := graph.Nodes[index[e.NodeKey]]
		return NodeBox{Node: node, Y: node.Y * natural, W: nodeWidthMM * shrink}.PortY(e.Side, e.Port)
	}
	for _, edge := range graph.Edges {
		from, okFrom := index[edge.From.NodeKey]
		to, okTo := index[edge.To.NodeKey]
		if !okFrom || !okTo || !hasPorts(graph, index, edge) || band[to] != g+1 || band[from] > g {
			continue
		}
		a, b := height(edge.From), height(edge.To)
		if math.Abs(a-b) < flowPitch(shrink) {
			continue
		}
		heights = append(heights, [2]float64{a, b})
		ends = append(ends, end{math.Min(a, b), 1}, end{math.Max(a, b), -1})
	}
	sort.Slice(ends, func(a, b int) bool {
		if ends[a].y != ends[b].y {
			return ends[a].y < ends[b].y
		}
		return ends[a].delta > ends[b].delta
	})
	most, now := 0, 0
	for _, e := range ends {
		now += e.delta
		most = max(most, now)
	}
	// Two cables trading heights cannot both turn once: each one's level run
	// lies on the other's. They cross half way instead, which is a second lane.
	for i, a := range heights {
		for j, b := range heights {
			if i != j && math.Abs(a[0]-b[1]) < flowPitch(shrink) && math.Abs(a[1]-b[0]) < flowPitch(shrink) {
				most++
				break
			}
		}
	}
	return most
}

// hasPorts is whether both of a cable's jacks are drawn.
func hasPorts(graph FlowGraph, index map[string]int, edge FlowEdge) bool {
	return edge.From.Port < graph.Nodes[index[edge.From.NodeKey]].PortCount(edge.From.Side) &&
		edge.To.Port < graph.Nodes[index[edge.To.NodeKey]].PortCount(edge.To.Side)
}
