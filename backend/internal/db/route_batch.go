package db

import (
	"database/sql"
	"fmt"
	"slices"

	"github.com/trionell/patchplanner/internal/domain"
)

// RouteBatch is one all-or-none change to a desk's routes into mixes
// (desk-routing-matrix D6).
type RouteBatch struct {
	// Seen is every route into a mix on the desk as the client had it.
	Seen   []domain.DeskRoute
	Remove []int64
	// Set holds existing routes with the ends they should have.
	Set []domain.DeskRoute
	Add []domain.DeskRoute
}

func sameRoute(a, b domain.DeskRoute) bool {
	return a.ID == b.ID && a.SrcKind == b.SrcKind && a.SrcID == b.SrcID && a.SrcPort == b.SrcPort &&
		a.DstKind == b.DstKind && a.DstID == b.DstID && a.DstPort == b.DstPort
}

// SameRoutes reports whether two lists hold the same routes, in any order.
func SameRoutes(a, b []domain.DeskRoute) bool {
	if len(a) != len(b) {
		return false
	}
	byID := make(map[int64]domain.DeskRoute, len(a))
	for _, route := range a {
		byID[route.ID] = route
	}
	if len(byID) != len(a) {
		return false
	}
	for _, route := range b {
		was, ok := byID[route.ID]
		if !ok || !sameRoute(was, route) {
			return false
		}
		delete(byID, route.ID)
	}
	return true
}

// ApplyRouteBatch writes a batch the caller has checked, in one transaction. A
// set route is deleted and inserted again under its own id, so that a block
// shifted by one mix never meets the unique index halfway.
func ApplyRouteBatch(db *sql.DB, console domain.Console, batch RouteBatch) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("apply route batch: %w", err)
	}
	defer tx.Rollback()

	rows, err := tx.Query(`SELECT `+deskRouteColumns+` FROM desk_routes WHERE console_id = ? AND dst_kind = 'mix'`, console.ID)
	if err != nil {
		return fmt.Errorf("apply route batch: %w", err)
	}
	current := make([]domain.DeskRoute, 0)
	for rows.Next() {
		route, err := scanDeskRoute(rows)
		if err != nil {
			rows.Close()
			return fmt.Errorf("apply route batch: %w", err)
		}
		current = append(current, route)
	}
	rows.Close()
	if !SameRoutes(current, batch.Seen) {
		return ErrPatchChanged
	}

	gone := slices.Clone(batch.Remove)
	for _, route := range batch.Set {
		gone = append(gone, route.ID)
	}
	for _, id := range gone {
		if _, err := tx.Exec(`DELETE FROM desk_routes WHERE id = ? AND console_id = ?`, id, console.ID); err != nil {
			return fmt.Errorf("apply route batch: %w", err)
		}
	}
	insert := func(route domain.DeskRoute, id sql.NullInt64) error {
		_, err := tx.Exec(`INSERT INTO desk_routes (id, event_id, console_id, src_kind, src_id, src_port, dst_kind, dst_id, dst_port, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id, console.EventID, console.ID, route.SrcKind, route.SrcID, route.SrcPort, route.DstKind, route.DstID, route.DstPort, route.Mode)
		if err != nil {
			return fmt.Errorf("apply route batch: %w", err)
		}
		return nil
	}
	for _, route := range batch.Set {
		if err := insert(route, sql.NullInt64{Int64: route.ID, Valid: true}); err != nil {
			return err
		}
	}
	for _, route := range batch.Add {
		if err := insert(route, sql.NullInt64{}); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("apply route batch: %w", err)
	}
	return nil
}
