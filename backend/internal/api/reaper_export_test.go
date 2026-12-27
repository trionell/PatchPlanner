package api

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

type fillAnswer struct {
	Applied bool `json:"applied"`
	Moved   []struct {
		Name string `json:"name"`
		From int    `json:"from"`
		To   int    `json:"to"`
	} `json:"moved"`
	Added int `json:"added"`
}

// The whole path on one desk: an old one-sided setup, the question before tracks
// move, the write, the project, and what a channel made mono leaves behind.
func TestRecorderSidesAndReaperExport(t *testing.T) {
	f, desk := newDeskFixture(t)
	reaper := fmt.Sprintf("%s/events/%d/reaper-export", f.base, f.eventID)
	query := fmt.Sprintf("?console=%d", desk.ID)
	recorder := fmt.Sprintf("%s/%d/recorder", f.consoles, desk.ID)
	if status, raw := doJSON(t, http.MethodGet, reaper+"/preview"+query, nil); status != http.StatusConflict {
		t.Errorf("a desk with no recorder: %d %s", status, raw)
	}
	// A Generic desk: no showfile, but a project like any other.
	doJSON(t, http.MethodPut, recorder, map[string]any{"recorder": true, "recorder_tracks": 8})
	if status, raw := doJSON(t, http.MethodGet, reaper+query, nil); status != http.StatusConflict {
		t.Errorf("a recorder with no tracks: %d %s", status, raw)
	}

	feed := func(channel domain.InputChannel) {
		status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/input-sources", f.base, f.eventID), map[string]any{"name": channel.ChannelName, "kind": "line", "connector_type": "xlr", "width": "mono"})
		if status != http.StatusCreated {
			t.Fatalf("source: %d %s", status, raw)
		}
		feedChannel(t, f.base, f.eventID, "source", decodeJSON[domain.InputSource](t, raw).ID, 0, channel.ID, nil)
	}
	oh := f.mustAddChannel(map[string]any{"channel_number": 1, "channel_name": "OH", "width": "stereo", "mixer_behavior": "linked_channels"})
	bass := f.mustAddChannel(map[string]any{"channel_number": 3, "channel_name": "Bass"})
	// Only OH's left input is landed, as half a Y: it still gets two tracks.
	status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stageboxes", f.base, f.eventID), map[string]any{"name": "Scen", "input_count": 4})
	if status != http.StatusCreated {
		t.Fatalf("stagebox: %d %s", status, raw)
	}
	half := map[string]any{"shape": "y", "legs": []any{map[string]any{"from_kind": "stagebox", "from_id": decodeJSON[domain.Stagebox](t, raw).ID, "from_port": 0, "to_kind": "channel", "to_id": oh.ID, "to_port": 0}}}
	if status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/input-cables/batch", f.base, f.eventID), map[string]any{"seen": []any{}, "add": []any{half}}); status != http.StatusOK {
		t.Fatalf("half a Y into OH: %d %s", status, raw)
	}
	feed(bass)

	routes := func(parts ...map[string]any) []map[string]any { return parts }
	record := func(track int, id int64, side int) map[string]any {
		return map[string]any{"src_kind": "channel", "src_id": id, "src_port": side, "dst_kind": "recorder", "dst_id": desk.ID, "dst_port": track}
	}
	playback := func(track int, id int64, side int, mode string) map[string]any {
		return map[string]any{"src_kind": "recorder", "src_id": desk.ID, "src_port": track, "dst_kind": "channel", "dst_id": id, "dst_port": side, "mode": mode}
	}
	for name, bad := range map[string][]map[string]any{
		"R of a mono channel":       routes(record(1, bass.ID, 1)),
		"playback into R of a mono": routes(playback(1, bass.ID, 1, "soundcheck")),
		"two tracks into one side":  routes(playback(1, oh.ID, 0, "soundcheck"), playback(2, oh.ID, 0, "soundcheck")),
		"two modes on one channel":  routes(playback(1, oh.ID, 0, "soundcheck"), playback(2, oh.ID, 1, "source")),
	} {
		if status, raw := doJSON(t, http.MethodPut, recorder+"/routes", bad); status != http.StatusBadRequest {
			t.Errorf("%s: %d %s", name, status, raw)
		}
	}

	old := routes(record(1, oh.ID, 0), playback(1, oh.ID, 0, "soundcheck"), record(2, bass.ID, 0), playback(2, bass.ID, 0, "soundcheck"))
	if status, raw := doJSON(t, http.MethodPut, recorder+"/routes", old); status != http.StatusNoContent {
		t.Fatalf("an old setup: %d %s", status, raw)
	}
	fill := func(body any) fillAnswer {
		t.Helper()
		status, raw := doJSON(t, http.MethodPost, recorder+"/fill", body)
		if status != http.StatusOK {
			t.Fatalf("fill: %d %s", status, raw)
		}
		return decodeJSON[fillAnswer](t, raw)
	}
	before := len(f.patch().Routes)
	asked := fill(nil)
	if asked.Applied || asked.Added != 1 || len(asked.Moved) != 1 || asked.Moved[0].Name != "Bass" || asked.Moved[0].To != 3 {
		t.Fatalf("the question: %+v", asked)
	}
	stale := fill(map[string]any{"agreed": map[string]any{"moved": asked.Moved, "added": 2}})
	if stale.Applied || len(f.patch().Routes) != before {
		t.Errorf("a plan nobody was asked about was written: %+v", stale)
	}
	if done := fill(map[string]any{"agreed": map[string]any{"moved": asked.Moved, "added": asked.Added}}); !done.Applied {
		t.Fatalf("agreed: %+v", done)
	}

	// What the fill wrote is something the table can save again.
	var saved []map[string]any
	for _, route := range f.patch().Routes {
		if route.SrcKind == domain.PortRecorder || route.DstKind == domain.PortRecorder {
			saved = append(saved, map[string]any{"src_kind": route.SrcKind, "src_id": route.SrcID, "src_port": route.SrcPort, "dst_kind": route.DstKind, "dst_id": route.DstID, "dst_port": route.DstPort, "mode": route.Mode})
		}
	}
	if status, raw := doJSON(t, http.MethodPut, recorder+"/routes", saved); status != http.StatusNoContent || len(saved) != 6 {
		t.Errorf("saving the filled table (%d routes): %d %s", len(saved), status, raw)
	}

	response, err := httpClient.Get(reaper + query)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = response.Body.Close() }()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK || !strings.Contains(response.Header.Get("Content-Disposition"), ".rpp") {
		t.Errorf("download: %d %s", response.StatusCode, response.Header.Get("Content-Disposition"))
	}
	if project := string(body); strings.Count(project, "<TRACK") != 2 || !strings.Contains(project, "REC 1 1024 0 ") || !strings.Contains(project, "REC 1 2 0 ") {
		t.Errorf("project:\n%s", project)
	}

	// Record Main LR takes the last two of eight, and the project gets its track.
	if status, raw := doJSON(t, http.MethodPost, recorder+"/main", nil); status != http.StatusNoContent {
		t.Fatalf("record main: %d %s", status, raw)
	}
	if status, raw := doJSON(t, http.MethodGet, reaper+query, nil); status != http.StatusOK || !strings.Contains(string(raw), "NAME \"LR\"") || !strings.Contains(string(raw), "REC 1 1030 0 ") {
		t.Errorf("project with Main LR: %d\n%s", status, raw)
	}

	// Made mono, the channel leaves no R behind to block the next save.
	if status, raw := doJSON(t, http.MethodPatch, fmt.Sprintf("%s/%d", f.channels, oh.ID), map[string]any{"channel_number": 1, "channel_name": "OH", "width": "mono", "mixer_behavior": "linked_channels", "console_id": desk.ID, "strip_pool": "channel", "mix_ids": []int64{}}); status != http.StatusOK {
		t.Fatalf("make mono: %d %s", status, raw)
	}
	for _, route := range f.patch().Routes {
		if route.SrcKind == domain.PortChannel && route.SrcPort == 1 || route.DstKind == domain.PortChannel && route.DstPort == 1 {
			t.Errorf("an R side outlives the stereo channel: %+v", route)
		}
	}
}
