package service

import (
	"fmt"
	"sort"
	"strings"

	"github.com/go-pdf/fpdf"
	"github.com/trionell/patchplanner/internal/domain"
)

// The four table sections and the two drawn ones.
//
// The Chain column is gone from both patch sheets. It held an entire signal
// path as an arrow-joined string, squeezed every other column to do it, and
// still could not be read. The space it gives up is what the source and
// destination columns needed all along, and the path itself is now drawn in
// sections 4 and 5.

// writeInputPatch is section 1: every channel with the source feeding it.
func (d *audioDoc) writeInputPatch(data audioGraphData) {
	channels := append([]domain.InputChannel(nil), data.channels...)
	sort.SliceStable(channels, func(i, j int) bool {
		return channels[i].ChannelNumber < channels[j].ChannelNumber
	})

	d.writeSectionHead(1, "Input patch", plural(len(channels), "channel", "channels"))
	if len(channels) == 0 {
		d.writeEmptySection("No input channels on this event.")
		return
	}

	d.writeTableHeader(inputColumns,
		[]string{"Ch", "Name", "W", "Source", "Microphone / DI", "Stand", "48 V", "Conn", "Buses"},
		[]string{"R", "L", "C", "L", "L", "L", "C", "L", "L"})

	sources := inputSourcesByChannel(data)

	for _, channel := range channels {
		feed := sources[channel.ID]
		d.writeStripe(channel.Color)

		width := "M"
		if channel.Width == "stereo" {
			width = "S"
		}
		cells := []string{
			fmt.Sprintf("%d", channel.ChannelNumber),
			channel.ChannelName,
			width,
			feed.name,
			feed.mic,
			feed.stand,
			"",
			feed.connector,
			busLabel(data, channel),
		}
		aligns := []string{"R", "L", "C", "L", "L", "L", "C", "L", "L"}

		d.pdf.SetFont("Helvetica", "", 7.5)
		for i, value := range cells {
			border := "B"
			// The channel number carries the colour stripe, so its own cell is
			// indented past it.
			if i == 0 {
				d.pdf.CellFormat(1.8, audioRowHeight, "", border, 0, "L", false, 0, "")
				d.pdf.CellFormat(inputColumns[i]-1.8, audioRowHeight,
					d.tr(value), border, 0, aligns[i], false, 0, "")
				continue
			}
			if i == 6 {
				// 48 V is a drawn square, never a character: a bullet that
				// cp1252 cannot represent comes out as a full stop, and a full
				// stop in this column would read as "no".
				x, y := d.pdf.GetX(), d.pdf.GetY()
				d.pdf.CellFormat(inputColumns[i], audioRowHeight, "", border, 0, "C", false, 0, "")
				if feed.phantom {
					d.pdf.SetFillColor(17, 17, 17)
					d.pdf.Rect(x+inputColumns[i]/2-0.8, y+audioRowHeight/2-0.8, 1.6, 1.6, "F")
				}
				continue
			}
			d.pdf.CellFormat(inputColumns[i], audioRowHeight,
				d.tr(truncatePDF(d.pdf, value, inputColumns[i]-1.6)),
				border, boolToInt(i == len(cells)-1), aligns[i], false, 0, "")
		}

		note := channel.Notes
		if !feed.found {
			// A gap is stated in words. Nine empty cells is not a statement.
			note = strings.TrimSpace("Nothing patched into this channel. " + note)
		}
		d.writeNoteLine(1.8, note)
	}

	d.writeLegend([]string{
		"W - M mono, S stereo",
		"Buses - groups upright, DCAs italic",
		"A filled square marks phantom power",
		"The colour bar repeats the channel strip colour",
	})
}

// writeOutputPatch is section 2: every output and where it ends up.
func (d *audioDoc) writeOutputPatch(data audioGraphData) {
	outputs := append([]domain.AudioPatchOutput(nil), data.outputs...)
	sort.SliceStable(outputs, func(i, j int) bool {
		return outputs[i].OutputNumber < outputs[j].OutputNumber
	})

	d.writeSectionHead(2, "Output patch", plural(len(outputs), "output", "outputs"))
	if len(outputs) == 0 {
		d.writeEmptySection("No outputs on this event.")
		return
	}

	d.writeTableHeader(outputColumns,
		[]string{"Out", "Name", "Type", "W", "Destination", "Via", "Conn"},
		[]string{"R", "L", "L", "C", "L", "L", "L"})

	ends := outputDestinations(data)

	for _, output := range outputs {
		end := ends[output.ID]
		d.writeStripe(output.Color)

		width := "M"
		if output.Width == "stereo" {
			width = "S"
		}
		cells := []string{
			fmt.Sprintf("%d", output.OutputNumber),
			output.OutputName,
			output.OutputType,
			width,
			end.destination,
			end.via,
			end.connector,
		}
		aligns := []string{"R", "L", "L", "C", "L", "L", "L"}

		d.pdf.SetFont("Helvetica", "", 7.5)
		for i, value := range cells {
			if i == 0 {
				d.pdf.CellFormat(1.8, audioRowHeight, "", "B", 0, "L", false, 0, "")
				d.pdf.CellFormat(outputColumns[i]-1.8, audioRowHeight, d.tr(value), "B", 0, aligns[i], false, 0, "")
				continue
			}
			d.pdf.CellFormat(outputColumns[i], audioRowHeight,
				d.tr(truncatePDF(d.pdf, value, outputColumns[i]-1.6)),
				"B", boolToInt(i == len(cells)-1), aligns[i], false, 0, "")
		}

		note := output.Notes
		if !end.found {
			note = strings.TrimSpace("Patched at the desk but no cable leaves it. " + note)
		}
		d.writeNoteLine(1.8, note)
	}

	d.writeLegend([]string{
		"W - M mono, S stereo",
		"Destination is the far end of the chain; Via is the box it leaves the desk through",
		"The colour bar repeats the output strip colour",
	})
}

// writeRig is section 3: the boxes the patch runs on, and how much of each is
// spoken for. It sits between the tables and the drawings because both refer to
// it — the Via column names these boxes, and so does every drawn node.
func (d *audioDoc) writeRig(data audioGraphData) {
	rig := buildRig(data)

	d.writeSectionHead(3, "Stage rig", plural(len(rig.Rows), "box", "boxes"))
	if len(rig.Rows) == 0 {
		d.writeEmptySection("No stageboxes, multis, devices or desks on this event.")
		return
	}

	d.writeTableHeader(rigColumns,
		[]string{"Box", "Catalogue item", "Kind", "Connection", "In", "Out", "Spare"},
		[]string{"L", "L", "L", "L", "R", "R", "R"})

	for _, row := range rig.Rows {
		cells := []string{
			row.Name,
			row.Item,
			row.Kind,
			row.Connection,
			fmt.Sprintf("%d / %d", row.InUsed, row.InInstalled),
			fmt.Sprintf("%d / %d", row.OutUsed, row.OutInstalled),
			fmt.Sprintf("%d in, %d out", row.SpareIn(), row.SpareOut()),
		}
		aligns := []string{"L", "L", "L", "L", "R", "R", "R"}
		d.pdf.SetFont("Helvetica", "", 7.5)
		for i, value := range cells {
			if i == 0 {
				d.pdf.SetFont("Helvetica", "B", 7.5)
			}
			d.pdf.CellFormat(rigColumns[i], audioRowHeight,
				d.tr(truncatePDF(d.pdf, value, rigColumns[i]-1.6)),
				"B", boolToInt(i == len(cells)-1), aligns[i], false, 0, "")
			if i == 0 {
				d.pdf.SetFont("Helvetica", "", 7.5)
			}
		}
		d.writeNoteLine(1.8, row.Note)
	}

	// The answer to the question a rig list provokes: does one more input fit?
	d.pdf.Ln(0.8)
	d.pdf.SetLineWidth(0.35)
	y := d.pdf.GetY()
	d.pdf.Line(audioMarginLeft, y, 210-audioMarginRight, y)
	d.pdf.SetLineWidth(0.2)
	d.pdf.Ln(1)
	d.pdf.SetFont("Helvetica", "", 7)
	d.pdf.CellFormat(0, 4, d.tr(fmt.Sprintf(
		"%s - %d of %d input jacks and %d of %d output jacks in use.",
		plural(len(rig.Rows), "box", "boxes"),
		rig.TotalInUsed, rig.TotalInInstalled,
		rig.TotalOutUsed, rig.TotalOutInstalled)), "", 1, "L", false, 0, "")

	d.writeLegend([]string{
		"In and Out are patched jacks over installed jacks",
		"A console's figures exclude its local panel, which is stated beneath it",
		"No location column - the application stores canvas placement, not where a box stands",
	})
}

// writeFlowSection is a drawing: its own landscape page, or several when the
// graph will not fit one legibly.
func (d *audioDoc) writeFlowSection(number int, title string, graph FlowGraph) {
	d.section = title
	d.repeatHeader = nil

	if graph.IsEmpty() {
		d.pdf.AddPage()
		d.writeSectionHead(number, title, "")
		d.writeEmptySection("Nothing is patched on this graph.")
		return
	}

	// The drawing changes orientation, which is the one reason a section starts
	// a fresh page anywhere in this document.
	blockH := 210.0 - audioMarginTop - audioMarginBottom - 14
	// Placed, routed, then measured with its cables included — see
	// LayoutAndRouteFlow.
	layout, routing := LayoutAndRouteFlow(graph, audioLandscapeBlockW, blockH)

	for index, tile := range layout.Tiles {
		// The size is given portrait-first whatever the orientation: fpdf
		// swaps Wd and Ht itself for "L". Passing 297x210 here produced a
		// 210 mm wide page, and every box past that fell off the edge.
		d.pdf.AddPageFormat("L", fpdf.SizeType{Wd: 210, Ht: 297})
		// No SetY here. fpdf has already run the header function, which drew
		// the running head; starting again at the top margin printed the
		// section title straight through it.
		drawFlowTitle(d.pdf, d.tr, number, title, layout, index, len(layout.Tiles))
		originY := d.pdf.GetY() + 2

		// A tile is a window onto the plane, so the drawing is clipped to it.
		// Without this every page draws the whole graph at its own offset and
		// boxes belonging to other sheets bleed in at the edges.
		d.pdf.ClipRect(audioMarginLeft, originY, audioLandscapeBlockW, blockH, false)
		drawFlowTile(d.pdf, d.tr, graph, layout, routing, audioMarginLeft, originY, tile)
		d.pdf.ClipEnd()

		drawFlowKey(d.pdf, d.tr, graph, 297-audioMarginRight-46, 210-audioMarginBottom-11)
	}
}

// inputFeed is what the input patch prints about the source reaching a channel.
type inputFeed struct {
	found     bool
	name      string
	mic       string
	stand     string
	connector string
	phantom   bool
}

// inputSourcesByChannel walks the cable graph backward from each channel to the
// source feeding it. A channel fed through a stagebox, a multi or a DI reaches
// the same source; only the path differs, and the path is section 4's job.
func inputSourcesByChannel(data audioGraphData) map[int64]inputFeed {
	// Cables arriving at each port, for the backward walk.
	incoming := map[portKey][]domain.InputCable{}
	for _, cable := range data.inCables {
		key := portKey{fmt.Sprintf("%s:%d", cable.ToKind, cable.ToID), SideIn, cable.ToPort}
		incoming[key] = append(incoming[key], cable)
	}
	sourceByID := map[int64]domain.InputSource{}
	for _, source := range data.sources {
		sourceByID[source.ID] = source
	}
	deviceByID := map[int64]domain.InputDevice{}
	for _, device := range data.inDevices {
		deviceByID[device.ID] = device
	}

	// role is the side (L or R) of the cable the walk arrived on, so a stage
	// multi line carrying a stereo cable hands each side its own side
	// (stage-multi-stereo-lines). The guard is per side for the same reason.
	var walk func(node string, port int, role string, guard map[portKey]bool) (domain.InputSource, bool)
	walk = func(node string, port int, role string, guard map[portKey]bool) (domain.InputSource, bool) {
		key := portKey{node + "/" + role, SideIn, port}
		if guard[key] {
			return domain.InputSource{}, false
		}
		guard[key] = true
		for _, cable := range sameSide(incoming[portKey{node, SideIn, port}], role, func(c domain.InputCable) (int64, *int64) { return c.ID, c.PairID }) {
			if cable.FromKind == "source" {
				if source, ok := sourceByID[cable.FromID]; ok {
					return source, true
				}
				continue
			}
			// A pass-through box carries port N in to port N out. A device
			// carries whichever input its routing says feeds this output, and
			// a chain ends at an output nothing feeds (device-jacks).
			prev := fmt.Sprintf("%s:%d", cable.FromKind, cable.FromID)
			upstream := cable.FromPort
			if cable.FromKind == "device_link" {
				continue // a link never reaches a channel
			}
			if cable.FromKind == "device" {
				device, ok := deviceByID[cable.FromID]
				if !ok || device.Profile == nil {
					continue
				}
				from, fed := device.Profile.Feeder(domain.SideOut, cable.FromPort)
				if !fed {
					continue
				}
				upstream = from
			}
			if source, ok := walk(prev, upstream, legRole(cable.ID, cable.PairID), guard); ok {
				return source, true
			}
		}
		return domain.InputSource{}, false
	}

	feeds := map[int64]inputFeed{}
	for _, channel := range data.channels {
		source, ok := walk("channel:"+itoa(channel.ID), 0, "", map[portKey]bool{})
		if !ok {
			feeds[channel.ID] = inputFeed{name: "- no source"}
			continue
		}
		feed := inputFeed{
			found:     true,
			name:      source.Name,
			connector: source.ConnectorType,
			phantom:   source.PhantomPower,
		}
		if source.Kind == "mic" {
			feed.mic = data.itemName(source.MicItemID)
			feed.stand = data.itemName(source.StandItemID)
		}
		// A line source has no microphone and no stand, and the row says so
		// rather than leaving two cells that could be read as unknown.
		if feed.mic == "" {
			feed.mic = "-"
		}
		if feed.stand == "" {
			feed.stand = "-"
		}
		feeds[channel.ID] = feed
	}
	return feeds
}

// outputEnd is what the output patch prints about where a signal goes.
type outputEnd struct {
	found       bool
	destination string
	via         string
	connector   string
}

// outputDestinations walks forward from each output to the far end of its
// chain, remembering the first box it passed through on the way.
func outputDestinations(data audioGraphData) map[int64]outputEnd {
	outgoing := map[portKey][]domain.OutputCable{}
	for _, cable := range data.outCables {
		key := portKey{fmt.Sprintf("%s:%d", cable.FromKind, cable.FromID), SideOut, cable.FromPort}
		outgoing[key] = append(outgoing[key], cable)
	}
	deviceByID := map[int64]domain.OutputDevice{}
	for _, device := range data.outDevices {
		deviceByID[device.ID] = device
	}
	boxName := map[string]string{}
	boxProfile := map[string]*domain.ConnectorProfile{}
	for _, box := range data.stageboxes {
		boxName["stagebox:"+itoa(box.ID)] = box.Name
		boxProfile["stagebox:"+itoa(box.ID)] = box.Profile
	}
	for _, multi := range data.stageMultis {
		boxName["stage_multi:"+itoa(multi.ID)] = multi.Name
	}
	for _, desk := range data.consoles {
		boxName["console_local:"+itoa(desk.ID)] = desk.Name + " local"
	}

	var walk func(node string, port int, role, via string, guard map[portKey]bool) (outputEnd, bool)
	walk = func(node string, port int, role, via string, guard map[portKey]bool) (outputEnd, bool) {
		key := portKey{node + "/" + role, SideOut, port}
		if guard[key] {
			return outputEnd{}, false
		}
		guard[key] = true
		for _, cable := range sameSide(outgoing[portKey{node, SideOut, port}], role, func(c domain.OutputCable) (int64, *int64) { return c.ID, c.PairID }) {
			target := fmt.Sprintf("%s:%d", cable.ToKind, cable.ToID)
			if cable.ToKind == "device" {
				device, ok := deviceByID[cable.ToID]
				if !ok {
					continue
				}
				end := outputEnd{
					found:       true,
					destination: device.Name,
					via:         via,
					connector:   device.InputConnectorType,
				}
				// A device's input jack names itself where a number would
				// mislead: a stereo jack, or one of a run named otherwise.
				if device.Profile != nil {
					if jack, ok := device.Profile.JackForPort(domain.SideIn, cable.ToPort); ok {
						end.connector = jack.Connector
						if label := misleadingJackLabel(device.Profile, domain.SideIn, cable.ToPort); label != "" {
							end.destination = device.Name + " " + label
						}
					}
				}
				if end.via == "" {
					end.via = "direct from the desk"
				}
				return end, true
			}
			// A box on the way. The first one is what the Via column names —
			// it is the one a tech needs to find on stage.
			nextVia := via
			if nextVia == "" {
				nextVia = fmt.Sprintf("%s, out %d", boxName[target], cable.ToPort+1)
				// On the output side a multi's port is one of its returns.
				if strings.HasPrefix(target, "stage_multi:") {
					nextVia = fmt.Sprintf("%s Ret %d", boxName[target], cable.ToPort+1)
				}
				if label := misleadingJackLabel(boxProfile[target], domain.SideOut, cable.ToPort); label != "" {
					nextVia = fmt.Sprintf("%s, %s", boxName[target], label)
				}
			}
			if end, ok := walk(target, cable.ToPort, legRole(cable.ID, cable.PairID), nextVia, guard); ok {
				return end, true
			}
		}
		return outputEnd{}, false
	}

	ends := map[int64]outputEnd{}
	for _, output := range data.outputs {
		end, ok := walk("mixer:"+itoa(output.ID), 0, "", "", map[portKey]bool{})
		if !ok {
			ends[output.ID] = outputEnd{destination: "- reaches nothing", via: "-", connector: "-"}
			continue
		}
		ends[output.ID] = end
	}
	return ends
}

// busLabel is a channel's mains, groups and DCAs in one cell (Slice 48: its
// routes on its own desk). Groups print upright and DCAs in brackets, so the
// two are told apart without colour; mute groups are the desk's business.
func busLabel(data audioGraphData, channel domain.InputChannel) string {
	var groups, dcas []string
	for _, id := range channel.MixIDs {
		for _, mix := range data.mixes {
			if mix.ID != id {
				continue
			}
			switch mix.Kind {
			case domain.MixMain, domain.MixSubgroup:
				groups = append(groups, mix.Name)
			case domain.MixDCA:
				dcas = append(dcas, mix.Name)
			}
		}
	}
	parts := strings.Join(groups, ", ")
	if len(dcas) > 0 {
		if parts != "" {
			parts += ", "
		}
		parts += "(" + strings.Join(dcas, ", ") + ")"
	}
	return parts
}

// misleadingJackLabel is a port's jack label with its side ("HP 1 L",
// "Out 1 R") where printing the plain port number would mislead: a stereo
// jack, or a jack whose run is not named for its side. "" where the number
// reads true, so a rig without profiles prints as it always has.
func misleadingJackLabel(p *domain.ConnectorProfile, side string, port int) string {
	if p == nil {
		return ""
	}
	jack, ok := p.JackForPort(side, port)
	if !ok {
		return ""
	}
	plain := map[string]string{domain.SideIn: "In", domain.SideOut: "Out", domain.SideLink: "Link"}[side]
	// A side with one jack prints it unnumbered, "In"; as a port it is still
	// In 1, which is what the plain wording says.
	number := jack.Number
	if number == 0 {
		number = 1
	}
	if jack.Width != "stereo" && jack.Name == plain && number == port+1 {
		return ""
	}
	return jack.PortLabel(port)
}

// legRole is a cable row's side: L for a group's first row, R for its
// second, "" for a plain cable.
func legRole(id int64, pair *int64) string {
	switch {
	case pair == nil:
		return ""
	case *pair == id:
		return "L"
	}
	return "R"
}

// sameSide narrows the rows on one port to the side the walk arrived on.
// Only a stage multi line carrying a stereo cable holds both sides of one
// group on a port. Arriving on a side, a row of the other side is never
// taken, even when the side's own row is missing (a Y leaving the line with
// R not landed): that side ends there. Plain rows always stay.
func sameSide[C any](rows []C, role string, ids func(C) (int64, *int64)) []C {
	if role == "" {
		return rows
	}
	var kept []C
	for _, row := range rows {
		id, pair := ids(row)
		if r := legRole(id, pair); r == "" || r == role {
			kept = append(kept, row)
		}
	}
	return kept
}
