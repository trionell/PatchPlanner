package db

import "testing"

// Migration 060 lets a desk-side jack feed several channels. Going back, the
// old index holds one route per jack: the oldest stays, and a newer route goes
// with the other side of its pair.
func TestInputJackFanOutMigration(t *testing.T) {
	database := openTestDB(t)
	eventID := createTestEvent(t, database)
	insert := func(id int, fromKind string, fromPort int, toKind string, toID int, pair any) error {
		_, err := database.Exec(`INSERT INTO input_cables (id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, pair_id) VALUES (?, ?, ?, 1, ?, ?, ?, 0, ?)`,
			id, eventID, fromKind, fromPort, toKind, toID, pair)
		return err
	}
	for _, c := range []struct {
		id, port, to int
		pair         any
	}{{1, 0, 1, nil}, {2, 0, 2, nil}, {3, 0, 3, 3}, {4, 1, 4, 3}, {5, 2, 5, nil}} {
		if err := insert(c.id, "stagebox", c.port, "channel", c.to, c.pair); err != nil {
			t.Fatalf("insert route %d: %v", c.id, err)
		}
	}
	if err := insert(6, "device", 0, "stagebox", 1, nil); err != nil {
		t.Fatalf("insert device cable: %v", err)
	}
	if err := insert(7, "device", 0, "stagebox", 2, nil); err == nil {
		t.Error("a device output took a second cable")
	}

	execMigrationFileTx(t, database, "060_input_jack_fan_out.down.sql")
	var left string
	if err := database.QueryRow(`SELECT group_concat(id, ' ') FROM (SELECT id FROM input_cables ORDER BY id)`).Scan(&left); err != nil {
		t.Fatalf("read routes: %v", err)
	}
	if left != "1 5 6" {
		t.Errorf("routes after down = %q, want 1 5 6", left)
	}
	if err := insert(8, "stagebox", 0, "channel", 8, nil); err == nil {
		t.Error("the old index is not back")
	}
}
