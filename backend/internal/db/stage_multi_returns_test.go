package db

import (
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// Migration 061 keeps every multi that was already on the output graph there,
// with the same ports: opted in or cabled, it gets returns = channels.
func TestStageMultiReturnsBackfill(t *testing.T) {
	database := openTestDB(t)
	eventID := createTestEvent(t, database)

	create := func(name string, channels int) int64 {
		sm, err := CreateStageMulti(database, domain.StageMulti{EventID: eventID, Name: name, Channels: channels, ConnectorType: "xlr"})
		if err != nil {
			t.Fatalf("create %s: %v", name, err)
		}
		return sm.ID
	}
	optedIn := create("Opted in", 12)
	cabledFrom := create("Cabled from", 8)
	cabledTo := create("Cabled to", 4)
	neither := create("Neither", 16)
	device, err := CreateOutputDevice(database, domain.OutputDevice{EventID: eventID, Name: "Wedge", InputPortCount: 1, OutputPortCount: 1})
	if err != nil {
		t.Fatalf("create device: %v", err)
	}

	// Back to the schema before 061, then seed the state it upgrades from.
	execMigrationFile(t, database, "061_stage_multi_returns.down.sql")
	mustExec := func(query string, args ...any) {
		if _, err := database.Exec(query, args...); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
	}
	mustExec(`UPDATE stage_multis SET show_in_output_graph = 1 WHERE id = ?`, optedIn)
	mustExec(`INSERT INTO output_cables (event_id, from_kind, from_id, from_port, to_kind, to_id, to_port) VALUES (?, 'stage_multi', ?, 0, 'device', ?, 0)`, eventID, cabledFrom, device.ID)
	mustExec(`INSERT INTO output_cables (event_id, from_kind, from_id, from_port, to_kind, to_id, to_port) VALUES (?, 'device', ?, 0, 'stage_multi', ?, 3)`, eventID, device.ID, cabledTo)
	execMigrationFile(t, database, "061_stage_multi_returns.up.sql")

	for id, want := range map[int64]int{optedIn: 12, cabledFrom: 8, cabledTo: 4, neither: 0} {
		sm, err := GetStageMulti(database, id)
		if err != nil {
			t.Fatalf("get %d: %v", id, err)
		}
		if sm.Returns != want {
			t.Errorf("%s: returns = %d, want %d", sm.Name, sm.Returns, want)
		}
	}
}
