package db

import (
	"slices"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// TestDeskMainsMigration068 gives every model's desk the mains the model has,
// whatever the desk was missing, and leaves the ones it had alone.
func TestDeskMainsMigration068(t *testing.T) {
	database := openMigratedTo(t, 67)
	desk := func(event int64, model string) int64 {
		return mustInsertID(t, database, `INSERT INTO event_consoles (event_id, name, role, desk_model) VALUES (?, '', 'foh', ?)`, event, model)
	}
	mains := func(console int64) []domain.MainSlot {
		t.Helper()
		mixes, err := ConsoleMixes(database, console)
		if err != nil {
			t.Fatal(err)
		}
		got := []domain.MainSlot{}
		for _, mix := range mixes {
			if mix.Kind == domain.MixMain {
				got = append(got, domain.MainSlot{Slot: mix.Slot, Name: mix.Name, Width: mix.Width})
			}
		}
		return got
	}

	all := mustInsertID(t, database, `INSERT INTO events (name) VALUES ('Every model')`)
	byModel := map[string]int64{}
	for _, model := range domain.DeskModels {
		byModel[model.Key] = desk(all, model.Key)
	}

	// 055 gave a desk its LR only; a renamed one keeps its name and its id.
	partial := mustInsertID(t, database, `INSERT INTO events (name) VALUES ('Partial')`)
	renamed := desk(partial, domain.DeskModelGeneric)
	lr := mustInsertID(t, database, `INSERT INTO desk_mixes (event_id, console_id, kind, slot, width, name) VALUES (?, ?, 'main', 1, 'stereo', 'PA')`, partial, renamed)

	// Mixes and routes still waiting for the event's only desk.
	waiting := mustInsertID(t, database, `INSERT INTO events (name) VALUES ('Waiting')`)
	adopter := desk(waiting, domain.DeskModelGeneric)
	waitingLR := mustInsertID(t, database, `INSERT INTO desk_mixes (event_id, kind, slot, width, name) VALUES (?, 'main', 1, 'stereo', 'LR')`, waiting)
	choir := mustInsertID(t, database, `INSERT INTO desk_mixes (event_id, kind, slot, name) VALUES (?, 'subgroup', 1, 'Choir')`, waiting)
	route := mustInsertID(t, database, `INSERT INTO desk_routes (event_id, src_kind, src_id, dst_kind, dst_id) VALUES (?, 'mix', ?, 'mix', ?)`, waiting, choir, waitingLR)

	// No desk at all: still waiting afterwards.
	none := mustInsertID(t, database, `INSERT INTO events (name) VALUES ('No desk')`)
	mustInsertID(t, database, `INSERT INTO desk_mixes (event_id, kind, slot, width, name) VALUES (?, 'main', 1, 'stereo', 'LR')`, none)

	// Twice, since the repair must only ever add what is missing.
	for range 2 {
		execMigrationFileTx(t, database, "068_desk_mains.up.sql")

		for _, model := range domain.DeskModels {
			if got := mains(byModel[model.Key]); !slices.Equal(got, model.MainSlots()) {
				t.Errorf("%s: mains %v, want %v", model.Key, got, model.MainSlots())
			}
		}
		if got := mains(renamed); len(got) != 3 || got[0].Name != "PA" {
			t.Errorf("partial desk: mains %v, want PA, C and Mono", got)
		}
		if id, err := MainLRID(database, renamed); err != nil || id != lr {
			t.Errorf("partial desk: main LR is %d (%v), want %d", id, err, lr)
		}
		if got := mains(adopter); len(got) != 3 {
			t.Errorf("adopting desk: mains %v, want 3", got)
		}
		if id, err := MainLRID(database, adopter); err != nil || id != waitingLR {
			t.Errorf("adopting desk: main LR is %d (%v), want the waiting %d", id, err, waitingLR)
		}
		if mix, err := GetDeskMix(database, choir); err != nil || mix.ConsoleID == nil || *mix.ConsoleID != adopter {
			t.Errorf("Choir was not adopted: %+v (%v)", mix, err)
		}
		var routeDesk int64
		if err := database.QueryRow(`SELECT COALESCE(console_id, 0) FROM desk_routes WHERE id = ?`, route).Scan(&routeDesk); err != nil || routeDesk != adopter {
			t.Errorf("Choir → LR is on desk %d (%v), want %d", routeDesk, err, adopter)
		}
		var left int
		if err := database.QueryRow(`SELECT COUNT(*) FROM desk_mixes WHERE event_id = ? AND console_id IS NULL`, none).Scan(&left); err != nil || left != 1 {
			t.Errorf("event with no desk: %d waiting mixes (%v), want 1", left, err)
		}
	}
	execMigrationFileTx(t, database, "068_desk_mains.down.sql")
}

// TestCreateConsoleIsAtomic: a desk whose mains cannot be written is not
// created, since nothing would add them later (D11).
func TestCreateConsoleIsAtomic(t *testing.T) {
	database := openTestDB(t)
	eventID := createTestEvent(t, database)
	if _, err := database.Exec(`CREATE TRIGGER no_mains BEFORE INSERT ON desk_mixes BEGIN SELECT RAISE(ABORT, 'no'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err := CreateConsole(database, domain.Console{EventID: eventID, Role: "monitor"}); err == nil {
		t.Fatal("CreateConsole succeeded without its mains")
	}
	var desks int
	if err := database.QueryRow(`SELECT COUNT(*) FROM event_consoles WHERE event_id = ?`, eventID).Scan(&desks); err != nil || desks != 1 {
		t.Errorf("%d desks (%v), want only the event's first", desks, err)
	}
}
