package db

import (
	"database/sql"
	"fmt"
	"sort"
	"strings"

	"github.com/trionell/patchplanner/internal/domain"
)

// The export copies every row an owned event or inventory holds without a
// list of tables: it follows the schema's foreign keys from the root, so a
// table added later with a reference is exported unchanged (Slice 61).

type foreignKey struct {
	column, parent, parentColumn string
}

// exportSchema maps each table to the references it holds.
type exportSchema map[string][]foreignKey

func readExportSchema(database *sql.DB) (exportSchema, error) {
	rows, err := database.Query(`
		SELECT m.name, p."from", p."table", COALESCE(p."to", '')
		FROM sqlite_master m, pragma_foreign_key_list(m.name) p
		WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'`)
	if err != nil {
		return nil, fmt.Errorf("read foreign keys: %w", err)
	}
	defer rows.Close()
	schema := exportSchema{}
	for rows.Next() {
		var table string
		var fk foreignKey
		if err := rows.Scan(&table, &fk.column, &fk.parent, &fk.parentColumn); err != nil {
			return nil, fmt.Errorf("scan foreign key: %w", err)
		}
		if fk.parentColumn == "" {
			fk.parentColumn = "id"
		}
		// A self reference (a power chain) adds no rows the table's other
		// references have not already found.
		if fk.parent == table {
			continue
		}
		schema[table] = append(schema[table], fk)
	}
	return schema, rows.Err()
}

// closure returns the tables reachable from root by following references
// into tables already reached, root excluded and exclude skipped, in an
// order where every table comes after the in-closure tables it references.
func (s exportSchema) closure(root string, exclude map[string]bool) []string {
	in := map[string]bool{root: true}
	for changed := true; changed; {
		changed = false
		for table, fks := range s {
			if in[table] || exclude[table] {
				continue
			}
			for _, fk := range fks {
				if in[fk.parent] {
					in[table] = true
					changed = true
					break
				}
			}
		}
	}
	delete(in, root)

	var order []string
	done := map[string]bool{root: true}
	for len(order) < len(in) {
		var ready []string
		for table := range in {
			if done[table] {
				continue
			}
			ok := true
			for _, fk := range s[table] {
				if in[fk.parent] && !done[fk.parent] {
					ok = false
					break
				}
			}
			if ok {
				ready = append(ready, table)
			}
		}
		if len(ready) == 0 {
			// A reference cycle the schema does not have today; export the
			// rest in name order rather than loop.
			for table := range in {
				if !done[table] {
					ready = append(ready, table)
				}
			}
		}
		sort.Strings(ready)
		for _, table := range ready {
			done[table] = true
			order = append(order, table)
		}
	}
	return order
}

// selector builds, for each closure table, the WHERE clause that finds its
// rows: any in-closure reference pointing at a row already found, written as
// nested subqueries down to the root's one bound id.
type selector struct {
	schema exportSchema
	root   string
	in     map[string]bool
	memo   map[string]string
}

func newSelector(schema exportSchema, root string, tables []string) *selector {
	in := map[string]bool{root: true}
	for _, t := range tables {
		in[t] = true
	}
	return &selector{schema: schema, root: root, in: in, memo: map[string]string{}}
}

// where returns the condition and how many times the root id is bound in it.
func (s *selector) where(table string) string {
	if table == s.root {
		return "id = ?"
	}
	if w, ok := s.memo[table]; ok {
		return w
	}
	var parts []string
	for _, fk := range s.schema[table] {
		if !s.in[fk.parent] {
			continue
		}
		parts = append(parts, fmt.Sprintf(`%q IN (SELECT %q FROM %q WHERE %s)`, fk.column, fk.parentColumn, fk.parent, s.where(fk.parent)))
	}
	w := "(" + strings.Join(parts, " OR ") + ")"
	s.memo[table] = w
	return w
}

// Row is one exported row: column name to value.
type Row map[string]any

func queryRows(database *sql.DB, query string, args ...any) ([]Row, error) {
	rows, err := database.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	columns, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	out := make([]Row, 0)
	for rows.Next() {
		values := make([]any, len(columns))
		ptrs := make([]any, len(columns))
		for i := range values {
			ptrs[i] = &values[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		row := make(Row, len(columns))
		for i, c := range columns {
			if b, ok := values[i].([]byte); ok {
				row[c] = string(b)
			} else {
				row[c] = values[i]
			}
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// Exporter holds the two closures, computed once per export.
type Exporter struct {
	db              *sql.DB
	schema          exportSchema
	eventTables     []string
	inventoryTables []string
}

func NewExporter(database *sql.DB) (*Exporter, error) {
	schema, err := readExportSchema(database)
	if err != nil {
		return nil, err
	}
	eventTables := schema.closure("events", nil)
	// A row that references a catalog item but belongs to an event (a rental
	// line, a device) is the event's, and goes out only with an owned event.
	exclude := map[string]bool{"events": true}
	for _, t := range eventTables {
		exclude[t] = true
	}
	return &Exporter{
		db:              database,
		schema:          schema,
		eventTables:     eventTables,
		inventoryTables: schema.closure("inventories", exclude),
	}, nil
}

// EventTables and InventoryTables are the closures, for tests.
func (e *Exporter) EventTables() []string     { return e.eventTables }
func (e *Exporter) InventoryTables() []string { return e.inventoryTables }

func (e *Exporter) tablesFrom(root string, tables []string, id int64) (map[string][]Row, error) {
	sel := newSelector(e.schema, root, tables)
	out := make(map[string][]Row, len(tables))
	for _, table := range tables {
		where := sel.where(table)
		args := make([]any, strings.Count(where, "?"))
		for i := range args {
			args[i] = id
		}
		rows, err := queryRows(e.db, fmt.Sprintf(`SELECT * FROM %q WHERE %s ORDER BY 1`, table, where), args...)
		if err != nil {
			return nil, fmt.Errorf("export %s: %w", table, err)
		}
		out[table] = rows
	}
	return out, nil
}

// EventExport is one owned event in full.
type EventExport struct {
	Event   Row                   `json:"event"`
	Members []domain.SharedMember `json:"members"`
	Tables  map[string][]Row      `json:"tables"`
}

// InventoryExport is one owned inventory in full.
type InventoryExport struct {
	Inventory Row              `json:"inventory"`
	Tables    map[string][]Row `json:"tables"`
}

// OwnedItem is the id and name of something an account owns, for the file names.
type OwnedItem struct {
	ID   int64
	Name string
}

func (e *Exporter) owned(table string, userID int64) ([]OwnedItem, error) {
	rows, err := e.db.Query(fmt.Sprintf(`SELECT id, name FROM %q WHERE owner_user_id = ? ORDER BY id`, table), userID)
	if err != nil {
		return nil, fmt.Errorf("list owned %s: %w", table, err)
	}
	defer rows.Close()
	out := make([]OwnedItem, 0)
	for rows.Next() {
		var o OwnedItem
		if err := rows.Scan(&o.ID, &o.Name); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func (e *Exporter) OwnedEvents(userID int64) ([]OwnedItem, error) { return e.owned("events", userID) }
func (e *Exporter) OwnedInventories(userID int64) ([]OwnedItem, error) {
	return e.owned("inventories", userID)
}

func (e *Exporter) Event(id int64) (EventExport, error) {
	var out EventExport
	rows, err := queryRows(e.db, `SELECT * FROM events WHERE id = ?`, id)
	if err != nil || len(rows) == 0 {
		return out, fmt.Errorf("export event %d: %w", id, err)
	}
	out.Event = rows[0]
	out.Members = []domain.SharedMember{}
	memberRows, err := e.db.Query(`SELECT u.name, u.email, m.role FROM event_memberships m JOIN users u ON u.id = m.user_id
		WHERE m.event_id = ? ORDER BY m.id`, id)
	if err != nil {
		return out, fmt.Errorf("export members: %w", err)
	}
	defer memberRows.Close()
	for memberRows.Next() {
		var m domain.SharedMember
		if err := memberRows.Scan(&m.Name, &m.Email, &m.Role); err != nil {
			return out, err
		}
		out.Members = append(out.Members, m)
	}
	if err := memberRows.Err(); err != nil {
		return out, err
	}
	out.Tables, err = e.tablesFrom("events", e.eventTables, id)
	return out, err
}

func (e *Exporter) Inventory(id int64) (InventoryExport, error) {
	var out InventoryExport
	rows, err := queryRows(e.db, `SELECT * FROM inventories WHERE id = ?`, id)
	if err != nil || len(rows) == 0 {
		return out, fmt.Errorf("export inventory %d: %w", id, err)
	}
	out.Inventory = rows[0]
	out.Tables, err = e.tablesFrom("inventories", e.inventoryTables, id)
	return out, err
}

// AccountExport is account.json.
type AccountExport struct {
	Profile     Row                 `json:"profile"`
	Acceptances []domain.Acceptance `json:"acceptances"`
	Memberships []MembershipExport  `json:"memberships"`
	Vocabulary  []Row               `json:"vocabulary"`
}

// MembershipExport names someone else's event and nothing in it.
type MembershipExport struct {
	Event      string `json:"event"`
	StartDate  string `json:"startDate"`
	OwnerName  string `json:"ownerName"`
	OwnerEmail string `json:"ownerEmail"`
	Role       string `json:"role"`
}

func (e *Exporter) Account(userID int64) (AccountExport, error) {
	var out AccountExport
	rows, err := queryRows(e.db, `SELECT id, email, name, picture_url, created_at, last_login_at,
		default_charged_days, default_vat_percent, is_admin, status FROM users WHERE id = ?`, userID)
	if err != nil || len(rows) == 0 {
		return out, fmt.Errorf("export profile: %w", err)
	}
	out.Profile = rows[0]
	if out.Acceptances, err = ListAcceptances(e.db, userID); err != nil {
		return out, err
	}
	out.Memberships = []MembershipExport{}
	mrows, err := e.db.Query(`
		SELECT ev.name, COALESCE(ev.start_date, ''), COALESCE(o.name, ''), COALESCE(o.email, ''), m.role
		FROM event_memberships m
		JOIN events ev ON ev.id = m.event_id
		LEFT JOIN users o ON o.id = ev.owner_user_id
		WHERE m.user_id = ? ORDER BY ev.start_date, ev.id`, userID)
	if err != nil {
		return out, fmt.Errorf("export memberships: %w", err)
	}
	defer mrows.Close()
	for mrows.Next() {
		var m MembershipExport
		if err := mrows.Scan(&m.Event, &m.StartDate, &m.OwnerName, &m.OwnerEmail, &m.Role); err != nil {
			return out, err
		}
		out.Memberships = append(out.Memberships, m)
	}
	if err := mrows.Err(); err != nil {
		return out, err
	}
	out.Vocabulary, err = queryRows(e.db, `SELECT vocabulary, value, label FROM reference_templates
		WHERE owner_user_id = ? ORDER BY vocabulary, value`, userID)
	return out, err
}

// SignIns is sign-ins.json: the account's own sign-in records. Admin actions
// on the account are the operator's records and are not included.
func (e *Exporter) SignIns(userID int64) ([]Row, error) {
	return queryRows(e.db, `SELECT at, kind, ip FROM audit_log
		WHERE actor_user_id = ? AND kind IN (?, ?) ORDER BY at, id`, userID, domain.AuditSignedIn, domain.AuditSignedUp)
}
