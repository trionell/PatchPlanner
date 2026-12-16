package service

import (
	"fmt"
	"strings"

	"github.com/trionell/patchplanner/internal/domain"
)

// hidePorts takes the jacks a planner has hidden out of a finished graph and
// renumbers the cables' ends to match, so layout, routing and drawing work on
// boxes that simply have fewer jacks. A jack with a cable stays, whatever is
// stored: the canvas draws it too.
func hidePorts(graph FlowGraph, hidden []domain.HiddenPort, name string, outs map[string]int) FlowGraph {
	// Links sit on a device's box after its outs, so their rows start at the out
	// count, and a mark past that count must not land on one. outs holds the
	// out count of each device that has links.
	marks := map[portKey]bool{}
	for _, port := range hidden {
		if port.Graph != name {
			continue
		}
		key := fmt.Sprintf("%s:%d", port.Kind, port.RefID)
		firstLink, hasLinks := outs[key]
		switch port.Side {
		case domain.PortBoth:
			marks[portKey{key, SideIn, port.Port}] = true
			marks[portKey{key, SideOut, port.Port}] = true
		case domain.PortIn:
			marks[portKey{key, SideIn, port.Port}] = true
		case domain.PortOut:
			if !hasLinks || port.Port < firstLink {
				marks[portKey{key, SideOut, port.Port}] = true
			}
		case domain.PortLink:
			marks[portKey{key, SideOut, firstLink + port.Port}] = true
		}
	}
	if len(marks) == 0 {
		return graph
	}

	moved := map[portKey]int{}
	for i := range graph.Nodes {
		node := &graph.Nodes[i]
		passThrough := !strings.HasPrefix(node.Key, "device:")
		inputs, outputs := node.Inputs, node.Outputs
		drop := func(side FlowSide, index int) bool {
			if !marks[portKey{node.Key, side, index}] {
				return false
			}
			if passThrough {
				// In and out are one jack: a cable on either side keeps the row.
				return !inputs[index].Patched && !outputs[index].Patched
			}
			if side == SideIn {
				return !inputs[index].Patched
			}
			return !outputs[index].Patched
		}
		// A stereo jack goes as a whole or not at all, as on the canvas: one
		// side marked, or one side patched, keeps both.
		dropJack := func(side FlowSide, ports []FlowPort, index int) bool {
			jack := ports[index].Jack
			if jack == "" {
				return drop(side, index)
			}
			for other := range ports {
				if ports[other].Jack == jack && !drop(side, other) {
					return false
				}
			}
			return true
		}
		keep := func(side FlowSide, ports []FlowPort) ([]FlowPort, int) {
			var kept []FlowPort
			dropped, last := 0, -1
			for index, port := range ports {
				if dropJack(side, ports, index) {
					dropped++
					continue
				}
				// The links are a run of their own: no gap between the last out and
				// the first link.
				firstLink, hasLinks := outs[node.Key]
				newRun := hasLinks && side == SideOut && index >= firstLink && last < firstLink
				port.Gap = last >= 0 && index-last > 1 && !newRun
				last = index
				moved[portKey{node.Key, side, index}] = len(kept)
				kept = append(kept, port)
			}
			return kept, dropped
		}
		var droppedIn, droppedOut int
		node.Inputs, droppedIn = keep(SideIn, inputs)
		node.Outputs, droppedOut = keep(SideOut, outputs)
		node.Hidden = droppedIn + droppedOut
		if passThrough {
			node.Hidden = droppedIn
		}
		if node.Hidden > 0 {
			node.Footer += fmt.Sprintf(" - %d hidden", node.Hidden)
		}
	}
	for i := range graph.Edges {
		for _, end := range []*FlowEndpoint{&graph.Edges[i].From, &graph.Edges[i].To} {
			if port, ok := moved[portKey{end.NodeKey, end.Side, end.Port}]; ok {
				end.Port = port
			}
		}
	}
	return graph
}
