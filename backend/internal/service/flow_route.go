package service

import (
	"math"
	"sort"
)

// Routing cable lines so that every one of them can be followed.
//
// The lines run on a grid half a jack row wide. A grid point holds at most one
// horizontal run and one vertical run, and a turn takes both. That one rule is
// the whole invariant: two cables never share a line, and none turns where
// another passes or turns, which on paper is indistinguishable from a crossing.
// Cables of one jack are the exception. They carry one signal, so they may share
// a stretch, and a dot is drawn where they part.
//
// The method is negotiated congestion, as circuit boards are routed: every cable
// takes its cheapest path, points claimed twice become dearer, and the cables in
// conflict try again until none is left.

// epsilon is the distance below which two coordinates are the same.
const epsilon = 0.05

const (
	costTurn  = 5
	costCross = 4
	// costNearBox keeps lines a little clear of boxes when there is room.
	costNearBox = 1.5
	// costOutside is what each step past the outside of a cable's own two boxes
	// costs, so that no number of crossings makes the long way round attractive.
	costOutside = 10

	routePasses  = 40
	polishPasses = 3
	// stalledPasses is how long the conflicts may go without getting fewer
	// before the sheet is given up as too tight.
	stalledPasses = 10
)

// GridPoint is a point on the routing grid.
type GridPoint struct{ X, Y int }

// RoutedCable is one cable's path, every grid point from jack to jack.
type RoutedCable struct {
	Edge   FlowEdge
	Points []GridPoint
}

// SharesJack is whether two cables meet at a jack, and so may share a line.
func (c RoutedCable) SharesJack(other RoutedCable) bool { return sharesJack(c.Edge, other.Edge) }

func sharesJack(a, b FlowEdge) bool { return a.From == b.From || a.To == b.To }

// Corners is the path's ends and turns.
func (c RoutedCable) Corners() []GridPoint {
	var corners []GridPoint
	for i, p := range c.Points {
		if i > 0 && i+1 < len(c.Points) {
			before, after := c.Points[i-1], c.Points[i+1]
			if (before.X == p.X) == (p.X == after.X) {
				continue
			}
		}
		corners = append(corners, p)
	}
	return corners
}

const (
	alongX = 0
	alongY = 1
)

// steps are the four directions, ordered so that a direction's axis is its
// index modulo two and its two turns are its neighbours.
var steps = [4]GridPoint{{1, 0}, {0, 1}, {-1, 0}, {0, -1}}

type router struct {
	pitch  float64
	w, h   int
	wanted int // cables with both ends drawn

	blocked []bool
	near    []float32
	history []float32
	// used is which cables run along each axis at each point.
	used [2][][]int32

	edges       []FlowEdge
	start, goal []GridPoint // where the free part of each path begins and ends
	fromX, toX  []int       // the box edges the jacks sit on
	paths       [][]GridPoint

	conflictCost float32

	// The search's own state, one entry per point and direction. seen holds the
	// search it was written by, so nothing is cleared between searches.
	cost   []float32
	parent []int32
	seen   []int32
	search int32
	queue  routeQueue
}

func newRouter(graph FlowGraph, boxes []NodeBox, pitch, w, h float64) *router {
	r := &router{pitch: pitch, w: int(w/pitch) + 1, h: int(h/pitch) + 1}
	points := r.w * r.h
	r.blocked = make([]bool, points)
	r.near = make([]float32, points)
	r.history = make([]float32, points)
	r.used[alongX], r.used[alongY] = make([][]int32, points), make([][]int32, points)
	r.cost, r.parent, r.seen = make([]float32, points*4), make([]int32, points*4), make([]int32, points*4)

	cell := func(v float64) int { return int(math.Round(v / pitch)) }
	placed := map[string]NodeBox{}
	for _, box := range boxes {
		placed[box.Node.Key] = box
		left, right := cell(box.X), cell(box.X+box.W)
		top, bottom := int(math.Floor(box.Y/pitch)), int(math.Ceil((box.Y+box.H)/pitch))
		for y := max(0, top-1); y <= min(r.h-1, bottom+1); y++ {
			for x := max(0, left-3); x <= min(r.w-1, right+2); x++ {
				// The point left of a box is its arrowheads'.
				if y >= top && y <= bottom && x >= left-1 && x <= right {
					r.blocked[y*r.w+x] = true
				} else {
					r.near[y*r.w+x] = costNearBox
				}
			}
		}
	}

	for _, edge := range graph.Edges {
		from, okFrom := placed[edge.From.NodeKey]
		to, okTo := placed[edge.To.NodeKey]
		if !okFrom || !okTo || edge.From.Port >= from.Node.PortCount(edge.From.Side) ||
			edge.To.Port >= to.Node.PortCount(edge.To.Side) {
			continue
		}
		// A cable leaves its box on the right and arrives on the left.
		fromX, toX := cell(from.X+from.W), cell(to.X)
		r.edges = append(r.edges, edge)
		r.fromX, r.toX = append(r.fromX, fromX), append(r.toX, toX)
		r.start = append(r.start, GridPoint{fromX + 1, cell(from.PortY(edge.From.Side, edge.From.Port))})
		r.goal = append(r.goal, GridPoint{toX - 2, cell(to.PortY(edge.To.Side, edge.To.Port))})
	}
	r.wanted = len(r.edges)
	return r
}

// run routes every cable. It reports whether each got a line of its own; when a
// cable could not be drawn at all, paths is left empty.
func (r *router) run() bool {
	r.paths = make([][]GridPoint, len(r.edges))
	order := make([]int32, len(r.edges))
	for i := range r.edges {
		order[i] = int32(i)
		if !r.open(r.start[i]) || !r.open(r.goal[i]) {
			r.paths = nil
			return false
		}
	}
	// Short cables first: they have the fewest ways to go.
	reach := func(e int32) int {
		return distance(r.start[e], r.goal[e])
	}
	sort.SliceStable(order, func(a, b int) bool { return reach(order[a]) < reach(order[b]) })

	r.conflictCost = 3
	pending := order
	fewest, stalled := math.MaxInt, 0
	for pass := 0; len(pending) > 0; pass++ {
		if pass == routePasses || stalled == stalledPasses {
			return false
		}
		for _, e := range pending {
			if !r.reroute(e) {
				r.paths = nil
				return false
			}
		}
		pending = r.inConflict(order)
		if stalled++; len(pending) < fewest {
			fewest, stalled = len(pending), 0
		}
		r.conflictCost *= 1.5
	}

	// Every line is its own. The early cables chose before the late ones
	// existed, so let each choose again without touching another.
	r.conflictCost = 1e6
	clear(r.history)
	for pass := 0; pass < polishPasses; pass++ {
		for _, e := range order {
			r.reroute(e)
		}
	}
	return true
}

func (r *router) open(p GridPoint) bool {
	return p.X >= 0 && p.Y >= 0 && p.X < r.w && p.Y < r.h && !r.blocked[p.Y*r.w+p.X]
}

func distance(a, b GridPoint) int { return max(a.X-b.X, b.X-a.X) + max(a.Y-b.Y, b.Y-a.Y) }

// visit calls fn for each point and axis a path uses. A turn uses both.
func (r *router) visit(path []GridPoint, fn func(point, axis int)) {
	for i, p := range path {
		var uses [2]bool
		for _, j := range [2]int{i - 1, i + 1} {
			if j < 0 || j >= len(path) {
				continue
			}
			if path[j].Y == p.Y {
				uses[alongX] = true
			} else {
				uses[alongY] = true
			}
		}
		for axis, use := range uses {
			if use {
				fn(p.Y*r.w+p.X, axis)
			}
		}
	}
}

func (r *router) reroute(e int32) bool {
	r.visit(r.paths[e], func(point, axis int) {
		cables := r.used[axis][point]
		for i, other := range cables {
			if other == e {
				r.used[axis][point] = append(cables[:i], cables[i+1:]...)
				return
			}
		}
	})
	if !r.find(e) {
		return false
	}
	r.visit(r.paths[e], func(point, axis int) {
		r.used[axis][point] = append(r.used[axis][point], e)
	})
	return true
}

// strangers counts the cables of other jacks running along an axis at a point.
func (r *router) strangers(e int32, point, axis int) int {
	count := 0
	for _, other := range r.used[axis][point] {
		if other != e && !sharesJack(r.edges[e], r.edges[other]) {
			count++
		}
	}
	return count
}

// inConflict lists the cables sharing a point they may not, and makes those
// points dearer for every later try.
func (r *router) inConflict(order []int32) []int32 {
	var found []int32
	for _, e := range order {
		conflict := false
		r.visit(r.paths[e], func(point, axis int) {
			if r.strangers(e, point, axis) > 0 {
				conflict = true
				r.history[point] += costNearBox
			}
		})
		if conflict {
			found = append(found, e)
		}
	}
	return found
}

// find is A* over points and directions, from the jack a cable leaves, heading
// right, to the one it reaches, heading right.
func (r *router) find(e int32) bool {
	r.search++
	start, goal := r.start[e], r.goal[e]
	forward := r.runsForward(e)
	estimate := func(point int) float32 {
		p := GridPoint{point % r.w, point / r.w}
		left := distance(p, goal)
		if p.Y != goal.Y {
			left += costTurn
		}
		return float32(left)
	}
	open := r.queue[:0]
	defer func() { r.queue = open }()
	push := func(state int, cost float32, parent int32) {
		if r.seen[state] == r.search && r.cost[state] <= cost {
			return
		}
		r.seen[state], r.cost[state], r.parent[state] = r.search, cost, parent
		open.push(routeState{cost + estimate(state/4), cost, int32(state)})
	}
	push((start.Y*r.w+start.X)*4, 0, -1)
	last := (goal.Y*r.w + goal.X) * 4

	for len(open) > 0 {
		at := open.pop()
		state := int(at.state)
		if at.cost > r.cost[state] {
			continue // a cheaper way here was found since
		}
		if state == last {
			r.paths[e] = r.trace(e, at.state)
			return true
		}
		point, heading := state/4, state%4
		for _, turned := range [2]int{(heading + 1) % 4, (heading + 3) % 4} {
			cost := at.cost + costTurn + float32(r.strangers(e, point, turned%2))*r.conflictCost
			push(point*4+turned, cost, at.state)
		}
		next := GridPoint{point%r.w + steps[heading].X, point/r.w + steps[heading].Y}
		if !r.open(next) {
			continue
		}
		point = next.Y*r.w + next.X
		cost := at.cost + 1 + r.near[point] + r.history[point] +
			float32(r.strangers(e, point, heading%2))*r.conflictCost
		if r.strangers(e, point, 1-heading%2) > 0 {
			cost += costCross
		}
		if forward && (next.X < r.fromX[e] || next.X > r.toX[e]) {
			cost += costOutside
		}
		push(point*4+heading, cost, at.state)
	}
	return false
}

// trace walks the search back to its start and adds the stubs at both jacks.
func (r *router) trace(e, state int32) []GridPoint {
	var back []GridPoint
	for ; state >= 0; state = r.parent[state] {
		p := GridPoint{int(state) / 4 % r.w, int(state) / 4 / r.w}
		if len(back) == 0 || back[len(back)-1] != p {
			back = append(back, p)
		}
	}
	path := make([]GridPoint, 0, len(back)+3)
	for x := r.fromX[e]; x < r.start[e].X; x++ {
		path = append(path, GridPoint{x, r.start[e].Y})
	}
	for i := len(back) - 1; i >= 0; i-- {
		path = append(path, back[i])
	}
	for x := r.goal[e].X + 1; x <= r.toX[e]; x++ {
		path = append(path, GridPoint{x, r.goal[e].Y})
	}
	return path
}

func (r *router) cables() []RoutedCable {
	cables := make([]RoutedCable, len(r.paths))
	for e, path := range r.paths {
		cables[e] = RoutedCable{Edge: r.edges[e], Points: path}
	}
	return cables
}

// runsForward is whether a cable's two boxes stand left to right, with a gap.
func (r *router) runsForward(e int32) bool { return r.goal[e].X >= r.start[e].X }

// detours counts the cables running left to right that still had to go round the
// outside of one of their boxes, because the gap between them was full.
func (r *router) detours() int {
	count := 0
	for e, path := range r.paths {
		if !r.runsForward(int32(e)) {
			continue
		}
		for _, p := range path {
			if p.X < r.fromX[e] || p.X > r.toX[e] {
				count++
				break
			}
		}
	}
	return count
}

type routeState struct {
	total, cost float32
	state       int32
}

// routeQueue is a binary heap, cheapest total first. Written out rather than
// taken from container/heap, whose interface allocates on every push: that was
// half the time a drawing took.
type routeQueue []routeState

func (q *routeQueue) push(s routeState) {
	h := append(*q, s)
	i := len(h) - 1
	for i > 0 {
		up := (i - 1) / 2
		if h[up].total <= s.total {
			break
		}
		h[i] = h[up]
		i = up
	}
	h[i] = s
	*q = h
}

func (q *routeQueue) pop() routeState {
	h := *q
	top, s := h[0], h[len(h)-1]
	h = h[:len(h)-1]
	i := 0
	for {
		down := 2*i + 1
		if down >= len(h) {
			break
		}
		if down+1 < len(h) && h[down+1].total < h[down].total {
			down++
		}
		if s.total <= h[down].total {
			break
		}
		h[i] = h[down]
		i = down
	}
	if len(h) > 0 {
		h[i] = s
	}
	*q = h
	return top
}
