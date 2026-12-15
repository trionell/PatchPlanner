package db

import (
	"database/sql"
	"errors"
	"fmt"

	"github.com/trionell/patchplanner/internal/domain"
)

// rentalSummaryQuery derives the full rental order for one event. Every
// planning surface that can reference a catalog item contributes one arm of
// the CTE; manual event_rentals lines are both merged into the totals and
// re-joined so their share stays editable. Takes the event id 13 times.
//
// The console arm (Slice 23) closes the last hole in the roadmap's standing
// invariant: before event_consoles existed, the most expensive item in the
// truck could only reach this order as a hand-typed manual line. It counts
// either an inventory or an owned item via COALESCE, following the
// input_devices arm rather than the stageboxes one — a decision taken with
// the user on 2026-07-26 (research.md R6): the order doubles as the day's
// packing list, so a desk you own still has to appear on it. A console with
// neither item picked contributes nothing, which is the state every event
// backfilled by migration 042 is in, so the aggregation is unchanged for
// every existing plan.
//
// Stage plot truss pieces (Slice 13) count under the lighting column via
// the event-scoped stage_plot_trusses join — never through plot
// placements, so a truss shown on three plots still counts once
// (research.md R4/R10). Legacy pieces carried over from the old truss
// sections have NULL inventory_item_id and structurally contribute
// nothing until re-picked from the catalog.
//
// Neither signal graph uses a width-based CASE WHEN doubling formula
// (Slice 11 research.md R4, extended to the input side by Slice 12): a
// stereo pair's two physical sides are two real, separate rows from the
// start — two input_sources rows (research.md R4's InputChannel split),
// two output_devices rows, or two independent cable rows — so every
// device/source and every cable simply counts 1 per row it appears in. A
// declared device (input_devices/output_devices) contributes a flat 1 per
// row regardless of how many cables reference it (the "amplifier/DI-box
// never doubles" rule, unchanged from Slice 10). A cable's cable_item_id
// is always NULL for the console-side hop into a stage_multi/stagebox on
// either graph (output: FR-013, to_kind stage_multi/stagebox; input:
// research.md R5, from_kind stage_multi/stagebox landing on to_kind
// channel) or for a deliberately-unset half of a stereo splitter pair
// (research.md R6) — both arms below structurally exclude those rows with
// no extra WHERE clause needed, since NULL never joins to inventory_items.
//
// A stereo cable or a Y cable (device-jacks) is one row per signal, every
// row carrying the item; it counts once, on the row whose pair_id is its
// own id.
const rentalSummaryQuery = `
	WITH combined AS (
		SELECT mic_item_id AS inventory_item_id, 1 AS quantity_audio, 0 AS quantity_lighting
		FROM input_sources
		WHERE event_id = ? AND mic_item_id IS NOT NULL
		UNION ALL
		SELECT stand_item_id, 1, 0
		FROM input_sources
		WHERE event_id = ? AND stand_item_id IS NOT NULL
		UNION ALL
		SELECT COALESCE(inventory_item_id, owned_item_id), 1, 0
		FROM input_devices
		WHERE event_id = ? AND (inventory_item_id IS NOT NULL OR owned_item_id IS NOT NULL)
		UNION ALL
		SELECT cable_item_id, 1, 0
		FROM input_cables
		WHERE event_id = ? AND cable_item_id IS NOT NULL AND (pair_id IS NULL OR pair_id = id)
		UNION ALL
		SELECT inventory_item_id, 1, 0
		FROM stageboxes
		WHERE event_id = ? AND inventory_item_id IS NOT NULL
		UNION ALL
		SELECT inventory_item_id, 1, 0
		FROM stage_multis
		WHERE event_id = ? AND inventory_item_id IS NOT NULL
		UNION ALL
		SELECT COALESCE(inventory_item_id, owned_item_id), 1, 0
		FROM event_consoles
		WHERE event_id = ? AND (inventory_item_id IS NOT NULL OR owned_item_id IS NOT NULL)
		UNION ALL
		SELECT inventory_item_id, 1, 0
		FROM output_devices
		WHERE event_id = ? AND inventory_item_id IS NOT NULL
		UNION ALL
		SELECT cable_item_id, 1, 0
		FROM output_cables
		WHERE event_id = ? AND cable_item_id IS NOT NULL AND (pair_id IS NULL OR pair_id = id)
		UNION ALL
		SELECT lf.inventory_item_id, 0, 1
		FROM lighting_fixtures lf
		JOIN lighting_rigs lr ON lr.id = lf.rig_id
		WHERE lr.event_id = ? AND lf.inventory_item_id IS NOT NULL
		UNION ALL
		SELECT p.inventory_item_id, 0, 1
		FROM stage_plot_truss_pieces p
		JOIN stage_plot_trusses t ON t.id = p.truss_id
		WHERE t.event_id = ? AND p.inventory_item_id IS NOT NULL
		UNION ALL
		SELECT inventory_item_id, quantity_audio, quantity_lighting
		FROM event_rentals
		WHERE event_id = ?
	)
	SELECT i.id, i.name, COALESCE(i.description, ''),
		COALESCE(SUM(c.quantity_audio), 0), COALESCE(SUM(c.quantity_lighting), 0),
		COALESCE(er.quantity_audio, 0), COALESCE(er.quantity_lighting, 0), COALESCE(er.notes, ''),
		COALESCE(i.price_ex_vat, 0), COALESCE(i.quantity_available, 0), i.discontinued,
		COALESCE(i.category_id, 0), COALESCE(cat.name, ''), COALESCE(cat.category_type, '')
	FROM combined c
	JOIN inventory_items i ON i.id = c.inventory_item_id
	LEFT JOIN inventory_categories cat ON cat.id = i.category_id
	LEFT JOIN event_rentals er ON er.event_id = ? AND er.inventory_item_id = i.id
	GROUP BY i.id, i.name, i.description, er.quantity_audio, er.quantity_lighting, er.notes, i.price_ex_vat, i.quantity_available, i.discontinued, i.category_id, cat.name, cat.category_type
	ORDER BY i.name ASC, i.id ASC`

// GetRentalSummary derives the order and prices it.
//
// The pricing block is filled HERE, and that is the slice's one structural
// decision (Slice 31, research.md R4). This function has exactly four callers —
// the JSON the tab reads, the PDF, the generic spreadsheet and the LL price list
// — and they are the whole set of places an order is ever rendered. Computing
// the price in the API layer instead would leave three exports free to disagree
// with the screen, or to ship without a price at all; here, none of them can
// reach the lines without it.
//
// The arithmetic itself is domain.ComputePricing. This function composes; it
// does not decide.
func GetRentalSummary(db *sql.DB, eventID int64) (domain.RentalSummary, error) {
	rows, err := db.Query(rentalSummaryQuery,
		eventID, eventID, eventID, eventID, eventID, eventID, eventID, eventID, eventID, eventID, eventID, eventID, eventID)
	if err != nil {
		return domain.RentalSummary{}, fmt.Errorf("get rental summary: %w", err)
	}
	defer rows.Close()

	summary := domain.RentalSummary{Items: make([]domain.EventRental, 0)}
	for rows.Next() {
		var item domain.EventRental
		var discontinued int
		if err := rows.Scan(&item.InventoryItemID, &item.InventoryItemName, &item.Description,
			&item.QuantityAudio, &item.QuantityLighting,
			&item.ManualQuantityAudio, &item.ManualQuantityLighting, &item.ManualNotes,
			&item.PriceExVAT, &item.QuantityAvailable, &discontinued,
			&item.CategoryID, &item.CategoryName, &item.CategoryType); err != nil {
			return domain.RentalSummary{}, fmt.Errorf("scan rental summary row: %w", err)
		}
		item.TotalQuantity = item.QuantityAudio + item.QuantityLighting
		item.SubtotalExVAT = float64(item.TotalQuantity) * item.PriceExVAT
		item.IsOverStock = item.TotalQuantity > item.QuantityAvailable
		item.IsDiscontinued = discontinued == 1
		if item.IsOverStock || item.IsDiscontinued {
			summary.HasOverStock = true
		}
		summary.TotalItems++
		summary.TotalQuantity += item.TotalQuantity
		summary.SubtotalExVAT += item.SubtotalExVAT
		summary.Items = append(summary.Items, item)
	}
	if err := rows.Err(); err != nil {
		return domain.RentalSummary{}, err
	}

	pricing, err := priceOrder(db, eventID, summary.SubtotalExVAT)
	if err != nil {
		return domain.RentalSummary{}, err
	}
	summary.Pricing = pricing
	return summary, nil
}

// priceOrder turns the day-rate subtotal into a hire price, from the event's own
// departures and its catalog's terms.
//
// Two queries. A missing event or catalog is not an error worth failing an order
// over — the summary above is already complete and correct — so this falls back
// to pricing at x1.00 and 0%, which is exactly what every order meant before
// Slice 31.
func priceOrder(db *sql.DB, eventID int64, subtotal float64) (domain.RentalPricing, error) {
	unpriced := domain.InventoryPricing{ChargedDays: domain.ChargedDaysOnsite}

	event, err := GetEvent(db, eventID)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.ComputePricing(subtotal, domain.Event{}, unpriced), nil
	}
	if err != nil {
		return domain.RentalPricing{}, fmt.Errorf("load event for pricing: %w", err)
	}

	inventory, err := GetInventoryPricing(db, event.InventoryID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return domain.ComputePricing(subtotal, event, unpriced), nil
		}
		return domain.RentalPricing{}, fmt.Errorf("load catalog pricing: %w", err)
	}
	return domain.ComputePricing(subtotal, event, inventory), nil
}

// GetRentalLine returns the summary line for one catalog item, or a zeroed
// line describing the item if the event no longer references it (e.g. right
// after its manual line was removed). Returns sql.ErrNoRows (wrapped) if the
// item does not exist.
func GetRentalLine(db *sql.DB, eventID, itemID int64) (domain.EventRental, error) {
	summary, err := GetRentalSummary(db, eventID)
	if err != nil {
		return domain.EventRental{}, err
	}
	for _, line := range summary.Items {
		if line.InventoryItemID == itemID {
			return line, nil
		}
	}
	item, err := GetInventoryItem(db, itemID)
	if err != nil {
		return domain.EventRental{}, err
	}
	return domain.EventRental{
		InventoryItemID:   item.ID,
		InventoryItemName: item.Name,
		Description:       item.Description,
		PriceExVAT:        item.PriceExVAT,
		QuantityAvailable: item.QuantityAvailable,
		IsDiscontinued:    item.Discontinued,
	}, nil
}

// UpsertManualRental sets the manual rental line for an item on an event.
// Setting both quantities to zero removes the line (idempotent with delete).
func UpsertManualRental(db *sql.DB, eventID, itemID int64, req domain.ManualRentalRequest) error {
	if req.QuantityAudio == 0 && req.QuantityLighting == 0 {
		return DeleteManualRental(db, eventID, itemID)
	}
	_, err := db.Exec(`INSERT INTO event_rentals (event_id, inventory_item_id, quantity_audio, quantity_lighting, notes)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(event_id, inventory_item_id) DO UPDATE SET
			quantity_audio = excluded.quantity_audio,
			quantity_lighting = excluded.quantity_lighting,
			notes = excluded.notes`,
		eventID, itemID, req.QuantityAudio, req.QuantityLighting, nullString(req.Notes))
	if err != nil {
		return fmt.Errorf("upsert manual rental: %w", err)
	}
	return nil
}

func DeleteManualRental(db *sql.DB, eventID, itemID int64) error {
	_, err := db.Exec(`DELETE FROM event_rentals WHERE event_id = ? AND inventory_item_id = ?`, eventID, itemID)
	if err != nil {
		return fmt.Errorf("delete manual rental: %w", err)
	}
	return nil
}
