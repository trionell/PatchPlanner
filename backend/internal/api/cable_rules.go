package api

import "slices"

// A stagebox, LOCAL and the AUX sockets are each two things: physical jacks
// on one side and the desk's own routing on the other. On the output graph
// their in side is the desk's sends; on the input graph their out side is the
// desk's channels. That side is reached only by the desk, and only as routing,
// and the desk reaches nothing else, so a device is always fed through one of
// them. Mirrors frontend lib/cableRules.ts.
var (
	outputDeskSide = []string{"stagebox", "console_local"}
	inputDeskSide  = []string{"stagebox", "console_local", "console_aux"}
)

// outputJoinRefusal says why an output cable between these kinds cannot
// exist, or "" when it can.
func outputJoinRefusal(fromKind, toKind string) string {
	desk := fromKind == "mixer"
	deskSide := slices.Contains(outputDeskSide, toKind)
	switch {
	case desk && !deskSide:
		return "the desk reaches a device or a stage multi only through LOCAL or a stagebox: route the output to one of them, then cable from its jack"
	case !desk && deskSide:
		return "a stagebox's or LOCAL's in side is the desk's sends, reached by routing a desk output; a cable goes into a jack instead"
	}
	return ""
}

// inputJoinRefusal says why an input cable between these kinds cannot exist,
// or "" when it can.
func inputJoinRefusal(fromKind, toKind string) string {
	deskSide := slices.Contains(inputDeskSide, fromKind)
	channel := toKind == "channel"
	switch {
	case channel && !deskSide:
		return "a channel is fed through LOCAL, AUX or a stagebox: cable into a jack on one of them"
	case !channel && deskSide:
		return "a stagebox's, LOCAL's or AUX's out side is the desk's channels: it is routed to a channel, never cabled"
	}
	return ""
}
