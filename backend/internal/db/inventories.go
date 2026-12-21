package db

import (
	"database/sql"
	"fmt"

	"github.com/trionell/patchplanner/internal/domain"
)

const inventoryColumns = `id, COALESCE(owner_user_id, 0), name, COALESCE(source_filename, ''), COALESCE(source_format, ''), created_at`

// CreateInventory makes an empty catalog owned by ownerUserID, carrying a copy
// of that user's pricing defaults (Slice 31).
//
// Creation is when the defaults are read, and the only time. Not at import: the
// two columns are NOT NULL, so an import has no "unset" state to detect, and one
// that re-applied the defaults would silently undo the edit the catalog's own
// Pricing drawer exists to allow. What an import applies is what the file itself
// states. The copy is Slice 17's rule again — changing your defaults afterwards
// reaches nothing that already exists.
func CreateInventory(database *sql.DB, ownerUserID int64, name string) (domain.Inventory, error) {
	defaults, err := GetPricingDefaults(database, ownerUserID)
	if err != nil {
		return domain.Inventory{}, err
	}
	result, err := database.Exec(`INSERT INTO inventories (owner_user_id, name, charged_days, vat_percent) VALUES (?, ?, ?, ?)`,
		ownerUserID, name, defaults.ChargedDays, defaults.VATPercent)
	if err != nil {
		return domain.Inventory{}, fmt.Errorf("create inventory: %w", err)
	}
	id, err := result.LastInsertId()
	if err != nil {
		return domain.Inventory{}, fmt.Errorf("inventory last insert id: %w", err)
	}
	return GetInventory(database, id)
}

// ListInventoriesForOwner returns the user's catalogs with the three counts
// the list view is made of (Slice 32): items, categories, and the events
// bound to each catalog.
//
// The counts are correlated sub-selects rather than joins because a join
// fans out and then has to be undone with COUNT(DISTINCT …) three times
// over. They are computed here rather than in the browser for the reason
// Slice 29 settled: the browser derives what it can already see, and the
// database counts what only it can — an event's binding lives in a table
// this user's catalog page never loads. The alternative was what the page
// used to do: fetch all 308 items of every imported catalog to call
// .length on them.
//
// The event count's predicate is DeleteInventory's, so what the column
// shows and what the refusal says cannot disagree.
func ListInventoriesForOwner(database *sql.DB, ownerUserID int64) ([]domain.Inventory, error) {
	rows, err := database.Query(`
		SELECT `+inventoryColumns+`,
			(SELECT COUNT(*) FROM inventory_items WHERE inventory_id = inventories.id),
			(SELECT COUNT(*) FROM inventory_categories WHERE inventory_id = inventories.id),
			(SELECT COUNT(*) FROM events WHERE inventory_id = inventories.id)
		FROM inventories WHERE owner_user_id = ? ORDER BY name ASC`, ownerUserID)
	if err != nil {
		return nil, fmt.Errorf("list inventories: %w", err)
	}
	defer rows.Close()

	inventories := make([]domain.Inventory, 0)
	for rows.Next() {
		// Not scanInventory: this is the one query that carries counts, and
		// the single-inventory readers must keep returning them unset.
		var inventory domain.Inventory
		if err := rows.Scan(
			&inventory.ID, &inventory.OwnerUserID, &inventory.Name,
			&inventory.SourceFilename, &inventory.SourceFormat, &inventory.CreatedAt,
			&inventory.ItemCount, &inventory.CategoryCount, &inventory.EventCount,
		); err != nil {
			return nil, fmt.Errorf("scan inventory: %w", err)
		}
		inventories = append(inventories, inventory)
	}
	return inventories, rows.Err()
}

// ListEventsForInventory returns every event bound to a catalog, oldest
// first, for the manage drawer's "Used on" section (Slice 32).
//
// It carries no membership predicate, unlike ListEventsForUser, and that
// is deliberate: it must return exactly the set ListInventoriesForOwner
// counted, or a section headed 9 renders eight rows. The route is already
// owner-only, and an event can only bind to a catalog its own creator
// owns, so the two sets are the same events by construction rather than
// by coincidence.
func ListEventsForInventory(database *sql.DB, inventoryID int64) ([]domain.Event, error) {
	rows, err := database.Query(`
		SELECT id, name, COALESCE(load_in_date, ''), COALESCE(start_date, ''), COALESCE(end_date, ''),
			COALESCE(load_out_date, ''), COALESCE(venue, ''), COALESCE(notes, ''),
			COALESCE(created_at, ''), COALESCE(updated_at, ''), COALESCE(inventory_id, 0)
		FROM events WHERE inventory_id = ?
		ORDER BY COALESCE(start_date, '') ASC, name ASC`, inventoryID)
	if err != nil {
		return nil, fmt.Errorf("list events for inventory: %w", err)
	}
	defer rows.Close()

	events := make([]domain.Event, 0)
	for rows.Next() {
		var event domain.Event
		if err := rows.Scan(&event.ID, &event.Name, &event.LoadInDate, &event.StartDate, &event.EndDate,
			&event.LoadOutDate, &event.Venue, &event.Notes, &event.CreatedAt, &event.UpdatedAt, &event.InventoryID); err != nil {
			return nil, fmt.Errorf("scan event: %w", err)
		}
		events = append(events, event)
	}
	return events, rows.Err()
}

func GetInventory(database *sql.DB, id int64) (domain.Inventory, error) {
	row := database.QueryRow(`SELECT `+inventoryColumns+` FROM inventories WHERE id = ?`, id)
	return scanInventory(row)
}

// GetInventorySourceXLSX returns the stored price-list template's raw
// bytes for rental export (research.md R2) — nil (no error) if the
// inventory exists but has never had a file imported/duplicated into it.
func GetInventorySourceXLSX(database *sql.DB, id int64) ([]byte, error) {
	var data []byte
	if err := database.QueryRow(`SELECT source_xlsx FROM inventories WHERE id = ?`, id).Scan(&data); err != nil {
		return nil, fmt.Errorf("get inventory source xlsx: %w", err)
	}
	return data, nil
}

// SetInventorySource records what an import left behind: the file's raw
// bytes (LL price lists only, so a later rental export has something to
// write quantities into — research.md R2), its filename for display, and
// which format it was (Slice 22, research.md R1).
//
// Pass data = nil for formats with nothing to write back into; that also
// clears any blob a previous LL import left, so an inventory re-imported
// as generic doesn't keep a stale template it can no longer export to.
func SetInventorySource(database *sql.DB, id int64, data []byte, filename, format string) error {
	if _, err := database.Exec(`UPDATE inventories SET source_xlsx = ?, source_filename = ?, source_format = ? WHERE id = ?`,
		data, nullString(filename), nullString(format), id); err != nil {
		return fmt.Errorf("set inventory source: %w", err)
	}
	return nil
}

func RenameInventory(database *sql.DB, id int64, name string) (domain.Inventory, error) {
	if _, err := database.Exec(`UPDATE inventories SET name = ? WHERE id = ?`, name, id); err != nil {
		return domain.Inventory{}, fmt.Errorf("rename inventory: %w", err)
	}
	return GetInventory(database, id)
}

// DeleteInventory refuses (ErrInUse) while any event still references it —
// FR-010.
func DeleteInventory(database *sql.DB, id int64) error {
	var count int
	if err := database.QueryRow(`SELECT COUNT(*) FROM events WHERE inventory_id = ?`, id).Scan(&count); err != nil {
		return fmt.Errorf("count events using inventory: %w", err)
	}
	if count > 0 {
		return InventoryInUseError{Count: count}
	}

	tx, err := database.Begin()
	if err != nil {
		return fmt.Errorf("begin delete inventory: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	// Items and categories reference their inventory with no ON DELETE action,
	// so they go first; fixture modes and rent factors cascade.
	for _, step := range []struct{ what, query string }{
		{"delete inventory items", `DELETE FROM inventory_items WHERE inventory_id = ?`},
		{"delete inventory categories", `DELETE FROM inventory_categories WHERE inventory_id = ?`},
		{"delete inventory", `DELETE FROM inventories WHERE id = ?`},
	} {
		if _, err := tx.Exec(step.query, id); err != nil {
			return fmt.Errorf("%s: %w", step.what, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit delete inventory: %w", err)
	}
	return nil
}

// InventoryInUseError reports how many events still use an inventory,
// blocking its deletion. errors.Is(err, ErrInUse) matches it, mirroring
// reference.go's InUseError/ErrInUse pattern.
type InventoryInUseError struct {
	Count int
}

func (e InventoryInUseError) Error() string {
	return fmt.Sprintf("inventory is in use by %d event(s)", e.Count)
}

func (e InventoryInUseError) Is(target error) bool { return target == ErrInUse }

// ClaimInventoriesForOwnedEvents adopts any ownerless inventory that an event
// owned by userID is bound to, and nothing else. Called on every login, after
// ClaimOwnerlessEvents — so the events are claimed first and the catalog they
// draw from follows them.
//
// **A login never provisions an inventory.** A new user owns no catalog until
// they create or import one, or reach one through an event shared with them
// (2026-07-30 decision, superseding Slice 16's starter inventory and the
// first-login adoption of the legacy catalog). This function is not that: it is
// the legacy repair, and the only claim narrow enough to survive the rule —
// a user whose own events already read a catalog is not being handed anything,
// they are being let back into what ROADMAP.md D1 locked them out of.
//
// D1 itself was the guard: the claim used to sit behind "does this user own an
// inventory?", which is a different question from "is there an ownerless
// inventory to adopt?". They come apart the moment a user owns one of their
// own, and the legacy row then stays ownerless forever — all eighteen
// owner-scoped routes 404ing for a catalog its events could still reach. There
// is no such guard now: the WHERE clause is the whole test, and it is
// idempotent because a claimed row is no longer ownerless.
//
// Migration 048 applies this same rule — the catalog follows its events — to
// databases that already hold an orphan, and 049 removes an ownerless
// inventory that has nothing in it and nothing bound to it.
func ClaimInventoriesForOwnedEvents(database *sql.DB, userID int64) (int64, error) {
	result, err := database.Exec(`
		UPDATE inventories SET owner_user_id = ?
		WHERE owner_user_id IS NULL
		  AND EXISTS (SELECT 1 FROM events e WHERE e.inventory_id = inventories.id AND e.owner_user_id = ?)`,
		userID, userID)
	if err != nil {
		return 0, fmt.Errorf("claim inventories for owned events: %w", err)
	}
	claimed, _ := result.RowsAffected()
	return claimed, nil
}

// DuplicateInventory deep-copies sourceInventoryID's categories, items,
// and each item's fixture_modes into a brand-new inventory owned by
// ownerUserID — including the source's pricing terms and rate card, and its
// stored template file, so the copy can export correctly without an immediate
// re-upload (research.md R7).
// The original and the copy are fully independent from this point on: no
// stored link between them, editing either never affects the other.
func DuplicateInventory(database *sql.DB, sourceInventoryID, ownerUserID int64) (domain.Inventory, error) {
	source, err := GetInventory(database, sourceInventoryID)
	if err != nil {
		return domain.Inventory{}, fmt.Errorf("get source inventory: %w", err)
	}
	tx, err := database.Begin()
	if err != nil {
		return domain.Inventory{}, fmt.Errorf("begin duplicate inventory: %w", err)
	}
	defer tx.Rollback()

	newInventoryID, _, err := copyInventory(tx, source, ownerUserID, source.Name+" (copy)")
	if err != nil {
		return domain.Inventory{}, err
	}
	if err := tx.Commit(); err != nil {
		return domain.Inventory{}, fmt.Errorf("commit duplicate inventory: %w", err)
	}
	return GetInventory(database, newInventoryID)
}

// copyInventory copies source's categories, items, fixture modes, pricing
// terms and rate card, and its stored template file, into a new inventory named
// name and owned by ownerUserID, inside tx. It returns the new id and each
// source item id's copy.
func copyInventory(tx *sql.Tx, source domain.Inventory, ownerUserID int64, name string) (int64, map[int64]int64, error) {
	sourceInventoryID := source.ID
	var sourceXLSX []byte
	if err := tx.QueryRow(`SELECT source_xlsx FROM inventories WHERE id = ?`, sourceInventoryID).Scan(&sourceXLSX); err != nil {
		return 0, nil, fmt.Errorf("get source inventory template: %w", err)
	}

	// source_format comes along so the copy offers exactly the same exports
	// as the original (FR-021) — a duplicated LL catalog stays exportable to
	// LL, a duplicated generic one stays not.
	result, err := tx.Exec(`INSERT INTO inventories (owner_user_id, name, source_xlsx, source_filename, source_format) VALUES (?, ?, ?, ?, ?)`,
		ownerUserID, name, sourceXLSX, nullString(source.SourceFilename), nullString(source.SourceFormat))
	if err != nil {
		return 0, nil, fmt.Errorf("create duplicate inventory: %w", err)
	}
	newInventoryID, err := result.LastInsertId()
	if err != nil {
		return 0, nil, fmt.Errorf("duplicate inventory last insert id: %w", err)
	}

	// Item prices alone do not price an order: the charged days, the VAT and the
	// rate card decide the total, so a copy without them prices differently.
	if _, err := tx.Exec(`UPDATE inventories SET (charged_days, vat_percent) = (SELECT charged_days, vat_percent FROM inventories WHERE id = ?) WHERE id = ?`, sourceInventoryID, newInventoryID); err != nil {
		return 0, nil, fmt.Errorf("copy pricing terms: %w", err)
	}
	if _, err := tx.Exec(`INSERT INTO inventory_rent_factors (inventory_id, days, factor) SELECT ?, days, factor FROM inventory_rent_factors WHERE inventory_id = ?`, newInventoryID, sourceInventoryID); err != nil {
		return 0, nil, fmt.Errorf("copy rent factors: %w", err)
	}

	categoryRows, err := tx.Query(`SELECT id, name, category_type, picker_role FROM inventory_categories WHERE inventory_id = ?`, sourceInventoryID)
	if err != nil {
		return 0, nil, fmt.Errorf("load source categories: %w", err)
	}
	type sourceCategory struct {
		id                 int64
		name, categoryType string
		pickerRole         sql.NullString
	}
	var categories []sourceCategory
	for categoryRows.Next() {
		var c sourceCategory
		if err := categoryRows.Scan(&c.id, &c.name, &c.categoryType, &c.pickerRole); err != nil {
			categoryRows.Close()
			return 0, nil, fmt.Errorf("scan source category: %w", err)
		}
		categories = append(categories, c)
	}
	categoryRows.Close()
	if err := categoryRows.Err(); err != nil {
		return 0, nil, fmt.Errorf("iterate source categories: %w", err)
	}

	categoryIDMap := make(map[int64]int64, len(categories))
	for _, c := range categories {
		result, err := tx.Exec(`INSERT INTO inventory_categories (inventory_id, name, category_type, picker_role) VALUES (?, ?, ?, ?)`,
			newInventoryID, c.name, c.categoryType, c.pickerRole)
		if err != nil {
			return 0, nil, fmt.Errorf("create duplicate category: %w", err)
		}
		newCategoryID, err := result.LastInsertId()
		if err != nil {
			return 0, nil, fmt.Errorf("duplicate category last insert id: %w", err)
		}
		categoryIDMap[c.id] = newCategoryID
	}

	itemRows, err := tx.Query(`SELECT id, category_id, name, COALESCE(description, ''), quantity_available, price_ex_vat, COALESCE(xlsx_row, 0), discontinued, is_manual FROM inventory_items WHERE inventory_id = ?`, sourceInventoryID)
	if err != nil {
		return 0, nil, fmt.Errorf("load source items: %w", err)
	}
	type sourceItem struct {
		id, categoryID    int64
		name, description string
		quantityAvailable int
		priceExVAT        float64
		xlsxRow           int
		discontinued      int
		isManual          int
	}
	var items []sourceItem
	for itemRows.Next() {
		var it sourceItem
		if err := itemRows.Scan(&it.id, &it.categoryID, &it.name, &it.description, &it.quantityAvailable, &it.priceExVAT, &it.xlsxRow, &it.discontinued, &it.isManual); err != nil {
			itemRows.Close()
			return 0, nil, fmt.Errorf("scan source item: %w", err)
		}
		items = append(items, it)
	}
	itemRows.Close()
	if err := itemRows.Err(); err != nil {
		return 0, nil, fmt.Errorf("iterate source items: %w", err)
	}

	itemIDMap := make(map[int64]int64, len(items))
	for _, it := range items {
		newCategoryID := categoryIDMap[it.categoryID]
		// is_manual comes along too, so hand-entered items in the copy stay
		// protected from the copy's own future imports (FR-021).
		result, err := tx.Exec(`INSERT INTO inventory_items (inventory_id, category_id, name, description, quantity_available, price_ex_vat, xlsx_row, discontinued, is_manual) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			newInventoryID, newCategoryID, it.name, nullString(it.description), it.quantityAvailable, it.priceExVAT, it.xlsxRow, it.discontinued, it.isManual)
		if err != nil {
			return 0, nil, fmt.Errorf("create duplicate item: %w", err)
		}
		newItemID, err := result.LastInsertId()
		if err != nil {
			return 0, nil, fmt.Errorf("duplicate item last insert id: %w", err)
		}
		itemIDMap[it.id] = newItemID

		modeRows, err := tx.Query(`SELECT name, channel_count FROM fixture_modes WHERE inventory_item_id = ?`, it.id)
		if err != nil {
			return 0, nil, fmt.Errorf("load source fixture modes: %w", err)
		}
		type sourceMode struct {
			name         string
			channelCount int
		}
		var modes []sourceMode
		for modeRows.Next() {
			var m sourceMode
			if err := modeRows.Scan(&m.name, &m.channelCount); err != nil {
				modeRows.Close()
				return 0, nil, fmt.Errorf("scan source fixture mode: %w", err)
			}
			modes = append(modes, m)
		}
		modeRows.Close()
		if err := modeRows.Err(); err != nil {
			return 0, nil, fmt.Errorf("iterate source fixture modes: %w", err)
		}
		for _, m := range modes {
			if _, err := tx.Exec(`INSERT INTO fixture_modes (inventory_item_id, name, channel_count) VALUES (?, ?, ?)`, newItemID, m.name, m.channelCount); err != nil {
				return 0, nil, fmt.Errorf("create duplicate fixture mode: %w", err)
			}
		}
	}

	return newInventoryID, itemIDMap, nil
}

// ItemBelongsToInventory reports whether itemID exists and belongs to
// inventoryID — the cross-inventory validation check (research.md R6)
// called from every handler that accepts a picked catalog item id.
func ItemBelongsToInventory(database *sql.DB, itemID, inventoryID int64) (bool, error) {
	var found int
	err := database.QueryRow(`SELECT 1 FROM inventory_items WHERE id = ? AND inventory_id = ?`, itemID, inventoryID).Scan(&found)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("check item belongs to inventory: %w", err)
	}
	return true, nil
}

func scanInventory(row scanner) (domain.Inventory, error) {
	var inventory domain.Inventory
	if err := row.Scan(&inventory.ID, &inventory.OwnerUserID, &inventory.Name, &inventory.SourceFilename, &inventory.SourceFormat, &inventory.CreatedAt); err != nil {
		return domain.Inventory{}, fmt.Errorf("scan inventory: %w", err)
	}
	return inventory, nil
}

// CountOwnedInventories counts the inventories userID owns.
func CountOwnedInventories(database *sql.DB, userID int64) (int, error) {
	var n int
	if err := database.QueryRow(`SELECT COUNT(*) FROM inventories WHERE owner_user_id = ?`, userID).Scan(&n); err != nil {
		return 0, fmt.Errorf("count owned inventories: %w", err)
	}
	return n, nil
}
