package service

import (
	"database/sql"
	"fmt"
	"sort"

	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
)

// The audio document draws two signal-flow graphs, and everything downstream of
// this file — layout, routing, drawing — works on the neutral shapes below
// rather than on InputCable/OutputCable directly. That is what lets one renderer
// serve both graphs, and what lets the routing tests build a graph by hand
// without touching the database.
//
// The node set and the port derivation here mirror the canvas exactly, because
// the document's claim is that it draws the picture the planner arranged:
//   - a Sources rail standing for every source (frontend InputGraphCanvas.tsx:335)
//   - one channel rail per desk, plus one for deskless channels
//   - a desk's local jack panel as its own pass-through node
//   - stageboxes, stage multis and devices at the positions they hold
//
// Ports follow lib/inputGraph.ts and lib/outputGraph.ts: a stagebox is sized by
// one count on *both* sides — InputCount on the input graph, OutputCount on the
// output graph (domain.Stagebox's own note says why) — a stage multi by Channels, a stereo source or channel contributes two
// independent ports.

// FlowSide is which column of a box a port sits in.
type FlowSide string

const (
	SideIn  FlowSide = "in"
	SideOut FlowSide = "out"
)

// FlowPort is one jack on one side of one box.
type FlowPort struct {
	Label string
	// Patched is whether any cable reaches this jack. Drawn as a filled or
	// hollow mark — never by colour alone.
	Patched bool
	// Color is the derived channel/output strip colour, empty when the port
	// derives none. Never carries meaning on its own.
	Color string
	// Gap is whether hidden jacks are missing just above this one.
	Gap bool
	// Jack names the stereo jack this port is one side of, empty for a mono
	// jack. Ports sharing a Jack are drawn as one row (collapseStereoJacks).
	Jack string
	// Stereo marks a row that is a whole stereo jack, drawn with a second ring.
	Stereo bool
	// OpenLeg marks a stereo jack whose Y cable has its R leg not landed.
	OpenLeg bool
	// Slot marks a stagebox's desk side opposite a stereo jack: routing, not a
	// jack, so it stays one mono row per port when the jack becomes one row.
	Slot bool
	// Row is where the port sits when its node is Slotted: a stereo jack stands
	// halfway between its two slots.
	Row float64
}

// FlowNode is one box on a drawn graph.
type FlowNode struct {
	// Key is "<kind>:<id>", the same identity the canvas uses for a node.
	Key   string
	Title string
	// Badge is the short kind marker in the header — SB, SM, DEV, DESK, SRC.
	Badge string
	// X and Y are the stored canvas coordinates. Positions are scaled to the
	// page; they are never read as millimetres.
	X, Y float64
	// Desk marks the box every other box is arranged around, drawn heavier.
	Desk bool

	Inputs  []FlowPort
	Outputs []FlowPort
	// Footer states the box's capacity, e.g. "32 in / 24 out - 8 used".
	Footer string
	// Hidden is how many of the box's jacks the planner has hidden.
	Hidden int
	// Run, when set, opens a second run of rows at jack RunStart under a heading
	// row: the desk rail's aux strips (components.md §2, a node's runs). The
	// heading takes one row, so every jack from RunStart on sits a row lower.
	Run *FlowRun
	// Slotted is set when the two sides no longer count rows alike, and every
	// port carries its own Row. SlotRows is then the box's height in rows.
	Slotted  bool
	SlotRows int
}

// FlowRun is a run heading: its name and its fill, e.g. "Aux in", "3/8".
type FlowRun struct {
	Start int
	Label string
	Fill  string
}

// drawnRows is the box's height in rows: its jacks, and a run heading if any.
func (n FlowNode) drawnRows() int {
	if n.Slotted {
		return n.SlotRows
	}
	if n.Run != nil {
		return n.Rows() + 1
	}
	return n.Rows()
}

// rowOf is the drawn row a jack sits on, below the run heading when past it.
func (n FlowNode) rowOf(side FlowSide, index int) float64 {
	if n.Slotted {
		return n.Ports(side)[index].Row
	}
	if n.Run != nil && index >= n.Run.Start {
		return float64(index + 1)
	}
	return float64(index)
}

// FlowEndpoint identifies one end of a cable.
type FlowEndpoint struct {
	NodeKey string
	Side    FlowSide
	Port    int
}

// FlowEdge is one cable.
type FlowEdge struct {
	From FlowEndpoint
	To   FlowEndpoint
	// Pair and Shape carry a stereo cable's or a Y's identity (device-jacks),
	// so a pair landing on one stereo row at each end is drawn as one line.
	Pair  int64
	Shape string
	// Color is the derived strip colour of the signal on this cable, empty
	// when none is derivable. Set by colorCables once the rows are final.
	Color string
}

// FlowGraph is one whole drawing's worth of boxes and cables.
type FlowGraph struct {
	Title string
	Nodes []FlowNode
	Edges []FlowEdge
}

// Node returns the node with this key, and whether it was found.
func (g FlowGraph) Node(key string) (FlowNode, bool) {
	for _, node := range g.Nodes {
		if node.Key == key {
			return node, true
		}
	}
	return FlowNode{}, false
}

// IsEmpty is whether this graph has anything worth drawing. An event is born
// with a desk node carrying no jacks, so "has nodes" is not the same question.
func (g FlowGraph) IsEmpty() bool {
	if len(g.Edges) > 0 {
		return false
	}
	for _, node := range g.Nodes {
		if len(node.Inputs) > 0 || len(node.Outputs) > 0 || node.Hidden > 0 {
			return false
		}
	}
	return true
}

// PortCount is how many jacks this node has on one side.
func (n FlowNode) PortCount(side FlowSide) int { return len(n.Ports(side)) }

// Ports is one side of the box.
func (n FlowNode) Ports(side FlowSide) []FlowPort {
	if side == SideIn {
		return n.Inputs
	}
	return n.Outputs
}

// Rows is the number of port rows the box is drawn with — the taller of its two
// sides, since the sides are drawn beside each other.
// Rows is how many jack rows the box has, not counting a run heading.
func (n FlowNode) Rows() int {
	if len(n.Inputs) > len(n.Outputs) {
		return len(n.Inputs)
	}
	return len(n.Outputs)
}

// The two nodes on the input graph with nowhere to store a position: the Sources
// rail, which stands for every source at once, and the rail for channels
// belonging to no desk. The canvas opens both at these constants
// (InputGraphCanvas.tsx:79-80) and only moves them for the session, so these are
// what a planner sees every time the tab is opened — and therefore what the
// document draws.
const (
	sourcesRailX  = 24.0
	sourcesRailY  = 24.0
	channelRailX  = 1400.0
	deskRailStepY = 220.0
)

// audioGraphData is everything both graph loaders read, fetched once.
type audioGraphData struct {
	sources     []domain.InputSource
	channels    []domain.InputChannel
	inDevices   []domain.InputDevice
	outputs     []domain.AudioPatchOutput
	outDevices  []domain.OutputDevice
	stageboxes  []domain.Stagebox
	stageMultis []domain.StageMulti
	consoles    []domain.Console
	inCables    []domain.InputCable
	outCables   []domain.OutputCable
	// mixes are every desk's mixes, DCAs and mute groups (Slice 48); a
	// channel's MixIDs index into them.
	mixes     []domain.DeskMix
	hidden    []domain.HiddenPort
	itemLabel map[int64]string
}

// loadAudioGraphData fetches every row the document needs, once. The document
// draws two graphs and three tables off the same data, so fetching per section
// would read the same tables five times.
func loadAudioGraphData(database *sql.DB, eventID int64, inventoryID int64) (audioGraphData, error) {
	var data audioGraphData
	var err error

	if data.sources, err = db.ListInputSources(database, eventID); err != nil {
		return data, fmt.Errorf("list input sources: %w", err)
	}
	if data.channels, err = db.ListInputChannels(database, eventID); err != nil {
		return data, fmt.Errorf("list input channels: %w", err)
	}
	if data.inDevices, err = db.ListInputDevices(database, eventID); err != nil {
		return data, fmt.Errorf("list input devices: %w", err)
	}
	if data.outputs, err = db.ListAudioPatchOutputs(database, eventID); err != nil {
		return data, fmt.Errorf("list outputs: %w", err)
	}
	if data.outDevices, err = db.ListOutputDevices(database, eventID); err != nil {
		return data, fmt.Errorf("list output devices: %w", err)
	}
	if data.stageboxes, err = db.ListStageboxes(database, eventID); err != nil {
		return data, fmt.Errorf("list stageboxes: %w", err)
	}
	if data.stageMultis, err = db.ListStageMultis(database, eventID); err != nil {
		return data, fmt.Errorf("list stage multis: %w", err)
	}
	if data.consoles, err = db.ListConsoles(database, eventID); err != nil {
		return data, fmt.Errorf("list consoles: %w", err)
	}
	if data.inCables, err = db.ListInputCables(database, eventID); err != nil {
		return data, fmt.Errorf("list input cables: %w", err)
	}
	if data.outCables, err = db.ListOutputCables(database, eventID); err != nil {
		return data, fmt.Errorf("list output cables: %w", err)
	}
	if data.mixes, err = db.ListDeskMixes(database, eventID); err != nil {
		return data, err
	}

	if data.hidden, err = db.ListHiddenPorts(database, eventID); err != nil {
		return data, err
	}

	data.itemLabel = map[int64]string{}
	items, err := db.ListInventoryItems(database, inventoryID, nil, "", "", true)
	if err != nil {
		return data, fmt.Errorf("list inventory items: %w", err)
	}
	for _, item := range items {
		data.itemLabel[item.ID] = item.Name
	}
	return data, nil
}

// itemName is the catalogue name for an optional item reference, or "" when
// there is none. A reference to an item that is no longer in the catalogue
// resolves to "" rather than to a stale string.
func (d audioGraphData) itemName(id *int64) string {
	if id == nil {
		return ""
	}
	return d.itemLabel[*id]
}

// portKey identifies one jack across a whole graph.
type portKey struct {
	node string
	side FlowSide
	port int
}

// buildInputGraph assembles the input signal-flow graph as it is arranged on the
// canvas. Node kinds, their order and their port derivation mirror
// InputGraphCanvas.tsx and lib/inputGraph.ts.
func buildInputGraph(data audioGraphData) FlowGraph {
	patched := map[portKey]bool{}
	for _, cable := range data.inCables {
		patched[portKey{fmt.Sprintf("%s:%d", cable.FromKind, cable.FromID), SideOut, cable.FromPort}] = true
		patched[portKey{fmt.Sprintf("%s:%d", cable.ToKind, cable.ToID), SideIn, cable.ToPort}] = true
	}
	colors := deriveInputPortColors(data)

	graph := FlowGraph{Title: "Signal flow - inputs"}

	// The Sources rail: one node standing for every source, output side only.
	// data.sources is in the planner's order, and the rail follows it.
	rail := FlowNode{
		Key:   "source:0",
		Title: "Sources",
		Badge: "SRC",
		X:     sourcesRailX,
		Y:     sourcesRailY,
	}
	phantom := 0
	for _, source := range data.sources {
		if source.PhantomPower {
			phantom++
		}
		for _, port := range sourcePortLabels(source) {
			key := portKey{"source:" + itoa(source.ID), SideOut, port.index}
			jack := ""
			if source.Width == "stereo" && source.Jacks == 1 {
				// A one-jack stereo source is one row on the rail.
				jack = "source:" + itoa(source.ID)
				port.label = source.Name
			}
			rail.Outputs = append(rail.Outputs, FlowPort{
				Jack:    jack,
				Label:   port.label,
				Patched: patched[key],
				Color:   colors[key],
			})
		}
	}
	rail.Footer = fmt.Sprintf("%s - %d with 48 V", plural(len(data.sources), "source", "sources"), phantom)
	if len(data.sources) > 0 {
		graph.Nodes = append(graph.Nodes, rail)
	}

	// One channel rail per desk, in the order the canvas places them, then the
	// rail for channels belonging to no desk.
	consoles := append([]domain.Console(nil), data.consoles...)
	sort.SliceStable(consoles, func(i, j int) bool { return consoles[i].ID < consoles[j].ID })
	nextY := sourcesRailY
	for _, desk := range consoles {
		deskChannels := channelsOfDesk(data.channels, &desk.ID)
		y := desk.InputPositionY
		if y == 0 {
			y = nextY
		}
		node := FlowNode{
			Key:   "channel:" + itoa(desk.ID),
			Title: desk.Name,
			Badge: "DESK",
			X:     desk.InputPositionX,
			Y:     y,
			Desk:  true,
		}
		// Aux strips are a run of their own under a heading (components.md §2):
		// sortDeskOrder has put them last, so the run starts at the first.
		model, _ := domain.LookupDeskModel(desk.DeskModel)
		auxStrips := 0
		for _, channel := range deskChannels {
			if channel.StripPool == domain.PoolAux {
				if node.Run == nil {
					node.Run = &FlowRun{Start: len(node.Inputs), Label: "Aux in"}
				}
				auxStrips += model.StripWidth(channel.Width, channel.MixerBehavior)
			}
			for _, port := range channelPortLabels(channel) {
				key := portKey{"channel:" + itoa(channel.ID), SideIn, port.index}
				node.Inputs = append(node.Inputs, FlowPort{
					Label:   port.label,
					Patched: patched[key],
					Color:   channel.Color,
				})
			}
		}
		// The footer counts the main run only: aux strips are not the desk's inputs.
		mainRun := node.Inputs
		if node.Run != nil {
			mainRun = node.Inputs[:node.Run.Start]
			node.Run.Fill = fmt.Sprintf("%d/%d", auxStrips, model.AuxIn)
		}
		node.Footer = fmt.Sprintf("%d / %d patched", countPatched(mainRun), desk.InputCount)
		// A desk with no channels on it is not drawn. Every event is born with
		// an unnamed placeholder desk, and drawing its rail put an empty box
		// on every graph — the canvas keeps it because it is somewhere to
		// patch to, and paper has nothing to patch.
		if len(node.Inputs) > 0 {
			graph.Nodes = append(graph.Nodes, node)
		}
		if y+deskRailStepY > nextY+deskRailStepY {
			nextY = y + deskRailStepY
		} else {
			nextY += deskRailStepY
		}

		// The desk's own jack panel is a second node — a pass-through, the same
		// shape a stagebox has here. No jacks declared, no node.
		if desk.LocalInputCount > 0 {
			local := FlowNode{
				Key:   "console_local:" + itoa(desk.ID),
				Title: desk.Name + " local",
				Badge: "JACKS",
				X:     desk.LocalInputPositionX,
				Y:     desk.LocalInputPositionY,
			}
			for i := 0; i < desk.LocalInputCount; i++ {
				inKey := portKey{"console_local:" + itoa(desk.ID), SideIn, i}
				outKey := portKey{"console_local:" + itoa(desk.ID), SideOut, i}
				local.Inputs = append(local.Inputs, FlowPort{
					Label:   fmt.Sprintf("Local in %d", i+1),
					Patched: patched[inKey],
					Color:   colors[inKey],
				})
				local.Outputs = append(local.Outputs, FlowPort{
					Label:   fmt.Sprintf("To desk %d", i+1),
					Patched: patched[outKey],
					Color:   colors[outKey],
				})
			}
			local.Footer = fmt.Sprintf("%d local jacks - %d used", desk.LocalInputCount, countPatched(local.Inputs))
			graph.Nodes = append(graph.Nodes, local)
		}

		// The rear aux in sockets are a third node, kept apart from the local
		// jacks so neither count takes in the other (D9). No sockets, no node.
		if desk.AuxSocketCount > 0 {
			key := "console_aux:" + itoa(desk.ID)
			aux := FlowNode{
				Key:   key,
				Title: desk.Name + " aux",
				Badge: "AUX",
				X:     desk.AuxInputPositionX,
				Y:     desk.AuxInputPositionY,
			}
			for i := 0; i < desk.AuxSocketCount; i++ {
				aux.Inputs = append(aux.Inputs, portAt(key, SideIn, i, fmt.Sprintf("Aux in %d", i+1), patched, colors))
				aux.Outputs = append(aux.Outputs, portAt(key, SideOut, i, fmt.Sprintf("Aux to desk %d", i+1), patched, colors))
			}
			aux.Footer = fmt.Sprintf("%d aux sockets - %d used", desk.AuxSocketCount, countPatched(aux.Inputs))
			graph.Nodes = append(graph.Nodes, aux)
		}
	}

	orphans := channelsOfDesk(data.channels, nil)
	if len(orphans) > 0 || len(consoles) == 0 {
		node := FlowNode{
			Key:   "channel:0",
			Title: "Channels",
			Badge: "CH",
			X:     channelRailX,
			Y:     nextY,
		}
		for _, channel := range orphans {
			for _, port := range channelPortLabels(channel) {
				key := portKey{"channel:" + itoa(channel.ID), SideIn, port.index}
				node.Inputs = append(node.Inputs, FlowPort{
					Label:   port.label,
					Patched: patched[key],
					Color:   channel.Color,
				})
			}
		}
		node.Footer = plural(len(orphans), "channel", "channels") + " on no desk"
		if len(node.Inputs) > 0 {
			graph.Nodes = append(graph.Nodes, node)
		}
	}

	graph.Nodes = append(graph.Nodes, passThroughNodes(data, patched, colors, true)...)
	graph.Edges = inputEdges(data)
	return colorCables(collapseStereoJacks(hidePorts(graph, data.hidden, domain.GraphInput, inputDeviceOutCounts(data.inDevices))))
}

// buildOutputGraph assembles the output signal-flow graph. Its node set is the
// mixer's bus rail, the same pass-through boxes, and the output devices that
// terminate a run.
func buildOutputGraph(data audioGraphData) FlowGraph {
	patched := map[portKey]bool{}
	for _, cable := range data.outCables {
		patched[portKey{fmt.Sprintf("%s:%d", cable.FromKind, cable.FromID), SideOut, cable.FromPort}] = true
		patched[portKey{fmt.Sprintf("%s:%d", cable.ToKind, cable.ToID), SideIn, cable.ToPort}] = true
	}
	colors := deriveOutputPortColors(data)

	graph := FlowGraph{Title: "Signal flow - outputs"}

	outputs := append([]domain.AudioPatchOutput(nil), data.outputs...)
	sort.SliceStable(outputs, func(i, j int) bool { return outputs[i].OutputNumber < outputs[j].OutputNumber })

	// One rail per desk carrying the outputs that come off it, mirroring the
	// output canvas. Outputs on no desk keep a rail of their own.
	consoles := append([]domain.Console(nil), data.consoles...)
	sort.SliceStable(consoles, func(i, j int) bool { return consoles[i].ID < consoles[j].ID })
	nextY := sourcesRailY
	rails := append([]*domain.Console(nil), nil) // index 0 is the deskless rail
	for i := range consoles {
		rails = append(rails, &consoles[i])
	}
	for _, desk := range rails {
		var deskOutputs []domain.AudioPatchOutput
		for _, output := range outputs {
			if (desk == nil && output.ConsoleID == nil) || (desk != nil && output.ConsoleID != nil && *output.ConsoleID == desk.ID) {
				deskOutputs = append(deskOutputs, output)
			}
		}
		if len(deskOutputs) == 0 {
			continue
		}
		node := FlowNode{Badge: "DESK", Desk: desk != nil}
		if desk != nil {
			node.Key = "mixer:" + itoa(desk.ID)
			node.Title = desk.Name
			node.X = desk.PositionX
			node.Y = desk.PositionY
			if node.Y == 0 {
				node.Y = nextY
			}
			nextY = node.Y + deskRailStepY
		} else {
			node.Key = "mixer:0"
			node.Title = "Outputs"
			node.Badge = "OUT"
			node.X = sourcesRailX
			node.Y = nextY
			nextY += deskRailStepY
		}
		for _, output := range deskOutputs {
			for _, port := range outputPortLabels(output) {
				key := portKey{"mixer:" + itoa(output.ID), SideOut, port.index}
				node.Outputs = append(node.Outputs, FlowPort{
					Label:   port.label,
					Patched: patched[key],
					Color:   output.Color,
				})
			}
		}
		node.Footer = fmt.Sprintf("%d / %d patched", countPatched(node.Outputs), len(node.Outputs))
		if len(node.Outputs) > 0 {
			graph.Nodes = append(graph.Nodes, node)
		}
	}

	// The desk's local jack panel is a node on this graph too, mirrored: an
	// output arrives on the in side from the desk's own routing, and a real
	// cable leaves the out side. Leaving it out dropped every run that goes
	// straight out of the desk's own sockets — six of eight cables on the
	// first real event this was run against.
	for _, desk := range consoles {
		if desk.LocalOutputCount == 0 {
			continue
		}
		key := "console_local:" + itoa(desk.ID)
		local := FlowNode{
			Key:   key,
			Title: desk.Name + " local",
			Badge: "JACKS",
			X:     desk.LocalPositionX,
			Y:     desk.LocalPositionY,
		}
		for i := 0; i < desk.LocalOutputCount; i++ {
			local.Inputs = append(local.Inputs, portAt(key, SideIn, i, fmt.Sprintf("From desk %d", i+1), patched, colors))
			local.Outputs = append(local.Outputs, portAt(key, SideOut, i, fmt.Sprintf("Local out %d", i+1), patched, colors))
		}
		local.Footer = fmt.Sprintf("%d local jacks - %d used", desk.LocalOutputCount, countPatched(local.Outputs))
		graph.Nodes = append(graph.Nodes, local)
	}

	graph.Nodes = append(graph.Nodes, passThroughNodes(data, patched, colors, false)...)

	for _, device := range data.outDevices {
		node := FlowNode{
			Key:   "device:" + itoa(device.ID),
			Title: device.Name,
			Badge: "DEV",
			X:     device.PositionX,
			Y:     device.PositionY,
		}
		key := "device:" + itoa(device.ID)
		node.Inputs = profilePorts(device.Profile, domain.SideIn, key, SideIn, device.InputPortCount, "In", patched, colors)
		node.Outputs = profilePorts(device.Profile, domain.SideOut, key, SideOut, device.OutputPortCount, "Out", patched, colors)
		// Link-out ports daisy-chain one destination device to the next
		// (sub -> sub -> top). They are their own from_kind and are never
		// counted toward OutputPortCount, so they follow the ordinary
		// outputs on the same side of the box.
		node.Outputs = append(node.Outputs, profilePorts(device.Profile, domain.SideLink, "device_link:"+itoa(device.ID), SideOut, device.LinkPortCount, "Link", patched, colors)...)
		node.Footer = fmt.Sprintf("%d in / %d out", device.InputPortCount, device.OutputPortCount)
		if device.LinkPortCount > 0 {
			node.Footer += fmt.Sprintf(" / %d link", device.LinkPortCount)
		}
		graph.Nodes = append(graph.Nodes, node)
	}

	graph.Edges = outputEdges(data)
	return colorCables(collapseStereoJacks(hidePorts(graph, data.hidden, domain.GraphOutput, outputDeviceOutCounts(data.outDevices))))
}

// passThroughNodes builds the boxes signal passes through — stageboxes, stage
// multis, and (on the input graph only) input devices. `input` selects which
// graph's stored position pair to read, since a box holds an independent
// position on each.
func passThroughNodes(data audioGraphData, patched map[portKey]bool, colors map[portKey]string, input bool) []FlowNode {
	var nodes []FlowNode

	for _, box := range data.stageboxes {
		key := "stagebox:" + itoa(box.ID)
		node := FlowNode{Key: key, Title: box.Name, Badge: "SB"}
		if input {
			node.X, node.Y = box.InputPositionX, box.InputPositionY
		} else {
			node.X, node.Y = box.PositionX, box.PositionY
		}
		// One count sizes both sides — domain.Stagebox's own note says why.
		count := box.OutputCount
		if input {
			count = box.InputCount
		}
		jackSide := domain.SideOut
		if input {
			jackSide = domain.SideIn
		}
		for i := 0; i < count; i++ {
			in := portAt(key, SideIn, i, fmt.Sprintf("In %d", i+1), patched, colors)
			out := portAt(key, SideOut, i, fmt.Sprintf("Out %d", i+1), patched, colors)
			// A box's rows keep their plain numbers unless the jack says
			// otherwise: a stereo jack, or a run named for something else.
			if label, jack := jackPortLabel(box.Profile, jackSide, i); jack != "" {
				// Both sides carry the jack, so hiding takes its two ports
				// together; only the jack side is drawn as one row.
				in.Jack, out.Jack = key+":"+jack, key+":"+jack
				if input {
					in.Label, out.Slot = label, true
				} else {
					out.Label, in.Slot = label, true
				}
			} else if label := misleadingJackLabel(box.Profile, jackSide, i); label != "" {
				out.Label = label
			}
			node.Inputs = append(node.Inputs, in)
			node.Outputs = append(node.Outputs, out)
		}
		node.Footer = fmt.Sprintf("%d in / %d out - %d used", box.InputCount, box.OutputCount, countPatched(node.Inputs))
		nodes = append(nodes, node)
	}

	for _, multi := range data.stageMultis {
		// On the output graph a multi is its returns, and one without any is
		// not drawn there at all.
		pairs, noun := multi.Channels, "pair"
		if !input {
			pairs, noun = multi.Returns, "return"
		}
		if !input && pairs == 0 {
			continue
		}
		key := "stage_multi:" + itoa(multi.ID)
		node := FlowNode{Key: key, Title: multi.Name, Badge: "SM"}
		if input {
			node.X, node.Y = multi.InputPositionX, multi.InputPositionY
		} else {
			node.X, node.Y = multi.PositionX, multi.PositionY
		}
		cables := data.outCables
		if input {
			cables = make([]domain.OutputCable, len(data.inCables))
			for i, c := range data.inCables {
				cables[i] = domain.OutputCable(c)
			}
		}
		for i := 0; i < pairs; i++ {
			in := portAt(key, SideIn, i, itoa(int64(i+1)), patched, colors)
			out := portAt(key, SideOut, i, itoa(int64(i+1)), patched, colors)
			// A line carrying a stereo jack's L+R is drawn as a stereo jack
			// (stage-multi-stereo-lines).
			if domain.MultiLineWidth(cables, multi.ID, i) == domain.LineStereo {
				in.Stereo, out.Stereo = true, true
			}
			node.Inputs = append(node.Inputs, in)
			node.Outputs = append(node.Outputs, out)
		}
		node.Footer = fmt.Sprintf("%s - %d used", plural(pairs, noun, noun+"s"), countPatched(node.Inputs))
		nodes = append(nodes, node)
	}

	if input {
		for _, device := range data.inDevices {
			key := "device:" + itoa(device.ID)
			node := FlowNode{Key: key, Title: device.Name, Badge: "DEV", X: device.PositionX, Y: device.PositionY}
			node.Inputs = profilePorts(device.Profile, domain.SideIn, key, SideIn, device.InputPortCount, "In", patched, colors)
			node.Outputs = profilePorts(device.Profile, domain.SideOut, key, SideOut, device.OutputPortCount, "Out", patched, colors)
			node.Outputs = append(node.Outputs, profilePorts(device.Profile, domain.SideLink, "device_link:"+itoa(device.ID), SideOut, device.LinkPortCount, "Link", patched, colors)...)
			node.Footer = fmt.Sprintf("%d in / %d out", device.InputPortCount, device.OutputPortCount)
			if device.LinkPortCount > 0 {
				node.Footer += fmt.Sprintf(" / %d link", device.LinkPortCount)
			}
			nodes = append(nodes, node)
		}
	}

	return nodes
}

func portAt(node string, side FlowSide, index int, label string, patched map[portKey]bool, colors map[portKey]string) FlowPort {
	key := portKey{node, side, index}
	return FlowPort{Label: label, Patched: patched[key], Color: colors[key]}
}

// inputEdges maps every input cable onto the node keys the graph uses. A cable
// whose endpoint names a node that is not drawn — a channel on a desk with no
// rail, say — is dropped, because a line to nowhere is worse than a missing one.
func inputEdges(data audioGraphData) []FlowEdge {
	channelNode := map[int64]string{}
	for _, channel := range data.channels {
		if channel.ConsoleID != nil {
			channelNode[channel.ID] = "channel:" + itoa(*channel.ConsoleID)
		} else {
			channelNode[channel.ID] = "channel:0"
		}
	}
	// A channel rail lists its desk's channels in order, so a cable to
	// channel 7 port 1 lands on the rail's Nth row, not on row 1.
	offset := channelPortOffsets(data.channels)

	linkOffset := map[int64]int{}
	for _, device := range data.inDevices {
		linkOffset[device.ID] = device.OutputPortCount
	}

	var edges []FlowEdge
	for _, cable := range data.inCables {
		from := FlowEndpoint{Side: SideOut, Port: cable.FromPort}
		switch cable.FromKind {
		case "source":
			from.NodeKey = "source:0"
			from.Port = sourcePortOffset(data.sources, cable.FromID) + cable.FromPort
		case "device_link":
			from.NodeKey = "device:" + itoa(cable.FromID)
			from.Port = linkOffset[cable.FromID] + cable.FromPort
		default:
			from.NodeKey = fmt.Sprintf("%s:%d", cable.FromKind, cable.FromID)
		}

		to := FlowEndpoint{Side: SideIn, Port: cable.ToPort}
		switch cable.ToKind {
		case "channel":
			to.NodeKey = channelNode[cable.ToID]
			to.Port = offset[cable.ToID] + cable.ToPort
		default:
			to.NodeKey = fmt.Sprintf("%s:%d", cable.ToKind, cable.ToID)
		}

		if from.NodeKey == "" || to.NodeKey == "" {
			continue
		}
		edges = append(edges, FlowEdge{From: from, To: to, Pair: pairOf(cable.PairID), Shape: cable.Shape})
	}
	return edges
}

// outputEdges is the same mapping on the output graph, where the mixer end is a
// per-desk rail listing that desk's outputs.
func outputEdges(data audioGraphData) []FlowEdge {
	outputNode := map[int64]string{}
	for _, output := range data.outputs {
		if output.ConsoleID != nil {
			outputNode[output.ID] = "mixer:" + itoa(*output.ConsoleID)
		} else {
			outputNode[output.ID] = "mixer:0"
		}
	}
	offset := outputPortOffsets(data.outputs)

	// A device's link-out ports live on the same box as its ordinary outputs,
	// after them.
	linkOffset := map[int64]int{}
	for _, device := range data.outDevices {
		linkOffset[device.ID] = device.OutputPortCount
	}

	var edges []FlowEdge
	for _, cable := range data.outCables {
		from := FlowEndpoint{Side: SideOut, Port: cable.FromPort}
		switch cable.FromKind {
		case "mixer":
			from.NodeKey = outputNode[cable.FromID]
			from.Port = offset[cable.FromID] + cable.FromPort
		case "device_link":
			from.NodeKey = "device:" + itoa(cable.FromID)
			from.Port = linkOffset[cable.FromID] + cable.FromPort
		default:
			from.NodeKey = fmt.Sprintf("%s:%d", cable.FromKind, cable.FromID)
		}
		to := FlowEndpoint{
			NodeKey: fmt.Sprintf("%s:%d", cable.ToKind, cable.ToID),
			Side:    SideIn,
			Port:    cable.ToPort,
		}
		if from.NodeKey == "" || to.NodeKey == "" {
			continue
		}
		edges = append(edges, FlowEdge{From: from, To: to, Pair: pairOf(cable.PairID), Shape: cable.Shape})
	}
	return edges
}

// portLabel pairs a port's index within its node with the text drawn beside it.
type portLabel struct {
	index int
	label string
}

// sourcePortLabels mirrors lib/inputGraph.ts sourcePorts: a stereo source is two
// independent ports, suffixed L and R.
func sourcePortLabels(source domain.InputSource) []portLabel {
	if source.Width == "stereo" {
		return []portLabel{{0, source.Name + " L"}, {1, source.Name + " R"}}
	}
	return []portLabel{{0, source.Name}}
}

// channelPortLabels mirrors lib/inputGraph.ts channelPorts.
func channelPortLabels(channel domain.InputChannel) []portLabel {
	name := channel.ChannelName
	if name == "" {
		name = fmt.Sprintf("Ch %d", channel.ChannelNumber)
	}
	if channel.Width == "stereo" {
		return []portLabel{{0, name + " L"}, {1, name + " R"}}
	}
	return []portLabel{{0, name}}
}

// outputPortLabels mirrors lib/outputGraph.ts mixerPorts.
func outputPortLabels(output domain.AudioPatchOutput) []portLabel {
	name := output.OutputName
	if name == "" {
		name = fmt.Sprintf("Out %d", output.OutputNumber)
	}
	if output.Width == "stereo" {
		return []portLabel{{0, name + " L"}, {1, name + " R"}}
	}
	return []portLabel{{0, name}}
}

// sourcePortOffset is where a source's ports start within the Sources rail.
func sourcePortOffset(sources []domain.InputSource, id int64) int {
	offset := 0
	for _, source := range sources {
		if source.ID == id {
			return offset
		}
		offset += len(sourcePortLabels(source))
	}
	return 0
}

// channelPortOffsets is where each channel's ports start within its desk's rail.
func channelPortOffsets(channels []domain.InputChannel) map[int64]int {
	offsets := map[int64]int{}
	byDesk := map[int64][]domain.InputChannel{}
	for _, channel := range channels {
		var desk int64
		if channel.ConsoleID != nil {
			desk = *channel.ConsoleID
		}
		byDesk[desk] = append(byDesk[desk], channel)
	}
	for _, group := range byDesk {
		sortDeskOrder(group)
		offset := 0
		for _, channel := range group {
			offsets[channel.ID] = offset
			offset += len(channelPortLabels(channel))
		}
	}
	return offsets
}

// outputPortOffsets is the output graph's equivalent.
func outputPortOffsets(outputs []domain.AudioPatchOutput) map[int64]int {
	offsets := map[int64]int{}
	byDesk := map[int64][]domain.AudioPatchOutput{}
	for _, output := range outputs {
		var desk int64
		if output.ConsoleID != nil {
			desk = *output.ConsoleID
		}
		byDesk[desk] = append(byDesk[desk], output)
	}
	for _, group := range byDesk {
		sort.SliceStable(group, func(i, j int) bool { return group[i].OutputNumber < group[j].OutputNumber })
		offset := 0
		for _, output := range group {
			offsets[output.ID] = offset
			offset += len(outputPortLabels(output))
		}
	}
	return offsets
}

// channelsOfDesk returns a desk's channels in console-number order. A nil desk
// selects the channels belonging to none.
func channelsOfDesk(channels []domain.InputChannel, desk *int64) []domain.InputChannel {
	var picked []domain.InputChannel
	for _, channel := range channels {
		switch {
		case desk == nil && channel.ConsoleID == nil:
			picked = append(picked, channel)
		case desk != nil && channel.ConsoleID != nil && *channel.ConsoleID == *desk:
			picked = append(picked, channel)
		}
	}
	sortDeskOrder(picked)
	return picked
}

// sortDeskOrder is a desk rail's row order: channels by number, then aux strips by
// number — the desk keeps them apart, so Aux 1 is not Ch 1's neighbour (user,
// 2026-10-21). The rail and its edge offsets both use it, so they cannot disagree;
// lib/deskStrips orderChannels is the canvas's copy.
func sortDeskOrder(channels []domain.InputChannel) {
	sort.SliceStable(channels, func(i, j int) bool {
		ai, aj := channels[i].StripPool == domain.PoolAux, channels[j].StripPool == domain.PoolAux
		if ai != aj {
			return aj
		}
		return channels[i].ChannelNumber < channels[j].ChannelNumber
	})
}

func countPatched(ports []FlowPort) int {
	count := 0
	for _, port := range ports {
		if port.Patched {
			count++
		}
	}
	return count
}

func itoa(v int64) string { return fmt.Sprintf("%d", v) }

func pairOf(id *int64) int64 {
	if id == nil {
		return 0
	}
	return *id
}

// jackPortLabel is a port's label from its box's profile and the identity of
// the stereo jack it is one side of ("" for a mono jack).
func jackPortLabel(p *domain.ConnectorProfile, side string, port int) (string, string) {
	if p == nil {
		return "", ""
	}
	jack, ok := p.JackForPort(side, port)
	if !ok {
		return "", ""
	}
	if jack.Width != "stereo" {
		return jack.Label(), ""
	}
	return jack.Label(), side + ":" + itoa(int64(jack.Index))
}

// profilePorts lays out one side of a device from its profile: one row per
// port, labelled by its jack, with a stereo jack's two rows tagged so
// collapseStereoJacks draws them as one.
func profilePorts(p *domain.ConnectorProfile, side, key string, flowSide FlowSide, count int, fallback string, patched map[portKey]bool, colors map[portKey]string) []FlowPort {
	ports := make([]FlowPort, 0, count)
	for i := 0; i < count; i++ {
		port := portAt(key, flowSide, i, fmt.Sprintf("%s %d", fallback, i+1), patched, colors)
		if label, jack := jackPortLabel(p, side, i); label != "" {
			port.Label = label
			if jack != "" {
				port.Jack = key + ":" + jack
			}
		}
		ports = append(ports, port)
	}
	return ports
}

func outputDeviceOutCounts(devices []domain.OutputDevice) map[string]int {
	outs := map[string]int{}
	for _, device := range devices {
		outs["device:"+itoa(device.ID)] = device.OutputPortCount
	}
	return outs
}

func inputDeviceOutCounts(devices []domain.InputDevice) map[string]int {
	outs := map[string]int{}
	for _, device := range devices {
		if device.LinkPortCount > 0 {
			outs["device:"+itoa(device.ID)] = device.OutputPortCount
		}
	}
	return outs
}

// collapseStereoJacks draws each stereo jack as one row (device-jacks): the
// adjacent rows sharing a Jack become one Stereo row, every cable end is
// renumbered to match, and a stereo cable's two sides, now landing on the
// same rows, become one line. A Y keeps a line per leg, forking from its
// stereo row; a Y with one leg marks that row OpenLeg.
func collapseStereoJacks(graph FlowGraph) FlowGraph {
	moved := map[portKey]int{}
	for i := range graph.Nodes {
		node := &graph.Nodes[i]
		collapse := func(side FlowSide, ports []FlowPort) []FlowPort {
			var out []FlowPort
			for index, port := range ports {
				if port.Jack != "" && !port.Slot && len(out) > 0 && out[len(out)-1].Jack == port.Jack {
					last := &out[len(out)-1]
					last.Patched = last.Patched || port.Patched
					if last.Color == "" {
						last.Color = port.Color
					}
					moved[portKey{node.Key, side, index}] = len(out) - 1
					continue
				}
				if port.Jack != "" && !port.Slot {
					port.Stereo = true
				}
				moved[portKey{node.Key, side, index}] = len(out)
				out = append(out, port)
			}
			return out
		}
		inputs := collapse(SideIn, node.Inputs)
		outputs := collapse(SideOut, node.Outputs)
		// A run heading counts rows, so it moves with the rows above it.
		if node.Run != nil {
			if start, ok := moved[portKey{node.Key, SideIn, node.Run.Start}]; ok {
				node.Run.Start = start
			}
		}
		node.Inputs, node.Outputs = inputs, outputs
		slotRows(node)
	}

	legs := map[int64]int{}
	for _, edge := range graph.Edges {
		if edge.Pair != 0 {
			legs[edge.Pair]++
		}
	}
	seen := map[[2]FlowEndpoint]bool{}
	var edges []FlowEdge
	for _, edge := range graph.Edges {
		for _, end := range []*FlowEndpoint{&edge.From, &edge.To} {
			if row, ok := moved[portKey{end.NodeKey, end.Side, end.Port}]; ok {
				end.Port = row
			}
		}
		key := [2]FlowEndpoint{edge.From, edge.To}
		if edge.Pair != 0 && seen[key] {
			continue // the stereo cable's other side, already drawn
		}
		seen[key] = true
		if edge.Shape == "y" && legs[edge.Pair] == 1 {
			for _, end := range []FlowEndpoint{edge.From, edge.To} {
				if node, ok := nodeIndex(graph, end.NodeKey); ok {
					ports := graph.Nodes[node].Inputs
					if end.Side == SideOut {
						ports = graph.Nodes[node].Outputs
					}
					if end.Port < len(ports) && ports[end.Port].Stereo {
						ports[end.Port].OpenLeg = true
					}
				}
			}
		}
		edges = append(edges, edge)
	}
	graph.Edges = edges
	return graph
}

// slotRows gives every port of a box with slots its own row: the desk side
// counts them, and a stereo jack stands between the two it is fed by.
func slotRows(node *FlowNode) {
	slots, jacks := node.Inputs, node.Outputs
	if hasSlot(jacks) {
		slots, jacks = jacks, slots
	}
	if !hasSlot(slots) {
		return
	}
	row := 0
	for i := range jacks {
		jacks[i].Row = float64(row)
		row++
		if jacks[i].Stereo {
			jacks[i].Row += 0.5
			row++
		}
	}
	for i := range slots {
		slots[i].Row = float64(i)
	}
	node.Slotted, node.SlotRows = true, max(row, len(slots))
}

func hasSlot(ports []FlowPort) bool {
	for _, port := range ports {
		if port.Slot {
			return true
		}
	}
	return false
}

// colorCables gives each cable the strip colour of the jack it leaves. The rails
// key their colours by source and output, not by row, so this waits until the
// rows are final.
func colorCables(graph FlowGraph) FlowGraph {
	for i := range graph.Edges {
		edge := &graph.Edges[i]
		if node, ok := graph.Node(edge.From.NodeKey); ok && edge.From.Port < node.PortCount(edge.From.Side) {
			edge.Color = node.Ports(edge.From.Side)[edge.From.Port].Color
		}
	}
	return graph
}

func nodeIndex(graph FlowGraph, key string) (int, bool) {
	for i, node := range graph.Nodes {
		if node.Key == key {
			return i, true
		}
	}
	return 0, false
}
