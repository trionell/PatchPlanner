package db

import (
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"
)

// Caps on what one account may own. The api package holds the same numbers
// for its own create routes; the handover counts them inside its transaction,
// so they live here too and the api package reads them from here.
const (
	MaxOwnedEvents      = 500
	MaxOwnedInventories = 25
)

// ErrNotAMember is returned when a handover names someone not on the event.
var ErrNotAMember = errors.New("only someone already on the event can be made its owner")

// CapError is a handover refused by the new owner's limits. Its message is
// what the dialog shows.
type CapError struct{ Message string }

func (e CapError) Error() string { return e.Message }

// ItemRef is one event-side column that names a catalog item.
type ItemRef struct {
	Table, Column string
	// Where finds the table's rows that belong to one event, binding the
	// event id Binds times.
	Where string
	Binds int
}

// EventItemRefs lists every column, in a table that belongs to an event, with
// a foreign key into inventory_items — the references a handover moves onto
// the copied catalog. Found by following the schema as the account export
// does (Slice 61), so a table added later is covered without a list here.
func EventItemRefs(database *sql.DB) ([]ItemRef, error) {
	schema, err := readExportSchema(database)
	if err != nil {
		return nil, err
	}
	tables := schema.closure("events", nil)
	sel := newSelector(schema, "events", tables)
	var refs []ItemRef
	for _, table := range tables {
		for _, fk := range schema[table] {
			if fk.parent != "inventory_items" {
				continue
			}
			where := sel.where(table)
			refs = append(refs, ItemRef{Table: table, Column: fk.column, Where: where, Binds: strings.Count(where, "?")})
		}
	}
	sort.Slice(refs, func(i, j int) bool {
		if refs[i].Table != refs[j].Table {
			return refs[i].Table < refs[j].Table
		}
		return refs[i].Column < refs[j].Column
	})
	return refs, nil
}

// TransferEventOwnership hands eventID from fromID to toID, who must be a
// member (Slice 62). In one transaction: the new owner's caps are checked; the
// event's catalog is copied for the new owner, with its rate card, and every
// reference the event holds to the old catalog's items is pointed at the copy,
// so the event no longer depends on the old owner's account; the new owner's
// membership row goes and the old owner becomes a contributor. The old catalog
// is left exactly as it was.
func TransferEventOwnership(database *sql.DB, eventID, fromID, toID int64) error {
	refs, err := EventItemRefs(database)
	if err != nil {
		return err
	}

	tx, err := database.Begin()
	if err != nil {
		return fmt.Errorf("begin transfer: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var isMember int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM event_memberships WHERE event_id = ? AND user_id = ?`, eventID, toID).Scan(&isMember); err != nil {
		return fmt.Errorf("check member: %w", err)
	}
	if isMember == 0 {
		return ErrNotAMember
	}

	var inventoryID sql.NullInt64
	if err := tx.QueryRow(`SELECT inventory_id FROM events WHERE id = ? AND owner_user_id = ?`, eventID, fromID).Scan(&inventoryID); err != nil {
		return fmt.Errorf("load event: %w", err)
	}

	var ownedEvents, ownedInventories int
	if err := tx.QueryRow(`SELECT (SELECT COUNT(*) FROM events WHERE owner_user_id = ?), (SELECT COUNT(*) FROM inventories WHERE owner_user_id = ?)`,
		toID, toID).Scan(&ownedEvents, &ownedInventories); err != nil {
		return fmt.Errorf("count new owner's events and inventories: %w", err)
	}
	if ownedEvents >= MaxOwnedEvents {
		return CapError{Message: fmt.Sprintf("They already own %d events, the most one account can own.", MaxOwnedEvents)}
	}
	if inventoryID.Valid && ownedInventories >= MaxOwnedInventories {
		return CapError{Message: fmt.Sprintf("They already own %d inventories, the most one account can own, and the handover gives them a copy of this event's catalog.", MaxOwnedInventories)}
	}

	if inventoryID.Valid {
		source, err := scanInventory(tx.QueryRow(`SELECT `+inventoryColumns+` FROM inventories WHERE id = ?`, inventoryID.Int64))
		if err != nil {
			return fmt.Errorf("load catalog: %w", err)
		}
		copyID, itemMap, err := copyInventory(tx, source, toID, source.Name, true)
		if err != nil {
			return err
		}
		if err := remapEventItems(tx, eventID, refs, itemMap); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE events SET inventory_id = ? WHERE id = ?`, copyID, eventID); err != nil {
			return fmt.Errorf("move event onto the copy: %w", err)
		}
	}

	steps := []struct {
		what  string
		query string
		args  []any
	}{
		{"set owner", `UPDATE events SET owner_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, []any{toID, eventID}},
		{"drop new owner's membership", `DELETE FROM event_memberships WHERE event_id = ? AND user_id = ?`, []any{eventID, toID}},
		{"keep old owner as contributor", `INSERT INTO event_memberships (event_id, user_id, role, invited_by_user_id) VALUES (?, ?, 'contributor', ?)`, []any{eventID, fromID, toID}},
	}
	for _, step := range steps {
		if _, err := tx.Exec(step.query, step.args...); err != nil {
			return fmt.Errorf("%s: %w", step.what, err)
		}
	}
	return tx.Commit()
}

// remapEventItems points every reference eventID's rows hold to an item in
// itemMap at that item's copy. One UPDATE per column through a temp table,
// not one per item: a catalog runs to thousands of items.
func remapEventItems(tx *sql.Tx, eventID int64, refs []ItemRef, itemMap map[int64]int64) error {
	if len(itemMap) == 0 {
		return nil
	}
	if _, err := tx.Exec(`CREATE TEMP TABLE IF NOT EXISTS transfer_item_map (old_id INTEGER PRIMARY KEY, new_id INTEGER NOT NULL)`); err != nil {
		return fmt.Errorf("create item map: %w", err)
	}
	if _, err := tx.Exec(`DELETE FROM transfer_item_map`); err != nil {
		return fmt.Errorf("clear item map: %w", err)
	}
	for oldID, newID := range itemMap {
		if _, err := tx.Exec(`INSERT INTO transfer_item_map (old_id, new_id) VALUES (?, ?)`, oldID, newID); err != nil {
			return fmt.Errorf("fill item map: %w", err)
		}
	}
	for _, ref := range refs {
		args := make([]any, ref.Binds)
		for i := range args {
			args[i] = eventID
		}
		query := fmt.Sprintf(`UPDATE %[1]q SET %[2]q = (SELECT new_id FROM temp.transfer_item_map WHERE old_id = %[1]q.%[2]q)
			WHERE %[2]q IN (SELECT old_id FROM temp.transfer_item_map) AND %[3]s`, ref.Table, ref.Column, ref.Where)
		if _, err := tx.Exec(query, args...); err != nil {
			return fmt.Errorf("move %s.%s onto the copy: %w", ref.Table, ref.Column, err)
		}
	}
	if _, err := tx.Exec(`DELETE FROM transfer_item_map`); err != nil {
		return fmt.Errorf("clear item map: %w", err)
	}
	return nil
}

// LeaveEvent ends userID's membership of eventID. sql.ErrNoRows when they
// were not a member (the owner is not one: an owner hands the event on first).
func LeaveEvent(database *sql.DB, eventID, userID int64) error {
	result, err := database.Exec(`DELETE FROM event_memberships WHERE event_id = ? AND user_id = ?`, eventID, userID)
	if err != nil {
		return fmt.Errorf("leave event: %w", err)
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}
