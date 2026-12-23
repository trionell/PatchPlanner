package service

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/go-pdf/fpdf"
)

// Drawing a routed graph onto the page.
//
// Every mark here is a vector. The document is built-in Helvetica with a cp1252
// translator, and an unrepresentable character does not come out as garbage —
// it comes out as a full stop, which reads as punctuation and is the worse
// failure. So the arrowhead is a filled triangle, a jack is a circle, phantom
// power is a filled square, and nothing that carries meaning is a glyph.

const (
	cableLineWidth = 0.35
	boxLineWidth   = 0.2
	deskLineWidth  = 0.45
	jackRadius     = 0.65
	arrowLength    = 2.2
	arrowHalfWide  = 0.9
	forkRadius     = 0.6
)

// draw puts the drawing on the page with its top-left corner at x, y.
func (d FlowDrawing) draw(pdf *fpdf.Fpdf, tr func(string) string, x, y float64) {
	at := func(p GridPoint) (float64, float64) {
		return x + float64(p.X)*d.Pitch, y + float64(p.Y)*d.Pitch
	}
	for _, cable := range d.Cables {
		setCableInk(pdf, cable)
		pdf.SetLineWidth(cableLineWidth * d.Shrink)
		d.drawCable(pdf, cable, at)
	}
	d.drawCrossings(pdf, at)
	d.drawForks(pdf, at)
	for _, cable := range d.Cables {
		setCableInk(pdf, cable)
		tipX, tipY := at(cable.Points[len(cable.Points)-1])
		length, half := arrowLength*d.Shrink, arrowHalfWide*d.Shrink
		pdf.Polygon([]fpdf.PointType{
			{X: tipX, Y: tipY}, {X: tipX - length, Y: tipY - half}, {X: tipX - length, Y: tipY + half},
		}, "F")
	}
	for _, box := range d.Boxes {
		drawFlowNode(pdf, tr, box, x, y)
	}
}

// setCableInk is the cable's strip colour, crossed to paper. It repeats what the
// jacks at both ends say, so a grey print loses nothing.
func setCableInk(pdf *fpdf.Fpdf, cable RoutedCable) {
	red, green, blue, _ := parseHexColor(PaperInk(cable.Edge.Color))
	pdf.SetDrawColor(red, green, blue)
	pdf.SetFillColor(red, green, blue)
}

// drawCable draws one line with its corners rounded, which is what tells a turn
// from a crossing at a glance.
func (d FlowDrawing) drawCable(pdf *fpdf.Fpdf, cable RoutedCable, at func(GridPoint) (float64, float64)) {
	corners := cable.Corners()
	radius := d.Pitch / 2
	// How far a cubic's handles reach to look like a quarter circle.
	handle := radius * 0.45

	pdf.MoveTo(at(corners[0]))
	for i := 1; i < len(corners); i++ {
		x, y := at(corners[i])
		if i == len(corners)-1 {
			pdf.LineTo(x, y)
			break
		}
		inX, inY := heading(corners[i-1], corners[i])
		outX, outY := heading(corners[i], corners[i+1])
		pdf.LineTo(x-inX*radius, y-inY*radius)
		pdf.CurveBezierCubicTo(x-inX*handle, y-inY*handle, x+outX*handle, y+outY*handle, x+outX*radius, y+outY*radius)
	}
	pdf.DrawPath("D")
}

// heading is the unit step from one corner to the next.
func heading(from, to GridPoint) (float64, float64) {
	sign := func(v int) float64 {
		switch {
		case v > 0:
			return 1
		case v < 0:
			return -1
		}
		return 0
	}
	return sign(to.X - from.X), sign(to.Y - from.Y)
}

// flowCrossing is a point where one cable runs level across another.
type flowCrossing struct {
	at    GridPoint
	level RoutedCable
}

func (d FlowDrawing) crossings() []flowCrossing {
	// Which cables pass straight through a point up and down.
	upright := map[GridPoint][]int{}
	for i, cable := range d.Cables {
		for j := 1; j+1 < len(cable.Points); j++ {
			if cable.Points[j-1].X == cable.Points[j].X && cable.Points[j].X == cable.Points[j+1].X {
				upright[cable.Points[j]] = append(upright[cable.Points[j]], i)
			}
		}
	}
	var found []flowCrossing
	for _, cable := range d.Cables {
		for j := 1; j+1 < len(cable.Points); j++ {
			point := cable.Points[j]
			if cable.Points[j-1].Y != point.Y || cable.Points[j+1].Y != point.Y {
				continue
			}
			for _, other := range upright[point] {
				if !cable.SharesJack(d.Cables[other]) {
					found = append(found, flowCrossing{point, cable})
					break
				}
			}
		}
	}
	return found
}

// drawCrossings opens a gap in the vertical line wherever a horizontal one
// crosses it, and lays the horizontal back over the middle.
func (d FlowDrawing) drawCrossings(pdf *fpdf.Fpdf, at func(GridPoint) (float64, float64)) {
	line := cableLineWidth * d.Shrink
	gap := d.Pitch * 0.32
	for _, crossing := range d.crossings() {
		x, y := at(crossing.at)
		pdf.SetDrawColor(255, 255, 255)
		pdf.SetLineWidth(line * 1.6)
		pdf.Line(x, y-gap, x, y+gap)
		setCableInk(pdf, crossing.level)
		pdf.SetLineWidth(line)
		pdf.Line(x-line, y, x+line, y)
	}
}

// forks is every point where cables of one jack part or join.
func (d FlowDrawing) forks() []GridPoint {
	var found []GridPoint
	for i, a := range d.Cables {
		var on map[GridPoint]bool
		for _, b := range d.Cables[i+1:] {
			if !a.SharesJack(b) {
				continue
			}
			if on == nil {
				on = map[GridPoint]bool{}
				for _, p := range a.Points {
					on[p] = true
				}
			}
			for j := 1; j+1 < len(b.Points); j++ {
				if on[b.Points[j]] && on[b.Points[j-1]] != on[b.Points[j+1]] {
					found = append(found, b.Points[j])
				}
			}
		}
	}
	return found
}

func (d FlowDrawing) drawForks(pdf *fpdf.Fpdf, at func(GridPoint) (float64, float64)) {
	ink := map[GridPoint]RoutedCable{}
	for _, cable := range d.Cables {
		for _, p := range cable.Points {
			if _, ok := ink[p]; !ok {
				ink[p] = cable
			}
		}
	}
	for _, p := range d.forks() {
		setCableInk(pdf, ink[p])
		x, y := at(p)
		pdf.Circle(x, y, forkRadius*d.Shrink, "F")
	}
}

// drawFlowNode draws one box: its border, its header, a row per jack with a
// filled or hollow mark, and its footer.
func drawFlowNode(pdf *fpdf.Fpdf, tr func(string) string, box NodeBox, offsetX, offsetY float64) {
	x, y := box.X+offsetX, box.Y+offsetY
	shrink := box.shrink()

	pdf.SetFillColor(255, 255, 255)
	pdf.SetDrawColor(17, 17, 17)
	if box.Node.Desk {
		// The box every other box is arranged around wears a heavier border —
		// the same distinction the canvas draws in amber, in the one dimension
		// paper has to spare.
		pdf.SetLineWidth(deskLineWidth)
	} else {
		pdf.SetLineWidth(boxLineWidth)
	}
	pdf.Rect(x, y, box.W, box.H, "FD")

	header := box.header()
	pdf.SetLineWidth(boxLineWidth)
	pdf.Line(x, y+header, x+box.W, y+header)

	pdf.SetFont("Helvetica", "B", nodeTitlePt*shrink)
	pdf.SetTextColor(17, 17, 17)
	titleWidth := box.W - 2*shrink
	if box.Node.Badge != "" {
		titleWidth -= 9 * shrink
	}
	pdf.SetXY(x+shrink, y)
	pdf.CellFormat(titleWidth, header, tr(truncatePDF(pdf, box.Node.Title, titleWidth)), "", 0, "L", false, 0, "")
	if box.Node.Badge != "" {
		pdf.SetFont("Helvetica", "", (nodeTitlePt-0.8)*shrink)
		pdf.SetTextColor(110, 110, 110)
		pdf.SetXY(x+box.W-9*shrink-shrink, y)
		pdf.CellFormat(9*shrink, header, tr(box.Node.Badge), "", 0, "R", false, 0, "")
	}

	rowHeight := box.rowHeight()
	pdf.SetFont("Helvetica", "", portLabelPt*shrink)
	pdf.SetTextColor(17, 17, 17)
	labelWidth := box.W/2 - 4*shrink

	if run := box.Node.Run; run != nil {
		// The run heading: the footer's hairline and type, one row tall.
		runY := y + header + float64(run.Start)*rowHeight
		pdf.SetLineWidth(boxLineWidth)
		pdf.SetDrawColor(170, 170, 170)
		pdf.Line(x, runY, x+box.W, runY)
		pdf.SetFont("Helvetica", "", nodeFooterPt*shrink)
		pdf.SetTextColor(110, 110, 110)
		width := box.W - 2*shrink
		pdf.SetXY(x+shrink, runY)
		pdf.CellFormat(width, rowHeight, tr(strings.ToUpper(run.Label)), "", 0, "L", false, 0, "")
		pdf.SetXY(x+shrink, runY)
		pdf.CellFormat(width, rowHeight, tr(run.Fill), "", 0, "R", false, 0, "")
		pdf.SetDrawColor(17, 17, 17)
		pdf.SetTextColor(17, 17, 17)
		pdf.SetFont("Helvetica", "", portLabelPt*shrink)
	}

	for index := 0; index < box.Node.Rows(); index++ {
		if index < len(box.Node.Inputs) {
			port := box.Node.Inputs[index]
			rowY := box.PortY(SideIn, index) + offsetY - rowHeight/2
			drawGap(pdf, x+3*shrink, x+box.W/2, gapY(box, port, rowY), port)
			drawJack(pdf, x+1.4*shrink, rowY+rowHeight/2, port, shrink)
			pdf.SetXY(x+2.6*shrink, rowY)
			pdf.CellFormat(labelWidth, rowHeight, tr(truncatePDF(pdf, port.Label, labelWidth)), "", 0, "L", false, 0, "")
		}
		if index < len(box.Node.Outputs) {
			port := box.Node.Outputs[index]
			rowY := box.PortY(SideOut, index) + offsetY - rowHeight/2
			drawGap(pdf, x+box.W/2, x+box.W-3*shrink, gapY(box, port, rowY), port)
			drawJack(pdf, x+box.W-1.4*shrink, rowY+rowHeight/2, port, shrink)
			pdf.SetXY(x+box.W-2.6*shrink-labelWidth, rowY)
			pdf.CellFormat(labelWidth, rowHeight, tr(truncatePDF(pdf, port.Label, labelWidth)), "", 0, "R", false, 0, "")
		}
	}

	drawSlotRouting(pdf, box, offsetX, offsetY)

	if box.Node.Footer != "" {
		footerY := y + box.H - nodeFooterMM*shrink
		pdf.SetLineWidth(boxLineWidth)
		pdf.SetDrawColor(170, 170, 170)
		pdf.Line(x, footerY, x+box.W, footerY)
		pdf.SetFont("Helvetica", "", nodeFooterPt*shrink)
		pdf.SetTextColor(110, 110, 110)
		pdf.SetXY(x+shrink, footerY)
		width := box.W - 2*shrink
		pdf.CellFormat(width, nodeFooterMM*shrink, tr(truncatePDF(pdf, box.Node.Footer, width)), "", 0, "L", false, 0, "")
		pdf.SetTextColor(17, 17, 17)
		pdf.SetDrawColor(17, 17, 17)
	}
}

// drawSlotRouting leads a stagebox's two desk slots into the stereo jack they
// feed, so the pair reads as one signal inside the box.
func drawSlotRouting(pdf *fpdf.Fpdf, box NodeBox, offsetX, offsetY float64) {
	if !box.Node.Slotted {
		return
	}
	pdf.SetDrawColor(150, 150, 150)
	pdf.SetLineWidth(boxLineWidth * box.shrink())
	for _, side := range []FlowSide{SideIn, SideOut} {
		for index, port := range box.Node.Ports(side) {
			if !port.Stereo {
				continue
			}
			jackX, slotX := box.X+offsetX+box.W*0.26, box.X+offsetX+box.W*0.74
			if side == SideOut {
				jackX, slotX = slotX, jackX
			}
			y := box.PortY(side, index) + offsetY
			middle := (jackX + slotX) / 2
			for _, slotY := range []float64{y - box.rowHeight()/2, y + box.rowHeight()/2} {
				pdf.CurveBezierCubic(slotX, slotY, middle, slotY, middle, y, jackX, y, "D")
			}
		}
	}
	pdf.SetDrawColor(17, 17, 17)
}

// gapY is where the rule over a row goes: a stereo jack on a slotted box stands
// half a row into its two.
func gapY(box NodeBox, port FlowPort, rowY float64) float64 {
	if box.Node.Slotted && port.Stereo {
		return rowY - box.rowHeight()/2
	}
	return rowY
}

// drawGap rules a line over a row whose neighbour above is hidden, one half of
// the box at a time, because a device's two sides hide on their own.
func drawGap(pdf *fpdf.Fpdf, from, to, y float64, port FlowPort) {
	if !port.Gap {
		return
	}
	pdf.SetLineWidth(boxLineWidth)
	pdf.SetDrawColor(110, 110, 110)
	pdf.Line(from, y, to, y)
	pdf.SetDrawColor(17, 17, 17)
}

// drawJack marks one jack: filled when a cable reaches it, hollow when nothing
// does. The distinction is in the shape, not the colour, so it survives a
// monochrome printer — and the strip colour, when the jack derives one, is a
// separate swatch that adds to what is already legible without it.
func drawJack(pdf *fpdf.Fpdf, x, y float64, port FlowPort, shrink float64) {
	radius := jackRadius * shrink
	pdf.SetLineWidth(boxLineWidth * shrink)
	pdf.SetDrawColor(17, 17, 17)
	if port.Patched {
		pdf.SetFillColor(17, 17, 17)
		pdf.Circle(x, y, radius, "FD")
	} else {
		pdf.SetFillColor(255, 255, 255)
		pdf.Circle(x, y, radius, "FD")
	}
	// A stereo jack is one jack with a second ring (device-jacks), legible in
	// monochrome like the fill. A Y whose R leg is not landed adds an open
	// ring beside it.
	if port.Stereo {
		pdf.Circle(x, y, radius*1.85, "D")
	}
	if port.OpenLeg {
		pdf.SetFillColor(255, 255, 255)
		pdf.Circle(x, y+radius*2.6, radius*0.5, "D")
	}

	if red, green, blue, ok := parseHexColor(port.Color); ok {
		pdf.SetFillColor(red, green, blue)
		pdf.Rect(x+radius+0.5*shrink, y-1.1*shrink, 0.9*shrink, 2.2*shrink, "F")
	}
}

// drawFlowTitle is the line above the drawing: which section this is, what it
// contains, and the paper it is drawn for, since it may not be A4.
func drawFlowTitle(pdf *fpdf.Fpdf, tr func(string) string, number int, title string, drawing FlowDrawing) {
	pdf.SetFont("Helvetica", "B", 11)
	pdf.SetTextColor(17, 17, 17)
	pdf.CellFormat(120, 6, tr(fmt.Sprintf("%d   %s", number, title)), "", 0, "L", false, 0, "")

	pdf.SetFont("Helvetica", "", 7)
	pdf.SetTextColor(110, 110, 110)
	pdf.CellFormat(0, 6, tr(fmt.Sprintf("drawn for %s   -   %s", drawing.Sheet.Name,
		plural(len(drawing.Boxes), "box", "boxes"))), "", 1, "R", false, 0, "")
	pdf.SetTextColor(17, 17, 17)
}

// drawFlowKey is the legend under the drawing: the jack marks, and the two
// conventions a reader has to know to follow a cable. It names only what the
// drawing uses.
func drawFlowKey(pdf *fpdf.Fpdf, tr func(string) string, graph FlowGraph, drawing FlowDrawing, x, y float64) {
	stereo, color := false, false
	for _, node := range graph.Nodes {
		for _, port := range append(append([]FlowPort{}, node.Inputs...), node.Outputs...) {
			stereo = stereo || port.Stereo
			color = color || port.Color != ""
		}
	}

	pdf.SetFont("Helvetica", "", 6)
	pdf.SetTextColor(70, 70, 70)
	middle := y + 1.6
	entry := func(mark func(x float64), markW float64, text string) {
		if mark != nil {
			mark(x)
		}
		pdf.SetXY(x+markW, y)
		width := pdf.GetStringWidth(tr(text)) + 6
		pdf.CellFormat(width, 3.2, tr(text), "", 0, "L", false, 0, "")
		x += markW + width
	}
	entry(func(x float64) { drawJack(pdf, x+1, middle, FlowPort{Patched: true}, 1) }, 2.4, "patched jack")
	entry(func(x float64) { drawJack(pdf, x+1, middle, FlowPort{}, 1) }, 2.4, "free jack")
	if stereo {
		entry(func(x float64) { drawJack(pdf, x+1, middle, FlowPort{Stereo: true}, 1) }, 2.8, "stereo jack")
	}
	if len(drawing.crossings()) > 0 {
		entry(func(x float64) {
			pdf.SetLineWidth(cableLineWidth)
			pdf.Line(x, middle, x+3.2, middle)
			pdf.Line(x+1.6, middle-1.6, x+1.6, middle-0.64)
			pdf.Line(x+1.6, middle+0.64, x+1.6, middle+1.6)
		}, 3.8, "cables crossing, not joined")
	}
	if len(drawing.forks()) > 0 {
		entry(func(x float64) {
			pdf.SetLineWidth(cableLineWidth)
			pdf.Line(x, middle, x+3.2, middle)
			pdf.Line(x+1.6, middle, x+1.6, middle+1.6)
			pdf.SetFillColor(17, 17, 17)
			pdf.Circle(x+1.6, middle, forkRadius, "F")
		}, 3.8, "cables of one jack, parting or joining")
	}
	if color {
		entry(nil, 0, "colour repeats the strip colour")
	}
	pdf.SetTextColor(17, 17, 17)
	pdf.SetLineWidth(boxLineWidth)
}

// parseHexColor turns a stored "#rrggbb" into the components fpdf takes. A
// value that is not a colour is simply not drawn — the document never depends
// on one.
func parseHexColor(value string) (int, int, int, bool) {
	value = strings.TrimPrefix(strings.TrimSpace(value), "#")
	if len(value) != 6 {
		return 0, 0, 0, false
	}
	parsed, err := strconv.ParseUint(value, 16, 32)
	if err != nil {
		return 0, 0, 0, false
	}
	return int(parsed>>16) & 0xff, int(parsed>>8) & 0xff, int(parsed) & 0xff, true
}
