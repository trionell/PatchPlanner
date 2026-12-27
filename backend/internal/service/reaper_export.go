package service

import (
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/trionell/patchplanner/internal/db"
	"github.com/trionell/patchplanner/internal/domain"
	"github.com/trionell/patchplanner/internal/service/consolefile"
)

// ErrNothingRecorded is a REAPER export of a desk whose recorder is not
// declared, or has nothing routed within its track count.
var ErrNothingRecorded = errors.New("this desk has no recorder tracks to export")

// oneSided leads the notice for a stereo channel recorded on one side only.
const oneSided = "One side"

// ReaperExport is a written REAPER project and what its dialog states.
type ReaperExport struct {
	Bytes    []byte               `json:"-"`
	Filename string               `json:"filename"`
	Figures  []ExportFigure       `json:"figures"`
	Notices  []consolefile.Notice `json:"lines"`
}

// recorderEnd is one end of a recorder track: a side of a channel or a mix.
type recorderEnd struct {
	kind string // domain.PortChannel or PortMix, "" for nothing
	id   int64
	side int
}

// recorderTrack is one track of the desk's recorder.
type recorderTrack struct {
	number       int
	record, play recorderEnd
	mode         string
}

// recorderSource is what a REAPER track is named and coloured after.
type recorderSource struct {
	name, color string
	stereo      bool
}

// reaperTrack is one track of the project, on recorder track Number, and
// Number+1 too when it is stereo.
type reaperTrack struct {
	Name, Color string
	Number      int
	Stereo      bool
	Records     bool
	Plays       bool
}

// BuildReaperExport writes a desk's recorder as a REAPER project: every track
// named, armed on its input and, where it plays back, sent to its output. The
// dialog's figures and lines come from the same pass, as the showfile's do.
func (s ExportService) BuildReaperExport(eventID, consoleID int64) (ReaperExport, error) {
	event, err := db.GetEvent(s.DB, eventID)
	if err != nil {
		return ReaperExport{}, err
	}
	console, err := db.GetConsole(s.DB, consoleID)
	if err != nil {
		return ReaperExport{}, err
	}
	if console.EventID != eventID {
		return ReaperExport{}, sql.ErrNoRows
	}
	if !console.Recorder {
		return ReaperExport{}, ErrNothingRecorded
	}
	model, _ := domain.LookupDeskModel(console.DeskModel)
	model = model.WithBusMode(console.BusMode)
	size := model.RecorderTracks()
	if size == 0 {
		size = console.RecorderTracks
	}
	channels, err := db.ListInputChannels(s.DB, eventID)
	if err != nil {
		return ReaperExport{}, err
	}
	mixes, err := db.ConsoleMixes(s.DB, consoleID)
	if err != nil {
		return ReaperExport{}, err
	}
	routes, err := db.ListDeskRoutes(s.DB, eventID)
	if err != nil {
		return ReaperExport{}, err
	}

	sources := map[recorderEnd]recorderSource{}
	for _, channel := range channels {
		name := channel.ChannelName
		if name == "" {
			name = domain.StripLabel(channel.StripPool, channel.ChannelNumber, model.StripWidth(channel.Width, channel.MixerBehavior))
		}
		sources[recorderEnd{kind: domain.PortChannel, id: channel.ID}] = recorderSource{name, channel.Color, channel.Width == "stereo"}
	}
	for _, mix := range mixes {
		name := mix.Name
		if name == "" {
			name = fmt.Sprintf("%s %d", mix.Kind, mix.Slot)
		}
		sources[recorderEnd{kind: domain.PortMix, id: mix.ID}] = recorderSource{name, mix.Color, mix.Width == "stereo"}
	}

	used, past := recorderTracksOf(consoleID, size, routes)
	if len(used) == 0 {
		return ReaperExport{}, ErrNothingRecorded
	}
	tracks, notices := reaperTracks(used, sources)
	if len(past) > 0 {
		what := "the recorder"
		if model.Engine == domain.EngineX32 {
			what = "the card"
		}
		notices = append([]consolefile.Notice{{Word: consolefile.LeftOut, Text: fmt.Sprintf("%s past %s's %d.", count(len(past), "track", "tracks"), what, size), Items: past}}, notices...)
	}

	var stereo, armed, soundcheck, source int
	modes := map[int]string{}
	for _, track := range used {
		modes[track.number] = track.mode
	}
	for _, track := range tracks {
		if track.Stereo {
			stereo++
		}
		if track.Records {
			armed++
		}
		switch modes[track.Number] {
		case domain.PlaySoundcheck:
			soundcheck++
		case domain.PlaySource:
			source++
		}
	}
	number := strconv.Itoa
	return ReaperExport{
		Bytes:    writeReaper(tracks),
		Filename: fmt.Sprintf("%s-%s.rpp", fileSafe(event.Name), fileSafe(console.Name)),
		Figures: []ExportFigure{
			{"REAPER tracks", number(len(tracks))},
			{"Of them stereo", number(stereo)},
			{"Recorder tracks", fmt.Sprintf("%d of %d", len(used), size)},
			{"Armed to record", number(armed)},
			{"Soundcheck", number(soundcheck)},
			{"Source", number(source)},
		},
		Notices: notices,
	}, nil
}

// recorderTracksOf reads a desk's routes as recorder tracks in number order, and
// names the ones past the recorder's count.
func recorderTracksOf(consoleID int64, size int, routes []domain.DeskRoute) ([]recorderTrack, []string) {
	byNumber := map[int]*recorderTrack{}
	highest := 0
	at := func(number int) *recorderTrack {
		if byNumber[number] == nil {
			byNumber[number] = &recorderTrack{number: number}
			highest = max(highest, number)
		}
		return byNumber[number]
	}
	for _, route := range routes {
		switch {
		case route.DstKind == domain.PortRecorder && route.DstID == consoleID:
			at(route.DstPort).record = recorderEnd{route.SrcKind, route.SrcID, route.SrcPort}
		case route.SrcKind == domain.PortRecorder && route.SrcID == consoleID:
			track := at(route.SrcPort)
			track.play, track.mode = recorderEnd{route.DstKind, route.DstID, route.DstPort}, route.Mode
		}
	}
	var used []recorderTrack
	var past []string
	for number := 1; number <= highest; number++ {
		track := byNumber[number]
		switch {
		case track == nil:
		case number > size:
			past = append(past, fmt.Sprintf("track %d", number))
		default:
			used = append(used, *track)
		}
	}
	return used, past
}

// source is a side's channel or mix, without the side.
func (e recorderEnd) source() recorderEnd { return recorderEnd{kind: e.kind, id: e.id} }

// named is the end a track is named after: what it records, or plays into when
// it records nothing.
func (t recorderTrack) named() recorderEnd {
	if t.record.kind != "" {
		return t.record
	}
	return t.play
}

// reaperTracks makes one track of each recorder track, and one stereo track of
// two neighbours that are L and R of the same thing in every direction they
// are used.
func reaperTracks(used []recorderTrack, sources map[recorderEnd]recorderSource) ([]reaperTrack, []consolefile.Notice) {
	pairs := func(left, right recorderEnd) bool {
		if left.kind == "" && right.kind == "" {
			return true
		}
		return left.source() == right.source() && left.side == 0 && right.side == 1 && sources[left.source()].stereo
	}
	var tracks []reaperTrack
	// Which pairs became one track, by direction: a channel can be recorded on two
	// tracks apart and played into from two others side by side.
	joined := map[recorderEnd]struct{ record, play bool }{}
	for i := 0; i < len(used); i++ {
		track := used[i]
		end := track.named()
		source := sources[end.source()]
		stereo := i+1 < len(used) && used[i+1].number == track.number+1 && used[i+1].mode == track.mode &&
			pairs(track.record, used[i+1].record) && pairs(track.play, used[i+1].play)
		name := source.name
		if stereo {
			for _, both := range []recorderEnd{track.record.source(), track.play.source()} {
				at := joined[both]
				at.record = at.record || both == track.record.source()
				at.play = at.play || both == track.play.source()
				joined[both] = at
			}
			i++
		} else {
			name += sideSuffix(source.stereo, end.side)
		}
		tracks = append(tracks, reaperTrack{Name: name, Color: source.color, Number: track.number, Stereo: stereo, Records: track.record.kind != "", Plays: track.play.kind != ""})
	}

	// Where each side is, by first use, in track order.
	type sides struct{ record, play [2]int }
	where := map[recorderEnd]*sides{}
	var order []recorderEnd
	note := func(end recorderEnd, number int, of func(*sides) *[2]int) {
		if end.kind == "" || end.side > 1 {
			return
		}
		key := end.source()
		if where[key] == nil {
			where[key] = &sides{}
			order = append(order, key)
		}
		if at := of(where[key]); at[end.side] == 0 {
			at[end.side] = number
		}
	}
	for _, track := range used {
		note(track.record, track.number, func(s *sides) *[2]int { return &s.record })
		note(track.play, track.number, func(s *sides) *[2]int { return &s.play })
	}
	var apart, single []string
	for _, key := range order {
		source, at := sources[key], where[key]
		if !source.stereo {
			continue
		}
		both, whole := at.record, joined[key].record
		if both == [2]int{} {
			both, whole = at.play, joined[key].play
		}
		switch {
		case both[0] != 0 && both[1] != 0:
			if !whole {
				apart = append(apart, fmt.Sprintf("%s on %d and %d", source.name, both[0], both[1]))
			}
		case key.kind == domain.PortChannel && at.record != [2]int{}:
			side := 0
			if at.record[0] == 0 {
				side = 1
			}
			single = append(single, source.name+sideSuffix(true, side))
		}
	}
	notices := []consolefile.Notice{}
	if len(apart) > 0 {
		text := "1 stereo pair becomes two mono tracks, because its recorder tracks are not side by side, or not routed alike."
		if len(apart) > 1 {
			text = fmt.Sprintf("%d stereo pairs become two mono tracks each, because their recorder tracks are not side by side, or not routed alike.", len(apart))
		}
		notices = append(notices, consolefile.Notice{Word: consolefile.Changed, Text: text, Items: apart})
	}
	if len(single) > 0 {
		text := "1 stereo channel has only one side recorded, so it becomes a mono track."
		if len(single) > 1 {
			text = fmt.Sprintf("%d stereo channels have only one side recorded, so each becomes a mono track.", len(single))
		}
		notices = append(notices, consolefile.Notice{Word: oneSided, Text: text, Items: single})
	}
	return tracks, notices
}

// writeReaper is the project as REAPER reads it. Only what the plan decides is
// written; REAPER fills in its own defaults for every line that is missing.
//
// There is no MASTERHWOUT line, which leaves the master silent: a recorded mix
// would otherwise play out on outputs 1 and 2, into the first two channels.
func writeReaper(tracks []reaperTrack) []byte {
	var b strings.Builder
	b.WriteString("<REAPER_PROJECT 0.1 \"7.0\" 0\n  PANLAW 1\n  PANMODE 3\n  MASTER_NCH 2 2\n")
	for _, track := range tracks {
		channel := track.Number - 1
		b.WriteString("  <TRACK\n")
		fmt.Fprintf(&b, "    NAME %s\n", reaperQuote(track.Name))
		if color, ok := reaperColor(track.Color); ok {
			fmt.Fprintf(&b, "    PEAKCOL %d\n", color)
		}
		b.WriteString("    VOLPAN 1 0 -1 -1 1\n")
		// REC: armed, input, monitoring. 1024 marks a stereo input from that channel on.
		switch {
		case !track.Records:
			b.WriteString("    REC 0 -1 0 0 0 0 0\n")
		case track.Stereo:
			fmt.Fprintf(&b, "    REC 1 %d 0 0 0 0 0\n", 1024+channel)
		default:
			fmt.Fprintf(&b, "    REC 1 %d 0 0 0 0 0\n", channel)
		}
		b.WriteString("    NCHAN 2\n")
		if track.Plays {
			b.WriteString("    MAINSEND 0 0\n")
			// HWOUT: output, …, source channel. 1024 marks one channel on either end.
			if track.Stereo {
				fmt.Fprintf(&b, "    HWOUT %d 0 1 0 0 0 0 -1:U -1\n", channel)
			} else {
				fmt.Fprintf(&b, "    HWOUT %d 0 1 0 0 0 1024 -1:U -1\n", 1024+channel)
			}
		} else {
			b.WriteString("    MAINSEND 1 0\n")
		}
		b.WriteString("  >\n")
	}
	b.WriteString(">\n")
	return []byte(b.String())
}

// reaperQuote is a name as one REAPER token. The format has no escapes, only
// three quote characters, so a name holding all three loses its backticks.
func reaperQuote(name string) string {
	name = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, name)
	for _, quote := range []string{`"`, `'`, "`"} {
		if !strings.Contains(name, quote) {
			return quote + name + quote
		}
	}
	return "`" + strings.ReplaceAll(name, "`", "'") + "`"
}

// reaperColor is a #rrggbb as REAPER stores it: blue first, with the bit that
// says a custom colour is set.
func reaperColor(hex string) (int64, bool) {
	value, err := strconv.ParseInt(strings.TrimPrefix(hex, "#"), 16, 64)
	if err != nil || len(hex) != 7 {
		return 0, false
	}
	return 0x1000000 | value&0xff<<16 | value&0xff00 | value>>16, true
}
