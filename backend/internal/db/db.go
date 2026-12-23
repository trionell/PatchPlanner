package db

import (
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"strings"

	"github.com/golang-migrate/migrate/v4"
	migratesqlite "github.com/golang-migrate/migrate/v4/database/sqlite"
	_ "github.com/golang-migrate/migrate/v4/source/file"
	_ "modernc.org/sqlite"
)

func Open(databasePath string, migrationsPath string, logger *slog.Logger) (*sql.DB, error) {
	// Foreign keys must be enabled via the DSN: database/sql pools
	// connections, and a plain `PRAGMA foreign_keys = ON` would only apply
	// to whichever single connection happened to execute it.
	dsn := databasePath
	if !strings.HasPrefix(dsn, "file:") {
		dsn = "file:" + dsn
	}
	if strings.Contains(dsn, "?") {
		dsn += "&"
	} else {
		dsn += "?"
	}
	dsn += "_pragma=foreign_keys(1)"
	// And a busy handler, for the same pooling reason. Without one SQLite
	// fails a locked read *immediately* rather than waiting, and database/sql
	// hands concurrent requests separate connections — so any write blocks
	// every reader that overlaps it, and the reader gets an error instead of
	// the row. The audio graphs make that collision constantly: moving a node
	// writes a position and invalidates a query, so the save and the refetch
	// race each other on every drag. Five seconds is far longer than any write
	// here takes; it is a ceiling, not a delay.
	dsn += "&_pragma=busy_timeout(5000)"
	// Every transaction takes the write lock when it begins. A deferred one that
	// reads first has to upgrade its read lock at the first write, and SQLite
	// fails that at once when another connection holds the write lock, without
	// asking the busy handler (D11, D15). So Begin is for writes only: a
	// transaction that just reads would queue behind every writer.
	dsn += "&_txlock=immediate"

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite database: %w", err)
	}

	if err := runMigrations(db, migrationsPath, logger); err != nil {
		return nil, err
	}

	return db, nil
}

// runMigrations applies schema migrations, sequencing the Slice 11
// output-graph conversion (research.md R5) precisely around the drop of
// output_chain_hops in migration 026. golang-migrate's Migrate(version)
// runs DOWN scripts if the target is behind the database's current
// version, so calling Migrate(25) against a database already past 25
// would run 026's down script and resurrect output_chain_hops — the
// version check below is load-bearing, not a style choice: it only ever
// calls Migrate(25) on a fresh database or one still behind 25, runs the
// one-time conversion immediately after landing on 25, and only then
// continues on to Up() to reach 026+.
func runMigrations(db *sql.DB, migrationsPath string, logger *slog.Logger) error {
	driver, err := migratesqlite.WithInstance(db, &migratesqlite.Config{})
	if err != nil {
		return fmt.Errorf("create migration driver: %w", err)
	}

	path, err := filepath.Abs(migrationsPath)
	if err != nil {
		return fmt.Errorf("resolve migrations path: %w", err)
	}

	m, err := migrate.NewWithDatabaseInstance("file://"+path, "sqlite", driver)
	if err != nil {
		return fmt.Errorf("create migration instance: %w", err)
	}

	version, _, versionErr := m.Version()
	if errors.Is(versionErr, migrate.ErrNilVersion) || (versionErr == nil && version < 25) {
		if err := m.Migrate(25); err != nil && err != migrate.ErrNoChange {
			return fmt.Errorf("run migrations to version 25: %w", err)
		}
		if err := convertOutputChainHopsToGraph(db, logger); err != nil {
			return fmt.Errorf("convert output chain hops to graph: %w", err)
		}
	} else if versionErr != nil {
		return fmt.Errorf("read migration version: %w", versionErr)
	}

	// Same sequencing discipline for the Slice 12 input-graph conversion
	// (research.md R7), around the drop of input_channels' legacy columns
	// in migration 030: only ever calls Migrate(29) on a database still
	// behind 29, runs the one-time conversion immediately after landing on
	// 29, and only then continues on to Up() to reach 030+. Re-reads the
	// version (rather than reusing the check above) since the branch above
	// may have just advanced it via m.Migrate(25).
	version, _, versionErr = m.Version()
	if errors.Is(versionErr, migrate.ErrNilVersion) || (versionErr == nil && version < 29) {
		if err := m.Migrate(29); err != nil && err != migrate.ErrNoChange {
			return fmt.Errorf("run migrations to version 29: %w", err)
		}
		if err := convertLegacyInputChannels(db, logger); err != nil {
			return fmt.Errorf("convert legacy input channels: %w", err)
		}
	} else if versionErr != nil {
		return fmt.Errorf("read migration version: %w", versionErr)
	}

	// Slice 13's truss-section carry-over, sequenced around migration
	// 033's DROP of truss_sections. Unlike the two branches above this
	// runs unconditionally after landing on 032: the conversion is
	// guarded by truss_sections' existence and deletes sections as they
	// convert, so a crash between the conversion and 033 can never leave
	// unconverted sections for 033 to drop — every startup re-runs the
	// (cheap, idempotent) conversion until 033 has actually applied.
	version, _, versionErr = m.Version()
	if errors.Is(versionErr, migrate.ErrNilVersion) || (versionErr == nil && version < 32) {
		if err := m.Migrate(32); err != nil && err != migrate.ErrNoChange {
			return fmt.Errorf("run migrations to version 32: %w", err)
		}
	} else if versionErr != nil {
		return fmt.Errorf("read migration version: %w", versionErr)
	}
	if err := convertTrussSectionsToPlotTrusses(db, logger); err != nil {
		return fmt.Errorf("convert truss sections to plot trusses: %w", err)
	}

	if err := m.Up(); err != nil && err != migrate.ErrNoChange {
		return fmt.Errorf("run migrations: %w", err)
	}

	// Slice 16's legacy inventory template read (migration 038 is purely
	// additive, so no version-sequencing gate is needed — this runs
	// unconditionally after m.Up(), before the HTTP server starts
	// accepting any request, guarded by its own data-state check).
	if err := convertLegacyInventoryTemplate(db, logger); err != nil {
		return fmt.Errorf("convert legacy inventory template: %w", err)
	}

	return nil
}
