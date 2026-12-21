package db

import (
	"slices"
	"testing"
)

// The catalog export follows foreign keys from inventories. A table added later
// that references a catalog row but holds someone else's data would be swept
// into the catalog owner's export, so a change to this set has to be looked at
// (Slice 61 review). Event tables are excluded by construction.
func TestInventoryExportTables(t *testing.T) {
	ex, err := NewExporter(openTestDB(t))
	if err != nil {
		t.Fatal(err)
	}
	got := slices.Clone(ex.InventoryTables())
	slices.Sort(got)
	want := []string{"fixture_modes", "inventory_categories", "inventory_items", "inventory_rent_factors"}
	if !slices.Equal(got, want) {
		t.Fatalf("inventory export tables = %v, want %v: check the new table is the catalog owner's before updating this", got, want)
	}
	for _, table := range ex.EventTables() {
		if slices.Contains(got, table) {
			t.Errorf("%s is in both closures", table)
		}
	}
}
