package db

import (
	"database/sql"
	"errors"
	"fmt"
	"slices"

	"github.com/trionell/patchplanner/internal/domain"
)

// ErrPatchChanged means the graph's cables are no longer the ones the client
// worked from, so its batch was not applied.
var ErrPatchChanged = errors.New("the patch changed since it was read")

// Cable is a cable row of either graph; the two tables have the same shape.
type Cable = domain.OutputCable

// CableBatch is one all-or-none change to a graph's cables (matrix-view).
type CableBatch struct {
	// Seen is every cable of the graph as the client had it.
	Seen   []Cable
	Remove []int64
	// Set holds existing rows with the ends and item they should have.
	Set []Cable
	// Add holds new cables: one row, or the legs of a stereo cable or Y.
	Add [][]Cable
}

func sameCable(a, b Cable) bool {
	return a.ID == b.ID && a.FromKind == b.FromKind && a.FromID == b.FromID && a.FromPort == b.FromPort &&
		a.ToKind == b.ToKind && a.ToID == b.ToID && a.ToPort == b.ToPort && a.Shape == b.Shape &&
		sameID(a.CableItemID, b.CableItemID) && sameID(a.PairID, b.PairID)
}

func sameID(a, b *int64) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

// SamePatch reports whether two lists hold the same cables, in any order.
func SamePatch(a, b []Cable) bool {
	if len(a) != len(b) {
		return false
	}
	byID := make(map[int64]Cable, len(a))
	for _, c := range a {
		byID[c.ID] = c
	}
	if len(byID) != len(a) {
		return false
	}
	for _, c := range b {
		was, ok := byID[c.ID]
		if !ok || !sameCable(was, c) {
			return false
		}
		delete(byID, c.ID)
	}
	return true
}

// ApplyCableBatch writes a batch the caller has checked, in one transaction.
// A set row is deleted and inserted again under its own id: shifting twenty
// rows by one port with UPDATE would meet the unique index halfway.
func ApplyCableBatch(db *sql.DB, graph string, eventID int64, batch CableBatch) error {
	table := "input_cables"
	if graph == domain.GraphOutput {
		table = "output_cables"
	}
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("apply cable batch: %w", err)
	}
	defer tx.Rollback()

	current, err := listCablesTx(tx, table, eventID)
	if err != nil {
		return err
	}
	if !SamePatch(current, batch.Seen) {
		return ErrPatchChanged
	}
	gone := slices.Clone(batch.Remove)
	for _, c := range batch.Set {
		gone = append(gone, c.ID)
	}
	for _, id := range gone {
		if _, err := tx.Exec(`DELETE FROM `+table+` WHERE id = ? AND event_id = ?`, id, eventID); err != nil {
			return fmt.Errorf("apply cable batch: %w", err)
		}
	}
	insert := func(c Cable, id, pair sql.NullInt64) (int64, error) {
		result, err := tx.Exec(`INSERT INTO `+table+` (id, event_id, from_kind, from_id, from_port, to_kind, to_id, to_port, cable_item_id, pair_id, shape) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''))`,
			id, eventID, c.FromKind, c.FromID, c.FromPort, c.ToKind, c.ToID, c.ToPort, nullInt64(c.CableItemID), pair, c.Shape)
		if err != nil {
			return 0, fmt.Errorf("apply cable batch: %w", err)
		}
		if err := showCabledPorts(tx, graph, c.FromKind, c.FromID, c.FromPort, c.ToKind, c.ToID, c.ToPort); err != nil {
			return 0, err
		}
		return result.LastInsertId()
	}
	for _, c := range batch.Set {
		if _, err := insert(c, sql.NullInt64{Int64: c.ID, Valid: true}, nullInt64(c.PairID)); err != nil {
			return err
		}
	}
	for _, legs := range batch.Add {
		var pair sql.NullInt64
		for i, leg := range legs {
			id, err := insert(leg, sql.NullInt64{}, pair)
			if err != nil {
				return err
			}
			if i == 0 && leg.Shape != "" {
				pair = sql.NullInt64{Int64: id, Valid: true}
				if _, err := tx.Exec(`UPDATE `+table+` SET pair_id = ? WHERE id = ?`, id, id); err != nil {
					return fmt.Errorf("apply cable batch: %w", err)
				}
			}
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("apply cable batch: %w", err)
	}
	return nil
}

func listCablesTx(tx *sql.Tx, table string, eventID int64) ([]Cable, error) {
	rows, err := tx.Query(`SELECT `+outputCableColumns+` FROM `+table+` WHERE event_id = ?`, eventID)
	if err != nil {
		return nil, fmt.Errorf("list cables: %w", err)
	}
	defer rows.Close()
	var cables []Cable
	for rows.Next() {
		c, err := scanOutputCable(rows)
		if err != nil {
			return nil, err
		}
		cables = append(cables, c)
	}
	return cables, rows.Err()
}
