package service

import (
	"errors"
	"slices"
	"sort"

	"github.com/trionell/patchplanner/internal/domain"
)

// ErrRecorderFull is a fill whose sides do not fit the recorder's free tracks.
var ErrRecorderFull = errors.New("the recorder's tracks cannot take every patched preamp")

// ErrNoRoomForMain is Record Main LR with no free track where it has to go.
var ErrNoRoomForMain = errors.New("no free tracks side by side for the main mix")

// PlanRecordMain adds the main mix to a recorder: on the last two free
// neighbours, which leaves the low tracks to the channels they line up with. A
// side already recorded gets the other beside it. Nothing else changes.
func PlanRecordMain(consoleID int64, count int, main domain.DeskMix, routes []domain.DeskRoute) ([]domain.DeskRoute, error) {
	plan, past := newFillPlan(consoleID, count, routes)
	stereo := main.Width == "stereo"
	var at [2]int
	for number, track := range plan.tracks {
		if r := track.record; r != nil && r.SrcKind == domain.PortMix && r.SrcID == main.ID && r.SrcPort <= 1 {
			at[r.SrcPort] = number
		}
	}
	add := map[int]int{} // side → track
	switch {
	case at[0] != 0 && (at[1] != 0 || !stereo):
	case at[0] != 0:
		add[1] = at[0] + 1
	case at[1] != 0:
		add[0] = at[1] - 1
	default:
		for number := count; number >= 1 && len(add) == 0; number-- {
			switch {
			case !stereo && plan.isFree(number):
				add[0] = number
			case stereo && plan.isFree(number) && plan.isFree(number-1):
				add[0], add[1] = number-1, number
			}
		}
		if len(add) == 0 {
			return nil, ErrNoRoomForMain
		}
	}
	for side, number := range add {
		if !plan.isFree(number) {
			return nil, ErrNoRoomForMain
		}
		plan.tracks[number] = fillTrack{record: &domain.DeskRoute{SrcKind: domain.PortMix, SrcID: main.ID, SrcPort: side, DstKind: domain.PortRecorder, DstID: consoleID, DstPort: number}}
	}
	return plan.routes(past), nil
}

// RecorderChannel is one of a desk's channels as Record every preamp sees it.
type RecorderChannel struct {
	ID      int64
	Label   string
	Stereo  bool
	Patched bool
}

// RecorderMove is one recorded side the fill puts on another track.
type RecorderMove struct {
	Name string `json:"name"`
	From int    `json:"from"`
	To   int    `json:"to"`
}

// RecorderFill is what Record every preamp would do. With moves it changes
// tracks nobody pressed, so it is asked about before it is written.
type RecorderFill struct {
	Moved  []RecorderMove
	Added  int
	Routes []domain.DeskRoute
}

// fillTrack is one recorder track: what it records and what it plays into.
type fillTrack struct {
	record, play *domain.DeskRoute
}

type fillPlan struct {
	consoleID int64
	count     int
	tracks    map[int]fillTrack
	// at is the first track recording each side of a channel. A second one
	// recording the same side is the planner's own and is left alone.
	at    map[int64][2]int
	plays map[int64][2]bool
	added int
}

// PlanRecorderFill gives every patched channel, in the order they are passed,
// a record track per side: a stereo channel two neighbours, L then R. A side
// missing beside one already recorded goes there; when that track is taken,
// every recorded channel is laid out again and the plan says what moved.
//
// Routes past the recorder's count, kept by a model switch, are returned as they
// were and otherwise ignored.
func PlanRecorderFill(consoleID int64, count int, channels []RecorderChannel, routes []domain.DeskRoute) (RecorderFill, error) {
	plan, past := newFillPlan(consoleID, count, routes)
	needed := 0
	for _, channel := range channels {
		needed += len(plan.missing(channel))
	}
	if needed > plan.free() {
		return RecorderFill{}, ErrRecorderFull
	}
	if plan.addBeside(channels) {
		plan.addNew(channels)
		return RecorderFill{Added: plan.added, Routes: plan.routes(past), Moved: []RecorderMove{}}, nil
	}
	plan, _ = newFillPlan(consoleID, count, routes)
	moved := plan.layOutAgain(channels)
	// In a nearly full recorder the mono channels can use up the last neighbours.
	// Then the pairs go first, if that keeps more of them together.
	if split := plan.split(channels); split > 0 {
		pairsFirst := slices.Clone(channels)
		slices.SortStableFunc(pairsFirst, func(a, b RecorderChannel) int { return widthOf(b) - widthOf(a) })
		other, _ := newFillPlan(consoleID, count, routes)
		if otherMoved := other.layOutAgain(pairsFirst); other.split(channels) < split {
			plan, moved = other, otherMoved
		}
	}
	return RecorderFill{Added: plan.added, Routes: plan.routes(past), Moved: moved}, nil
}

func newFillPlan(consoleID int64, count int, routes []domain.DeskRoute) (*fillPlan, []domain.DeskRoute) {
	plan := &fillPlan{consoleID: consoleID, count: count, tracks: map[int]fillTrack{}, at: map[int64][2]int{}, plays: map[int64][2]bool{}}
	var past []domain.DeskRoute
	for _, route := range routes {
		records := route.DstKind == domain.PortRecorder && route.DstID == consoleID
		playsBack := route.SrcKind == domain.PortRecorder && route.SrcID == consoleID
		if !records && !playsBack {
			continue
		}
		number := route.DstPort
		if playsBack {
			number = route.SrcPort
		}
		if number > count {
			past = append(past, route)
			continue
		}
		track := plan.tracks[number]
		if records {
			track.record = &route
		} else {
			track.play = &route
			if route.DstPort == 0 || route.DstPort == 1 {
				sides := plan.plays[route.DstID]
				sides[route.DstPort] = true
				plan.plays[route.DstID] = sides
			}
		}
		plan.tracks[number] = track
	}
	for number := count; number >= 1; number-- {
		record := plan.tracks[number].record
		if record != nil && record.SrcKind == domain.PortChannel && (record.SrcPort == 0 || record.SrcPort == 1) {
			sides := plan.at[record.SrcID]
			sides[record.SrcPort] = number
			plan.at[record.SrcID] = sides
		}
	}
	return plan, past
}

func (p *fillPlan) isFree(number int) bool {
	_, used := p.tracks[number]
	return number >= 1 && number <= p.count && !used
}

func (p *fillPlan) free() int { return p.count - len(p.tracks) }

// missing is the sides a patched channel has no record track for.
func (p *fillPlan) missing(channel RecorderChannel) []int {
	if !channel.Patched {
		return nil
	}
	var sides []int
	for side := 0; side < widthOf(channel); side++ {
		if p.at[channel.ID][side] == 0 {
			sides = append(sides, side)
		}
	}
	return sides
}

func widthOf(channel RecorderChannel) int {
	if channel.Stereo {
		return 2
	}
	return 1
}

// place is where a channel's sides go: neighbours for two when any are free,
// otherwise the first free tracks. The caller has checked that they fit.
func (p *fillPlan) place(sides int) []int {
	var singles []int
	for number := 1; number <= p.count; number++ {
		if !p.isFree(number) {
			continue
		}
		if sides == 2 && p.isFree(number+1) {
			return []int{number, number + 1}
		}
		if len(singles) < sides {
			singles = append(singles, number)
		}
	}
	return singles
}

// playback is the route that plays an added side back, or nil. A channel that
// nothing plays into gets soundcheck. One recorded on a single side follows that
// side. Anything else already has its playback, walk-in music for instance.
func (p *fillPlan) playback(channel RecorderChannel, side, number int) *domain.DeskRoute {
	mode := domain.PlaySoundcheck
	if other := p.at[channel.ID][1-side]; other != 0 {
		play := p.tracks[other].play
		if p.plays[channel.ID][side] || play == nil || play.DstID != channel.ID || play.DstPort != 1-side {
			return nil
		}
		mode = play.Mode
	} else if p.plays[channel.ID] != [2]bool{} {
		return nil
	}
	return &domain.DeskRoute{SrcKind: domain.PortRecorder, SrcID: p.consoleID, SrcPort: number, DstKind: domain.PortChannel, DstID: channel.ID, DstPort: side, Mode: mode}
}

// add records a side on a track. play is decided by the caller, before the
// channel's other side is written.
func (p *fillPlan) add(channel RecorderChannel, side, number int, play *domain.DeskRoute) {
	p.tracks[number] = fillTrack{
		record: &domain.DeskRoute{SrcKind: domain.PortChannel, SrcID: channel.ID, SrcPort: side, DstKind: domain.PortRecorder, DstID: p.consoleID, DstPort: number},
		play:   play,
	}
	p.added++
}

// addBeside puts each half-recorded channel's missing side next to the other. It
// goes first, so no new channel takes that track. False when one is taken.
func (p *fillPlan) addBeside(channels []RecorderChannel) bool {
	for _, channel := range channels {
		missing := p.missing(channel)
		if len(missing) != 1 || !channel.Stereo {
			continue
		}
		side := missing[0]
		number := p.at[channel.ID][1-side] + 1
		if side == 0 {
			number -= 2
		}
		if !p.isFree(number) {
			return false
		}
		p.add(channel, side, number, p.playback(channel, side, number))
	}
	return true
}

func (p *fillPlan) addNew(channels []RecorderChannel) {
	for _, channel := range channels {
		if !channel.Patched || p.at[channel.ID] != [2]int{} {
			continue
		}
		for side, number := range p.place(widthOf(channel)) {
			p.add(channel, side, number, p.playback(channel, side, number))
		}
	}
}

// layOutAgain lifts every track that records a channel and puts them back in
// channel order with their missing sides, each keeping what it plays into.
func (p *fillPlan) layOutAgain(channels []RecorderChannel) []RecorderMove {
	type side struct {
		side, from int
		track      fillTrack
		play       *domain.DeskRoute
	}
	units := make([][]side, len(channels))
	for i, channel := range channels {
		missing := p.missing(channel)
		for s := 0; s < widthOf(channel); s++ {
			if from := p.at[channel.ID][s]; from != 0 {
				units[i] = append(units[i], side{side: s, from: from, track: p.tracks[from]})
			} else if len(missing) > 0 {
				units[i] = append(units[i], side{side: s, play: p.playback(channel, s, 0)})
			}
		}
	}
	for _, unit := range units {
		for _, s := range unit {
			if s.from != 0 {
				delete(p.tracks, s.from)
			}
		}
	}
	moved := []RecorderMove{}
	for i, channel := range channels {
		places := p.place(len(units[i]))
		for j, s := range units[i] {
			number := places[j]
			if s.from == 0 {
				if s.play != nil {
					s.play.SrcPort = number
				}
				p.add(channel, s.side, number, s.play)
				continue
			}
			record := *s.track.record
			record.DstPort = number
			s.track.record = &record
			if s.track.play != nil {
				play := *s.track.play
				play.SrcPort = number
				s.track.play = &play
			}
			p.tracks[number] = s.track
			if number != s.from {
				moved = append(moved, RecorderMove{Name: channel.Label + sideSuffix(channel.Stereo, s.side), From: s.from, To: number})
			}
		}
	}
	return moved
}

// split counts the stereo channels whose two sides are recorded apart.
func (p *fillPlan) split(channels []RecorderChannel) int {
	at := map[int64][2]int{}
	for number := p.count; number >= 1; number-- {
		if record := p.tracks[number].record; record != nil && record.SrcKind == domain.PortChannel && record.SrcPort <= 1 {
			sides := at[record.SrcID]
			sides[record.SrcPort] = number
			at[record.SrcID] = sides
		}
	}
	split := 0
	for _, channel := range channels {
		if sides := at[channel.ID]; channel.Stereo && sides[0] != 0 && sides[1] != 0 && sides[1] != sides[0]+1 {
			split++
		}
	}
	return split
}

// sideSuffix is " L" or " R" on something stereo, and nothing on something mono.
func sideSuffix(stereo bool, side int) string {
	if !stereo {
		return ""
	}
	if side == 1 {
		return " R"
	}
	return " L"
}

func (p *fillPlan) routes(past []domain.DeskRoute) []domain.DeskRoute {
	numbers := make([]int, 0, len(p.tracks))
	for number := range p.tracks {
		numbers = append(numbers, number)
	}
	sort.Ints(numbers)
	var out []domain.DeskRoute
	for _, number := range numbers {
		track := p.tracks[number]
		if track.record != nil {
			out = append(out, *track.record)
		}
		if track.play != nil {
			out = append(out, *track.play)
		}
	}
	return append(out, past...)
}
