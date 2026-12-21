package domain

// A stage multi line is passive copper: one connector at each end and
// nothing between, so it carries whatever its cables carry
// (stage-multi-stereo-lines). A one-connector stereo jack's stereo cable
// lands both its rows on the one line, and the line's far end sends a
// stereo cable or a Y on from that one port.

// Line widths. A line with no cable has none.
const (
	LineUnset  = ""
	LineMono   = "mono"
	LineStereo = "stereo"
)

// MultiLineWidth is the width of line port on stage multi id, read from the
// rows on either end of it: a stereo cable makes it stereo, and so does a Y
// whose stereo end is the line (the Y leaves from it). Any other row is
// mono, including a Y leg that lands on the line.
func MultiLineWidth(cables []OutputCable, id int64, port int) string {
	width := LineUnset
	for _, c := range cables {
		from := c.FromKind == "stage_multi" && c.FromID == id && c.FromPort == port
		to := c.ToKind == "stage_multi" && c.ToID == id && c.ToPort == port
		if !from && !to {
			continue
		}
		if c.Shape == "stereo" || (c.Shape == "y" && from) {
			return LineStereo
		}
		width = LineMono
	}
	return width
}

// SharesMultiLine reports whether the multi end of a group's leg may share
// its port with the group's other leg: a stereo cable's either end, or the
// Y's stereo end, which is the end it leaves from.
func SharesMultiLine(shape string, from bool) bool {
	return shape == "stereo" || (shape == "y" && from)
}
