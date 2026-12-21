package db

import (
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// Migration 062: a stage multi port may hold both rows of one stereo cable;
// every other kind keeps one row per port, and the down migration drops the
// R row it cannot hold.
func TestStageMultiStereoLinesMigration(t *testing.T) {
	database := openTestDB(t)
	eventID := createTestEvent(t, database)
	sm, err := CreateStageMulti(database, domain.StageMulti{EventID: eventID, Name: "Loom", Channels: 8, Returns: 4, ConnectorType: "xlr"})
	if err != nil {
		t.Fatalf("create multi: %v", err)
	}
	device, err := CreateOutputDevice(database, domain.OutputDevice{EventID: eventID, Name: "Amp", InputPortCount: 4, OutputPortCount: 4})
	if err != nil {
		t.Fatalf("create device: %v", err)
	}
	legs := []domain.OutputCable{
		{EventID: eventID, FromKind: "device", FromID: device.ID, FromPort: 0, ToKind: "stage_multi", ToID: sm.ID, ToPort: 2},
		{EventID: eventID, FromKind: "device", FromID: device.ID, FromPort: 1, ToKind: "stage_multi", ToID: sm.ID, ToPort: 2},
	}
	if _, err := CreateOutputCableGroup(database, "stereo", legs); err != nil {
		t.Fatalf("two rows onto one multi port: %v", err)
	}
	out := []domain.OutputCable{
		{EventID: eventID, FromKind: "stage_multi", FromID: sm.ID, FromPort: 2, ToKind: "device", ToID: device.ID, ToPort: 0},
		{EventID: eventID, FromKind: "stage_multi", FromID: sm.ID, FromPort: 2, ToKind: "device", ToID: device.ID, ToPort: 1},
	}
	if _, err := CreateOutputCableGroup(database, "stereo", out); err != nil {
		t.Fatalf("two rows from one multi port: %v", err)
	}
	// A plain row and a Y beside them survive both ways untouched.
	if _, err := CreateOutputCable(database, domain.OutputCable{EventID: eventID, FromKind: "stage_multi", FromID: sm.ID, FromPort: 0, ToKind: "device", ToID: device.ID, ToPort: 3}); err != nil {
		t.Fatalf("plain row: %v", err)
	}
	y := []domain.OutputCable{
		{EventID: eventID, FromKind: "device", FromID: device.ID, FromPort: 2, ToKind: "stage_multi", ToID: sm.ID, ToPort: 0},
		{EventID: eventID, FromKind: "device", FromID: device.ID, FromPort: 3, ToKind: "stage_multi", ToID: sm.ID, ToPort: 1},
	}
	if _, err := CreateOutputCableGroup(database, "y", y); err != nil {
		t.Fatalf("Y onto two lines: %v", err)
	}
	// The input table takes the same: a stereo source's two rows onto one channel line.
	for _, port := range []int{0, 1} {
		if _, err := database.Exec(`INSERT INTO input_cables (id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, pair_id, shape) VALUES (?, ?, 'source', 99, ?, 'stage_multi', ?, 5, 900, 'stereo')`, 900+port, eventID, port, sm.ID); err != nil {
			t.Fatalf("input row %d onto one channel line: %v", port, err)
		}
	}
	if _, err := database.Exec(`INSERT INTO input_cables (event_id, from_kind, from_id, from_port, to_kind, to_id, to_port) VALUES (?, 'source', 98, 0, 'channel', 1, 0), (?, 'source', 97, 0, 'channel', 1, 0)`, eventID, eventID); err == nil {
		t.Error("two input rows into one channel port were accepted")
	}

	// Any other kind still takes one row per port, at both ends.
	if _, err := database.Exec(`INSERT INTO output_cables (event_id, from_kind, from_id, from_port, to_kind, to_id, to_port) VALUES (?, 'stage_multi', ?, 3, 'device', ?, 0)`, eventID, sm.ID, device.ID); err == nil {
		t.Error("a second row into a device port was accepted")
	}
	if _, err := database.Exec(`INSERT INTO output_cables (event_id, from_kind, from_id, from_port, to_kind, to_id, to_port) VALUES (?, 'device', ?, 0, 'stage_multi', ?, 3)`, eventID, device.ID, sm.ID); err == nil {
		t.Error("a second row from a device port was accepted")
	}

	execMigrationFile(t, database, "062_stage_multi_stereo_lines.down.sql")
	cables, err := ListOutputCables(database, eventID)
	if err != nil {
		t.Fatalf("list after down: %v", err)
	}
	if len(cables) != 5 {
		t.Fatalf("rows after down = %+v, want the two L rows, the plain row and both Y legs", cables)
	}
	for _, c := range cables {
		if c.ToKind == "stage_multi" && c.ToPort == 2 || c.FromKind == "stage_multi" && c.FromPort == 2 {
			if c.PairID == nil || *c.PairID != c.ID {
				t.Errorf("row %d kept pair %v, want its own id (an L row)", c.ID, c.PairID)
			}
		}
	}
	var inputs, inputL int
	if err := database.QueryRow(`SELECT COUNT(*), COALESCE(SUM(id = pair_id), 0) FROM input_cables WHERE event_id = ?`, eventID).Scan(&inputs, &inputL); err != nil {
		t.Fatal(err)
	}
	if inputs != 1 || inputL != 1 {
		t.Errorf("input rows after down = %d (%d L), want the one L row", inputs, inputL)
	}
	cables = cables[:2]
	execMigrationFile(t, database, "062_stage_multi_stereo_lines.up.sql")
	// Up again, the dropped R side lands back on the shared port.
	if _, err := AddOutputCableLeg(database, cables[0].ID, legs[1]); err != nil {
		t.Errorf("R side back onto the multi port after up: %v", err)
	}
}
