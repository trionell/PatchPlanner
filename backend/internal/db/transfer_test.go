package db

import (
	"slices"
	"testing"
)

// A handover moves every event-side reference to a catalog item onto the copy.
// The list is found from the schema, so a new table is covered on its own; this
// pins it so a reference that silently drops out of the walk is caught, and a
// new one is looked at (Slice 62).
func TestEventItemRefs(t *testing.T) {
	refs, err := EventItemRefs(openTestDB(t))
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, ref := range refs {
		got = append(got, ref.Table+"."+ref.Column)
	}
	want := []string{
		"event_consoles.inventory_item_id",
		"event_rentals.inventory_item_id",
		"input_cables.cable_item_id",
		"input_devices.inventory_item_id",
		"input_sources.mic_item_id",
		"input_sources.stand_item_id",
		"lighting_fixtures.inventory_item_id",
		"output_cables.cable_item_id",
		"output_devices.inventory_item_id",
		"stage_multis.inventory_item_id",
		"stage_plot_truss_pieces.inventory_item_id",
		"stageboxes.inventory_item_id",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("event item references = %v\nwant %v", got, want)
	}
}

func TestMaskEmail(t *testing.T) {
	for in, want := range map[string]string{
		"tomas@nybergsound.com": "to•••@nybergsound.com",
		"ab@x.com":              "a•••@x.com",
		"a@x.com":               "•••@x.com",
	} {
		if got := MaskEmail(in); got != want {
			t.Errorf("MaskEmail(%q) = %q, want %q", in, got, want)
		}
	}
}
