package service

import (
	"archive/zip"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"

	"github.com/trionell/patchplanner/internal/db"
)

const exportReadme = `This is a copy of your PatchPlanner data. It cannot be imported back into PatchPlanner.

Exported %s.

account.json        your profile, defaults and vocabulary, every acceptance of the
                    terms and the privacy policy, and the events of other people
                    you are a member of (name, owner and your role only)
sign-ins.json       your sign-ins, with time and IP address
events/             every event you own, one file each, with every row it holds
                    and its members' names, emails and roles
inventories/        every inventory you own, one file each, with its items and
                    prices

Each event and inventory file lists its rows by database table. Ids link rows
across tables within one file.
`

var slugInvalid = regexp.MustCompile(`[^a-z0-9]+`)

func slug(name, fallback string) string {
	s := strings.Trim(slugInvalid.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if len(s) > 40 {
		s = strings.Trim(s[:40], "-")
	}
	if s == "" {
		return fallback
	}
	return s
}

// ExportFileName is the download's name, dated in UTC.
func ExportFileName(now time.Time) string {
	return "patchplanner-export-" + now.UTC().Format("2006-01-02") + ".zip"
}

// WriteAccountExport streams one account's data as a ZIP of JSON to w: what
// it owns in full, and only the membership line of what it does not.
func WriteAccountExport(database *sql.DB, userID int64, now time.Time, w io.Writer) error {
	ex, err := db.NewExporter(database)
	if err != nil {
		return err
	}
	zw := zip.NewWriter(w)
	stamp := now.UTC().Format(time.RFC3339)
	write := func(name string, v any) error {
		f, err := zw.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: now})
		if err != nil {
			return err
		}
		enc := json.NewEncoder(f)
		enc.SetIndent("", "  ")
		return enc.Encode(v)
	}

	readme, err := zw.CreateHeader(&zip.FileHeader{Name: "README.txt", Method: zip.Deflate, Modified: now})
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(readme, exportReadme, stamp); err != nil {
		return err
	}

	account, err := ex.Account(userID)
	if err != nil {
		return err
	}
	if err := write("account.json", struct {
		ExportedAt string `json:"exportedAt"`
		db.AccountExport
	}{stamp, account}); err != nil {
		return err
	}
	signIns, err := ex.SignIns(userID)
	if err != nil {
		return err
	}
	if err := write("sign-ins.json", signIns); err != nil {
		return err
	}

	events, err := ex.OwnedEvents(userID)
	if err != nil {
		return err
	}
	for _, e := range events {
		data, err := ex.Event(e.ID)
		if err != nil {
			return err
		}
		if err := write(fmt.Sprintf("events/%d-%s.json", e.ID, slug(e.Name, "event")), struct {
			ExportedAt string `json:"exportedAt"`
			db.EventExport
		}{stamp, data}); err != nil {
			return err
		}
	}
	inventories, err := ex.OwnedInventories(userID)
	if err != nil {
		return err
	}
	for _, inv := range inventories {
		data, err := ex.Inventory(inv.ID)
		if err != nil {
			return err
		}
		if err := write(fmt.Sprintf("inventories/%d-%s.json", inv.ID, slug(inv.Name, "inventory")), struct {
			ExportedAt string `json:"exportedAt"`
			db.InventoryExport
		}{stamp, data}); err != nil {
			return err
		}
	}
	return zw.Close()
}
